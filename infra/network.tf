# The platform's resource group, network, firewall (NSG) and public IP.

resource "azurerm_resource_group" "platform" {
  name     = "rg-${local.name}"
  location = var.location
  tags     = local.tags
}

resource "azurerm_virtual_network" "platform" {
  name                = "vnet-${local.name}"
  location            = azurerm_resource_group.platform.location
  resource_group_name = azurerm_resource_group.platform.name
  address_space       = ["10.10.0.0/16"]
  tags                = local.tags
}

resource "azurerm_subnet" "vm" {
  name                 = "snet-vm"
  resource_group_name  = azurerm_resource_group.platform.name
  virtual_network_name = azurerm_virtual_network.platform.name
  address_prefixes     = ["10.10.1.0/24"]

  # The two storage accounts and the Key Vault accept this subnet (backup.tf, files.tf,
  # keyvault.tf): traffic to them leaves it through Azure's network, identified as coming from it
  service_endpoints = ["Microsoft.Storage", "Microsoft.KeyVault"]
}

resource "azurerm_network_security_group" "vm" {
  name                = "nsg-${local.name}"
  location            = azurerm_resource_group.platform.location
  resource_group_name = azurerm_resource_group.platform.name
  tags                = local.tags

  # HTTPS, the site itself: only the allow-listed public addresses (var.allowed_web_ips);
  # other addresses cannot even open a connection. To open it to everyone: replace
  # source_address_prefixes by source_address_prefix = "Internet".
  security_rule {
    name                       = "allow-https"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_address_prefixes    = var.allowed_web_ips
    source_port_range          = "*"
    destination_address_prefix = "*"
    destination_port_range     = "443"
  }

  # HTTP stays open to the Internet: Let's Encrypt checks the domain on port 80 to renew the
  # HTTPS certificate, from addresses that are not published. Caddy serves nothing else there:
  # it answers these checks and redirects everything else to HTTPS, closed to other addresses.
  security_rule {
    name                       = "allow-http"
    priority                   = 110
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_address_prefix      = "Internet"
    source_port_range          = "*"
    destination_address_prefix = "*"
    destination_port_range     = "80"
  }

  # Everything else from the Internet is denied, port 22 included
  security_rule {
    name                       = "deny-internet"
    priority                   = 4000
    direction                  = "Inbound"
    access                     = "Deny"
    protocol                   = "*"
    source_address_prefix      = "Internet"
    source_port_range          = "*"
    destination_address_prefix = "*"
    destination_port_range     = "*"
  }
}

# The NSG protects the whole subnet: any VM placed in it gets the same rules
resource "azurerm_subnet_network_security_group_association" "vm" {
  subnet_id                 = azurerm_subnet.vm.id
  network_security_group_id = azurerm_network_security_group.vm.id
}

# Fixed public address: the site's DNS name points to it (Netdata is served under /monitor/ on
# the same address)
resource "azurerm_public_ip" "vm" {
  name                = "pip-${local.name}"
  location            = azurerm_resource_group.platform.location
  resource_group_name = azurerm_resource_group.platform.name
  allocation_method   = "Static"
  sku                 = "Standard"
  tags                = local.tags

  # Azure's free DNS name, for a site without a domain of its own (e.g. overlook.example.com):
  # <label>.francecentral.cloudapp.azure.com
  domain_name_label = var.dns_label
}
