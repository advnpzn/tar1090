#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../apps/backend"
uv sync --locked --python /usr/bin/python3
.venv/bin/python -m pytest -q
if ! getent passwd sky-archive >/dev/null; then
    sudo useradd --system --home-dir /var/lib/sky --shell /usr/sbin/nologin sky-archive
fi
sudo install -d -m 0750 -o sky-archive -g sky-archive /var/lib/sky
if [[ "${1:-}" == --seed ]] && ! sudo test -f /var/lib/sky/sky.db; then
    SKY_DATA=../../.sky-data .venv/bin/python -m sky.db
    seed=$(ls -t ../../.sky-data/backups/sky-*.db | head -1)
    sudo install -o sky-archive -g sky-archive -m 0640 "$seed" /var/lib/sky/sky.db
elif sudo test -f /var/lib/sky/sky.db; then
    sudo systemctl start sky-backup
fi
release=/opt/sky/backend-$(date +%s)
sudo install -d "$release"
sudo cp -r sky .venv "$release/"
sudo ln -s "$release" /opt/sky/backend.new
sudo mv -Tf /opt/sky/backend.new /opt/sky/backend
sudo install -m 0644 ../../deploy/sky-*.service ../../deploy/sky-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable sky-recorder sky-api sky-backup.timer
sudo systemctl restart sky-recorder sky-api sky-backup.timer
curl --retry 8 --retry-connrefused -fsS http://127.0.0.1:8755/api/v1/health
