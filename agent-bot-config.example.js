// 代理收益机器人配置示例
// 请放在服务器环境变量中，不要提交真实 Token 到 GitHub。
export const AGENT_BOT_CONFIG = {
  botToken: process.env.AGENT_BOT_TOKEN || 'REPLACE_WITH_NEW_BOT_TOKEN',
  chatId: process.env.AGENT_BOT_CHAT_ID || '-1005754397560',
  commissionRate: 0.35,
  notifyOnDepositApproved: true,
  notifyOnWalletUpdated: true
};

export async function sendAgentBotMessage(text) {
  const {botToken, chatId} = AGENT_BOT_CONFIG;
  if (!botToken || botToken.startsWith('REPLACE_')) return {ok:false, skipped:true};
  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method:'POST', headers:{'content-type':'application/json'},
    body:JSON.stringify({chat_id:chatId,text,parse_mode:'HTML'})
  });
  return res.json();
}

export function buildAgentDepositNotice({agent,member,amount,commission,inviteLink,wallet}) {
  return `✅ <b>代理充值收益</b>\n代理：${agent}\n会员：${member}\n充值成功：${Number(amount).toFixed(2)} USDT\n代理佣金：${Number(commission).toFixed(2)} USDT\n邀请链接：${inviteLink||'-'}\n收益钱包：${wallet||'尚未设置'}`;
}
