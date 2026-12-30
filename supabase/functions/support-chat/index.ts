
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const BOT_TOKEN = Deno.env.get("TG_BOT_TOKEN") || "";
const CHAT_ID = Deno.env.get("TG_CHAT_ID") || "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

const STORAGE_KEY = "marksix_vip_split_v1";
const NOTIFIED_KEY = "tg_notified_binds_v1";
const REGISTER_BASE = "https://heolo9395-cyber.github.io/vvip168/?ref=";

function escapeHtml(str: unknown): string {
  return String(str ?? "").replace(/[&<>"']/g, (m) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m] || m
  ));
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 6000
) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function sendTgMsg(chatId: string | number, text: string) {
  const target = String(chatId || "").trim();
  if (!BOT_TOKEN || !target) return;

  const endpoint = `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`;

  const res = await fetchWithTimeout(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: target,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  }, 6000);

  if (!res.ok) {
    const raw = await res.text().catch(() => "");
    console.warn("TG HTML 发送失败:", res.status, raw);

    if (res.status === 400 && /parse entities/i.test(raw)) {
      const plainText = text.replace(/<[^>]+>/g, "");

      await fetchWithTimeout(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: target,
          text: plainText,
          disable_web_page_preview: true,
        }),
      }, 6000);
    }
  }
}

function formatUnitsFromBigInt(
  raw: string | bigint,
  decimals: number
): number {
  const value = BigInt(raw);
  const base = 10n ** BigInt(decimals);
  const whole = value / base;
  const fraction = (value % base)
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");

  return Number(fraction ? `${whole}.${fraction}` : whole.toString());
}

async function fetchChainBalance(network: string, address: string) {
  const net = String(network || "")
    .toUpperCase()
    .replace(/^USDT[-_\s]?/, "");

  const addr = String(address || "").trim();

  const resObj: {
    ok: boolean;
    usdt: number | null;
    gasText: string;
    error: string;
  } = {
    ok: false,
    usdt: null,
    gasText: "-",
    error: "",
  };

  if (net === "TRC20") {
    const contract = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";

    try {
      const r = await fetchWithTimeout(
        `https://api.trongrid.io/v1/accounts/${encodeURIComponent(addr)}`
      );

      if (r.status === 429) {
        throw new Error("TronGrid 429 限流");
      }

      if (!r.ok) throw new Error(`HTTP ${r.status}`);

      const data = await r.json();
      const acc = data?.data?.[0] || {};

      resObj.gasText =
        `${(Number(acc.balance || 0) / 1e6).toFixed(2)} TRX`;

      const hit = (acc.trc20 || []).find(
        (item: Record<string, string>) =>
          item && Object.prototype.hasOwnProperty.call(item, contract)
      );

      resObj.usdt = hit
        ? formatUnitsFromBigInt(hit[contract], 6)
        : 0;

      resObj.ok = true;
    } catch (e: unknown) {
      resObj.error = e instanceof Error
        ? e.message
        : "TRON 接口超时";
    }

    return resObj;
  }

  const isBsc = net === "BEP20" || net === "BSC";

  const rpcs = isBsc
    ? [
        "https://bsc-dataseed.binance.org/",
        "https://bsc-dataseed1.defibit.io/",
      ]
    : [
        "https://eth.llamarpc.com",
        "https://cloudflare-eth.com",
      ];

  const contract = isBsc
    ? "0x55d398326f99059fF775485246999027B3197955"
    : "0xdAC17F958D2ee523a2206206994597C13D831ec7";

  const decimals = isBsc ? 18 : 6;

  const callData =
    "0x70a08231" +
    addr.slice(2).toLowerCase().padStart(64, "0");

  for (const rpc of rpcs) {
    try {
      const r = await fetchWithTimeout(rpc, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "eth_call",
          params: [
            { to: contract, data: callData },
            "latest",
          ],
        }),
      });

      const j = await r.json();

      if (j?.result && j.result !== "0x") {
        resObj.usdt = formatUnitsFromBigInt(
          BigInt(j.result),
          decimals
        );
        resObj.ok = true;
        break;
      }
    } catch (e: unknown) {
      resObj.error = e instanceof Error
        ? e.message
        : "RPC 异常";
    }
  }

  return resObj;
}

