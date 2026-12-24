# The tenant and the subscription Terraform runs in: the last two outputs
data "azurerm_client_config" "current" {}

output "public_ip" {
  description = "Public IP of the platform: point the site's DNS record to it (Netdata is under /monitor/ on the same address)"
  value       = azurerm_public_ip.vm.ip_address
}

output "fqdn" {
  description = "Free Azure name of the platform, for a site without a domain of its own"
  value       = azurerm_public_ip.vm.fqdn
}

output "vm_name" {
  description = "VM name, for Run Command: az vm run-command invoke -g <resource_group> -n <vm_name> ..."
  value       = azurerm_linux_virtual_machine.vm.name
}

output "resource_group" {
  description = "Resource group of the platform"
  value       = azurerm_resource_group.platform.name
}

output "files_storage_account" {
  description = "Storage account of the documents: FILES_STORAGE_ACCOUNT in the VM's .env (ansible/group_vars/all.yml), once they are moved there"
  value       = azurerm_storage_account.files.name
}

output "key_vault" {
  description = "Key Vault of the secrets the VM cannot make again: KEY_VAULT in the VM's .env (ansible/group_vars/all.yml)"
  value       = azurerm_key_vault.platform.name
}

output "backup_storage_account" {
  description = "Storage account of the backups: BACKUP_STORAGE_ACCOUNT in the VM's .env (ansible/group_vars/all.yml)"
  value       = azurerm_storage_account.backup.name
}

# The three values to copy into GitHub: Settings > Secrets and variables > Actions > Variables
output "AZURE_CLIENT_ID" {
  description = "Client ID of the GitHub deployment identity"
  value       = azurerm_user_assigned_identity.github_deploy.client_id
}

output "AZURE_TENANT_ID" {
  description = "Entra tenant of the subscription"
  value       = data.azurerm_client_config.current.tenant_id
}

output "AZURE_SUBSCRIPTION_ID" {
  description = "overlook-prod subscription"
  value       = data.azurerm_client_config.current.subscription_id
}
