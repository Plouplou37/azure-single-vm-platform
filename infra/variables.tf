variable "location" {
  description = "Azure region"
  type        = string
  default     = "francecentral"
}

variable "project" {
  description = "Project name, used in resource names and tags"
  type        = string
  default     = "overlook"
}

variable "environment" {
  description = "Environment name: prod, later recette"
  type        = string
  default     = "prod"
}

variable "dns_label" {
  description = "Free Azure DNS name of the public IP: <dns_label>.<region>.cloudapp.azure.com. Must be unique in the region"
  type        = string
  default     = "overlook-prod"
}

variable "allowed_web_ips" {
  description = "Build phase: the only addresses allowed on HTTPS (443), the office's public IPs. Same list as in deploy/caddy/Caddyfile. The defaults are documentation addresses (RFC 5737): put your own"
  type        = list(string)
  default = [
    "203.0.113.10",
    "198.51.100.20",
  ]

  validation {
    condition     = length(var.allowed_web_ips) > 0
    error_message = "At least one address: an empty list would close the site to everyone."
  }
}

variable "vm_size" {
  description = "VM size: 2 vCPU, 16 GB RAM. Stay on x64 and SCSI disks: no v6/v7 (NVMe only), no 'p' sizes (ARM)"
  type        = string
  default     = "Standard_E2bs_v5" # 2 vCPU, 16 GB. B2as_v2, D2as_v5, E2s_v5 (no quota), B2ms and D2as_v4 (SkuNotAvailable) refused on this new subscription
}

variable "admin_username" {
  description = "Emergency admin account on the VM (SSH key only, port 22 closed)"
  type        = string
  default     = "overlookadmin"
}

variable "auto_shutdown_enabled" {
  description = "Office hours only: start Monday to Friday, stop every evening (build phase). false in production"
  type        = bool
  default     = true
}

variable "auto_shutdown_time" {
  description = "Daily shutdown time, HHMM, Paris time"
  type        = string
  default     = "1830"
}

variable "auto_start_time" {
  description = "Start time Monday to Friday, HH:MM, Paris time"
  type        = string
  default     = "09:30"
}

variable "auto_shutdown_email" {
  description = "Address warned 30 minutes before the shutdown; empty = no e-mail"
  type        = string
  default     = ""
}

variable "alert_email" {
  description = "Address that Azure tells when the VM is down (monitoring.tf): the same as Netdata's alerts (NETDATA_ALERT_TO, ansible/group_vars/all.yml)"
  type        = string
  default     = "alerts@example.com"
}

variable "backup_reader_ids" {
  description = "Entra object IDs that read the backups permanently (iam.tf). Empty on purpose: nobody does; an Owner grants themselves read access for the time needed, then removes it (docs/operations.md, \"Backups and restore\"). An Entra group's ID could go here one day"
  type        = list(string)
  default     = []
}

variable "github_repository" {
  description = <<-EOT
    GitHub repository allowed to deploy (iam.tf), exactly as GitHub writes it in its OIDC token:
    owner@ownerId/name@repoId. The numeric IDs make it immune to a renamed or recreated repository.
    To find yours: gh api repos/OWNER/REPO --jq '.owner.login, .owner.id, .name, .id'
  EOT
  type        = string
  default     = "OWNER@0000000/REPOSITORY@0000000" # replace with yours (above)
}

locals {
  name = "${var.project}-${var.environment}"

  tags = {
    projet        = var.project
    environnement = var.environment
    gere_par      = "terraform"
  }
}