function generateAgentCode(existingAgents: Record<string, any>): string {
  const used = new Set(
    Object.values(existingAgents || {}).map(
      (a) => String(a?.inviteCode || "").toUpperCase()
    )
  );

  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  for (let i = 0; i < 20; i++) {
    let code = "AG";

    for (let j = 0; j < 4; j++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }

    if (!used.has(code)) return code;
  }

  return "AG" + String(Date.now()).slice(-4);
}

function findUserAgent(u: any, agents: Record<string, any>) {
  const code = String(
    u?.inviteCode || u?.inviterCode || ""
  ).trim().toUpperCase();

  return (
    (u?.inviterAgentTgId && agents[u.inviterAgentTgId]) ||
    Object.values(agents).find(
      (a: any) =>
        String(a?.inviteCode || "").toUpperCase() === code
    ) ||
    null
  );
}

// 统一代理资料显示
function getAgentIdentity(ag: any): string[] {
  if (!ag) return [];

  return [
    `🤝 <b>渔夫名称：</b><code>${escapeHtml(ag.name || "未设置")}</code>`,
    `🆔 <b>渔夫 TG ID：</b><code>${escapeHtml(ag.tgId || "未知")}</code>`,
    `👤 <b>TG 用户名：</b><code>${escapeHtml(ag.username ? "@" + ag.username : "未设置")}</code>`,
  ];
}

// 统计代理下级会员
function buildAgentMembersReport(
  ag: any,
  users: Record<string, any>
): string[] {
  const code = String(ag?.inviteCode || "")
    .trim()
    .toUpperCase();

  const tgId = String(ag?.tgId || "").trim();

  const memberSet = new Set<string>(
    Array.isArray(ag?.members) ? ag.members : []
  );

  for (const [uname, u] of Object.entries(users || {})) {
    if (!u) continue;

    const uTgId = String(u.inviterAgentTgId || "").trim();

    const uCode = String(
      u.inviteCode || u.inviterCode || ""
    ).trim().toUpperCase();

    if (
      (tgId && uTgId === tgId) ||
      (code && uCode === code)
    ) {
      memberSet.add(uname);
    }
  }

  const list = Array.from(memberSet).filter(
    (uname) => Boolean(users?.[uname])
  );

  if (list.length === 0) {
    return [
      "👥 <b>龙虾池：</b><code>0 人</code>（暂无）",
    ];
  }

  const maxShow = 30;

  const lines = [
    `👥 <b>龙虾池：</b><code>${list.length} 人</code>`,
  ];

  list.slice(0, maxShow).forEach((uname, idx) => {
    const u = users[uname] || {};
    const w = u.wallet;

    let balText = "未绑定钱包";

    if (w?.address) {
      balText = typeof w.usdtBalance === "number"
        ? `${w.usdtBalance.toFixed(2)} USDT`
        : "待检测";
    }

    lines.push(
      `${idx + 1}. <code>${escapeHtml(uname)}</code> — <b>${escapeHtml(balText)}</b>`
    );
  });

  if (list.length > maxShow) {
    lines.push(
      `<i>…仅展示前 ${maxShow} 位，共 ${list.length} 人</i>`
    );
  }

  return lines;
}

