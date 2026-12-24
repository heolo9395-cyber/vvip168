# 客服聊天部署

前台聊天入口和独立客服工作台已准备好。私信数据不写入 `lottery_state`，而是通过 Edge Function 读写单独的 `support_threads`、`support_messages` 表。

## 1. 创建数据库表

在 Supabase SQL Editor 执行 `supabase/migrations/202612240001_support_chat.sql`。表启用 RLS，并且不给 `anon`、`authenticated` 直接访问权限；只允许 Edge Function 的服务端密钥访问。

## 2. 部署 Edge Function

在项目根目录用 Supabase CLI 登录并链接现有项目，然后执行：

```powershell
supabase functions deploy support-chat --no-verify-jwt
supabase secrets set SUPPORT_ADMIN_PASSWORD="请替换为一条新的长密码"
```

Edge Function 使用 Supabase 自动注入的 `SUPABASE_URL` 和 `SUPABASE_SERVICE_ROLE_KEY`。服务端密钥不得放进 HTML 文件。

## 3. 使用

- 会员在前台导航点击“客服消息”，登录状态下进入自己的私人会话。
- 管理员打开 `support/admin.html`，输入部署时设置的客服后台密码。
- 会话列表每 5 秒刷新一次，支持文字消息，单条消息最多 2000 字。

会员身份由客服接口重新向 Supabase 的 `lottery_state` 校验用户名和现有登录密码；接口不会接受前端传来的用户名作为唯一身份依据。当前会员系统把账号资料保存在共享 `lottery_state` 中，因此这套客服权限沿用现有登录体系。后续若要强化账号安全，建议迁移到 Supabase Auth。
