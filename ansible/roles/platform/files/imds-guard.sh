#!/usr/bin/env bash
# Keeps the containers away from Azure's two endpoints inside the VM:
#   - the metadata service (IMDS, 169.254.169.254), api apart. The VM has an Azure identity
#     (infra/iam.tf): whatever reaches IMDS from the VM gets a token for it, and with it the right
#     to add and read the backups, to keep the documents and to read and add the Key Vault's
#     secrets. Who needs it:
#       - backup.sh and deploy.sh, run by root on the VM itself: their requests do not go through
#         the rules below;
#       - the api container, for the documents (infra/files.tf), at its fixed address 10.250.0.10
#         on the antivirus network (docker-compose.yml).
#   - WireServer and the HostGAPlugin (168.63.129.16, TCP ports 80 and 32526), for every container.
#     They are how Azure talks to the VM's agent: they hand it the extensions' settings, Run
#     Command's scripts and parameters included (the deploy job's GitHub token), and certificates.
#     The agent's own rule keeps them to root on the VM, but it does not see the containers'
#     traffic. No container needs them. DNS (port 53 of the same address) stays open: the
#     containers' names are resolved through it.
# Traffic from the containers is forwarded by the VM, through Docker's DOCKER-USER chain, left to
# us: api's passes to IMDS, everyone else's is dropped there; nobody's passes to WireServer. Only
# the connections a container opens are dropped (NEW): the replies to Azure's own calls pass.
# Run before Docker starts the containers (docker-imds-guard.conf, a drop-in of docker.service:
# no moment at boot when they would run unguarded), again once Docker is up
# (overlook-imds-guard.service), and when Ansible changes this file. Each rule is added once.
# Check, from a container (expected: "blocked" from clamav, "reached 200" from api for IMDS;
# "blocked" from both for WireServer):
#   docker compose exec -T api node -e "fetch('http://169.254.169.254/metadata/instance?api-version=2021-02-01', {headers: {Metadata: 'true'}, signal: AbortSignal.timeout(3000)}).then(r => console.log('reached', r.status), () => console.log('blocked'))"
#   docker compose exec -T clamav sh -c "wget -q -T 3 -O /dev/null --header Metadata:true 'http://169.254.169.254/metadata/instance?api-version=2021-02-01' && echo reached || echo blocked"
#   docker compose exec -T clamav sh -c "wget -q -T 3 -O /dev/null 'http://168.63.129.16/?comp=versions' && echo reached || echo blocked"
#   docker compose exec -T api node -e "fetch('http://168.63.129.16/?comp=versions', {signal: AbortSignal.timeout(3000)}).then(r => console.log('reached', r.status), () => console.log('blocked'))"
set -euo pipefail

# Before Docker starts, its DOCKER-USER chain does not exist yet: made here. Docker keeps it and
# its rules, and sends the containers' traffic through it once it starts.
iptables -N DOCKER-USER 2> /dev/null || true

DROP=(-d 169.254.169.254/32 -j DROP)
API=(-s 10.250.0.10/32 -d 169.254.169.254/32 -j RETURN) # RETURN: on to Docker's own rules, which let it out
WIRESERVER=(-d 168.63.129.16/32 -p tcp -m multiport --dports 80,32526 -m conntrack --ctstate NEW -j DROP)
# Each rule once; inserted at the top, the second ends above the first
iptables -C DOCKER-USER "${DROP[@]}" 2> /dev/null || iptables -I DOCKER-USER "${DROP[@]}"
iptables -C DOCKER-USER "${API[@]}" 2> /dev/null || iptables -I DOCKER-USER "${API[@]}"
iptables -C DOCKER-USER "${WIRESERVER[@]}" 2> /dev/null || iptables -I DOCKER-USER "${WIRESERVER[@]}"
echo "IMDS closed to the containers, api apart; WireServer closed to all of them"
