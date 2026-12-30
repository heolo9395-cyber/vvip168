import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version, x-member-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};

const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const adminPassword = Deno.env.get('SUPPORT_ADMIN_PASSWORD') || '';
const adminUsername = Deno.env.get('SUPPORT_ADMIN_USERNAME') || '';
const telegramBotToken = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

function respond(status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), { status, headers: corsHeaders });
}

function cleanText(value: unknown, max = 2000) {
  return String(value ?? '').trim().slice(0, max);
}

async function passwordDigest(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 210000 }, key, 256);
  return [...new Uint8Array(bits)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
function randomToken() { return [...crypto.getRandomValues(new Uint8Array(32))].map((v) => v.toString(16).padStart(2, '0')).join(''); }
async function sha256(value: string) { const bits = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)); return [...new Uint8Array(bits)].map((v) => v.toString(16).padStart(2, '0')).join(''); }
async function memberForToken(token: string) {
  if (!token) return null;
  const { data } = await supabase.from('member_sessions').select('username').eq('token_hash', await sha256(token)).gt('expires_at', new Date().toISOString()).maybeSingle();
  return data?.username || null;
}

async function sameSecret(a: string, b: string) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const aa = new Uint8Array(ha), bb = new Uint8Array(hb);
  let diff = aa.length ^ bb.length;
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) diff |= (aa[i] || 0) ^ (bb[i] || 0);
  return diff === 0;
}

async function verifyMember(username: string, password: string) {
  if (!username || !password) return false;
  const { data: blocked } = await supabase.from('deleted_member_accounts').select('username').eq('username', username).maybeSingle();
  if (blocked) return false;
  const { data, error } = await supabase.from('lottery_state').select('payload').eq('id', 'marksix_vip_split_v1').maybeSingle();
  if (error || !data?.payload) return false;
  const user = data.payload.users?.[username];
  if (!user || data.payload.deletedUsers?.[username]) return false;
  return String(user.password ?? '') === password;
}

async function getLotteryPayload() {
  const { data, error } = await supabase.from('lottery_state').select('payload').eq('id', 'marksix_vip_split_v1').maybeSingle();
  if (error) throw error;
  return data?.payload || {};
}

