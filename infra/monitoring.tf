# An e-mail when the VM is down, sent by Azure: Netdata lives on the VM, and a VM down sends
# nothing itself (docs/operations.md, "Supervision"). Free within Azure Monitor's allowance: one
# metric watched, a few e-mails.
#
# The signal is the VM availability metric, measured by Azure from the host, with nothing
# installed on the VM: 1 while it runs, 0 while it is unavailable (crashed, restarting, shut down
# from inside, starting), and nothing at all once it is stopped from Azure (the evening shutdown of
# schedule.tf, az vm deallocate, the portal). The evening shutdown therefore raises no alert: the
# 5 minutes before it were available. The morning start does: its first minutes are unavailable,
# with nothing before them (seen on 2026-12-02 at 09:34). Its e-mails are held by the rule below.
# What it does not see: a frozen system on a running host, or a site that no longer answers on a
# running VM (Netdata's overlook_site_down covers the second, deploy/netdata).

resource "azurerm_monitor_action_group" "it" {
  name                = "ag-${local.name}-it"
  resource_group_name = azurerm_resource_group.platform.name
  short_name          = "overlook" # 12 characters at most, shown in the e-mails
  tags                = local.tags

  email_receiver {
    name                    = "it"
    email_address           = var.alert_email
    use_common_alert_schema = true
  }
}

resource "azurerm_monitor_metric_alert" "vm_unavailable" {
  name                = "alert-${local.name}-vm-unavailable"
  resource_group_name = azurerm_resource_group.platform.name
  scopes              = [azurerm_linux_virtual_machine.vm.id]
  description         = "La VM de la plateforme est indisponible depuis 5 minutes (plantage, redémarrage bloqué, arrêt depuis l'intérieur)"
  severity            = 1 # error
  frequency           = "PT1M"
  window_size         = "PT5M"
  auto_mitigate       = true # a second e-mail once it is back
  tags                = local.tags

  # Unavailable during the whole of the last 5 minutes: a restart of a minute or two raises nothing
  criteria {
    metric_namespace = "Microsoft.Compute/virtualMachines"
    metric_name      = "VmAvailabilityMetric"
    aggregation      = "Maximum"
    operator         = "LessThan"
    threshold        = 1
  }

  action {
    action_group_id = azurerm_monitor_action_group.it.id
  }
}

# No e-mail for the morning start of schedule.tf: the alert above goes off a few minutes after it,
# then clears. Its e-mails (and its « Resolved ») are held for the half hour after the scheduled
# start, Monday to Friday. A real failure in that half hour is still seen in the portal (Monitor ›
# Alerts). A start by hand at another time gives the same false alert, then its « Resolved ».
# Gone with the schedule, when the VM stays on.
resource "azurerm_monitor_alert_processing_rule_suppression" "vm_start" {
  count = var.auto_shutdown_enabled ? 1 : 0

  name                = "apr-${local.name}-vm-start"
  resource_group_name = azurerm_resource_group.platform.name
  scopes              = [azurerm_linux_virtual_machine.vm.id]
  description         = "Pas d'e-mail « VM indisponible » pendant le démarrage du matin (30 minutes)"
  tags                = local.tags

  condition {
    alert_rule_name {
      operator = "Equals"
      values   = [azurerm_monitor_metric_alert.vm_unavailable.name]
    }
  }

  schedule {
    effective_from = "2026-12-02T00:00:00"
    time_zone      = "Romance Standard Time" # Paris time, as the shutdown of schedule.tf

    recurrence {
      weekly {
        days_of_week = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
        start_time   = "${var.auto_start_time}:00"
        end_time     = formatdate("hh:mm:ss", timeadd("2000-01-01T${var.auto_start_time}:00Z", "30m"))
      }
    }
  }
}
