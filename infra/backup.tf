# Backups of the platform, sent by the VM (ansible/roles/platform/files/backup.sh) into a storage
# account of their own, in a resource group of their own: a mistake or an attack on the platform does
# not reach them.
#   - The VM signs in with its own Azure identity: no key or password anywhere.
#   - It may add and read backups, never delete them (its role: iam.tf).
#   - Each container keeps its files unchangeable and undeletable for its whole retention period
#     (immutability); a lifecycle rule deletes them once it is over.
#   - Encrypted on Azure's disks, like every Azure storage. Reachable from the VM's subnet and the
#     allow-listed addresses only, with an Entra account (no shared key, no public access).
# Restoring and the monthly restore test: docs/operations.md, "Backups and restore".

locals {
  # Container = how long its files are kept, in days: unchangeable that long, then deleted.
  # backup.sh picks the container (and the storage tier) of each database dump:
  #   six-hourly  the runs other than the 18:00 one     hot
  #   daily       the 18:00 run                         cool (30 days minimum)
  #   monthly     the first 18:00 run of each month     cold (90 days minimum)
  backup_containers = {
    "six-hourly" = 7
    "daily"      = 30
    "monthly"    = 365
  }
}

resource "azurerm_resource_group" "backup" {
  name     = "rg-${local.name}-backup"
  location = var.location
  tags     = local.tags
}

resource "azurerm_storage_account" "backup" {
  name                     = "st${replace(local.name, "-", "")}backup" # unique in all of Azure: st<project><environment>backup
  resource_group_name      = azurerm_resource_group.backup.name
  location                 = azurerm_resource_group.backup.location
  account_kind             = "StorageV2"
  account_tier             = "Standard"
  account_replication_type = "ZRS" # three copies in three zones of the region
  access_tier              = "Hot" # the default; backup.sh sets each file's tier when sending it
  tags                     = local.tags

  min_tls_version                 = "TLS1_2"
  https_traffic_only_enabled      = true
  shared_access_key_enabled       = false # Entra accounts and the VM's identity only
  default_to_oauth_authentication = true  # the portal signs in with Entra too
  allow_nested_items_to_be_public = false

  network_rules {
    default_action             = "Deny"
    bypass                     = ["None"]
    virtual_network_subnet_ids = [azurerm_subnet.vm.id] # the VM, through the subnet's service endpoint
    ip_rules                   = var.allowed_web_ips    # the allow-listed IPs: the portal and restores
  }

  blob_properties {
    # A container deleted by mistake can be brought back for 7 days
    container_delete_retention_policy {
      days = 7
    }
  }
}

resource "azurerm_storage_container" "backup" {
  for_each              = local.backup_containers
  name                  = each.key
  storage_account_id    = azurerm_storage_account.backup.id
  container_access_type = "private"
}

# Unchangeable and undeletable for the retention period. Left unlocked, by choice: an administrator
# of the subscription can still shorten or remove the policy, then delete files (the VM cannot).
# locked = true would make it permanent: nobody could delete the files, the container or the
# account before the end of the period, and the period could only grow. That cannot be undone.
resource "azurerm_storage_container_immutability_policy" "backup" {
  for_each                              = azurerm_storage_container.backup
  storage_container_resource_manager_id = each.value.id
  immutability_period_in_days           = local.backup_containers[each.key]
  locked                                = false
}

# Deleted once their period is over (the day after, at the latest)
resource "azurerm_storage_management_policy" "backup" {
  storage_account_id = azurerm_storage_account.backup.id

  dynamic "rule" {
    for_each = local.backup_containers
    content {
      name    = "delete-${rule.key}"
      enabled = true
      filters {
        prefix_match = ["${rule.key}/"]
        blob_types   = ["blockBlob"]
      }
      actions {
        base_blob {
          delete_after_days_since_creation_greater_than = rule.value
        }
      }
    }
  }
}