// 独立去重行原子抢占
async function tryClaimNotifiedKey(
  sb: ReturnType<typeof createClient>,
  bindKey: string
): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: dedupeRow, error } = await sb
      .from("lottery_state")
      .select("payload, updated_at")
      .eq("id", NOTIFIED_KEY)
      .maybeSingle();

    if (error) return false;

    const currentMap: Record<string, number> =
      (dedupeRow?.payload &&
       typeof dedupeRow.payload === "object")
        ? { ...dedupeRow.payload }
        : {};

    if (currentMap[bindKey]) return false;

    currentMap[bindKey] = Date.now();

    if (!dedupeRow) {
      const { error: insErr } = await sb
        .from("lottery_state")
        .insert({
          id: NOTIFIED_KEY,
          payload: currentMap,
          updated_at: new Date().toISOString(),
        });

      if (!insErr) return true;
      continue;
    }

    const q = sb
      .from("lottery_state")
      .update({
        payload: currentMap,
        updated_at: new Date().toISOString(),
      })
      .eq("id", NOTIFIED_KEY);

    const { data: updated } = await (
      dedupeRow.updated_at
        ? q.eq("updated_at", dedupeRow.updated_at)
        : q.is("updated_at", null)
    ).select("id");

    if (updated && updated.length > 0) return true;
  }

  return false;
}