async function saveLotteryPayload(payload: Record<string, unknown>) {
  const users = (payload as any).users;
  if (users && typeof users === 'object') for (const user of Object.values(users) as any[]) if (user && typeof user === 'object') delete user.password;
  const { error } = await supabase.from('lottery_state').upsert({ id: 'marksix_vip_split_v1', payload, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw error;
}

async function getOrCreateThread(username: string) {
  const { data, error } = await supabase.from('support_threads')
    .upsert({ member_username: username }, { onConflict: 'member_username', ignoreDuplicates: true })
    .select('*').maybeSingle();
  if (data) return data;
  if (error) throw error;
  const result = await supabase.from('support_threads').select('*').eq('member_username', username).single();
  if (result.error) throw result.error;
  return result.data;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return respond(405, { error: 'Method not allowed' });
  if (!supabaseUrl || !serviceKey) return respond(500, { error: 'Support backend is not configured' });

  try {
    const body = await req.json();
    const action = cleanText(body.action, 32);
    if (action === 'member_auth' || action === 'member_submit_transaction') return respond(410, { error: '会员认证与账务请使用 member-api' });
    const isAdminAction = action.startsWith('admin_');
    if (isAdminAction) {
      if (!adminPassword || !(await sameSecret(String(body.adminPassword || ''), adminPassword))) return respond(401, { error: '客服后台密码错误' });
    } else if (action !== 'member_auth') {
      const member = await memberForToken(cleanText(req.headers.get('x-member-token'), 256));
      if (!member || (body.username && cleanText(body.username, 64) !== member)) return respond(401, { error: '会员身份验证失败，请重新登录' });
      body.username = member;
    }

    if (action === 'member_auth') {
      const username = cleanText(body.username, 64), password = String(body.password || ''), mode = cleanText(body.mode, 16);
      if (!username) return respond(400, { error: '会员账号不能为空' });
      const { data: blocked, error: blockError } = await supabase.from('deleted_member_accounts').select('username').eq('username', username).maybeSingle();
      if (blockError) throw blockError;
      if (blocked) return respond(403, { error: '该账号已永久停用' });
      const payload = await getLotteryPayload(), user = payload.users?.[username];
      if (payload.deletedUsers?.[username]) return respond(403, { error: '该账号已永久停用' });
      if (mode === 'register') {
        if (user) return respond(409, { error: '账号已存在' });
        if (!password || password.length > 256) return respond(400, { error: '密码无效' });
        const users = { ...(payload.users || {}), [username]: { password, role: 'VIP1', balance: 0, updatedAt: Date.now(), regTime: new Date().toLocaleString('sv-SE').replace('T', ' ') } };
        await saveLotteryPayload({ ...payload, users });
        return respond(200, { ok: true });
      }
      if (!['login', 'session'].includes(mode) || !user || String(user.password ?? '') !== password) return respond(401, { error: '账号或密码错误' });
      return respond(200, { ok: true });
    }

    if (action === 'member_submit_transaction') {
      const username = cleanText(body.username, 64);
      const incoming = body.transaction || {};
      const txId = cleanText(incoming.id, 100);
      const type = cleanText(incoming.type, 16).toUpperCase();
      const amount = Number(incoming.amount);
      if (!txId || !['DEPOSIT', 'WITHDRAW'].includes(type) || !Number.isFinite(amount) || amount < 0.01) {
        return respond(400, { error: '充值/提币订单资料无效' });
      }
      const payload = await getLotteryPayload();
      const user = payload.users?.[username];
      if (!user || payload.deletedUsers?.[username]) return respond(401, { error: '会员账号已失效，请重新登录' });
      const transactions = Array.isArray(payload.transactions) ? [...payload.transactions] : [];
      if (transactions.some((tx: any) => String(tx.id) === txId)) return respond(409, { error: '订单已提交，请勿重复提交' });
      if (type === 'WITHDRAW' && Number(user.balance || 0) < amount) return respond(400, { error: '余额不足' });
      if (type === 'WITHDRAW') {
        payload.users = { ...(payload.users || {}), [username]: { ...user, balance: Number((Number(user.balance || 0) - amount).toFixed(2)), updatedAt: Date.now() } };
      }
      transactions.unshift({ ...incoming, id: txId, user: username, type, amount, status: 'PENDING' });
      payload.transactions = transactions;
      await saveLotteryPayload(payload);
      return respond(200, { ok: true, transaction: { id: txId, user: username, type, amount } });
    }

    if (action === 'admin_auth') {
      const username = cleanText(body.username, 64);
      if (!adminUsername || username !== adminUsername) return respond(401, { error: '管理员账号或密码错误' });
      return respond(200, { ok: true });
    }

    if (action === 'admin_tg_send') {
      if (!telegramBotToken) return respond(503, { error: 'Telegram 服务端未配置' });
      const chatId = cleanText(body.chatId, 80), message = cleanText(body.text, 4000);
      if (!chatId || !message) return respond(400, { error: 'Telegram 消息内容无效' });
      const parseMode = body.parseMode === 'HTML' ? 'HTML' : undefined;
      const upstream = await fetch(`https://api.telegram.org/bot${telegramBotToken}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: message, ...(parseMode ? { parse_mode: parseMode } : {}), disable_web_page_preview: true }),
      });
      const result = await upstream.json().catch(() => ({}));
      return upstream.ok ? respond(200, { ok: true }) : respond(upstream.status, { error: cleanText(result?.description, 300) || 'Telegram 发送失败' });
    }

    if (action === 'admin_delete_member') {
      const username = cleanText(body.username, 64);
      if (!username) return respond(400, { error: '会员账号不能为空' });
      const { error: blockError } = await supabase.from('deleted_member_accounts').upsert({ username }, { onConflict: 'username' });
      if (blockError) throw blockError;
      const payload = await getLotteryPayload();
      const users = { ...(payload.users || {}) };
      delete users[username];
      const oldBets = Array.isArray(payload.bets) ? payload.bets : [];
      const bets = oldBets.filter((bet: any) => String(bet?.user || '') !== username);
      const deletedUsers = { ...(payload.deletedUsers || {}), [username]: Date.now() };
      await saveLotteryPayload({ ...payload, users, bets, deletedUsers, currentUser: payload.currentUser === username ? null : payload.currentUser });
      await supabase.from('support_threads').delete().eq('member_username', username);
      return respond(200, { ok: true });
    }

    if (action === 'admin_delete_members_with_bets') {
      const rawUsernames = Array.isArray(body.usernames) ? body.usernames : [];
      const usernames = [...new Set(rawUsernames.map((value: unknown) => cleanText(value, 64)).filter(Boolean))].slice(0, 200);
      if (!usernames.length) return respond(400, { error: '请选择要删除的会员' });

      const payload = await getLotteryPayload();
      const users = { ...(payload.users || {}) } as Record<string, unknown>;
      const existing = usernames.filter((username) => Object.prototype.hasOwnProperty.call(users, username));
      const existingSet = new Set(existing);

      for (const username of existing) delete users[username];

      const oldBets = Array.isArray(payload.bets) ? payload.bets : [];
      const bets = oldBets.filter((bet: any) => !existingSet.has(String(bet?.user || '')));
      const deletedUsers = { ...(payload.deletedUsers || {}) } as Record<string, number>;
      const deletedAt = Date.now();
      for (const username of existing) deletedUsers[username] = deletedAt;

      if (existing.length) {
        const { error: blockError } = await supabase.from('deleted_member_accounts').upsert(
          existing.map((username) => ({ username })),
          { onConflict: 'username' },
        );
        if (blockError) throw blockError;
      }

      await saveLotteryPayload({
        ...payload,
        users,
        bets,
        deletedUsers,
        currentUser: existingSet.has(String(payload.currentUser || '')) ? null : payload.currentUser,
      });

      if (existing.length) {
        await supabase.from('support_threads').delete().in('member_username', existing);
      }

      return respond(200, {
        ok: true,
        deletedMembers: existing.length,
        deletedBets: oldBets.length - bets.length,
        skippedMembers: usernames.length - existing.length,
      });
    }

    if (action === 'member_get' || action === 'member_send') {
      const username = cleanText(body.username, 64);
      const thread = await getOrCreateThread(username);
      if (action === 'member_send') {
        const message = cleanText(body.message);
        if (!message) return respond(400, { error: '请输入消息内容' });
        const { error: insertError } = await supabase.from('support_messages').insert({ thread_id: thread.id, sender: 'member', body: message });
        if (insertError) throw insertError;
        await supabase.from('support_threads').update({ last_message: message, last_sender: 'member', admin_unread_count: Number(thread.admin_unread_count || 0) + 1, updated_at: new Date().toISOString() }).eq('id', thread.id);
      } else {
        await supabase.from('support_threads').update({ member_unread_count: 0 }).eq('id', thread.id);
      }
      const { data: messages, error } = await supabase.from('support_messages').select('id,sender,body,created_at').eq('thread_id', thread.id).order('created_at', { ascending: true }).limit(300);
      if (error) throw error;
      return respond(200, { threadId: thread.id, messages: messages || [] });
    }

    if (action === 'admin_list') {
      const { data: threads, error } = await supabase.from('support_threads').select('*').order('updated_at', { ascending: false }).limit(200);
      if (error) throw error;
      return respond(200, { threads: threads || [] });
    }

    if (action === 'admin_get') {
      const threadId = cleanText(body.threadId, 64);

      const { data: thread, error: threadError } = await supabase.from('support_threads').select('*').eq('id', threadId).single();
      if (threadError) throw threadError;
      await supabase.from('support_threads').update({ admin_unread_count: 0 }).eq('id', threadId);
      const { data: messages, error } = await supabase.from('support_messages').select('id,sender,body,created_at').eq('thread_id', threadId).order('created_at', { ascending: true }).limit(300);
      if (error) throw error;
      return respond(200, { thread, messages: messages || [] });
    }

    if (action === 'admin_reply') {
      const threadId = cleanText(body.threadId, 64), message = cleanText(body.message);
      if (!threadId || !message) return respond(400, { error: '回复内容不能为空' });
      const { error: insertError } = await supabase.from('support_messages').insert({ thread_id: threadId, sender: 'admin', body: message });
      if (insertError) throw insertError;
      const { data: thread } = await supabase.from('support_threads').select('member_unread_count').eq('id', threadId).single();
      await supabase.from('support_threads').update({ last_message: message, last_sender: 'admin', member_unread_count: Number(thread?.member_unread_count || 0) + 1, updated_at: new Date().toISOString() }).eq('id', threadId);
      return respond(200, { ok: true });
    }

    return respond(400, { error: 'Unknown action' });
  } catch (error) {
    console.error('support-chat error', error);
    return respond(500, { error: '客服系统暂时无法连接，请稍后重试' });
  }
});
