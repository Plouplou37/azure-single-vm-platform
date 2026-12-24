# Who may do what in Azure: each identity of the platform, its roles and where they apply.
#   - GitHub Actions, to deploy: read the VM and run a command on it (Run Command), on the VM only.
#   - The VM (backup.sh, deploy.sh and the api container): add and read backups, never delete
#     one; read, add and delete documents, in their container only, and nothing on the container
#     itself; read the Key Vault's secrets, never change one.
#   - The Automation account (schedule.tf): start the VM on weekday mornings, nothing else.
# Whoever runs Run Command on the VM is root there, and so also gets the VM's rights.
#
# Not here, on purpose (docs/operations.md, "Who holds which Azure role", with the command that
# lists every role assignment of the subscription):
#   - the Owners of the subscription: Terraform runs with their rights, and a mistaken plan could
#     lock everyone out;
#   - the roles on the state account: step 0, made before Terraform;
#   - read access to the backups, granted for a restore then removed (backup_reader_ids below);
#   - "Key Vault Secrets Officer", granted to set the Graph secret in the vault then removed, and
#     to the VM for the first copy of MFA_ENCRYPTION_KEY into a new vault, then removed.

# --- GitHub Actions ------------------------------------------------------------
#   - No password or key stored in GitHub: GitHub proves who it is with a short-lived OIDC token,
#     and Azure accepts it only for workflows running on the main branch.
#   - Its only rights: read the platform VM and run a command on it (Run Command).

resource "azurerm_user_assigned_identity" "github_deploy" {
  name                = "id-github-deploy-${local.name}"
  location            = azurerm_resource_group.platform.location
  resource_group_name = azurerm_resource_group.platform.name
  tags                = local.tags
}

# Azure trusts GitHub's token only for workflows run from the main branch
resource "azurerm_federated_identity_credential" "github_main" {
  name                      = "github-main"
  user_assigned_identity_id = azurerm_user_assigned_identity.github_deploy.id
  audience                  = ["api://AzureADTokenExchange"]
  issuer                    = "https://token.actions.githubusercontent.com"
  subject                   = "repo:${var.github_repository}:ref:refs/heads/main"
}

# Custom role: read the VM and run a command on it. Nothing else.
resource "azurerm_role_definition" "deploy_run_command" {
  name        = "${local.name}-deploy-run-command"
  scope       = azurerm_resource_group.platform.id
  description = "GitHub Actions deployment: read the platform VM and run a command on it, nothing else"

  permissions {
    actions = [
      "Microsoft.Compute/virtualMachines/read",
      "Microsoft.Compute/virtualMachines/runCommand/action",
    ]
  }

  assignable_scopes = [azurerm_resource_group.platform.id]
}

# Granted on the VM only, not on the resource group or the subscription
resource "azurerm_role_assignment" "github_deploy" {
  scope              = azurerm_linux_virtual_machine.vm.id
  role_definition_id = azurerm_role_definition.deploy_run_command.role_definition_resource_id
  principal_id       = azurerm_user_assigned_identity.github_deploy.principal_id
  principal_type     = "ServicePrincipal"
}

# --- The VM ----------------------------------------------------------------------

# The VM's Azure identity, without any key or password: backup.sh signs in with it to send the
# backups (backup.tf), the api container to keep the documents (files.tf), deploy.sh to keep the
# secrets of the Key Vault (keyvault.tf). A resource of its own,
# apart from the VM (vm.tf): a rebuilt VM gets it back, with its rights. Any process that reaches
# Azure's metadata service (169.254.169.254) from the VM gets a token for it: of the containers,
# only api reaches it (ansible/roles/platform/files/imds-guard.sh).
resource "azurerm_user_assigned_identity" "vm" {
  name                = "id-vm-${local.name}"
  location            = azurerm_resource_group.platform.location
  resource_group_name = azurerm_resource_group.platform.name
  tags                = local.tags
}

# The backups: add them and read them back (a restore on a rebuilt VM), never delete one. Nor
# can it shorten the immutability, change the deletion rule or remove the account: those are
# rights it does not have.
resource "azurerm_role_definition" "backup_writer" {
  name        = "${local.name}-backup-writer"
  scope       = azurerm_resource_group.backup.id
  description = "Overlook VM: add and read backups, never delete them"

  permissions {
    actions = ["Microsoft.Storage/storageAccounts/blobServices/containers/read"]
    data_actions = [
      "Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read",
      "Microsoft.Storage/storageAccounts/blobServices/containers/blobs/write",
      "Microsoft.Storage/storageAccounts/blobServices/containers/blobs/add/action",
    ]
  }

  assignable_scopes = [azurerm_resource_group.backup.id]
}

