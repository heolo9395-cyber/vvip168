# Agent Telegram bot

Configure these Supabase secrets before deploying:

- `AGENT_BOT_TOKEN`: the token of the new Telegram bot
- `AGENT_BOT_CHAT_ID`: optional, defaults to `-1005754397560`
- `SUPPORT_ADMIN_PASSWORD`: the same admin secret used by `support-chat`

Deploy with `supabase functions deploy agent-bot --no-verify-jwt`, then set the Telegram webhook to:

`https://frbylgagcsefnvuiaecu.supabase.co/functions/v1/agent-bot`

The bot accepts `代理 <代理名字或邀请码>`, `/agent <代理名字或邀请码>`, or a plain exact agent name/code. Approved deposits are sent to the configured chat by the admin page.
