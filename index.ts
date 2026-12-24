import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};

const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const adminPassword = Deno.env.get('SUPPORT_ADMIN_PASSWORD') || '';
const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

function respond(status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), { status, headers: corsHeaders });
}

function cleanText(value: unknown, max = 2000) {
  return String(value ?? '').trim().slice(0, max);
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
  const { data, error } = await supabase.from('lottery_state').select('payload').eq('id', 'marksix_vip_split_v1').maybeSingle();
  if (error || !data?.payload || data.payload.deletedUsers?.[username]) return false;
  return String(data.payload.users?.[username]?.password ?? '') === password;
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
    const isAdminAction = action.startsWith('admin_');
    if (isAdminAction) {
      if (!adminPassword || !(await sameSecret(String(body.adminPassword || ''), adminPassword))) return respond(401, { error: '客服后台密码错误' });
    } else if (!(await verifyMember(cleanText(body.username, 64), String(body.password || '')))) {
      return respond(401, { error: '会员身份验证失败，请重新登录' });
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