resource "azurerm_role_assignment" "vm_backup" {
  scope              = azurerm_storage_account.backup.id
  role_definition_id = azurerm_role_definition.backup_writer.role_definition_resource_id
  principal_id       = azurerm_user_assigned_identity.vm.principal_id
  principal_type     = "ServicePrincipal"
}

# The documents, on their container only: the api container reads, adds and deletes files there
# (the purge of uploads never sent; a deleted file stays recoverable 30 days, files.tf). Files
# only: not "Storage Blob Data Contributor", which also lets its holder change or delete the
# container itself through Azure's management API, with a token the same identity can get.
resource "azurerm_role_definition" "documents_files" {
  name        = "${local.name}-documents-files"
  scope       = azurerm_resource_group.platform.id
  description = "Overlook VM: read, add and delete the documents' files, nothing on their container"

  permissions {
    data_actions = [
      "Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read",
      "Microsoft.Storage/storageAccounts/blobServices/containers/blobs/write",
      "Microsoft.Storage/storageAccounts/blobServices/containers/blobs/add/action",
      "Microsoft.Storage/storageAccounts/blobServices/containers/blobs/delete",
    ]
  }

  assignable_scopes = [azurerm_resource_group.platform.id]
}

resource "azurerm_role_assignment" "vm_files" {
  scope              = azurerm_storage_container.documents.id
  role_definition_id = azurerm_role_definition.documents_files.role_definition_resource_id
  principal_id       = azurerm_user_assigned_identity.vm.principal_id
  principal_type     = "ServicePrincipal"

  # The new role is granted before the old one goes: the documents stay reachable during the apply
  lifecycle {
    create_before_destroy = true
  }
}

# The Key Vault (keyvault.tf): read its secrets, never change or delete one. deploy.sh reads the
# copy of MFA_ENCRYPTION_KEY there (taken back after a lost data disk) and the Graph secret. It may
# not write: the api container, which reaches this identity too, could otherwise put a key of its
# own as the copy that a rebuilt VM takes back. A new vault gets its first copy through a role
# granted for that one deployment (docs/operations.md, "Secrets in Key Vault").
resource "azurerm_role_definition" "vm_secrets" {
  name        = "${local.name}-vm-secrets"
  scope       = azurerm_resource_group.backup.id
  description = "Overlook VM: read Key Vault secrets, never change or delete them"

  permissions {
    data_actions = [
      "Microsoft.KeyVault/vaults/secrets/getSecret/action",
      "Microsoft.KeyVault/vaults/secrets/readMetadata/action",
    ]
  }

  assignable_scopes = [azurerm_resource_group.backup.id]
}

resource "azurerm_role_assignment" "vm_secrets" {
  scope              = azurerm_key_vault.platform.id
  role_definition_id = azurerm_role_definition.vm_secrets.role_definition_resource_id
  principal_id       = azurerm_user_assigned_identity.vm.principal_id
  principal_type     = "ServicePrincipal"
}

# --- The Automation account (schedule.tf) ----------------------------------------
# Its identity is the account's own (SystemAssigned), created and removed with it.

# Custom role: read the VM and start it. Not "Virtual Machine Contributor", which could also
# change or delete the VM, and run a command on it as root.
resource "azurerm_role_definition" "vm_starter" {
  count = var.auto_shutdown_enabled ? 1 : 0

  name        = "${local.name}-vm-starter"
  scope       = azurerm_resource_group.platform.id
  description = "Automation runbook: read the platform VM and start it, nothing else"

  permissions {
    actions = [
      "Microsoft.Compute/virtualMachines/read",
      "Microsoft.Compute/virtualMachines/start/action",
    ]
  }

  assignable_scopes = [azurerm_resource_group.platform.id]
}

resource "azurerm_role_assignment" "automation_vm" {
  count = var.auto_shutdown_enabled ? 1 : 0

  scope              = azurerm_linux_virtual_machine.vm.id
  role_definition_id = azurerm_role_definition.vm_starter[0].role_definition_resource_id
  principal_id       = azurerm_automation_account.ops[0].identity[0].principal_id
  principal_type     = "ServicePrincipal"
}

# --- People ----------------------------------------------------------------------

# Permanent readers of the backups: none today (backup_reader_ids is empty). Owners of the
# subscription do not read blobs without this role: one grants it to themselves for a restore,
# then removes it (docs/operations.md, "Backups and restore"). Those assignments are not
# Terraform's, and its plans do not show them: the command in "Who holds which Azure role" does.
resource "azurerm_role_assignment" "backup_readers" {
  for_each             = toset(var.backup_reader_ids)
  scope                = azurerm_storage_account.backup.id
  role_definition_name = "Storage Blob Data Reader"
  principal_id         = each.value
}
