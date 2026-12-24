# The vault of the secrets the VM cannot make again (docs/operations.md, "Secrets in Key Vault"):
#   - mfa-encryption-key: a copy of MFA_ENCRYPTION_KEY, kept by deploy.sh; a VM whose data disk
#     was lost gets the key back from here, so the authenticators keep working;
#   - graph-client-secret: the secret of the Graph application (e-mails), set here by an
#     administrator, written into the VM's .env by deploy.sh.
# The secrets are written by deploy.sh or by a person, never by Terraform: like the storage
# accounts, the vault answers only the VM's subnet and the allow-listed addresses, not Cloud Shell.
# In the backups' resource group: what must outlive a disaster of the platform stays together,
# apart from it. Its rights: iam.tf. Billed by operation (a few cents a year), not by secret.

resource "azurerm_key_vault" "platform" {
  name                = "kv-${local.name}" # unique in all of Azure: kv-<project>-<environment>
  location            = azurerm_resource_group.backup.location
  resource_group_name = azurerm_resource_group.backup.name
  tenant_id           = data.azurerm_client_config.current.tenant_id
  sku_name            = "standard"
  tags                = local.tags

  rbac_authorization_enabled = true # rights through Azure roles (iam.tf), no access policies
  soft_delete_retention_days = 90   # a deleted secret, or the vault itself, can be brought back for 90 days
  # Left off, by choice: once on, it can never be turned off again (as the backups' immutability,
  # left unlocked). On, nobody could purge a deleted secret before the 90 days.
  purge_protection_enabled = false

  # Reachable through the rules below only
  public_network_access_enabled = true
  network_acls {
    default_action             = "Deny"
    bypass                     = "None"
    virtual_network_subnet_ids = [azurerm_subnet.vm.id] # the VM, through the subnet's service endpoint
    ip_rules                   = var.allowed_web_ips    # the allow-listed IPs: the portal
  }

  lifecycle {
    # Terraform refuses any plan that would delete the copy of MFA_ENCRYPTION_KEY
    prevent_destroy = true
  }
}
