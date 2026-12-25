import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};

const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const adminPassword = Deno.env.get('SUPPORT_ADMIN_PASSWORD') || '';
const botToken = Deno.env.get('AGENT_BOT_TOKEN') || '';
const defaultChatId = Deno.env.get('AGENT_BOT_CHAT_ID') || '-1005754397560';
const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

function respond(status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), { status, headers: corsHeaders });
}
function text(value: unknown, max = 2000) { return String(value ?? '').trim().slice(0, max); }
function esc(value: unknown) { return text(value, 1000).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
async function sameSecret(a: string, b: string) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const aa = new Uint8Array(ha), bb = new Uint8Array(hb);
  let diff = aa.length ^ bb.length;
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) diff |= (aa[i] || 0) ^ (bb[i] || 0);
  return diff === 0;
}
async function telegram(method: string, payload: Record<string, unknown>) {
  if (!botToken) throw new Error('AGENT_BOT_TOKEN 未配置');
  const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) throw new Error(result.description || 'Telegram 请求失败');
  return result;
}
async function getPayload() {
  const { data, error } = await supabase.from('lottery_state').select('payload').eq('id', 'marksix_vip_split_v1').maybeSingle();
  if (error) throw error;
  return data?.payload || {};
}
async function savePayload(payload: any) {
  const { error } = await supabase.from('lottery_state').upsert({ id: 'marksix_vip_split_v1', payload, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw error;
}
function createInviteCode(payload: any) {
  const used = new Set(Object.values(payload.agents || {}).map((a: any) => String(a?.inviteCode || '').toUpperCase()));
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    const values = new Uint32Array(6);
    crypto.getRandomValues(values);
    code = 'AG' + Array.from(values, value => chars[value % chars.length]).join('');
  } while (used.has(code));
  return code;
}
function inviteLink(code: string) { return `https://heolo9395-cyber.github.io/vvip168/?ref=${encodeURIComponent(code)}`; }
function findAgent(payload: any, query: string) {
  const q = query.trim().toLowerCase();
  return Object.values(payload.agents || {}).find((a: any) => [a?.name, a?.username, a?.inviteCode, a?.tgId].some(v => String(v || '').trim().toLowerCase() === q));
}
function findAgentByTelegramId(payload: any, telegramId: unknown) {
  const id = String(telegramId || '').trim();
  if (!id) return null;
  return findAgentEntryByTelegramId(payload, id)?.[1] || null;
}
function findAgentForMember(payload: any, username: string) {
  const member = payload.users?.[username] || {};
  const tgId = String(member.inviterAgentTgId || '').trim();
  if (tgId && payload.agents?.[tgId]) return payload.agents[tgId];
  const code = String(member.inviteCode || member.inviterCode || '').trim().toUpperCase();
  if (!code) return null;
  return Object.values(payload.agents || {}).find((a: any) => String(a?.inviteCode || '').trim().toUpperCase() === code) || null;
}
function findAgentEntryByTelegramId(payload: any, telegramId: unknown) {
  const id = String(telegramId || '').trim();
  if (!id) return null;
  return Object.entries(payload.agents || {}).find(([key, a]: [string, any]) =>
    [key, a?.tgId, a?.telegramId, a?.telegram_id].some(v => String(v || '').trim() === id)
  ) || null;
}
function agentReply(agent: any) {
  const code = text(agent.inviteCode || '-');
  return [
    '🤝 <b>代理资料</b>',
    `代理名字：<code>${esc(agent.name || agent.username || agent.tgId || '-')}</code>`,
    `代理飞机 ID：<code>${esc(agent.tgId || agent.telegramId || agent.telegram_id || '-')}</code>`,
    `专属邀请码：<code>${esc(code)}</code>`,
    `专属注册链接：${esc(inviteLink(code))}`,
    `收益地址：<code>${esc(agent.payoutAddress || '未绑定')}</code>`,
    `网络：<code>${esc(agent.payoutNetwork || 'USDT-TRC20')}</code>`,
  ].join('\n');
}
function depositNotice(body: any) {
  const amount = Number(body.transaction?.amount || 0);
  const commission = Number((amount * 0.35).toFixed(2));
  const agent = body.agent || {}, tx = body.transaction || {};
  return [
    '✅ <b>充值审核通过 · 代理收益播报</b>',
    '━━━━━━━━━━━━━━',
    `代理名字：<code>${esc(agent.name || '-')}</code>`,
    `代理飞机 ID：<code>${esc(agent.tgId || agent.telegramId || agent.telegram_id || '-')}</code>`,
    `充值会员：<code>${esc(tx.member || '-')}</code>`,
    `充值数目：<b>${amount.toFixed(2)} USDT</b>`,
    `代理佣金（35%）：<b>${commission.toFixed(2)} USDT</b>`,
    `交易 ID：<code>${esc(tx.id || '-')}</code>`,
    `时间：<code>${esc(tx.time || new Date().toLocaleString('zh-CN', { hour12: false }))}</code>`,
    `收益地址：<code>${esc(agent.payoutAddress || '-')}</code> (${esc(agent.payoutNetwork || 'USDT-TRC20')})`,
  ].join('\n');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return respond(405, { error: 'Method not allowed' });
  try {
    const body = await req.json();
    if (body?.action === 'broadcast_deposit') {
      if (!adminPassword || !(await sameSecret(text(body.adminPassword), adminPassword))) return respond(401, { error: '管理员密码错误' });
      const payload = await getPayload();
      const freshAgent = findAgentForMember(payload, text(body.transaction?.member));
      const agent = freshAgent || body.agent;
      if (!agent) return respond(200, { ok: true, skipped: true, reason: 'member_has_no_agent' });
      await telegram('sendMessage', { chat_id: text(body.chatId) || defaultChatId, text: depositNotice({ ...body, agent }), parse_mode: 'HTML', disable_web_page_preview: true });
      return respond(200, { ok: true });
    }
    if (body?.update_id !== undefined) {
      const chatId = body.message?.chat?.id;
      const senderTelegramId = body.message?.from?.id || chatId;
      const raw = text(body.message?.text, 200);
      if (!chatId || !raw) return respond(200, { ok: true });
      const addressMatch = raw.trim().match(/^(?:地址|\/地址)\s+(.+)$/i);
      if (addressMatch) {
        const payload = await getPayload();
        const entry = findAgentEntryByTelegramId(payload, senderTelegramId);
        if (!entry) {
          await telegram('sendMessage', { chat_id: chatId, text: '你还没有代理资料，请先输入：代理' });
          return respond(200, { ok: true });
        }
        const [agentKey, agent] = entry as [string, any];
        const payoutAddress = addressMatch[1].trim();
        if (payoutAddress.length < 20 || payoutAddress.length > 128) {
          await telegram('sendMessage', { chat_id: chatId, text: '钱包地址格式不正确，请重新输入：地址 钱包地址' });
          return respond(200, { ok: true });
        }
        const updatedAgent = { ...agent, payoutAddress, payoutNetwork: agent.payoutNetwork || 'USDT-TRC20', updatedAt: Date.now() };
        await savePayload({ ...payload, agents: { ...(payload.agents || {}), [agentKey]: updatedAgent } });
        await telegram('sendMessage', { chat_id: chatId, text: `✅ 收益地址绑定成功\n收益地址：<code>${esc(payoutAddress)}</code>\n网络：<code>${esc(updatedAgent.payoutNetwork)}</code>`, parse_mode: 'HTML', disable_web_page_preview: true });
        return respond(200, { ok: true });
      }
      const selfInfoRequest = /^(?:代理|\/代理|\/agent)$/i.test(raw.trim());
      const query = raw.replace(/^\s*(?:\/start|\/help)\s*/i, '').replace(/^\s*(?:\/agent|\/代理|代理|查询)\s*/i, '').trim();
      if (!query && !selfInfoRequest) {
        await telegram('sendMessage', { chat_id: chatId, text: '请输入代理名字或邀请码，例如：代理 张三 或 /agent AG8K3M' });
        return respond(200, { ok: true });
      }
      const payload = await getPayload();
      let agent = selfInfoRequest ? findAgentByTelegramId(payload, senderTelegramId) : findAgent(payload, query);
      let savePromise: Promise<void> | null = null;
      if (selfInfoRequest && !agent) {
        const sender = body.message?.from || {};
        const telegramId = String(senderTelegramId);
        const displayName = [sender.first_name, sender.last_name].filter(Boolean).join(' ') || sender.username || telegramId;
        agent = {
          tgId: telegramId,
          name: displayName,
          username: text(sender.username || ''),
          inviteCode: createInviteCode(payload),
          payoutAddress: '',
          payoutNetwork: 'USDT-TRC20',
          members: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
          selfRegistered: true
        };
        payload.agents = { ...(payload.agents || {}), [telegramId]: agent };
        savePromise = savePayload(payload);
      }
      const reply = agent
        ? agentReply(agent)
        : selfInfoRequest
          ? `当前 Telegram ID <code>${esc(senderTelegramId)}</code> 尚未绑定代理资料。`
          : `找不到代理：${esc(query)}\n请检查代理名字或邀请码。`;
      await Promise.all([
        savePromise || Promise.resolve(),
        telegram('sendMessage', { chat_id: chatId, text: reply, parse_mode: 'HTML', disable_web_page_preview: true })
      ]);
      return respond(200, { ok: true });
    }
    return respond(400, { error: 'Unknown action' });
  } catch (error) {
    console.error('agent-bot error', error);
    return respond(500, { error: text(error instanceof Error ? error.message : error, 300) });
  }
});
