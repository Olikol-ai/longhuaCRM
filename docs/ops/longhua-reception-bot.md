# Longhua Reception Telegram bot

Separate public bot for new-client inquiries. **Not** a replacement for the CRM Telegram bot.

## Environment

| Variable | Purpose |
|---|---|
| `LONGHUA_RECEPTION_BOT_TOKEN` | BotFather token (secret; only in `.env`) |
| `LONGHUA_RECEPTION_ENABLED` | `true`/`false` (default true; idle if token missing) |
| `LONGHUA_RECEPTION_MODE` | `webhook` (production) or `polling` |
| `LONGHUA_RECEPTION_WEBHOOK_URL` | `https://lk.longhuachinese.online/api/reception-telegram/webhook` |
| `LONGHUA_RECEPTION_WEBHOOK_SECRET` | Optional `secret_token` for Telegram header |
| `LONGHUA_RECEPTION_BOT_USERNAME` | Public `@username` without `@` |
| `LONGHUA_RECEPTION_ADMIN_TELEGRAM_IDS` | Comma-separated **numeric** Telegram user IDs |

CRM bot variables (`TELEGRAM_*`) must stay unchanged.

## Secure token setup

```bash
chmod +x scripts/set-reception-bot-token.sh scripts/set-reception-admin-ids.sh
./scripts/set-reception-bot-token.sh
./scripts/set-reception-admin-ids.sh
```

Never put the token in Git, docs, frontend, or shell history via argv.

## BotFather profile (manual)

1. `/newbot` or open the Reception bot in BotFather.
2. `/setname` → `Longhua Reception`.
3. `/setdescription` / `/setabouttext` — short Russian welcome matching CRM tone.
4. `/setuserpic` — upload `public/icons/icon-512.png` (Longhua logo).
5. Do **not** change the CRM bot profile.

## Deep link attribution

- Default source: `Telegram Reception`
- Yandex Maps: `https://t.me/<ReceptionUsername>?start=yandex_maps` (or `ym_<campaign>`)
- `/start` payload is attribution only — never authorization.

## Independence

- Own webhook path or own polling loop.
- Missing Reception token only logs a warning; CRM Telegram keeps running.
- Admin inbox state is stored in `reception_admin_sessions` keyed by admin Telegram ID (no global `currentConversationId`).
