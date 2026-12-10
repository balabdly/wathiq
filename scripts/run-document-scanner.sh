#!/bin/sh
# Private background worker. No inbound port and no customer-file logging.
set -eu
: "${WATHIQ_SCANNER_PROJECT_REF:?Set the intended project ref}"
: "${WATHIQ_SCANNER_SUPABASE_URL:?Set the intended project URL}"
: "${WATHIQ_SCANNER_SERVICE_ROLE_KEY:?Set a protected server credential}"
umask 077
cfg="$(mktemp)"
trap 'rm -f "$cfg"; exit 0' INT TERM
trap 'rm -f "$cfg"' EXIT
cat > "$cfg" <<'CONFIG'
DatabaseDirectory /var/lib/clamav
DatabaseMirror database.clamav.net
ConnectTimeout 30
ReceiveTimeout 120
Checks 4
CONFIG
next_refresh=0
while true; do
  now="$(date +%s)"
  if [ "$now" -ge "$next_refresh" ]; then
    if freshclam --config-file="$cfg"; then
      next_refresh=$((now + 21600))
    else
      echo "Signature refresh failed; retrying in five minutes. Scanner still rejects stale signatures." >&2
      next_refresh=$((now + 300))
    fi
  fi
  if ! node scripts/scan-document-originals.mjs --run-once; then
    echo "Scanner batch failed; attachments remain quarantined." >&2
  fi
  sleep 60
done