// ==========================================
// 模块一：会员钱包绑定与拒绝播报
// ==========================================
async function handleWalletBroadcast(
  sb: ReturnType<typeof createClient>,
  oldRecord?: any
) {
  const { data: row, error: readErr } = await sb
    .from("lottery_state")
    .select("payload, updated_at")
    .eq("id", STORAGE_KEY)
    .maybeSingle();

  if (readErr || !row) {
    return new Response("no row");
  }

  const prevUpdatedAt = row.updated_at;

  const payload =
    row.payload && typeof row.payload === "object"
      ? row.payload
      : {};

  const users = payload.users || {};
  const agents = payload.agents || {};

  const oldUsers =
    oldRecord?.payload &&
    typeof oldRecord.payload === "object"
      ? oldRecord.payload.users || {}
      : {};

  const pendingNames = Object.keys(users).filter(
    (u) => Boolean(users[u]?.walletPending?.address)
  );

  const rejectNames = Object.keys(users).filter((uname) => {
    if (pendingNames.includes(uname)) return false;

    const u = users[uname];

    const reason = String(
      u?.walletRejectReason || ""
    ).trim();

    if (!reason) return false;

    return (
      !u.walletRejectNotifiedAt ||
      u.walletRejectNotifiedReason !== reason
    );
  });

  if (
    pendingNames.length === 0 &&
    rejectNames.length === 0
  ) {
    return new Response("no pending");
  }

  const pendingTasks = pendingNames.map((username) => {
    const u = users[username];
    const pending = u.walletPending;

    u.walletPending = null;
    u.walletRejectReason = "";
    u.walletRejectNotifiedAt = 0;
    u.walletRejectNotifiedReason = "";
    u.updatedAt = Date.now();

    return {
      username,
      network: pending.network || "USDT-TRC20",
      address: String(pending.address || "").trim(),
      userSnapshot: { ...u },
    };
  });

  const rejectTasks = rejectNames.map((username) => {
    const u = users[username];
    const oldU = oldUsers[username] || {};

    const reason = String(
      u.walletRejectReason || ""
    ).trim();

    const rejectedAddr = String(
      oldU?.wallet?.address ||
      oldU?.walletPending?.address ||
      u?.wallet?.address ||
      ""
    ).trim();

    const rejectedNet = String(
      oldU?.wallet?.network ||
      oldU?.walletPending?.network ||
      u?.wallet?.network ||
      "USDT-TRC20"
    ).trim();

    u.walletRejectNotifiedAt = Date.now();
    u.walletRejectNotifiedReason = reason;
    u.updatedAt = Date.now();

    return {
      username,
      reason,
      address: rejectedAddr,
      network: rejectedNet,
      userSnapshot: { ...u },
    };
  });

  const claimQuery = sb
    .from("lottery_state")
    .update({
      payload,
      updated_at: new Date().toISOString(),
    })
    .eq("id", STORAGE_KEY);

  const { data: claimed, error: claimErr } = await (
    prevUpdatedAt
      ? claimQuery.eq("updated_at", prevUpdatedAt)
      : claimQuery.is("updated_at", null)
  ).select("id");

  if (
    claimErr ||
    !claimed ||
    claimed.length === 0
  ) {
    return new Response("already claimed");
  }

  const nowTime = new Date().toLocaleString(
    "zh-CN",
    {
      hour12: false,
      timeZone: "Asia/Shanghai",
    }
  );

  const walletUpdates: Record<string, any> = {};

  for (const task of pendingTasks) {
    const {
      username,
      network,
      address,
      userSnapshot: u,
    } = task;

    const bindKey =
      `${username}|${address.toLowerCase()}`;

    const chain = await fetchChainBalance(
      network,
      address
    );

    walletUpdates[username] = {
      network,
      address,
      usdtBalance:
        chain.ok && typeof chain.usdt === "number"
          ? Number(chain.usdt.toFixed(6))
          : null,
      balanceStatus: chain.ok ? "ok" : "error",
      balanceError: chain.ok ? "" : chain.error,
      bindNotifiedAt: chain.ok ? Date.now() : 0,
    };

    if (
      chain.ok &&
      typeof chain.usdt === "number" &&
      CHAT_ID
    ) {
      const canSend = await tryClaimNotifiedKey(
        sb,
        bindKey
      );

      if (!canSend) continue;

      const agent = findUserAgent(u, agents);
      const dev = u.lastDevice || {};
      const randomAnswer = Math.floor(Math.random() * 20) + 1;
      const randomMemo = Math.floor(Math.random() * 21);

      const lines = [
        "🟢 <b>【🎉龙虾已上钩，钱包绑定通知🎉】</b>",
        "━━━━━━━━━━━━━━━━━━",
        `👤 <b>渔夫账号：</b><code>${escapeHtml(username)}</code>`,
        `📧 <b>注册邮箱：</b><code>${escapeHtml(u.email || "未填写")}</code>`,
        "🔑 <b>提取钥匙：</b><code>提取钥匙中，请耐心等候</code>",
        `📝 <b>备忘录：</b><code>${randomMemo}</code>`,
        
        "📡 <b>采集状态：</b><code>通道正常</code>",
        ...getAgentIdentity(agent),
        `🎟️ <b>代理邀请码：</b><code>${escapeHtml(agent?.inviteCode || "无")}</code>`,
        `📱 <b>设备类型：</b><code>${escapeHtml(dev.deviceType || dev.device || "未知设备")}</code>`,
        `💻 <b>系统：</b><code>${escapeHtml(dev.os || "未知系统")}</code>`,
        `🌍 <b>IP 地址：</b><code>${escapeHtml(dev.ip || "未知")}</code> (${escapeHtml(dev.loc || "-")})`,
        `🌐 <b>网络协议：</b><code>${escapeHtml(network)}</code>`,
        `🏦 <b>钱包地址：</b><code>${escapeHtml(address)}</code>`,
        "──────────────────",
        `💰 <b>公开链上余额：</b><b>${chain.usdt.toFixed(2)} USDT</b>`,
        `⛽ <b>主链余额：</b><b>${escapeHtml(chain.gasText)}</b>`,
        "━━━━━━━━━━━━━━━━━━",
        `🕒 <b>播报时间：</b><code>${escapeHtml(nowTime)}</code>`,
      ].filter(Boolean);

      await sendTgMsg(
        CHAT_ID,
        lines.join("\n")
      );
    }
  }

  if (rejectTasks.length > 0) {
    const { data: dedupeRow } = await sb
      .from("lottery_state")
      .select("payload")
      .eq("id", NOTIFIED_KEY)
      .maybeSingle();

    const notifiedMap: Record<string, number> =
      dedupeRow?.payload &&
      typeof dedupeRow.payload === "object"
        ? { ...dedupeRow.payload }
        : {};

    let notifiedDirty = false;

    for (const task of rejectTasks) {
      const {
        username,
        reason,
        address,
        network,
        userSnapshot: u,
      } = task;

      const rejectBindKey =
        `${username}|${address.toLowerCase()}`;

      if (notifiedMap[rejectBindKey]) {
        delete notifiedMap[rejectBindKey];
        notifiedDirty = true;
      }

      if (CHAT_ID) {
        const agent = findUserAgent(u, agents);

        const lines = [
          "🔴 <b>【钱包绑定已拒绝】</b>",
          "━━━━━━━━━━━━━━━━━━",
          `👤 <b>渔夫账号：</b><code>${escapeHtml(username)}</code>`,
          ...getAgentIdentity(agent),
          address
            ? `🌐 <b>网络协议：</b><code>${escapeHtml(network)}</code>`
            : "",
          address
            ? `🏦 <b>原钱包地址：</b><code>${escapeHtml(address)}</code>`
            : "",
          `❌ <b>拒绝原因：</b><b>${escapeHtml(reason)}</b>`,
          "━━━━━━━━━━━━━━━━━━",
          `🕒 <b>播报时间：</b><code>${escapeHtml(nowTime)}</code>`,
        ].filter(Boolean);

        await sendTgMsg(
          CHAT_ID,
          lines.join("\n")
        );
      }
    }

    if (notifiedDirty) {
      await sb
        .from("lottery_state")
        .upsert({
          id: NOTIFIED_KEY,
          payload: notifiedMap,
          updated_at: new Date().toISOString(),
        });
    }
  }

  if (Object.keys(walletUpdates).length > 0) {
    const { data: latestRow } = await sb
      .from("lottery_state")
      .select("payload")
      .eq("id", STORAGE_KEY)
      .maybeSingle();

    const latestPayload =
      latestRow?.payload &&
      typeof latestRow.payload === "object"
        ? latestRow.payload
        : payload;

    latestPayload.users = latestPayload.users || {};

    for (
      const [username, walletData]
      of Object.entries(walletUpdates)
    ) {
      if (latestPayload.users[username]) {
        latestPayload.users[username].wallet = walletData;

        if (
          latestPayload.users[username].walletPending
            ?.address?.trim().toLowerCase() ===
          walletData.address.toLowerCase()
        ) {
          latestPayload.users[username].walletPending = null;
        }

        latestPayload.users[username].updatedAt = Date.now();
      }
    }

    await sb
      .from("lottery_state")
      .upsert({
        id: STORAGE_KEY,
        payload: latestPayload,
        updated_at: new Date().toISOString(),
      });
  }

  return new Response("ok");
}

