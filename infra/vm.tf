# The VM, its system and data disks. What runs on it (Docker, the data disk mounted on /data, the
# firewall…) is set by Ansible (ansible/), at each deployment. Its Azure identity and that
# identity's rights: iam.tf.

resource "azurerm_network_interface" "vm" {
  name                = "nic-${local.name}"
  location            = azurerm_resource_group.platform.location
  resource_group_name = azurerm_resource_group.platform.name
  tags                = local.tags

  ip_configuration {
    name                          = "ipconfig"
    subnet_id                     = azurerm_subnet.vm.id
    private_ip_address_allocation = "Dynamic"
    public_ip_address_id          = azurerm_public_ip.vm.id
  }
}

resource "azurerm_linux_virtual_machine" "vm" {
  name                  = "vm-${local.name}"
  computer_name         = "vm-${var.project}"
  location              = azurerm_resource_group.platform.location
  resource_group_name   = azurerm_resource_group.platform.name
  size                  = var.vm_size
  network_interface_ids = [azurerm_network_interface.vm.id]
  tags                  = local.tags

  # Emergency account only: SSH key, never a password. Port 22 stays closed.
  admin_username                  = var.admin_username
  disable_password_authentication = true
  admin_ssh_key {
    username   = var.admin_username
    public_key = file("${path.module}/admin_ssh.pub")
  }

  os_disk {
    name                 = "osdisk-${local.name}"
    caching              = "ReadWrite"
    storage_account_type = "StandardSSD_LRS" # E4
    disk_size_gb         = 32                # the system, one version's images, the journal, Netdata's history: under 15 GB
  }

  source_image_reference {
    publisher = "Canonical"
    offer     = "ubuntu-24_04-lts"
    sku       = "server"
    version   = "latest"
  }

  # Serial console in an emergency, without opening any port
  boot_diagnostics {}

  # Its Azure identity, the only one: backup.sh, deploy.sh and the api container sign in with it (iam.tf)
  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.vm.id]
  }
}

# The data disk, mounted on /data, lives apart from the VM: it survives a rebuild of the VM. It holds
# the database, the secrets, the certificates, ClamAV's signatures and two days of backups (the
# documents are in Azure Blob Storage, files.tf). Since November 2026 ("v2"): a 32 GB disk, filled
# from the first one, of 128 GB, which was then removed. Growing it: disk_size_gb below, then
# resize2fs on the VM, nothing lost (docs/operations.md, "Growing the data disk"). Azure cannot
# shrink a disk.
resource "azurerm_managed_disk" "data_v2" {
  name                 = "datadisk-${local.name}-v2"
  location             = azurerm_resource_group.platform.location
  resource_group_name  = azurerm_resource_group.platform.name
  storage_account_type = "StandardSSD_LRS" # E4: as fast as the E10 (500 IOPS, 60 MB/s), a quarter of the price
  create_option        = "Empty"
  disk_size_gb         = 32
  tags                 = local.tags

  lifecycle {
    # Terraform refuses any plan that would delete the platform's data
    prevent_destroy = true
  }
}

resource "azurerm_virtual_machine_data_disk_attachment" "data_v2" {
  managed_disk_id    = azurerm_managed_disk.data_v2.id
  virtual_machine_id = azurerm_linux_virtual_machine.vm.id
  lun                = 1 # Ansible looks for the disk on LUN 1 (ansible/roles/data_disk)
  caching            = "ReadOnly"
}
