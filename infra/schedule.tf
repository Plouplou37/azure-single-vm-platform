# Office hours only, while the platform is being built:
#   - start Monday to Friday at auto_start_time (Azure Automation runbook)
#   - stop every evening at auto_shutdown_time (VM auto-shutdown)
# The VM is deallocated in between: no longer billed (disks and IP still are).
# In production, set auto_shutdown_enabled = false: the platform must stay on.
#
# Manual start or stop at any time:
#   az vm start      -g rg-overlook-prod -n vm-overlook-prod --no-wait
#   az vm deallocate -g rg-overlook-prod -n vm-overlook-prod --no-wait

# --- Evening shutdown ----------------------------------------------------------

resource "azurerm_dev_test_global_vm_shutdown_schedule" "vm" {
  count = var.auto_shutdown_enabled ? 1 : 0

  virtual_machine_id    = azurerm_linux_virtual_machine.vm.id
  location              = azurerm_resource_group.platform.location
  enabled               = true
  daily_recurrence_time = var.auto_shutdown_time
  timezone              = "Romance Standard Time" # Paris time, summer time included
  tags                  = local.tags

  # E-mail 30 minutes before, with a link to postpone the shutdown
  notification_settings {
    enabled         = var.auto_shutdown_email != ""
    email           = var.auto_shutdown_email != "" ? var.auto_shutdown_email : null
    time_in_minutes = 30
  }
}

# --- Morning start, Monday to Friday ------------------------------------------

resource "azurerm_automation_account" "ops" {
  count = var.auto_shutdown_enabled ? 1 : 0

  name                = "aa-${local.name}"
  location            = azurerm_resource_group.platform.location
  resource_group_name = azurerm_resource_group.platform.name
  sku_name            = "Basic"
  tags                = local.tags

  # Its own Azure identity, no password or key to store: it may start this VM, nothing else (iam.tf)
  identity {
    type = "SystemAssigned"
  }
}

resource "azurerm_automation_runbook" "start_vm" {
  count = var.auto_shutdown_enabled ? 1 : 0

  name                    = "start-vm"
  location                = azurerm_resource_group.platform.location
  resource_group_name     = azurerm_resource_group.platform.name
  automation_account_name = azurerm_automation_account.ops[0].name
  runbook_type            = "PowerShell"
  log_progress            = false
  log_verbose             = false
  tags                    = local.tags

  content = <<-EOT
    Connect-AzAccount -Identity | Out-Null
    Start-AzVM -ResourceGroupName "${azurerm_resource_group.platform.name}" -Name "${azurerm_linux_virtual_machine.vm.name}" -NoWait | Out-Null
  EOT
}

resource "azurerm_automation_schedule" "weekday_morning" {
  count = var.auto_shutdown_enabled ? 1 : 0

  name                    = "weekdays-morning"
  resource_group_name     = azurerm_resource_group.platform.name
  automation_account_name = azurerm_automation_account.ops[0].name
  frequency               = "Week"
  interval                = 1
  week_days               = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
  timezone                = "Europe/Paris"

  # First run: tomorrow at auto_start_time. Azure then repeats it on the days above.
  start_time = "${formatdate("YYYY-MM-DD", timeadd(timestamp(), "24h"))}T${var.auto_start_time}:00+01:00"

  lifecycle {
    # Computed from the current date: without this, every plan would want to change it
    ignore_changes = [start_time]
  }
}

resource "azurerm_automation_job_schedule" "start_vm" {
  count = var.auto_shutdown_enabled ? 1 : 0

  resource_group_name     = azurerm_resource_group.platform.name
  automation_account_name = azurerm_automation_account.ops[0].name
  schedule_name           = azurerm_automation_schedule.weekday_morning[0].name
  runbook_name            = azurerm_automation_runbook.start_vm[0].name
}
