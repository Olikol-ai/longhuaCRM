#!/usr/bin/env bash
# Set LONGHUA_RECEPTION_ADMIN_TELEGRAM_IDS (numeric Telegram user IDs).
# Modes: interactive TTY | --from-file PATH | --from-incoming
set -euo pipefail

CRM_DIR="${CRM_DIR:-/opt/longhuaCRM}"
ENV_FILE="${ENV_FILE:-${CRM_DIR}/.env}"
INCOMING_DEFAULT="${CRM_DIR}/.secrets/reception-admin-ids.incoming"
MODE="tty"
FROM_FILE=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --from-file)
      MODE="file"
      FROM_FILE="${2:-}"
      shift 2
      ;;
    --from-incoming)
      MODE="file"
      FROM_FILE="$INCOMING_DEFAULT"
      shift
      ;;
    -h|--help)
      echo "Usage: $0 [--from-file PATH | --from-incoming]"
      exit 0
      ;;
    *)
      echo "ERROR: unknown arg $1" >&2
      exit 1
      ;;
  esac
done

if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: env file not found: $ENV_FILE" >&2
  exit 1
fi

umask 077
IDS_FILE="$(mktemp)"
cleanup() { rm -f "$IDS_FILE" 2>/dev/null || true; }
trap cleanup EXIT

if [[ "$MODE" == "file" ]]; then
  if [[ -z "$FROM_FILE" || ! -f "$FROM_FILE" ]]; then
    echo "ERROR: ids file not found: ${FROM_FILE:-"(empty)"}" >&2
    exit 1
  fi
  tr -d '[:space:]' < "$FROM_FILE" > "$IDS_FILE"
  rm -f "$FROM_FILE"
else
  if [[ ! -r /dev/tty ]]; then
    echo "ERROR: no interactive TTY." >&2
    echo "Write numeric ids to: $INCOMING_DEFAULT" >&2
    echo "Then run: $0 --from-incoming" >&2
    exit 1
  fi
  echo "Enter admin Telegram numeric user ID(s), comma-separated (no @username):" > /dev/tty
  printf 'IDs: ' > /dev/tty
  IFS= read -r IDS < /dev/tty
  printf '%s' "$IDS" | tr -d '[:space:]' > "$IDS_FILE"
  unset IDS
fi

cd "$CRM_DIR/apps/api" && node <<NODE
const fs = require('fs');
const envPath = ${JSON.stringify('$ENV_FILE')};
const idsPath = ${JSON.stringify('$IDS_FILE')};
const ids = fs.readFileSync(idsPath, 'utf8').trim();
if (!/^[0-9]+(,[0-9]+)*$/.test(ids)) {
  console.error('ERROR: expected digits like 123456789 or 111,222');
  process.exit(1);
}
let text = fs.readFileSync(envPath, 'utf8');
const line = 'LONGHUA_RECEPTION_ADMIN_TELEGRAM_IDS=' + ids;
if (/^LONGHUA_RECEPTION_ADMIN_TELEGRAM_IDS=/m.test(text)) {
  text = text.replace(/^LONGHUA_RECEPTION_ADMIN_TELEGRAM_IDS=.*$/m, line);
} else {
  if (text.length && !text.endsWith('\n')) text += '\n';
  text += line + '\n';
}
fs.writeFileSync(envPath, text, { mode: 0o600 });
fs.chmodSync(envPath, 0o600);
console.log('Admin Telegram IDs saved (' + ids.split(',').length + ' id(s)). Token unchanged.');
NODE
