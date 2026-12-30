import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-member-token', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json; charset=utf-8' };
const url = Deno.env.get('SUPABASE_URL') || '', key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const adminPassword = Deno.env.get('SUPPORT_ADMIN_PASSWORD') || '';
const db = createClient(url, key, { auth: { persistSession: false } });
const reply = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers });
const text = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);
const randomToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map((v) => v.toString(16).padStart(2, '0')).join('');
const digest = async (v: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)))].map((b) => b.toString(16).padStart(2, '0')).join('');
async function passwordHash(password: string, salt: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 210000 }, k, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function legacyPayload() {
  const { data, error } = await db.from('lottery_state').select('payload').eq('id', 'marksix_vip_split_v1').maybeSingle();
  if (error) throw error;
  return data?.payload || {};
}
async function savePayload(payload: Record<string, any>) {
  if (payload.users && typeof payload.users === 'object') for (const user of Object.values(payload.users) as any[]) if (user && typeof user === 'object') delete user.password;
  const { error } = await db.from('lottery_state').upsert({ id: 'marksix_vip_split_v1', payload, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw error;
}
async function issueSession(username: string) {
  const token = randomToken();
  const { error } = await db.from('member_sessions').insert({ token_hash: await digest(token), username, expires_at: new Date(Date.now() + 30 * 86400000).toISOString() });
  if (error) throw error;
  return token;
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  if (!url || !key) return reply(500, { error: '会员服务未配置' });
  try {
    const body = await req.json(), action = text(body.action, 40), username = text(body.username, 64), password = String(body.password || '');
    if (action === 'admin_review_transaction') {
      if (!adminPassword || String(body.adminPassword || '') !== adminPassword) return reply(401, { error: '管理员身份验证失败' });
      const { data, error } = await db.rpc('member_review_transaction', { p_id: text(body.id, 100), p_approve: body.approve === true });
      if (error) return reply(400, { error: '交易审核未完成' });
      return reply(200, { ok: true, balance: Number(data?.[0]?.balance || 0), username: data?.[0]?.username, status: data?.[0]?.status });
    }
    if (action === 'admin_adjust_balance') {
      if (!adminPassword || String(body.adminPassword || '') !== adminPassword) return reply(401, { error: '管理员身份验证失败' });
      const target = text(body.targetUsername, 64), amount = Number(body.amount), reference = text(body.reference, 120);
      if (!target || !Number.isFinite(amount) || amount === 0 || !reference) return reply(400, { error: '余额调整资料无效' });
      const { data, error } = await db.rpc('member_apply_balance', { p_username: target, p_amount: amount, p_entry_type: 'admin_adjustment', p_reference: reference, p_metadata: { note: text(body.note, 200) } });
      if (error) return reply(400, { error: error.message.includes('insufficient') ? '余额不足' : '余额调整失败' });
      return reply(200, { ok: true, balance: Number(data?.[0]?.balance || 0) });
    }
    if (action === 'auth') {
      if (!username || !password || password.length > 256) return reply(400, { error: '账号或密码无效' });
      const { data: blocked, error: blockError } = await db.from('deleted_member_accounts').select('username').eq('username', username).maybeSingle();
      if (blockError) throw blockError;
      if (blocked) return reply(403, { error: '该账号已停用' });
      const payload = await legacyPayload(), legacy = payload.users?.[username];
      if (payload.deletedUsers?.[username]) return reply(403, { error: '该账号已停用' });
      const { data: account } = await db.from('member_accounts').select('password_salt,password_hash,balance,profile').eq('username', username).maybeSingle();
      if (body.mode === 'register') {
        if (legacy || account) return reply(409, { error: '账号已存在' });
        const salt = randomToken(), inviteCode = text(body.inviteCode, 40).toUpperCase();
        const matchedAgent = inviteCode ? Object.values(payload.agents || {}).find((agent: any) => String(agent?.inviteCode || '').toUpperCase() === inviteCode) as any : null;
        const profile = { role: 'VIP1', email: text(body.email, 254), regTime: new Date().toLocaleString('sv-SE').replace('T', ' '), firstDepositBonusEligible: true, inviteCode, inviterAgentTgId: matchedAgent?.tgId || '' };
        const { error } = await db.from('member_accounts').insert({ username, password_salt: salt, password_hash: await passwordHash(password, salt), profile, balance: 0 });
        if (error) return reply(409, { error: '账号已存在或注册失败' });
        payload.users = { ...(payload.users || {}), [username]: { ...profile, balance: 0, updatedAt: Date.now() } };
        if (matchedAgent) { matchedAgent.members = Array.isArray(matchedAgent.members) ? matchedAgent.members : []; if (!matchedAgent.members.includes(username)) matchedAgent.members.push(username); }
        await savePayload(payload);
      } else {
        if (!['login', 'session'].includes(body.mode)) return reply(400, { error: '登录方式无效' });
        if (account) {
          if (await passwordHash(password, account.password_salt) !== account.password_hash) return reply(401, { error: '账号或密码错误' });
        } else {
          if (!legacy || String(legacy.password || '') !== password) return reply(401, { error: '账号或密码错误' });
          const salt = randomToken(), profile = Object.fromEntries(Object.entries(legacy).filter(([k]) => !['password', 'balance'].includes(k)));
          const { error } = await db.from('member_accounts').insert({ username, password_salt: salt, password_hash: await passwordHash(password, salt), profile, balance: Number(legacy.balance || 0) });
          if (error) throw error;
          delete legacy.password;
          await savePayload(payload);
        }
      }
      const { data: confirmed, error } = await db.from('member_accounts').select('balance,profile').eq('username', username).single();
      if (error) throw error;
      return reply(200, { ok: true, token: await issueSession(username), username, balance: Number(confirmed.balance), profile: confirmed.profile || {} });
    }

    const token = text(req.headers.get('x-member-token'), 256);
    const { data: session } = await db.from('member_sessions').select('username').eq('token_hash', await digest(token)).gt('expires_at', new Date().toISOString()).maybeSingle();
    if (!token || !session || (username && username !== session.username)) return reply(401, { error: '会员会话已失效，请重新登录' });
    const member = session.username;
    if (action === 'balance') {
      const { data, error } = await db.from('member_accounts').select('balance,profile').eq('username', member).single();
      if (error) throw error;
      return reply(200, { ok: true, balance: Number(data.balance), profile: data.profile || {} });
    }
    if (action === 'wallet_bind') {
      const network = text(body.network, 40), address = text(body.address, 128);
      if (!network || !address) return reply(400, { error: '钱包资料无效' });
      const payload = await legacyPayload(), user = payload.users?.[member];
      if (!user) return reply(404, { error: '会员不存在' });
      user.walletPending = { network, address, status: 'PENDING', submitTime: new Date().toLocaleString('sv-SE').replace('T', ' '), rejectReason: '' };
      user.walletLastSubmitAt = Date.now();
      await savePayload(payload);
      return reply(200, { ok: true, synced: true });
    }
    if (action === 'transaction') {
      const tx = body.transaction || {}, id = text(tx.id, 100), type = text(tx.type, 16).toUpperCase(), amount = Number(tx.amount);
      if (!id || !['DEPOSIT', 'WITHDRAW'].includes(type) || !Number.isFinite(amount) || amount < 0.01) return reply(400, { error: '交易资料无效' });
      const { data: committed, error: commitError } = await db.rpc('member_submit_transaction', {
        p_username: member, p_id: id, p_type: type, p_amount: amount,
        p_details: { channel: text(tx.channel, 80), address: text(tx.address, 160), screenshot: text(tx.screenshot, 200000), time: text(tx.time, 40) },
      });
      if (commitError) return reply(400, { error: commitError.message.includes('insufficient') ? '余额不足' : '交易提交失败' });
      const balance = Number(committed?.[0]?.balance || 0);
      const payload = await legacyPayload(), transactions = Array.isArray(payload.transactions) ? [...payload.transactions] : [];
      if (transactions.some((entry: any) => String(entry.id) === id)) return reply(200, { ok: true, balance, transaction: { id, user: member, type, amount } });
      transactions.unshift({ ...tx, id, user: member, type, amount, status: 'PENDING' });
      payload.transactions = transactions;
      await savePayload(payload);
      return reply(200, { ok: true, balance, transaction: { id, user: member, type, amount } });
    }
    return reply(400, { error: '未知会员操作' });
  } catch (error) {
    console.error('member-api:', error);
    return reply(500, { error: '会员服务暂不可用' });
  }
});
