# 客服聊天部署

前台聊天入口和独立客服工作台已准备好。私信数据不写入 `lottery_state`，而是通过 Edge Function 读写单独的 `support_threads`、`support_messages` 表。

## 1. 创建数据库表

在 Supabase SQL Editor 执行 `supabase/migrations/202612240001_support_chat.sql`。表启用 RLS，并且不给 `anon`、`authenticated` 直接访问权限；只允许 Edge Function 的服务端密钥访问。

## 2. 部署 Edge Function

在项目根目录用 Supabase CLI 登录并链接现有项目，然后执行：

```powershell
supabase functions deploy support-chat --no-verify-jwt

## 代理收益 Telegram 机器人

项目已加入 `supabase/functions/agent-bot`。请在 Supabase 项目中配置新机器人 Token（不要写入网页代码）：

```bash
supabase secrets set AGENT_BOT_TOKEN="你的新机器人Token" AGENT_BOT_CHAT_ID="-1005754397560"
supabase functions deploy agent-bot --no-verify-jwt
```

然后把 Telegram webhook 指向：

`https://frbylgagcsefnvuiaecu.supabase.co/functions/v1/agent-bot`

机器人支持 `代理 代理名字`、`/agent 邀请码` 或直接输入完整代理名字。后台批准充值后会自动播报代理名、充值会员、充值金额、35%佣金、交易 ID、时间和收益地址。
supabase secrets set SUPPORT_ADMIN_PASSWORD="888888"
```

Edge Function 使用 Supabase 自动注入的 `SUPABASE_URL` 和 `SUPABASE_SERVICE_ROLE_KEY`。服务端密钥不得放进 HTML 文件。

## 3. 使用

- 会员在前台导航点击“客服消息”，登录状态下进入自己的私人会话。
- 管理员打开 `support/admin.html`，输入部署时设置的客服后台密码。
- 会话列表每 5 秒刷新一次，支持文字消息，单条消息最多 2000 字。

会员身份由客服接口重新向 Supabase 的 `lottery_state` 校验用户名和现有登录密码；接口不会接受前端传来的用户名作为唯一身份依据。当前会员系统把账号资料保存在共享 `lottery_state` 中，因此这套客服权限沿用现有登录体系。后续若要强化账号安全，建议迁移到 Supabase Auth。

## 4. 会员永久删除

执行新增迁移 `supabase/migrations/202612240002_deleted_member_accounts.sql`，然后重新部署 `support-chat` Edge Function。后台管理员密码使用 Supabase secret `SUPPORT_ADMIN_PASSWORD`；管理后台登录密码必须与该 secret 相同。删除会将账号写入 `deleted_member_accounts` 永久黑名单、从云端会员资料移除，并删除该会员的客服会话。前台登录和注册都会向 Edge Function 检查黑名单。

部署命令：

```powershell
supabase db push
supabase functions deploy support-chat --no-verify-jwt
```
