#!/usr/bin/env bash
# =============================================================================
# Securely set LONGHUA_RECEPTION_BOT_TOKEN in /opt/longhuaCRM/.env
#
# Modes:
#   1) Interactive TTY (default): hidden paste, no argv
#   2) --from-file PATH: read token from a 0600 file, then delete that file
#   3) --from-incoming: read CRM_DIR/.secrets/reception-bot-token.incoming
#
# Never prints the token. Does not change TELEGRAM_BOT_TOKEN.
# =============================================================================
set -euo pipefail

CRM_DIR="${CRM_DIR:-/opt/longhuaCRM}"
ENV_FILE="${ENV_FILE:-${CRM_DIR}/.env}"
INCOMING_DEFAULT="${CRM_DIR}/.secrets/reception-bot-token.incoming"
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
TOKEN_FILE="$(mktemp)"
cleanup() { rm -f "$TOKEN_FILE" 2>/dev/null || true; }
trap cleanup EXIT

if [[ "$MODE" == "file" ]]; then
  if [[ -z "$FROM_FILE" || ! -f "$FROM_FILE" ]]; then
    echo "ERROR: token file not found: ${FROM_FILE:-"(empty)"}" >&2
    exit 1
  fi
  # Copy then shred source so the secret does not linger in the drop path.
  tr -d '\r\n' < "$FROM_FILE" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' > "$TOKEN_FILE"
  rm -f "$FROM_FILE"
else
  if [[ ! -r /dev/tty ]]; then
    echo "ERROR: no interactive TTY." >&2
    echo "Write the token (single line) to: $INCOMING_DEFAULT" >&2
    echo "Then run: $0 --from-incoming" >&2
    exit 1
  fi
  echo "Longhua Reception — set bot token" > /dev/tty
  echo "Paste the BotFather token (input hidden). CRM TELEGRAM_BOT_TOKEN is not changed." > /dev/tty
  printf 'Token: ' > /dev/tty
  IFS= read -r -s TOKEN < /dev/tty
  printf '\n' > /dev/tty
  printf '%s' "$TOKEN" | tr -d '\r\n' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' > "$TOKEN_FILE"
  unset TOKEN
fi

TOKEN_LEN="$(wc -c < "$TOKEN_FILE" | tr -d ' ')"
if [[ "$TOKEN_LEN" -lt 20 ]]; then
  echo "ERROR: empty/short token" >&2
  exit 1
fi

cd "$CRM_DIR/apps/api" && node <<NODE
const fs = require('fs');
const envPath = ${JSON.stringify('$ENV_FILE')};
const tokenPath = ${JSON.stringify('$TOKEN_FILE')};
const token = fs.readFileSync(tokenPath, 'utf8').trim();

if (!/^[0-9]+:[A-Za-z0-9_-]+$/.test(token)) {
  console.error('ERROR: token format invalid');
  process.exit(1);
}

let text = fs.readFileSync(envPath, 'utf8');
const line = 'LONGHUA_RECEPTION_BOT_TOKEN=' + token;
if (/^LONGHUA_RECEPTION_BOT_TOKEN=/m.test(text)) {
  text = text.replace(/^LONGHUA_RECEPTION_BOT_TOKEN=.*$/m, line);
} else {
  if (text.length && !text.endsWith('\n')) text += '\n';
  text += line + '\n';
}

const ensure = {
  LONGHUA_RECEPTION_ENABLED: 'true',
  LONGHUA_RECEPTION_MODE: 'webhook',
  LONGHUA_RECEPTION_WEBHOOK_URL:
    'https://lk.longhuachinese.online/api/reception-telegram/webhook',
  LONGHUA_RECEPTION_WEBHOOK_SECRET: '',
  LONGHUA_RECEPTION_BOT_USERNAME: '',
  LONGHUA_RECEPTION_ADMIN_TELEGRAM_IDS: '',
};
for (const [key, value] of Object.entries(ensure)) {
  const re = new RegExp('^' + key + '=.*$', 'm');
  if (!re.test(text)) {
    if (!text.endsWith('\n')) text += '\n';
    text += key + '=' + value + '\n';
  }
}

fs.writeFileSync(envPath, text, { mode: 0o600 });
fs.chmodSync(envPath, 0o600);

fetch('https://api.telegram.org/bot' + token + '/getMe')
  .then(async (res) => {
    const body = await res.json();
    if (!body.ok || !body.result) {
      console.error('VERIFY_FAIL', body.description || 'unknown');
      process.exit(3);
    }
    const r = body.result;
    // Persist username hint without secrets
    let envText = fs.readFileSync(envPath, 'utf8');
    if (r.username) {
      const uLine = 'LONGHUA_RECEPTION_BOT_USERNAME=' + String(r.username).replace(/^@+/, '');
      if (/^LONGHUA_RECEPTION_BOT_USERNAME=/m.test(envText)) {
        envText = envText.replace(/^LONGHUA_RECEPTION_BOT_USERNAME=.*$/m, uLine);
      } else {
        envText += uLine + '\n';
      }
      fs.writeFileSync(envPath, envText, { mode: 0o600 });
      fs.chmodSync(envPath, 0o600);
    }
    console.log('Token saved to .env (permissions 600).');
    console.log(
      'Telegram getMe:',
      JSON.stringify({
        ok: true,
        id: r.id,
        username: r.username || null,
        first_name: r.first_name || null,
      }),
    );
    console.log('');
    console.log(
      'Next: set LONGHUA_RECEPTION_ADMIN_TELEGRAM_IDS (numeric Telegram user ids).',
    );
  })
  .catch((err) => {
    console.error('VERIFY_FAIL network', err.message);
    process.exit(4);
  });
NODE
