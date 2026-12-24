#!/usr/bin/env bash
# Applies the Terraform code of main to Azure, after showing the plan and asking for confirmation.
# Run from Azure Cloud Shell (Bash), in a clone of the repository:
#   bash infra/apply.sh
# First time in Cloud Shell: `gh auth login` then `gh repo clone <owner>/<repository>`
# (docs/operations.md, "Before you start" and "Infrastructure (Terraform)").
set -euo pipefail

SUBSCRIPTION="overlook-prod"
PLAN="overlook.tfplan"

cd "$(dirname "$0")"

# Only what is merged on main reaches Azure
branch=$(git rev-parse --abbrev-ref HEAD)
if [ "$branch" != "main" ]; then
  echo "Branche actuelle : $branch. Passer sur main d'abord : git checkout main" >&2
  exit 1
fi
git pull --ff-only

# Cloud Shell starts on the account's default subscription, not this one
az account set --subscription "$SUBSCRIPTION"
ARM_SUBSCRIPTION_ID=$(az account show --query id -o tsv)
export ARM_SUBSCRIPTION_ID
echo "Abonnement : $(az account show --query name -o tsv) ($ARM_SUBSCRIPTION_ID)"

terraform init -reconfigure -input=false
# -detailed-exitcode: 0 nothing to change, 2 changes, 1 an error
status=0
terraform plan -input=false -detailed-exitcode -out="$PLAN" || status=$?
[ "$status" -ne 1 ] || exit 1
if [ "$status" -eq 0 ]; then
  rm -f "$PLAN"
  echo
  echo "Rien à appliquer : l'infrastructure correspond au code."
  exit 0
fi

echo
echo "Relire le plan ci-dessus. Le moindre 'destroy' ou 'must be replaced' sur la VM ou ses disques : ne pas appliquer."
read -r -p "Appliquer ce plan ? Taper oui : " answer
if [ "$answer" = "oui" ]; then
  terraform apply -input=false "$PLAN"
else
  echo "Rien n'a été appliqué."
fi
rm -f "$PLAN"