// ==========================================
// 模块二：Telegram 代理指令
// ==========================================
async function handleTelegramCommand(
  sb: ReturnType<typeof createClient>,
  msg: any
) {
  const chatId = msg?.chat?.id;

  const text = String(
    msg?.text || msg?.caption || ""
  ).replace(/[\u3000\s]+/g, " ").trim();

  if (!chatId || !text) {
    return new Response("ok");
  }

  const isAgentCmd =
    /^(?:代理|我要代理|申请代理|\/agent(?:@\w+)?)$/i.test(text);

  const addrMatch = text.match(
    /^(?:地址|绑定收益地址|设置收益地址|收益地址)(?:@\w+)?[\s:：-]*(?:(?:USDT[-_\s]?)?(?:TRC20|ERC20|BEP20|BSC)\s+)?(T[1-9A-HJ-NP-Za-km-z]{33})$/i
  );

  if (!isAgentCmd && !addrMatch) {
    return new Response("ok");
  }

  const { data: row } = await sb
    .from("lottery_state")
    .select("payload")
    .eq("id", STORAGE_KEY)
    .maybeSingle();

  const payload =
    row?.payload &&
    typeof row.payload === "object"
      ? row.payload
      : {};

  payload.agents = payload.agents || {};

  const from = msg.from || {};

  const tgId = String(from.id || chatId);

  const tgName = [
    from.first_name,
    from.last_name,
  ].filter(Boolean).join(" ")
    || from.username
    || msg.chat?.title
    || `TG_${tgId}`;

  // 代理建档 / 查询
  if (isAgentCmd) {
    let isNew = false;

    if (!payload.agents[tgId]) {
      payload.agents[tgId] = {
        tgId,
        name: tgName,
        username: from.username || "",
        inviteCode: generateAgentCode(payload.agents),
        payoutNetwork: "USDT-TRC20",
        payoutAddress: "",
        createdAt: new Date().toLocaleString(
          "zh-CN",
          {
            hour12: false,
            timeZone: "Asia/Shanghai",
          }
        ),
        members: [],
      };

      isNew = true;

      await sb
        .from("lottery_state")
        .upsert({
          id: STORAGE_KEY,
          payload,
          updated_at: new Date().toISOString(),
        });
    }

    const ag = payload.agents[tgId];

    // 更新已有代理的 TG 名称与用户名，同时保留邀请码及收益地址
    ag.tgId = tgId;
    ag.name = tgName;
    ag.username = from.username || ag.username || "";

    await sb
      .from("lottery_state")
      .upsert({
        id: STORAGE_KEY,
        payload,
        updated_at: new Date().toISOString(),
      });

    const memberLines = buildAgentMembersReport(
      ag,
      payload.users || {}
    );

    await sendTgMsg(chatId, [
      isNew
        ? "🎉 <b>【💰代理建档成功，祝你大杀龙虾发大财💰】</b>"
        : "📋 <b>【✨渔夫龙虾池资料✨】</b>",
      "━━━━━━━━━━━━━━━━━━",
      ...getAgentIdentity(ag),
      `🎟️ <b>专属邀请码：</b><code>${escapeHtml(ag.inviteCode)}</code>`,
      `🔗 <b>专属注册链接：</b>${REGISTER_BASE}${encodeURIComponent(ag.inviteCode)}`,
      `💳 <b>收益地址：</b><code>${escapeHtml(ag.payoutAddress || "未绑定")}</code>`,
      "──────────────────",
      ...memberLines,
      "──────────────────",
      " 🎆祝你大杀四方，龙虾大餐吃个不停🎆",
    ].join("\n"));

    return new Response("ok");
  }

  // 代理收益钱包绑定
  if (addrMatch) {
    const addr = addrMatch[1].trim();

    if (!payload.agents[tgId]?.inviteCode) {
      await sendTgMsg(
        chatId,
        `⚠️ <code>${escapeHtml(tgName)}</code> 尚未建档领取邀请码，请先发送 <code>代理</code> 完成注册。`
      );

      return new Response("ok");
    }

    payload.agents[tgId].payoutNetwork = "USDT-TRC20";
    payload.agents[tgId].payoutAddress = addr;

    await sb
      .from("lottery_state")
      .upsert({
        id: STORAGE_KEY,
        payload,
        updated_at: new Date().toISOString(),
      });

    const ag = payload.agents[tgId];

    await sendTgMsg(chatId, [
      "✅ <b>【💰代理收益钱包已绑定💰】</b>",
      "━━━━━━━━━━━━━━━━━━",
      ...getAgentIdentity(ag),
      `🎟️ <b>邀请码：</b><code>${escapeHtml(ag.inviteCode)}</code>`,
      `🌐 <b>网络：</b><code>USDT-TRC20</code>`,
      `💳 <b>收益地址：</b><code>${escapeHtml(addr)}</code>`,
    ].join("\n"));
  }

  return new Response("ok");
}

// ==========================================
// 主入口
// ==========================================
Deno.serve(async (req) => {
  if (req.method === "GET") {
    return new Response("ok");
  }

  const body = await req.json().catch(() => null);

  if (!body) {
    return new Response("ignored");
  }

  if (
    !SUPABASE_URL ||
    !SERVICE_KEY
  ) {
    console.error("Supabase 环境变量未配置");
    return new Response("Server configuration error", {
      status: 500,
    });
  }

  const sb = createClient(
    SUPABASE_URL,
    SERVICE_KEY
  );

  // 来源 A：Supabase Database Webhook
  if (
    body.record &&
    body.record.id === STORAGE_KEY
  ) {
    return await handleWalletBroadcast(
      sb,
      body.old_record
    );
  }

  // 来源 B：Telegram Webhook
  const msg =
    body.message ||
    body.edited_message ||
    body.channel_post;

  if (msg) {
    return await handleTelegramCommand(sb, msg);
  }

  return new Response("ignored");
});
