# The documents (request attachments, official documents, publications' files): kept by the API
# (apps/api/src/files/storage.ts) in the container `documents` of this storage account, under
# random names, never the user's file name.
#   - The API signs in with the VM's Azure identity, which may read, add and delete there (iam.tf).
#     Nothing in the application deletes a document, but the purge of uploads never sent
#     (apps/api/src/tasks.ts); a deleted file stays recoverable 30 days (soft delete).
#   - Not in the backups any more: the account is recoverable 14 days after a deletion, as any
#     Azure storage account.
#   - Encrypted on Azure's disks. Reachable from the VM's subnet and the allow-listed addresses only,
#     with an Entra account (no shared key, no public access). Nobody reads it but the API: the
#     documents are read through the application, which checks the rights and records each read.

resource "azurerm_storage_account" "files" {
  name                     = "st${replace(local.name, "-", "")}files" # unique in all of Azure: st<project><environment>files
  resource_group_name      = azurerm_resource_group.platform.name
  location                 = azurerm_resource_group.platform.location
  account_kind             = "StorageV2"
  account_tier             = "Standard"
  account_replication_type = "ZRS" # three copies in three zones of the region
  access_tier              = "Hot"
  tags                     = local.tags

  min_tls_version                 = "TLS1_2"
  https_traffic_only_enabled      = true
  shared_access_key_enabled       = false
  default_to_oauth_authentication = true
  allow_nested_items_to_be_public = false

  network_rules {
    default_action             = "Deny"
    bypass                     = ["None"]
    virtual_network_subnet_ids = [azurerm_subnet.vm.id] # the VM (the api container), through the subnet's service endpoint
    ip_rules                   = var.allowed_web_ips
  }

  blob_properties {
    # A deleted file, or container, can be brought back for 30 days
    delete_retention_policy {
      days = 30
    }
    container_delete_retention_policy {
      days = 30
    }
  }
}

resource "azurerm_storage_container" "documents" {
  name                  = "documents"
  storage_account_id    = azurerm_storage_account.files.id
  container_access_type = "private"
}
