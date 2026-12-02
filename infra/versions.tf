terraform {
  required_version = ">= 1.9"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }

  # The state lives in the storage account created by hand (step 0), never in Git. That account is
  # outside Terraform.
  # Step 0, its protection (versioning, soft delete, no shared key) and locking: docs/operations.md,
  # "Infrastructure (Terraform)".
  backend "azurerm" {
    resource_group_name  = "rg-tfstate"
    storage_account_name = "stoverlooktfstate01" # the name chosen at step 0
    container_name       = "tfstate"
    key                  = "overlook-prod.tfstate"
    use_azuread_auth     = true # sign in with Entra, no storage key
  }
}

# The subscription comes from the ARM_SUBSCRIPTION_ID environment variable:
#   export ARM_SUBSCRIPTION_ID=$(az account show --query id -o tsv)
provider "azurerm" {
  # Registered on the subscription by Terraform, on top of the provider's usual ones: the alert
  # processing rule of monitoring.tf. Without it, a new subscription fails with
  # MissingSubscriptionRegistration (registered by hand on overlook-prod on 2026-12-02).
  resource_providers_to_register = ["Microsoft.AlertsManagement"]

  features {
    # The storage accounts answer only the VM and the office (backup.tf, files.tf): Terraform, run
    # from Cloud Shell, manages them through Azure Resource Manager only, never their blob endpoint
    storage {
      data_plane_available = false
    }
    # A vault removed from the code would be deleted only, recoverable 90 days, never purged
    # (keyvault.tf; prevent_destroy refuses it first)
    key_vault {
      purge_soft_delete_on_destroy = false
    }
  }
}
