#!/usr/bin/env bash
# One-time hardening and setup of a fresh Ubuntu 22.04/24.04 VPS for Gurukulam Store (D-103).
# Run as root:  sudo bash setup.sh <deploy-user> [swap-size, default 4G]
# Idempotent: safe to run again. Afterwards log in as the deploy user (SSH key only).
set -euo pipefail

DEPLOY_USER="${1:?usage: setup.sh <deploy-user> [swap-size]}"
SWAP_SIZE="${2:-4G}"
APP_DIR=/srv/gurukulam

[[ $EUID -eq 0 ]] || { echo "run as root" >&2; exit 1; }
# shellcheck source=/dev/null
. /etc/os-release
[[ "${ID}" == "ubuntu" ]] || { echo "Ubuntu only (found ${ID})" >&2; exit 1; }

export DEBIAN_FRONTEND=noninteractive
echo "==> packages"
apt-get update -q
apt-get upgrade -yq
apt-get install -yq ca-certificates curl gnupg ufw fail2ban unattended-upgrades openssl jq

echo "==> automatic security updates"
cat >/etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF

echo "==> deploy user ${DEPLOY_USER}"
if ! id "${DEPLOY_USER}" >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" "${DEPLOY_USER}"
fi
install -d -m 700 -o "${DEPLOY_USER}" -g "${DEPLOY_USER}" "/home/${DEPLOY_USER}/.ssh"
if [[ -f /root/.ssh/authorized_keys && ! -s "/home/${DEPLOY_USER}/.ssh/authorized_keys" ]]; then
  install -m 600 -o "${DEPLOY_USER}" -g "${DEPLOY_USER}" /root/.ssh/authorized_keys \
    "/home/${DEPLOY_USER}/.ssh/authorized_keys"
fi
[[ -s "/home/${DEPLOY_USER}/.ssh/authorized_keys" ]] || {
  echo "add an SSH public key to /home/${DEPLOY_USER}/.ssh/authorized_keys first" >&2
  exit 1
}

echo "==> SSH: keys only, no root login"
cat >/etc/ssh/sshd_config.d/10-gurukulam.conf <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
MaxAuthTries 3
X11Forwarding no
EOF
sshd -t # set -e stops here on a bad config, before any reload
systemctl reload ssh 2>/dev/null || systemctl reload sshd

echo "==> firewall (22, 80, 443)"
ufw --force reset >/dev/null
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

echo "==> fail2ban"
cat >/etc/fail2ban/jail.d/sshd.local <<'EOF'
[sshd]
enabled = true
maxretry = 5
findtime = 10m
bantime = 1h
EOF
systemctl enable --now fail2ban
systemctl restart fail2ban

echo "==> swap ${SWAP_SIZE}"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l "${SWAP_SIZE}" /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi
cat >/etc/sysctl.d/90-gurukulam.conf <<'EOF'
vm.swappiness = 10
vm.overcommit_memory = 1
EOF
sysctl --system >/dev/null

echo "==> Docker (official repository)"
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    >/etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -yq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
# Log rotation for every container (compose sets the same per service).
cat >/etc/docker/daemon.json <<'EOF'
{
  "log-driver": "local",
  "log-opts": { "max-size": "10m", "max-file": "5" },
  "live-restore": true
}
EOF
systemctl enable docker
systemctl restart docker
usermod -aG docker "${DEPLOY_USER}"

echo "==> app directory ${APP_DIR}"
install -d -m 750 -o "${DEPLOY_USER}" -g "${DEPLOY_USER}" "${APP_DIR}" "${APP_DIR}/backups"

echo "==> backup timer (daily 02:00 IST = 20:30 UTC)"
cat >/etc/systemd/system/gurukulam-backup.service <<EOF
[Unit]
Description=Gurukulam Store database backup
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
User=${DEPLOY_USER}
WorkingDirectory=${APP_DIR}
ExecStart=/usr/bin/env bash ${APP_DIR}/backup.sh
EOF
cat >/etc/systemd/system/gurukulam-backup.timer <<'EOF'
[Unit]
Description=Daily Gurukulam Store database backup

[Timer]
OnCalendar=*-*-* 20:30:00 UTC
Persistent=true
RandomizedDelaySec=5m

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable gurukulam-backup.timer

cat <<EOF

Done. Next, as ${DEPLOY_USER}:
  1. Put deploy/vps/{docker-compose.yml,Caddyfile,deploy.sh,backup.sh,restore.sh} in ${APP_DIR}
     (the deploy workflow copies them on every release).
  2. cp env.example ${APP_DIR}/.env, fill it in, chmod 600 ${APP_DIR}/.env.
  3. Point DNS for the domain at this server, then run the "Deploy (VPS)" workflow.
  4. Start the backup timer: sudo systemctl start gurukulam-backup.timer
EOF
