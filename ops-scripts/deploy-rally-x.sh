#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP="$ROOT/rally-x"
BACKUP="/etc/caddy/Caddyfile.backup-rally-x-$(date +%Y%m%d-%H%M%S)"
TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

echo "═══════════════════════════════════════════════════"
echo "  Deploy — Neon Run (Rally-X-inspired game)"
echo "═══════════════════════════════════════════════════"
echo ""
echo "This will:"
echo "  1. Build and start the static Docker container on 127.0.0.1:9130"
echo "  2. Back up /etc/caddy/Caddyfile"
echo "  3. Add /rally-x routing to Caddy and validate it"
echo "  4. Reload Caddy and check https://hermes.ashtech.dev/rally-x/"
echo ""
read -rp "Proceed? (y/N): " confirm
if [[ "$confirm" != "y" && "$confirm" != "Y" ]]; then
  echo "Aborted."
  exit 0
fi

cd "$APP"
sudo docker compose build
sudo docker compose up -d
sudo cp /etc/caddy/Caddyfile "$BACKUP"
sudo cp /etc/caddy/Caddyfile "$TMP"
python3 - "$TMP" <<'PY'
from pathlib import Path
import sys
path = Path(sys.argv[1])
text = path.read_text()
marker = "\t# Rally-X game (strips /rally-x prefix)"
if marker not in text:
    anchor = "\t# Hermes dashboard"
    if anchor not in text:
        raise SystemExit("Could not find Caddy insertion point; Caddyfile was not changed.")
    route = (
        "\t# Rally-X game (strips /rally-x prefix)\n"
        "\tredir /rally-x /rally-x/\n"
        "\thandle_path /rally-x* {\n"
        "\t\treverse_proxy 127.0.0.1:9130\n"
        "\t}\n\n"
    )
    text = text.replace(anchor, route + anchor, 1)
    path.write_text(text)
PY
sudo install -m 0644 "$TMP" /etc/caddy/Caddyfile
if ! sudo caddy validate --config /etc/caddy/Caddyfile; then
  echo "Caddy validation failed; restoring the backup."
  sudo cp "$BACKUP" /etc/caddy/Caddyfile
  exit 1
fi
sudo systemctl reload caddy
for attempt in 1 2 3 4 5; do
  if curl -fsS --max-time 10 https://hermes.ashtech.dev/rally-x/ >/dev/null; then
    echo "✅ Live at https://hermes.ashtech.dev/rally-x/"
    echo "   Container: sudo docker compose -f '$APP/docker-compose.yml' ps"
    exit 0
  fi
  sleep 2
done
echo "Caddy reloaded, but the public URL did not pass the smoke test. Check container/Caddy logs."
exit 1
