(() => {
  const API_URL = 'https://frbylgagcsefnvuiaecu.supabase.co/functions/v1/member-api';
  const API_KEY = 'sb_publishable_YcJn-7PVC7Uqr0nX5hEIxg_5aFLVm43';
  const STORAGE_KEY = 'marksix_vip_split_v1';
  const TOKEN_KEY = 'marksix_member_token_v1';
  let confirmedBalance = null;
  let active = Promise.resolve();

  const username = () => sessionStorage.getItem('marksix_front_user') || localStorage.getItem('marksix_front_user') || '';
  const token = () => sessionStorage.getItem(TOKEN_KEY) || '';
  const roundFields = {
    marksix: ['issue', 'round'], ca28: ['ca28Issue', 'ca28Round'], bingo: ['bingoIssue', 'bingoRound'],
    l539: ['l539Issue', 'l539Round'], digit09: ['d09Issue', 'd09Round'], pk10: ['pk10Issue', 'pk10Round'],
    horse_racing: ['horseIssue', 'horseRound'],
  };
  const pageGame = () => ({'bingo-racing.html':'bingo','ca28-racing.html':'ca28','d09-racing.html':'digit09','horse-racing.html':'horse_racing','l539-racing.html':'l539','pk10-racing.html':'pk10','macau-lottery.html':'marksix'})[location.pathname.split('/').pop()] || '';
  function applyRound(payload, game, round) {
    if (game === 'marksix' && pageGame() === 'marksix') return false;
    const fields = roundFields[game], issue = Number(round?.issue), closesAt = Date.parse(round?.closesAt);
    if (!fields || !Number.isSafeInteger(issue) || issue < 1 || !Number.isFinite(closesAt)) return false;
    const changed = Number(payload[fields[0]]) !== issue || Number(payload[fields[1]]?.nextDrawAt || 0) !== closesAt;
    payload[fields[0]] = issue;
    payload[fields[1]] = { nextDrawAt: closesAt };
    return changed;
  }
  async function service(action, values = {}) {
    const auth = token();
    if (!auth) throw new Error('会员登录已过期，请重新登录');
    const response = await window.__memberOriginalFetch(API_URL, {
      method: 'POST',
      headers: { apikey: API_KEY, Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json', 'x-member-token': auth },
      body: JSON.stringify({ action, username: username(), ...values }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) { const error = new Error(data.error || `会员服务请求失败 (${response.status})`); error.status = response.status; error.data = data; throw error; }
    return data;
  }
  function displayBalance(value) {
    confirmedBalance = Number(value || 0);
    const text = `${confirmedBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`;
    for (const id of ['hdrBalance', 'pfBalance', 'balance', 'topBalance']) {
      const node = document.getElementById(id);
      const rendered = id === 'hdrBalance' || id === 'pfBalance' ? text : `余额 ${text}`;
      if (node && node.textContent !== rendered) node.textContent = rendered;
    }
  }
  function extractPayload(body) {
    if (typeof body !== 'string') return null;
    try {
      const rows = JSON.parse(body);
      return Array.isArray(rows) && rows[0]?.payload ? { rows, payload: rows[0].payload } : null;
    } catch { return null; }
  }
  function removeSharedPasswords(payload) {
    for (const value of Object.values(payload?.users || {})) if (value && typeof value === 'object') delete value.password;
  }
  function updateHistory(payload, game, issue, result, nextIssue, closesAt) {
    if (game === 'marksix') {
      payload.history = Array.isArray(payload.history) ? payload.history : [];
      const record = { issue, normal: result.normal, special: result.special };
      payload.history = [record, ...payload.history.filter(row => Number(row.issue) !== issue)].slice(0, 100);
      payload.issue = Number(nextIssue || issue + 1);
      payload.round = { nextDrawAt: Number(closesAt) };
    } else if (game === 'ca28') {
      payload.ca28History = Array.isArray(payload.ca28History) ? payload.ca28History : [];
      const record = { issue, numbers: result.numbers };
      payload.ca28History = [record, ...payload.ca28History.filter(row => Number(row.issue) !== issue)].slice(0, 100);
      payload.ca28Issue = Number(nextIssue || issue + 1);
      payload.ca28Round = { nextDrawAt: Number(closesAt) };
    }
  }
  async function synchronize(payload) {
    const user = username();
    if (!user || !token() || !payload?.users?.[user]) return;
    const activeGame = pageGame();
    const account = await service('balance', activeGame ? { game: activeGame } : {});
    displayBalance(account.balance);
    if (activeGame && account.round) applyRound(payload, activeGame, account.round);
    payload.users[user].balance = Number(account.balance || 0);
    payload.users[user].rebateBalance = Number(account.rebateBalance || 0);

    const bets = Array.isArray(payload.bets) ? payload.bets : [];
    const groups = new Map();
    for (const bet of bets) {
      if (!bet || bet.user !== user || !bet.id || !Number(bet.issue)) continue;
      const key = `${bet.game || 'marksix'}:${Number(bet.issue)}`;
      if (!groups.has(key)) groups.set(key, { game: bet.game || 'marksix', issue: Number(bet.issue), bets: [] });
      groups.get(key).bets.push(bet);
    }

    for (const group of groups.values()) {
      const pending = group.bets.filter(bet => bet.status === 'PENDING');
      if (pending.length) {
        try {
          const placed = await service('wager_submit', { game: group.game, issue: group.issue, bets: pending });
          displayBalance(placed.balance);
          payload.users[user].balance = Number(placed.balance || 0);
        } catch (error) {
          if (error.data?.code === 'round_changed') {
            applyRound(payload, group.game, { issue: error.data.currentIssue, closesAt: error.data.closesAt });
            const rejected = new Set((error.data.rejectedBetIds || []).map(String));
            payload.bets = (payload.bets || []).filter(bet => !rejected.has(String(bet?.id || '')));
            payload.users[user].balance = Number(account.balance || 0);
          }
          throw error;
        }
      }
      const hasClientSettlement = group.bets.some(bet => bet.status && bet.status !== 'PENDING');
      if (!hasClientSettlement) continue;

      if (group.game === 'marksix' || group.game === 'ca28') {
        const draw = await service('draw_resolve', { game: group.game });
        const drawIssue = Number(draw.status === 'drawn' ? draw.issue : draw.lastResultIssue);
        const result = draw.status === 'drawn' ? draw.result : draw.lastResult;
        if (drawIssue !== group.issue || !result) {
          for (const bet of group.bets) { bet.status = 'PENDING'; bet.payout = 0; }
          continue;
        }
        updateHistory(payload, group.game, drawIssue, result, draw.nextIssue || draw.issue + 1, draw.closesAt);
      }
      const settled = await service('game_settle', { game: group.game, issue: group.issue });
      for (const row of settled.settled || []) {
        const bet = bets.find(item => String(item.id) === String(row.id));
        if (bet) { bet.status = row.status; bet.payout = Number(row.payout || 0); }
      }
      displayBalance(settled.balance);
    }
    payload.users[user].balance = confirmedBalance;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(payload)); } catch {}
  }

  window.__memberOriginalFetch = window.fetch.bind(window);
  window.fetch = async (input, options = {}) => {
    const url = typeof input === 'string' ? input : input?.url || '';
    const method = String(options.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (method === 'POST' && url.includes('/rest/v1/lottery_state') && options.body) {
      const parsed = extractPayload(options.body);
      if (parsed) {
        removeSharedPasswords(parsed.payload);
        const sync = active.then(() => synchronize(parsed.payload));
        active = sync.catch(() => {});
        try { await sync; options = { ...options, body: JSON.stringify(parsed.rows) }; }
        catch (error) {
          const u = username();
          if (u && parsed.payload?.users?.[u] && confirmedBalance !== null) parsed.payload.users[u].balance = confirmedBalance;
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed.payload)); } catch {}
          const notify = window.showToast || window.toast;
          if (typeof notify === 'function') notify(error.message || '服务端余额同步失败，投注未提交');
          return new Response(JSON.stringify({ error: 'member_balance_sync_failed' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
        }
      }
    }
    return window.__memberOriginalFetch(input, options);
  };

  let refreshTask = null;
  const refresh = () => {
    if (document.visibilityState !== 'visible' || !username() || !token()) return Promise.resolve();
    if (refreshTask) return refreshTask;
    refreshTask = (async () => {
      try {
        const game = pageGame();
        const result = await service('balance', game ? { game } : {});
        displayBalance(result.balance);
        const payload = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        removeSharedPasswords(payload);
        const account = payload.users?.[username()];
        let changed = false;
        if (account && (Number(account.balance) !== Number(result.balance) || Number(account.rebateBalance || 0) !== Number(result.rebateBalance || 0))) {
          account.balance = Number(result.balance);
          account.rebateBalance = Number(result.rebateBalance || 0);
          changed = true;
        }
        if (game && result.round && applyRound(payload, game, result.round)) changed = true;
        if (changed) localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch {}
    })().finally(() => { refreshTask = null; });
    return refreshTask;
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh, { once: true });
  else refresh();
  setInterval(refresh, 1000);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
  setInterval(() => { if (confirmedBalance !== null) displayBalance(confirmedBalance); }, 1000);
})();
