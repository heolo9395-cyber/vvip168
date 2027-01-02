import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-member-token', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json; charset=utf-8' };
const url = Deno.env.get('SUPABASE_URL') || '', key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const adminPassword = Deno.env.get('SUPPORT_ADMIN_PASSWORD') || '';
const db = createClient(url, key, { auth: { persistSession: false } });
const reply = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers });
const text = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);
const randomToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map((v) => v.toString(16).padStart(2, '0')).join('');
const digest = async (v: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = digest;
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
async function secureRound(game: string) {
  if (game === 'marksix' || game === 'ca28') {
    const { data, error } = await db.from('member_secure_rounds').select('current_issue,closes_at').eq('game', game).maybeSingle();
    return { data, error };
  }
  if (game === 'bingo') {
    const { data, error } = await db.from('secure_bingo_rounds').select('current_issue,closes_at').eq('game', game).maybeSingle();
    return { data, error };
  }
  if (game === 'l539') {
    const { data, error } = await db.from('secure_l539_rounds').select('current_issue,closes_at').eq('game', game).maybeSingle();
    return { data, error };
  }
  if (game === 'digit09') {
    const { data, error } = await db.from('secure_d09_rounds').select('current_issue,closes_at').eq('game', game).maybeSingle();
    return { data, error };
  }
  if (game === 'pk10' || game === 'horse_racing') {
    const key = game === 'horse_racing' ? 'horse' : game;
    const { data, error } = await db.from('secure_race_rounds').select('current_issue,closes_at').eq('game', key).maybeSingle();
    return { data, error };
  }
  if (game === 'roulette') return await db.from('secure_roulette_rounds').select('current_issue,opens_at,closes_at').eq('game', 'roulette').maybeSingle();
  if (game === 'baccarat') return await db.from('secure_baccarat_rounds').select('current_issue,opens_at,closes_at').eq('game', 'baccarat').maybeSingle();
  if (game === 'sicbo') {
    const { data, error } = await db.from('member_secure_rounds').select('current_issue,closes_at,interval_seconds').eq('game', 'sicbo').maybeSingle();
    return { data: data ? { ...data, opens_at: new Date(Date.parse(data.closes_at) - Number(data.interval_seconds) * 1000).toISOString() } : null, error };
  }
  return { data: null, error: null };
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
const bingoStar = { '1': { '1': 2 }, '2': { '2': 3, '1': 1 }, '3': { '3': 20, '2': 2 }, '4': { '4': 40, '3': 4, '2': 1 }, '5': { '5': 300, '4': 20, '3': 2 }, '6': { '6': 1000, '5': 40, '4': 8, '3': 1 }, '7': { '7': 3200, '6': 120, '5': 12, '4': 2, '3': 1 }, '8': { '8': 20000, '7': 800, '6': 40, '5': 8, '4': 1, '0': 1 }, '9': { '9': 40000, '8': 4000, '7': 120, '6': 20, '5': 4, '4': 1, '0': 1 }, '10': { '10': 200000, '9': 10000, '8': 1000, '7': 100, '6': 10, '5': 1, '0': 1 } } as Record<string, Record<string, number>>;
const l539Odds = { car: 7.35, star2: 69, star3: 840, noHit5: 1.94, sumSides: 1.95 };
const d09Odds = { exact: 9.5, pairAny: 4.75, bigSmall: 1.98, oddEven: 1.98, kill: 1.06 };
const pk10Sums = [43.6,43.6,21.8,21.8,14.5,14.5,10.9,10.9,8.7,10.9,10.9,14.5,14.5,21.8,21.8,43.6,43.6];
function expectedOdds(game: string, type: string, target: string, secureOdds: Record<string, number>) {
  if (game === 'roulette' && type === 'roulette_spot') {
    const numbers = target.split(',').map(Number);
    if (!numbers.length || numbers.some((n, i) => !Number.isInteger(n) || n < 0 || n > 36 || numbers.indexOf(n) !== i)) return 0;
    const count = numbers.length;
    return count === 1 ? 36 : count === 2 ? 18 : count === 3 ? 12 : count === 4 ? 9 : count === 6 ? 6 : count === 12 ? 3 : count === 18 ? 2 : 0;
  }
  if (game === 'baccarat' && type === 'baccarat_spot') return ({ player:2, banker:1.95, tie:9, pp:12, bp:12 } as Record<string,number>)[target] || 0;
  if (game === 'sicbo' && type === 'sicbo_bet') {
    if (['small','big','odd','even'].includes(target)) return 2;
    if (target === 'any_triple') return 31;
    if (/^triple_[1-6]$/.test(target)) return 181;
    if (/^single_[1-6]$/.test(target)) return 3;
    const sum = /^sum_(\d{1,2})$/.exec(target);
    if (sum) return ({4:61,5:31,6:19,7:13,8:9,9:7,10:7,11:7,12:7,13:9,14:13,15:19,16:31,17:61} as Record<number,number>)[Number(sum[1])] || 0;
  }
  if (game === 'bingo') {
    if (type === 'bingo_star') return 200000;
    if (type === 'bingo_super') return 48;
    if (type === 'bingo_bs' || type === 'bingo_oe') return 6;
  }
  if (game === 'l539') {
    if (type === 'l539_sum') return l539Odds.sumSides;
    if (type === 'l539_car') return l539Odds.car;
    if (type === 'l539_star2') return l539Odds.star2;
    if (type === 'l539_star3') return l539Odds.star3;
    if (type === 'l539_noHit5') return l539Odds.noHit5;
  }
  if (game === 'digit09') {
    if (type === 'd09_exact') return d09Odds.exact;
    if (type === 'd09_pairAny') return d09Odds.pairAny;
    if (type === 'd09_bigSmall') return d09Odds.bigSmall;
    if (type === 'd09_oddEven') return d09Odds.oddEven;
    if (type === 'd09_kill') return d09Odds.kill;
  }
  if (game === 'ca28') {
    if (type === 'ca28_sum') return [1000,333,166,100,66,48,36,28,22,18,16,15,14,13,13,14,15,16,18,22,28,36,48,66,100,166,333,1000][Number(target)];
    if (type === 'ca28_bigSmall' || type === 'ca28_oddEven') return 1.99;
    if (type === 'ca28_combo') return 3.8;
  }
  if (game === 'pk10') {
    if (type === 'pk10_position') return 9.7;
    if (type === 'pk10_top2') return 43.6;
    if (type === 'pk10_dt') return 1.98;
    if (type === 'pk10_sum') return pk10Sums[Number(target)-3];
  }
  if (game === 'horse_racing') {
    if (type === 'win' || type === 'first') return 7.2;
    if (type === 'second') return 3.5;
    if (type === 'third') return 2.8;
    if (type === 'exacta' || type === 'trifecta') {
      const base = type === 'exacta' ? 35 : 180;
      const total = Number(secureOdds[`horse_${type}_total`] || 0);
      return Number(Math.max(base, base * (1 + Math.min(total / 10000, 0.3))).toFixed(2));
    }
  }
  if (game === 'marksix') {
    const key = type === 'normalHit' ? 'normalHit' : type === 'twoSides' ? 'twoSides' : type === 'totalSides' ? 'totalSides' : type;
    const value = Number(secureOdds?.[key]);
    if (Number.isFinite(value) && value > 0 && value <= 1000000) return value;
  }
  return 0;
}
function caishenSlotOutcome(stake: number, startStep: number, isFree: boolean) {
  const heights = [3, 4, 5, 5, 4, 3];
  const weights = [160, 150, 140, 120, 110, 100, 80, 15, 18];
  const pays = [[2,4,8,12],[2,4,8,12],[2,4,8,12],[3,6,12,20],[3,6,12,20],[3,6,12,20],[5,12,25,50]];
  const totalWeight = weights.reduce((a,b)=>a+b,0);
  const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
  const pick = (column: number) => {
    let n: number; do { n = random() * totalWeight; } while (column === 0 && n >= weights.slice(0,7).reduce((a,b)=>a+b,0) && n < weights.slice(0,8).reduce((a,b)=>a+b,0));
    for (let i=0;i<weights.length;i++) { n -= weights[i]; if(n<0) return i; }
    return 0;
  };
  const generate = (column: number, count: number) => {
    const out: number[]=[];
    for(let i=0;i<count;i++) out.push(i>0&&out[i-1]!==8&&random()<.45?out[i-1]:pick(column));
    return out;
  };
  let grid=heights.map((height,column)=>generate(column,height));
  const boards: Array<{grid:number[][];payout:number;winCells:number[][]}>=[];
  let payout=0, step=Math.max(0,Math.min(10,Math.trunc(startStep)));
  for(let cascade=0;cascade<12;cascade++) {
    const wins=new Set<string>();let amount=0;
    for(let symbol=0;symbol<7;symbol++) {
      let ways=1,columns=0;const found:string[]=[];
      for(let c=0;c<grid.length;c++) {
        const matches:number[]=[];grid[c].forEach((id,row)=>{if(id===symbol||id===7)matches.push(row)});
        if(!matches.length)break;columns++;ways*=matches.length;matches.forEach(row=>found.push(`${c}:${row}`));
      }
      if(columns>=3){amount+=pays[symbol][Math.min(columns-3,3)]*ways*stake*.172/20;found.forEach(cell=>wins.add(cell));}
    }
    if(amount<=0){boards.push({grid:grid.map(col=>[...col]),payout:0,winCells:[]});break;}
    amount=Math.min(Math.round(amount*Math.pow(2,step)*100)/100,5000*stake-payout);
    if(amount<=0)break;
    payout+=amount;boards.push({grid:grid.map(col=>[...col]),payout:amount,winCells:[...wins].map(cell=>cell.split(':').map(Number))});
    grid=grid.map((col,c)=>{const keep=col.filter((_,row)=>!wins.has(`${c}:${row}`));const gone=col.length-keep.length;return [...generate(c,gone),...keep]});
    step=Math.min(10,step+1);
    if(payout>=5000*stake)break;
  }
  const scatter=grid.flat().filter(id=>id===8).length;
  let freeAward=scatter>=3?10+(scatter-3)*2:0;
  if(payout>=5000*stake)freeAward=0;
  if(freeAward>0&&!isFree)step=0;
  return {grid:boards[0]?.grid||grid,boards,payout:Math.min(Math.round(payout*100)/100,stake*5000),freeAward,nextStep:step};
}

function wildFiveSlotOutcome(stake: number, startStep: number, isFree: boolean) {
 const symbols=[{pay:[2,4,8,12],weight:20},{pay:[2,4,8,12],weight:19},{pay:[2,4,8,12],weight:18},{pay:[2,4,8,12],weight:17},{pay:[3,6,12,20],weight:15},{pay:[3,6,12,20],weight:14},{pay:[3,6,12,20],weight:13},{pay:[5,12,25,50],weight:3},{pay:[8,20,40,80],weight:1.5}];
 const wild=9,scatter=10,weights=[...symbols.map(s=>s.weight),.65,.55],totalWeight=weights.reduce((a,b)=>a+b,0);const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
 const pick=(column:number)=>{let n=random()*totalWeight;while(column===0&&n>=weights.slice(0,9).reduce((a,b)=>a+b,0)&&n<weights.slice(0,10).reduce((a,b)=>a+b,0))n=random()*weights.slice(0,9).reduce((a,b)=>a+b,0);for(let i=0;i<weights.length;i++){n-=weights[i];if(n<0)return i;}return 0;};
 const generate=(column:number,count:number)=>{const out:number[]=[];for(let i=0;i<count;i++)out.push(i>0&&out[i-1]!==scatter&&random()<.30?out[i-1]:pick(column));return out;};
 let grid=Array.from({length:5},(_,c)=>generate(c,5));const boards:Array<{grid:number[][];payout:number;winCells:number[][]}>=[];let payout=0,step=Math.max(0,Math.min(10,Math.trunc(startStep)));
 for(let cascade=0;cascade<12;cascade++){const wins=new Set<string>();let amount=0;for(let symbol=0;symbol<symbols.length;symbol++){let ways=1,columns=0;const found:string[]=[];for(let c=0;c<5;c++){const matches:number[]=[];grid[c].forEach((id,row)=>{if(id===symbol||id===wild)matches.push(row);});if(!matches.length)break;columns++;ways*=matches.length;matches.forEach(row=>found.push(`${c}:${row}`));}if(columns>=3){amount+=symbols[symbol].pay[Math.min(columns-3,3)]*ways*stake*.1577/20;found.forEach(cell=>wins.add(cell));}}
  if(amount<=0){boards.push({grid:grid.map(col=>[...col]),payout:0,winCells:[]});break;}amount=Math.min(Math.round(amount*Math.pow(2,step)*100)/100,5000*stake-payout);const winCells=[...wins].map(cell=>cell.split(':').map(Number));if(amount<=0){if(winCells.length){boards.push({grid:grid.map(col=>[...col]),payout:0,winCells});grid=grid.map((col,c)=>{const keep=col.filter((_,row)=>!wins.has(`${c}:${row}`));return [...generate(c,col.length-keep.length),...keep];});step=Math.min(10,step+1);continue;}boards.push({grid:grid.map(col=>[...col]),payout:0,winCells:[]});break;}payout+=amount;boards.push({grid:grid.map(col=>[...col]),payout:amount,winCells});grid=grid.map((col,c)=>{const keep=col.filter((_,row)=>!wins.has(`${c}:${row}`));return [...generate(c,col.length-keep.length),...keep];});step=Math.min(10,step+1);if(payout>=5000*stake)break;}
 if(boards.length&&boards[boards.length-1].payout>0)boards.push({grid:grid.map(col=>[...col]),payout:0,winCells:[]});
 const scatters=grid.flat().filter(id=>id===scatter).length;let freeAward=payout<5000*stake&&scatters>=3?10+(scatters-3)*2:0;if(freeAward>0&&!isFree)step=0;return {grid:boards[0]?.grid||grid,boards,payout:Math.min(Math.round(payout*100)/100,stake*5000),freeAward,nextStep:step};
}

function ufoSlotOutcome(stake: number, isFree: boolean) {
  const pay=[[400,1200,2000],[320,960,1600],[240,720,1200],[160,480,800],[80,240,400],[80,240,400],[40,120,200],[40,120,200]];
  const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
  const symbols=[0,1,2,3,4,4,5,5,6,6,6,7,7,7],pick=()=>random()<.019?8:symbols[Math.floor(random()*symbols.length)];
  const newTile=(column:number,cascade=-1)=>{const s=pick(),g=s<8&&column>0&&column<4&&(random()<.018||cascade===s);return{s,g,big:false};};
  const generate=()=>Array.from({length:5},(_,column)=>Array.from({length:4},()=>newTile(column)));
  const makeSpin=(free:boolean)=>{
    let grid=generate();
    let payout=0,combo=0,freeAward=0;
    const boards:Array<{grid:any[][];payout:number;winCells:number[][];lockedCells:number[][];convertedCells:number[][];splitWildCells:number[][]}>=[];
    for(let cascade=0;cascade<12;cascade++){
      let cascadePayout=0,waysTotal=0;const winCells:number[][]=[];
      for(let symbol=0;symbol<8;symbol++){
        let ways=1,hitCount=0;
        for(let col=0;col<5;col++){
          const matches=grid[col].filter(cell=>cell.s===symbol||cell.s===9).length;
          if(!matches){hitCount=col;break}
          hitCount++;
          ways*=matches;
        }
        if(hitCount>=3){
          const count=Math.min(hitCount,5);
          const linePayout=Math.round(stake*pay[symbol][count-3]*ways/1024*100)/100;
          cascadePayout+=linePayout;
          waysTotal+=ways;
          for(let col=0;col<hitCount;col++)for(let row=0;row<4;row++)if(grid[col][row].s===symbol||grid[col][row].s===9)winCells.push([col,row]);
        }
      }
      if(cascadePayout<=0){boards.push({grid:grid.map(col=>col.map(cell=>({...cell}))),payout:0,winCells:[],lockedCells:[],convertedCells:[],splitWildCells:[]});break;}
      combo++;
      const multiplier=[1,2,3,5,10][Math.min(combo-1,4)];
      const multiplied=Math.round(cascadePayout*multiplier*100)/100;
      payout+=multiplied;
      const boardGrid=grid.map(col=>col.map(cell=>({...cell})));
      const allWinning=new Set(winCells.map(([column,row])=>`${column}:${row}`)),winning=new Set(allWinning),lockedCells:number[][]=[],convertedCells:number[][]=[],splitWildCells:number[][]=[];
      for(const key of [...allWinning]){const [column,row]=key.split(':').map(Number),cell=grid[column][row];if(!cell.g)continue;cell.s=9;cell.g=false;cell.big=random()<.06;winning.delete(key);convertedCells.push([column,row]);}
      for(const key of [...winning]){const [column,row]=key.split(':').map(Number),cell=grid[column][row];cell.g=true;winning.delete(key);lockedCells.push([column,row]);}
      for(const [column,row] of convertedCells){if(!grid[column][row].big)continue;const eligible:string[]=[];grid.forEach((col,c)=>col.forEach((cell,r)=>{if(c>0&&cell.s<8&&!cell.g&&!winning.has(`${c}:${r}`))eligible.push(`${c}:${r}`)}));for(let n=1+Math.floor(random()*4);n>0&&eligible.length;n--){const selected=Math.floor(random()*eligible.length),key=eligible.splice(selected,1)[0],[c,r]=key.split(':').map(Number),cell=grid[c][r];cell.s=9;cell.g=false;cell.big=false;splitWildCells.push([c,r]);}}
      boards.push({grid:boardGrid,payout:multiplied,winCells,lockedCells,convertedCells,splitWildCells});
      grid=grid.map((col,column)=>{const kept=col.filter((_,row)=>!winning.has(`${column}:${row}`));const fill=[];while(fill.length+kept.length<4)fill.unshift(newTile(column,cascade));return [...fill,...kept]});
      if(cascade>=5||random()<=.035){const eligible:string[]=[];grid.forEach((col,column)=>col.forEach((cell,row)=>{if(column>0&&cell.s<8&&!cell.g)eligible.push(`${column}:${row}`)}));for(let n=1+Math.floor(random()*4);n>0&&eligible.length;n--){const selected=Math.floor(random()*eligible.length),key=eligible.splice(selected,1)[0],[column,row]=key.split(':').map(Number);grid[column][row].g=true;}}
      const fsCount=grid.flat().filter(cell=>cell.s===8).length;
      if(fsCount>=3&&!free)freeAward=Math.max(freeAward,10);
    }
    if(boards.length&&boards[boards.length-1].payout>0)boards.push({grid:grid.map(col=>col.map(cell=>({...cell}))),payout:0,winCells:[],lockedCells:[],convertedCells:[],splitWildCells:[]});
    return {grid:grid.map(col=>col.map(cell=>({...cell}))),boards,payout:Math.min(Math.round(payout*100)/100,stake*5000),freeAward,freeLeft:freeAward};
  };
  const first=makeSpin(isFree);
  return {spins:[first],freeAward:first.freeAward,freeLeft:first.freeLeft,payout:first.payout,totalWin:first.payout,grid:first.grid,boards:first.boards};
}

function piratePenguinSlotOutcome(stake: number, buy: boolean) {
  const pay:Record<string,number[]>={map:[40,120,400],anc:[30,80,200],tel:[30,80,200],com:[20,60,120],rum:[20,60,120],A:[10,40,80],K:[10,40,80],Q:[8,20,60],J:[8,20,60],T:[8,20,60]};
  const base=['map','anc','tel','com','rum','A','K','Q','J','T','coin'],special=['wild','A','K','Q','J','T'],frenzySymbols=['no','coin','no','coin','no'];
  const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296,rnd=(n:number)=>Math.floor(random()*n);
  const coinValue=()=>{const values=[.1,.5,1,2,5,10,50,100],weights=[30,30,20,11,5,3,.8,.2];let roll=random()*100;for(let i=0;i<weights.length;i++){roll-=weights[i];if(roll<0)return values[i];}return 1;};
  const cap=Math.round(stake*10000*100)/100,rounds:any[]=[];let total=0;
  const settle=(grid:any[][],kind:'base'|'frenzy',sequence=1,frenzyTotal=0)=>{
    let linePayout=0,lineCount=0;const hits:number[][]=[];
    if(kind==='base')for(const symbol of Object.keys(pay)){let ways=1,count=0,used:number[][]=[];for(let col=0;col<5;col++){const matches=grid[col].map((cell,row)=>cell.s===symbol||cell.s==='wild'?row:-1).filter(row=>row>=0);if(!matches.length)break;count++;ways*=matches.length;for(const row of matches)used.push([col,row]);}if(count>=3){linePayout+=pay[symbol][count-3]*ways*stake/40;lineCount+=ways;hits.push(...used);}}
    const centerWild=kind==='base'&&grid[2][1].s==='wild',coinCells:number[][]=[];for(let col=0;col<5;col++)for(let row=0;row<3;row++)if(grid[col][row].s==='coin')coinCells.push([col,row]);
    const paysCoins=kind==='frenzy'||centerWild,coinPayout=paysCoins?coinCells.reduce((sum,[col,row])=>sum+grid[col][row].v*stake,0):0;
    let gemColors:number[]=[],frenzyAward=0;if(centerWild){gemColors=Array.from({length:1+rnd(2)},()=>{const color=rnd(2);if(random()<.05)frenzyAward=color?5:3;return color;});}
    const raw=linePayout+coinPayout,payout=Math.min(Math.round(raw*100)/100,Math.max(0,cap-total));total=Math.round((total+payout)*100)/100;
    rounds.push({kind,grid,lineCount,hits,coinCells:paysCoins?coinCells:[],centerWild,coinPayout:Math.round(coinPayout*100)/100,gemColors,frenzyAward,payout,frenzyIndex:sequence,frenzyTotal});
    return frenzyAward;
  };
  const normalGrid=()=>Array.from({length:5},(_,col)=>Array.from({length:3},(_,row)=>{let symbol:string;if(col===2&&row===1){symbol=random()<.08?'wild':special[rnd(special.length)];}else{symbol=base[rnd(base.length)];if(symbol==='coin'&&random()<.3)symbol=base[rnd(10)];}return{s:symbol,v:symbol==='coin'?coinValue():0};}));
  const frenzyGrid=()=>Array.from({length:5},(_,col)=>Array.from({length:3},(_,row)=>{const symbol=col===2&&row===1?'wild':frenzySymbols[rnd(frenzySymbols.length)];return{s:symbol,v:symbol==='coin'?coinValue():0};}));
  const initialFrenzy=buy||random()<1/70;
  if(initialFrenzy){const grid=frenzyGrid();settle(grid,'frenzy',1,1);}else{const award=settle(normalGrid(),'base');if(award)for(let i=1;i<=award&&total<cap;i++)settle(frenzyGrid(),'frenzy',i,award);}
  return{game:'pirate_penguin',stake,buy,feature:initialFrenzy,rounds,payout:total,totalWin:total};
}

function moneySheepSlotOutcome(stake: number) {
  const weights=[4,5,7,10,13,15,17,6],pays=[200,100,50,10,5,3,2];
  const lines=[[0,0,0],[0,1,0],[0,1,1],[1,1,0],[1,1,1],[1,2,1],[1,2,2],[2,2,1],[2,2,2],[2,3,2]];
  const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
  const pick=(free:boolean)=>{if(free)return random()<.35?7:8;let roll=random()*77;for(let i=0;i<weights.length;i++){roll-=weights[i];if(roll<0)return i;}return 7;};
  const bonusValue=()=>{const values=[.5,1,2,5,10,50,500],weights=[40,28,18,9,4,.9,.1];let roll=random()*100;for(let i=0;i<weights.length;i++){roll-=weights[i];if(roll<0)return values[i];}return .5;};
  const cap=Math.round(stake*5000*100)/100,feature=random()<1/150,rounds:any[]=[];let total=0;
  for(let spin=0;spin<(feature?8:1)&&total<cap;spin++){
    const free=feature,counts=[3,4,3],grid=counts.map(count=>Array.from({length:count},()=>{const symbol=pick(free);return{s:symbol,v:symbol===7?bonusValue():0};}));
    let linePayout=0,lineCount=0;const hits:number[][]=[];
    for(const line of lines){const symbols=line.map((row,col)=>grid[col][row].s);if(symbols.some(symbol=>symbol>=7))continue;const base=symbols.find(symbol=>symbol!==0)??0;if(symbols.every(symbol=>symbol===base||symbol===0)){linePayout+=pays[base]*stake/10;lineCount++;line.forEach((row,col)=>hits.push([col,row]));}}
    const bonusCells:number[][]=[];for(let col=0;col<grid.length;col++)for(let row=0;row<grid[col].length;row++)if(grid[col][row].s===7)bonusCells.push([col,row]);
    let bonusPayout=0;if(bonusCells.length>=5)for(const[col,row]of bonusCells)bonusPayout+=grid[col][row].v*stake;
    const raw=linePayout+bonusPayout,payout=Math.min(Math.round(raw*100)/100,Math.max(0,cap-total));total=Math.round((total+payout)*100)/100;
    rounds.push({grid,lineCount,hits:linePayout>0?hits:[],bonusCells:bonusCells.length>=5?bonusCells:[],bonusPayout:Math.round(bonusPayout*100)/100,payout,free});
  }
  return{game:'money_sheep',feature,rounds,payout:total,totalWin:total};
}

function fruitJungleSlotOutcome(stake: number) {
  const weights=[5,7,6,9,10,8,11],pays:Record<number,number[]>={0:[15,60,250],2:[10,40,150],1:[8,30,100],5:[5,20,75],3:[4,12,50],4:[3,10,40],6:[2,8,30],7:[15,60,250]};
  const lines='11111 00000 22222 01210 21012 00100 22122 12221 10001 10101 12121 01010 21212 11011 11211 02020 20202 01110 21110 00200'.split(' ').map(line=>[...line].map(Number));
  const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
  const fruit=()=>{let roll=random()*56;for(let i=0;i<weights.length;i++){roll-=weights[i];if(roll<0)return i;}return weights.length-1;};
  const cell=(free:boolean)=>{const roll=random();return roll<.025?7:!free&&roll<.051?8:fruit();};
  const makeGrid=(free:boolean)=>Array.from({length:5},()=>Array.from({length:3},()=>cell(free)));
  const evaluate=(grid:number[][])=>{let amount=0;const hits:number[][]=[];for(const line of lines){const symbols=line.map((row,column)=>grid[column][row]);let best=0,length=0;for(let symbol=0;symbol<8;symbol++){let count=0;while(count<5&&(symbols[count]===symbol||symbols[count]===7))count++;if(count>=3&&pays[symbol][count-3]>best){best=pays[symbol][count-3];length=count;}}if(best){amount+=best;hits.push(line.slice(0,length).map((row,column)=>column*3+row));}}return{amount,hits};};
  const cap=Math.round(stake*5000*100)/100,rounds:any[]=[];let total=0,freeAward=0;
  const settle=(grid:number[][],kind:'paid'|'free',extra:any={})=>{const result=evaluate(grid),payout=Math.min(Math.round(result.amount*stake/20*100)/100,Math.max(0,cap-total));total+=payout;rounds.push({kind,grid,payout,hits:result.hits,...extra});return payout;};
  let grid=makeGrid(false),boxCells:number[]=[],boxSymbol=-1;
  if(random()<.035){const choices=Array.from({length:15},(_,index)=>index);for(let i=choices.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[choices[i],choices[j]]=[choices[j],choices[i]];}boxCells=choices.slice(0,5+Math.floor(random()*6));boxSymbol=fruit();for(const index of boxCells)grid[Math.floor(index/3)][index%3]=boxSymbol;}
  settle(grid,'paid',{boxCells,boxSymbol});
  const scatters=grid.flat().filter(symbol=>symbol===8).length;if(scatters>=3)freeAward=[8,10,15][Math.min(scatters,5)-3];
  if(freeAward>0){let sticky=new Set<number>([7]);for(let count=0;count<freeAward&&total<cap;count++){const revealedSymbol=fruit();grid=makeGrid(true);for(let index=0;index<15;index++)if(!sticky.has(index)&&grid[Math.floor(index/3)][index%3]===revealedSymbol)sticky.add(index);for(const index of sticky)grid[Math.floor(index/3)][index%3]=revealedSymbol;settle(grid,'free',{revealedSymbol,sticky:[...sticky]});}}
  total=Math.min(Math.round(total*100)/100,cap);
  return{game:'fruit_jungle',rounds,payout:total,totalWin:total,freeAward};
}

function iceSlotOutcome(stake: number) {
  const symbolValue=[.2,.2,.25,.25,.3,.3,.5,.6,.8,1],symbolColor=[1,2,1,2,1,2,1,2,1,2],weights=[14,14,13,13,12,12,7,6,5,4],lengthMultiplier=[1,2.5,6];
  const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
  const choose=(distribution:number[])=>{let roll=random()*distribution.reduce((sum,value)=>sum+value,0);for(let i=0;i<distribution.length;i++){roll-=distribution[i];if(roll<0)return i;}return distribution.length-1;};
  const cap=Math.round(stake*5000*100)/100,rounds:any[]=[];
  let total=0,blue=0,purple=0,multiplier=1,lives=0,bonus=false;
  const closed=new Set<number>();for(let row=0;row<5;row++)for(let column=0;column<5;column++)if(Math.abs(row-2)+Math.abs(column-2)>2)closed.add(row*5+column);
  const buildGrid=(open:number[],q:number,bonusMode:boolean)=>{const grid=Array.from({length:25},()=>choose(bonusMode?Array(10).fill(1):weights)),active=[...open].sort((a,b)=>(a%5)-(b%5)||Math.floor(a/5)-Math.floor(b/5));let lead:number|undefined;for(const index of active){const column=index%5,symbol=lead!==undefined&&(column===1||column===2)&&random()<q?lead:choose(bonusMode?Array(10).fill(1):weights);grid[index]=symbol;if(lead===undefined)lead=symbol;}return grid;};
  const evaluate=(grid:number[],open:number[])=>{const active=new Set(open),hit=new Set<number>();let amount=0;for(let symbol=0;symbol<10;symbol++){let ways=1,count=0;const cells:number[]=[];for(let column=0;column<5;column++){const matches:number[]=[];for(let row=0;row<5;row++){const index=row*5+column;if(active.has(index)&&grid[index]===symbol)matches.push(index);}if(!matches.length)break;count++;ways*=matches.length;cells.push(...matches);}if(count>=3){amount+=Math.max(1,Math.round(stake*.5*symbolValue[symbol]*lengthMultiplier[count-3]*ways));cells.forEach(index=>hit.add(index));}}return{amount,hit:[...hit]};};
  const collect=(grid:number[],indices:number[])=>{for(const index of indices){const color=symbolColor[grid[index]];if(color===1&&++blue>=10){blue=0;multiplier=Math.min(32,multiplier*2);}if(color===2&&++purple>=10){purple=0;lives++;}}};
  const snapshot=(grid:number[],open:number[],kind:string,payout:number,winCells:number[],extra:any={})=>({grid,open,kind,payout:Math.round(payout*100)/100,winCells,iceAfter:closed.size,multiplierAfter:multiplier,livesAfter:lives,blueAfter:blue,purpleAfter:purple,...extra});
  for(let attempt=0;attempt<13&&total<cap;attempt++){
    const open=Array.from({length:25},(_,index)=>index).filter(index=>!closed.has(index)),grid=buildGrid(open,.03,false),result=evaluate(grid,open);
    if(!result.hit.length){rounds.push(snapshot(grid,open,'main',0,[]));break;}
    const payout=Math.min(result.amount,cap-total);total+=payout;
    const smashed:number[]=[];for(let n=Math.min(closed.size,result.hit.length);n>0;n--){const choices=[...closed],index=choices[Math.floor(random()*choices.length)];closed.delete(index);smashed.push(index);}
    const enterBonus=closed.size===0;
    if(enterBonus){bonus=true;multiplier=2;lives=1;blue=0;purple=0;collect(grid,result.hit.slice(smashed.length));}
    rounds.push(snapshot(grid,open,'main',payout,result.hit,{smashed,enterBonus}));
    if(enterBonus||total>=cap)break;
  }
  if(bonus)for(let attempt=0;attempt<100&&total<cap;attempt++){
    const open=Array.from({length:25},(_,index)=>index),grid=buildGrid(open,0,true),result=evaluate(grid,open),payout=result.hit.length?Math.min(result.amount*multiplier,cap-total):0;
    total+=payout;if(result.hit.length)collect(grid,result.hit);else if(lives>0)lives--;
    const finished=(!result.hit.length&&lives<=0)||total>=cap;
    rounds.push(snapshot(grid,open,'bonus',payout,result.hit,{finished}));if(finished)break;
  }
  total=Math.min(Math.round(total*100)/100,cap);
  return{game:'ice_slot',rounds,payout:total,totalWin:total,freeAward:0};
}

function luckyImpSlotOutcome(stake: number, isFree: boolean) {
 const ids=['a','b','c','d','e','f','g','h','i','j','W','Z','S'];
 const weights=[18,18,16,16,14,13,12,11,9,7,2.5,1.8,1.2];
 const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
 const pick=()=>{let n=random()*weights.reduce((a,b)=>a+b,0);for(let i=0;i<weights.length;i++){n-=weights[i];if(n<0)return ids[i]}return ids[0]};
 const generate=()=>Array.from({length:5},()=>Array.from({length:5},()=>{const id=pick();const x=id==='Z'?1+Math.floor(random()*4):0;return {id,x}}));
 const paylines=('00000 11111 22222 33333 44444 01210 43234 12321 32123 02420 42024 01234 43210 00100 44344 11011 33433 10001 34443 21012 23432 13131 31313 20202 24242').split(' ');
 const pays:Record<string,number[]>={a:[0,0,.2,.5,1],b:[0,0,.2,.5,1],c:[0,0,.25,.6,1.2],d:[0,0,.25,.6,1.2],e:[0,0,.3,.8,1.5],f:[0,0,.4,1,2],g:[0,0,.5,1.2,2.5],h:[0,0,.8,2,4],i:[0,0,1.5,4,8],j:[0,0,2.5,6,12]};
 const makeSpin=(free:boolean)=>{
 const board=generate();
 const treasure=board.flat().filter(cell=>cell.id==='S').length;
 const treasures=board.flatMap((column:any[],col:number)=>column.map((cell:any,row:number)=>cell.id==='S'?[col,row]:null).filter((value:any)=>value!==null));
 const freeAward=!free?(treasure>=5?20:treasure===4?15:treasure===3?10:0):(treasure>=5?25:treasure===4?15:treasure>=3?10:0);
 const lines:Array<{line:number;count:number;win:number;winCells:number[][]}>=[];
 let lineWin=0;
 for(let lineIndex=0;lineIndex<paylines.length;lineIndex++){
  const rows=paylines[lineIndex].split('').map(Number);
  let symbol='';
  const ordered:number[][]=[];
  for(let col=0;col<5;col++){
   const cell=board[col][rows[col]],id=String(cell.id);
    if(id==='S')break;
    if(id==='Z')continue;
   if(!symbol&&id==='W')continue;
   if(!symbol)symbol=id;
   if(id===symbol||id==='W'||id==='Z')ordered.push([col,rows[col]]);
   else break;
  }
  if(!symbol){
   for(let col=0;col<5;col++){const id=String(board[col][rows[col]].id);if(id==='W'){ordered.push([col,rows[col]]);symbol='W'}else break}
  }
  const count=ordered.length;
  if(count>=3){
   const resolved=symbol==='W'?'a':symbol;
   const amount=Math.round(stake*(pays[resolved]?.[count]||0)*100)/100;
   if(amount>0){lines.push({line:lineIndex,count,win:amount,winCells:ordered});lineWin+=amount;}
  }
 }
 const wildMultiplier=board.flat().reduce((sum,cell)=>sum+(cell.id==='Z'?Number(cell.x||0):0),0);
 const win=Math.min(Math.round((lineWin*(free&&wildMultiplier?1+wildMultiplier*.25:1))*100)/100,stake*5000);
 return {grid:board,lines,converted:[],treasures,win,multiplier:free&&wildMultiplier>0?1+wildMultiplier*.25:1,freeLeft:freeAward,freeAwarded:freeAward};
 };
 const first=makeSpin(isFree);
 const freeAward=first.freeAwarded;
 const freeCount=Math.min(25,freeAward);
 const frees=Array.from({length:freeCount},()=>makeSpin(true));
 const totalWin=Math.min(Math.round((first.win+frees.reduce((sum,spin)=>sum+spin.win,0))*100)/100,stake*5000);
 return {spins:[first,...frees],freeAward,freeLeft:freeAward,payout:totalWin,totalWin,grid:first.grid,lines:first.lines,converted:[]};
}

function sandTempleSlotRound(stake: number, isFree: boolean, startingOrbTotal: number) {
  const symbols = [
    { weight: 20, pays: [0.25, 0.75, 2] },
    { weight: 19, pays: [0.4, 0.9, 4] },
    { weight: 18, pays: [0.5, 1, 5] },
    { weight: 16, pays: [0.8, 1.2, 8] },
    { weight: 14, pays: [1, 1.5, 10] },
    { weight: 11, pays: [1.5, 2, 12] },
    { weight: 10, pays: [2, 5, 15] },
    { weight: 8, pays: [2.5, 10, 25] },
    { weight: 6, pays: [10, 25, 50] },
  ];
  const orbs = [[2,90],[5,25],[10,12],[20,7],[50,3.5],[100,1.5],[250,.5],[500,.2],[1000,.05]] as const;
  const SCATTER = 9, ORB = 10;
  const table = [...symbols.map((symbol,index)=>[index,symbol.weight] as [number,number]),[SCATTER,3],[ORB,1.125]] as [number,number][];
  const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
  const pick = (items: readonly (readonly [number,number])[] | [number,number][]) => {
    let value = random() * items.reduce((sum,item)=>sum+item[1],0);
    for (const [result,weight] of items) { value -= weight; if (value < 0) return result; }
    return items[items.length-1][0];
  };
  const cell = () => { const type=pick(table); return {t:type,m:type===ORB?pick(orbs):0}; };
  const grid = () => Array.from({length:6},()=>Array.from({length:5},cell));
  const round = (free:boolean,orbStart:number) => {
    let current=grid(),base=0,orbTotal=orbStart;
    const steps:Array<{g:{t:number;m:number}[][];hit?:number[]}>= [{g:current}];
    for (;;) {
      const counts=Array(9).fill(0);current.flat().forEach(item=>{if(item.t<9)counts[item.t]++;});
      const hit=counts.map((count,index)=>count>=8?index:-1).filter(index=>index>=0);
      if(!hit.length)break;
      hit.forEach(index=>{base+=symbols[index].pays[counts[index]>=12?2:counts[index]>=10?1:0];});
      steps[steps.length-1].hit=hit;
      current=current.map(column=>{const kept=column.filter(item=>!hit.includes(item.t));return[...Array.from({length:5-kept.length},cell),...kept];});
      steps.push({g:current});
    }
    const orbValue=current.flat().reduce((sum,item)=>sum+item.m,0);
    let multiplier=1;
    if(base&&orbValue){if(free){orbTotal+=orbValue;multiplier=orbTotal;}else multiplier=orbValue;}
    return {steps,win:base*multiplier,mult:multiplier,sc:current.flat().filter(item=>item.t===SCATTER).length,orbTotal};
  };
  if(!Number.isFinite(stake)||stake<=0||!Number.isFinite(startingOrbTotal)||startingOrbTotal<0)throw new Error('invalid sand temple spin');
  return round(isFree,startingOrbTotal);
}

function mahjongSlotOutcome(stake: number, isFree: boolean) {
  const scatter=9,wild=10,weights=[9,10,11,12,13,14,15,15,15,2.2];
  const pays=[[.3,.8,2],[.25,.6,1.5],[.2,.5,1.2],[.15,.4,1],[.1,.3,.8],[.1,.25,.6],[.08,.2,.5],[.08,.2,.5],[.08,.2,.5]];
  const multipliers=isFree?[2,4,6,10]:[1,2,3,5],totalWeight=weights.reduce((a,b)=>a+b,0);
  const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
  const pick=()=>{let n=random()*totalWeight;for(let i=0;i<weights.length;i++){n-=weights[i];if(n<0)return i;}return 0;};
  const newTile=(column:number,below:number|null)=>{let id=below!==null&&below<scatter&&random()<.38?below:pick();return{id,gold:column>0&&column<4&&id<scatter&&random()<(isFree?.22:.1)};};
  let cells=Array.from({length:5},(_,column)=>{const col=Array.from({length:5},()=>({id:0,gold:false}));for(let row=4;row>=0;row--)col[row]=newTile(column,row<4?col[row+1].id:null);return col;});
  const boards:Array<{grid:number[][];gold:boolean[][];payout:number;winCells:number[][]}>=[];
  let payout=0,step=0;
  const snapshot=()=>({grid:cells.map(col=>col.map(t=>t.id)),gold:cells.map(col=>col.map(t=>t.gold))});
  for(let cascade=0;cascade<12;cascade++){
    const wins=new Set<string>();let amount=0;
    for(let symbol=0;symbol<scatter;symbol++){
      let ways=1,columns=0;const found:string[]=[];
      for(let column=0;column<5;column++){
        const matches:number[]=[];cells[column].forEach((tile,row)=>{if(tile.id===symbol||tile.id===wild)matches.push(row);});
        if(!matches.length)break;columns++;ways*=matches.length;matches.forEach(row=>found.push(`${column}:${row}`));
      }
      if(columns>=3)amount+=pays[symbol][Math.min(columns-3,2)]*ways*.347*stake*multipliers[Math.min(step,3)];
      if(columns>=3)found.forEach(cell=>wins.add(cell));
    }
    if(amount<=0){boards.push({...snapshot(),payout:0,winCells:[]});break;}
    amount=Math.min(Math.round(amount*100)/100,Math.round(stake*5000*100)/100-payout);
    if(amount<=0)break;
    payout=Math.round((payout+amount)*100)/100;
    boards.push({...snapshot(),payout:amount,winCells:[...wins].map(cell=>cell.split(':').map(Number))});
    cells=cells.map((col,column)=>{
      const kept: {id:number;gold:boolean}[]=[];
      col.forEach((tile,row)=>{if(!wins.has(`${column}:${row}`))kept.push(tile);else if(tile.gold)kept.push({id:wild,gold:false});});
      const fill:{id:number;gold:boolean}[]=[];while(fill.length+kept.length<5){const below=fill.length?fill[fill.length-1].id:(kept[0]?.id??null);fill.push(newTile(column,below));}
      return [...fill,...kept];
    });
    step=Math.min(3,step+1);
    if(payout>=stake*5000)break;
  }
  const scatterCount=cells.flat().filter(tile=>tile.id===scatter).length;
  const freeAward=payout<stake*5000&&scatterCount>=3?10+(scatterCount-3)*2:0;
  return {grid:boards[0]?.grid||snapshot().grid,boards,payout,freeAward};
}
function bingoStats(numbers: number[]) {
  const big = numbers.filter(n => n >= 41).length, small = numbers.length-big, odd = numbers.filter(n=>n%2).length, even=numbers.length-odd;
  return { bigSmall: big>=13?'å¤§':small>=13?'å°':'å’Œ', oddEven: odd>=13?'å•':even>=13?'åŒ':'å’Œ', superNum: numbers[19] };
}
const redWave=new Set([1,2,7,8,12,13,18,19,23,24,29,30,34,35,40,45,46]);
const blueWave=new Set([3,4,9,10,14,15,20,25,26,31,36,37,41,42,47,48]);
const zodiac=['é©¬','è›‡','é¾™','å…”','è™Ž','ç‰›','é¼ ','çŒª','ç‹—','é¸¡','çŒ´','ç¾Š'];
function calculatePayout(game: string, bet: any, raw: any) {
  const target=String(bet.target),type=String(bet.bet_type),amount=Number(bet.amount),odds=Number(bet.odds);
  let multiplier=0,refund=false;
  if(game==='roulette') { const picks=target.split(',').map(Number); if(type==='roulette_spot'&&picks.includes(Number(raw))) multiplier=odds; }
  else if(game==='sicbo') {
    const dice=(raw||[]).map(Number),sum=dice.reduce((a:number,n:number)=>a+n,0),counts=new Map<number,number>();
    if(type==='sicbo_bet'&&dice.length===3&&dice.every((n:number)=>Number.isInteger(n)&&n>=1&&n<=6)) {
      dice.forEach((n:number)=>counts.set(n,(counts.get(n)||0)+1));
      const triple=dice[0]===dice[1]&&dice[1]===dice[2];
      if((target==='small'&&!triple&&sum>=4&&sum<=10)||(target==='big'&&!triple&&sum>=11&&sum<=17)||(target==='odd'&&!triple&&sum%2===1)||(target==='even'&&!triple&&sum%2===0))multiplier=odds;
      else if(target==='any_triple'&&triple)multiplier=odds;
      else if(/^triple_[1-6]$/.test(target)&&triple&&Number(target.slice(7))===dice[0])multiplier=odds;
      else if(/^sum_(\d{1,2})$/.test(target)&&Number(target.slice(4))===sum)multiplier=odds;
      else if(/^single_[1-6]$/.test(target))multiplier=counts.get(Number(target.slice(7)))||0;
    }
  }
  else if(game==='baccarat') { const winner=String(raw?.winner||''), pp=Boolean(raw?.playerPair), bp=Boolean(raw?.bankerPair); if(type==='baccarat_spot'&&(target===winner||(target==='pp'&&pp)||(target==='bp'&&bp))) multiplier=odds; else if(type==='baccarat_spot'&&winner==='tie'&&(target==='player'||target==='banker')) refund=true; }
  else if(game==='bingo') { const nums=(raw||[]).map(Number),set=new Set(nums),st=bingoStats(nums); if(type==='bingo_star'){const picks=target.split(',').map(Number),hits=picks.filter(n=>set.has(n)).length;multiplier=bingoStar[String(picks.length)]?.[String(hits)]||0;} else if(type==='bingo_super'&&Number(target)===st.superNum)multiplier=48;else if(type==='bingo_bs'&&target===st.bigSmall)multiplier=6;else if(type==='bingo_oe'&&target===st.oddEven)multiplier=6; }
  else if(game==='l539') { const nums=(raw||[]).map(Number),sum=nums.reduce((a,n)=>a+n,0);if(type==='l539_sum'){if(sum===100)refund=true;else if((target==='æ€»å¤§'&&sum>100)||(target==='æ€»å°'&&sum<100)||(target==='æ€»å•'&&sum%2)||(target==='æ€»åŒ'&&sum%2===0))multiplier=1.95;}else{const picks=target.split(',').map(Number),hits=picks.filter(n=>nums.includes(n)).length;if(type==='l539_car'&&hits===1)multiplier=7.35;if(type==='l539_star2'&&hits===2)multiplier=69;if(type==='l539_star3'&&hits===3)multiplier=840;if(type==='l539_noHit5'&&hits===0)multiplier=1.94;} }
  else if(game==='digit09') { const n=Number(raw);if(type==='d09_exact'&&Number(target)===n)multiplier=9.5;if(type==='d09_kill'&&Number(target)!==n)multiplier=1.06;if(type==='d09_bigSmall'&&((target==='å¤§'&&n>=5)||(target==='å°'&&n<=4)))multiplier=1.98;if(type==='d09_oddEven'&&((target==='å•'&&n%2)||(target==='åŒ'&&n%2===0)))multiplier=1.98;if(type==='d09_pairAny'&&target.split(',').map(Number).includes(n))multiplier=4.75; }
  else if(game==='ca28') { const nums=(raw||[]).map(Number),sum=nums.reduce((a,n)=>a+n,0),bs=sum>=14?'å¤§':'å°',oe=sum%2?'å•':'åŒ';if(type==='ca28_sum'&&Number(target)===sum)multiplier=odds;if(type==='ca28_bigSmall'&&target===bs)multiplier=odds;if(type==='ca28_oddEven'&&target===oe)multiplier=odds;if(type==='ca28_combo'&&target===`${bs}${oe}`)multiplier=odds; }
  else if(game==='pk10') { const ranks=(raw?.ranks||[]).map(Number);if(type==='pk10_position'){const [p,c]=target.split(':').map(Number);if(ranks[p-1]===c)multiplier=odds;}else if(type==='pk10_top2'){const picks=target.split(',').map(Number);if(picks.length===2&&picks.every(n=>ranks.slice(0,2).includes(n)))multiplier=odds;}else if(type==='pk10_sum'&&Number(target)===ranks[0]+ranks[1])multiplier=odds;else if(type==='pk10_dt'){const [p,side]=target.split(':'),i=Number(p)-1;if(side===(ranks[i]>ranks[9-i]?'é¾™':'è™Ž'))multiplier=odds;} }
  else if(game==='horse_racing') { const order=(raw?.order||[]).map(Number),picks=target.split(',').map(Number);if((type==='win'||type==='first')&&picks.length===1&&picks[0]===order[0])multiplier=odds;if(type==='second'&&picks.length===1&&picks[0]===order[1])multiplier=odds;if(type==='third'&&picks.length===1&&picks[0]===order[2])multiplier=odds;if(type==='exacta'&&picks.length===2&&picks[0]===order[0]&&picks[1]===order[1])multiplier=odds;if(type==='trifecta'&&picks.length===3&&picks.every((n,i)=>n===order[i]))multiplier=odds; }
  else if(game==='marksix') {
    const normal=(raw?.normal||[]).map(Number),special=Number(raw?.special),all=[...normal,special],sum=all.reduce((a,n)=>a+n,0),wave=redWave.has(special)?'çº¢æ³¢':blueWave.has(special)?'è“æ³¢':'ç»¿æ³¢',animal=zodiac[(special-1)%12],digitSum=Math.floor(special/10)+special%10,tail=special%10;
    let win=false;
    if(type==='tema'&&Number(target)===special)win=true;
    if(type==='normalHit'&&normal.includes(Number(target)))win=true;
    if(type==='wave'&&target===wave)win=true;
    if(type==='zodiac'&&target===animal)win=true;
    if(type==='combo2'){const picks=target.split(',').map(Number);if(picks.length===2&&picks.every(n=>all.includes(n)))win=true;}
    if(type==='totalSides'){if(sum===175)refund=true;else if((target==='æ€»å¤§'&&sum>175)||(target==='æ€»å°'&&sum<175)||(target==='æ€»å•'&&sum%2)||(target==='æ€»åŒ'&&sum%2===0))win=true;}
    if(type==='twoSides'){if(special===49)refund=true;else if((target==='ç‰¹å¤§'&&special>=25)||(target==='ç‰¹å°'&&special<=24)||(target==='ç‰¹å•'&&special%2)||(target==='ç‰¹åŒ'&&special%2===0)||(target==='åˆå•'&&digitSum%2)||(target==='åˆåŒ'&&digitSum%2===0)||(target==='å°¾å¤§'&&tail>=5)||(target==='å°¾å°'&&tail<=4))win=true;}
    multiplier=win?odds:0;
  }
  const payout=refund?amount:multiplier?Number((amount*multiplier).toFixed(2)):0;
  return { id:String(bet.id), status:refund?'REFUND':multiplier?'WIN':'LOSS', payout:game==='digit09'?Math.min(payout,20000):payout };
}
function secureBaccaratResult() {
  const ranks=['A','2','3','4','5','6','7','8','9','10','J','Q','K'], suits=['♠','♥','♦','♣'];
  const cards:any[]=[]; for(let deck=0;deck<8;deck++) for(const s of suits) for(const r of ranks) cards.push({r,s});
  const rand=(limit:number)=>{const a=new Uint32Array(1),cap=Math.floor(0x100000000/limit)*limit;do{crypto.getRandomValues(a)}while(a[0]>=cap);return a[0]%limit;};
  for(let i=cards.length-1;i>0;i--){const j=rand(i+1);[cards[i],cards[j]]=[cards[j],cards[i]];}
  const value=(c:any)=>c.r==='A'?1:['10','J','Q','K'].includes(c.r)?0:Number(c.r);
  const total=(hand:any[])=>hand.reduce((sum,c)=>sum+value(c),0)%10;
  const player=[cards.pop(),cards.pop()], banker=[cards.pop(),cards.pop()];
  let pv=total(player),bv=total(banker);
  if(pv<8&&bv<8){let p3:number|null=null;if(pv<=5){const c=cards.pop();player.push(c);p3=value(c);pv=total(player);}const draw=p3===null?bv<=5:bv<=2?true:bv===3?p3!==8:bv===4?p3>=2&&p3<=7:bv===5?p3>=4&&p3<=7:bv===6?p3===6||p3===7:false;if(draw){banker.push(cards.pop());bv=total(banker);}}
  return {player,banker,playerTotal:pv,bankerTotal:bv,winner:pv>bv?'player':bv>pv?'banker':'tie',playerPair:player[0].r===player[1].r,bankerPair:banker[0].r===banker[1].r};
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  if (!url || !key) return reply(500, { error: 'ä¼šå‘˜æœåŠ¡æœªé…ç½®' });
  try {
    const body = await req.json(), action = text(body.action, 40), username = text(body.username, 64), password = String(body.password || '');
    if (action === 'admin_review_transaction') {
      if (!adminPassword || String(body.adminPassword || '') !== adminPassword) return reply(401, { error: 'ç®¡ç†å‘˜èº«ä»½éªŒè¯å¤±è´¥' });
      const { data, error } = await db.rpc('member_review_transaction', { p_id: text(body.id, 100), p_approve: body.approve === true });
      if (error) return reply(400, { error: 'äº¤æ˜“å®¡æ ¸æœªå®Œæˆ' });
      return reply(200, { ok: true, balance: Number(data?.[0]?.balance || 0), username: data?.[0]?.username, status: data?.[0]?.status });
    }
    if (action === 'admin_adjust_balance') {
      if (!adminPassword || String(body.adminPassword || '') !== adminPassword) return reply(401, { error: 'ç®¡ç†å‘˜èº«ä»½éªŒè¯å¤±è´¥' });
      const target = text(body.targetUsername, 64), amount = Number(body.amount), reference = text(body.reference, 120);
      if (!target || !Number.isFinite(amount) || amount === 0 || !reference) return reply(400, { error: 'ä½™é¢è°ƒæ•´èµ„æ–™æ— æ•ˆ' });
      const { data, error } = await db.rpc('member_apply_balance', { p_username: target, p_amount: amount, p_entry_type: 'admin_adjustment', p_reference: reference, p_metadata: { note: text(body.note, 200) } });
      if (error) return reply(400, { error: error.message.includes('insufficient') ? 'ä½™é¢ä¸è¶³' : 'ä½™é¢è°ƒæ•´å¤±è´¥' });
      return reply(200, { ok: true, balance: Number(data?.[0]?.balance || 0) });
    }
    if (action === 'admin_list_balances') {
      if (!adminPassword || String(body.adminPassword || '') !== adminPassword) return reply(401, { error: 'ç®¡ç†å‘˜èº«ä»½éªŒè¯å¤±è´¥' });
      const payload = await legacyPayload();
      let migrated = 0;
      let scrubbed = false;
      let mirrorChanged = false;
      const { data: knownAccounts, error: accountsError } = await db.from('member_accounts').select('username');
      if (accountsError) throw accountsError;
      const known = new Set((knownAccounts || []).map((row: any) => String(row.username)));
      for (const [name, legacy] of Object.entries(payload.users || {}) as [string, any][]) {
        if (!name || payload.deletedUsers?.[name] || !legacy || typeof legacy !== 'object') continue;
        if (known.has(name)) { if (Object.hasOwn(legacy, 'password')) { delete legacy.password; scrubbed = true; } continue; }
        const oldPassword = String(legacy.password || '');
        if (!oldPassword || oldPassword.length > 256) continue;
        const salt = randomToken();
        const profile = Object.fromEntries(Object.entries(legacy).filter(([k]) => !['password', 'balance'].includes(k)));
        const { error } = await db.from('member_accounts').insert({ username: name, password_salt: salt, password_hash: await passwordHash(oldPassword, salt), profile, balance: Math.max(0, Number(legacy.balance) || 0) });
        if (error && !String(error.code || '').startsWith('23')) throw error;
        if (!error) known.add(name);
        delete legacy.password;
        scrubbed = true;
        migrated += error ? 0 : 1;
      }
      const pendingTransactions = (Array.isArray(payload.transactions) ? payload.transactions : [])
        .filter((tx: any) => tx && String(tx.status || '').toUpperCase() === 'PENDING' && ['DEPOSIT','WITHDRAW'].includes(String(tx.type || '').toUpperCase()) && Number(tx.amount) > 0 && tx.id && payload.users?.[tx.user])
        .map((tx: any) => ({ id: String(tx.id), username: String(tx.user), transaction_type: String(tx.type).toUpperCase(), amount: Number(tx.amount), status: 'PENDING', details: tx }));
      if (pendingTransactions.length) {
        const { error } = await db.from('member_transactions').upsert(pendingTransactions, { onConflict: 'id', ignoreDuplicates: true });
        if (error) throw error;
      }
      const { data: serverTransactions, error: transactionsError } = await db.from('member_transactions').select('id,username,transaction_type,amount,status,details,created_at');
      if (transactionsError) throw transactionsError;
      const transactions = Array.isArray(payload.transactions) ? [...payload.transactions] : [];
      for (const row of serverTransactions || []) {
        const id = String(row.id), index = transactions.findIndex((tx: any) => String(tx?.id) === id);
        const merged = { ...(row.details || {}), ...(index >= 0 ? transactions[index] : {}), id, user: row.username, type: row.transaction_type, amount: Number(row.amount), status: row.status, time: (index >= 0 ? transactions[index].time : null) || row.created_at };
        if (index < 0) { transactions.unshift(merged); mirrorChanged = true; }
        else if (String(transactions[index].status || '') !== String(row.status || '')) { transactions[index] = merged; mirrorChanged = true; }
      }
      if (mirrorChanged) payload.transactions = transactions;
      if (scrubbed || mirrorChanged) await savePayload(payload);
      const { data, error } = await db.from('member_accounts').select('username,balance');
      if (error) throw error;
      return reply(200, { ok: true, migrated, balances: Object.fromEntries((data || []).map((row: any) => [row.username, Number(row.balance)])) });
    }
    if (action === 'admin_update_odds') {
      if (!adminPassword || String(body.adminPassword || '') !== adminPassword) return reply(401, { error: 'ç®¡ç†å‘˜èº«ä»½éªŒè¯å¤±è´¥' });
      const allowed = new Set(['tema','normalHit','twoSides','totalSides','wave','zodiac','combo2']);
      const odds = body.odds && typeof body.odds === 'object' ? body.odds : {};
      const rows = Object.entries(odds).filter(([name]) => allowed.has(name)).map(([odds_key, value]) => ({ odds_key, odds_value: Number(value), updated_at: new Date().toISOString() }));
      if (rows.length !== allowed.size || rows.some((row: any) => !Number.isFinite(row.odds_value) || row.odds_value <= 0 || row.odds_value > 1000000)) return reply(400, { error: 'èµ”çŽ‡æ— æ•ˆ' });
      const { error } = await db.from('member_game_odds').upsert(rows, { onConflict: 'odds_key' });
      if (error) throw error;
      return reply(200, { ok: true });
    }
    if (action === 'auth') {
      if (!username || !password || password.length > 256) return reply(400, { error: 'è´¦å·æˆ–å¯†ç æ— æ•ˆ' });
      if (body.mode === 'register' && password.length < 6) return reply(400, { error: '注册密码至少需要6位' });
      const { data: blocked, error: blockError } = await db.from('deleted_member_accounts').select('username').eq('username', username).maybeSingle();
      if (blockError) throw blockError;
      if (blocked) return reply(403, { error: 'è¯¥è´¦å·å·²åœç”¨' });
      const payload = await legacyPayload(), legacy = payload.users?.[username];
      const { data: oddsRows, error: oddsError } = await db.from('member_game_odds').select('odds_key,odds_value');
      if (oddsError) throw oddsError;
      const secureOdds = Object.fromEntries((oddsRows || []).map((row: any) => [row.odds_key, Number(row.odds_value)]));
      if (payload.deletedUsers?.[username]) return reply(403, { error: 'è¯¥è´¦å·å·²åœç”¨' });
      const { data: account } = await db.from('member_accounts').select('password_salt,password_hash,balance,profile').eq('username', username).maybeSingle();
      if (body.mode === 'register') {
        if (legacy || account) return reply(409, { error: 'è´¦å·å·²å­˜åœ¨' });
        const phone = text(body.phone, 32);
        if (!/^\+?[\d\s().-]{6,24}$/.test(phone)) return reply(400, { error: '请填写有效手机号码' });
        const salt = randomToken(), inviteCode = text(body.inviteCode, 40).toUpperCase();
        const matchedAgent = inviteCode ? Object.values(payload.agents || {}).find((agent: any) => String(agent?.inviteCode || '').toUpperCase() === inviteCode) as any : null;
        const profile = { role: 'VIP1', email: text(body.email, 254), phone, regTime: new Date().toLocaleString('sv-SE').replace('T', ' '), firstDepositBonusEligible: true, inviteCode, inviterAgentTgId: matchedAgent?.tgId || '' };
        const { error } = await db.from('member_accounts').insert({ username, password_salt: salt, password_hash: await passwordHash(password, salt), profile, balance: 0 });
        if (error) return reply(409, { error: 'è´¦å·å·²å­˜åœ¨æˆ–æ³¨å†Œå¤±è´¥' });
        payload.users = { ...(payload.users || {}), [username]: { ...profile, balance: 0, updatedAt: Date.now() } };
        if (matchedAgent) { matchedAgent.members = Array.isArray(matchedAgent.members) ? matchedAgent.members : []; if (!matchedAgent.members.includes(username)) matchedAgent.members.push(username); }
        try { await savePayload(payload); } catch (mirrorError) { console.error('account registration sync failed', mirrorError); }
      } else {
        if (!['login', 'session'].includes(body.mode)) return reply(400, { error: 'ç™»å½•æ–¹å¼æ— æ•ˆ' });
        if (account) {
          if (await passwordHash(password, account.password_salt) !== account.password_hash) return reply(401, { error: 'è´¦å·æˆ–å¯†ç é”™è¯¯' });
        } else {
          if (!legacy || String(legacy.password || '') !== password) return reply(401, { error: 'è´¦å·æˆ–å¯†ç é”™è¯¯' });
          const salt = randomToken(), profile = Object.fromEntries(Object.entries(legacy).filter(([k]) => !['password', 'balance'].includes(k)));
          const { error } = await db.from('member_accounts').insert({ username, password_salt: salt, password_hash: await passwordHash(password, salt), profile, balance: Number(legacy.balance || 0) });
          if (error) throw error;
          delete legacy.password;
          try { await savePayload(payload); } catch (mirrorError) { console.error('legacy password migration sync failed', mirrorError); }
        }
      }
      const pendingLegacyBets=(payload.bets||[]).filter((bet:any)=>bet&&bet.user===username&&bet.status==='PENDING'&&bet.id&&Number(bet.issue)>0&&Number(bet.amount)>0);
      if(pendingLegacyBets.length){
        const imported=pendingLegacyBets.map((bet:any)=>{const game=['marksix','bingo','l539','digit09','ca28','pk10','horse_racing'].includes(String(bet.game))?String(bet.game):'marksix',type=String(bet.type||''),target=String(bet.target??''),amount=Number(bet.amount);return{id:String(bet.id),username,game,issue:Number(bet.issue),bet_type:type,target,odds:expectedOdds(game,type,target,secureOdds)||1,amount,request_id:`legacy-${String(bet.id)}`,legacy:true,created_at:bet.createdAt?new Date(Number(bet.createdAt)).toISOString():new Date().toISOString()};});
        const {error:importError}=await db.from('member_game_bets').upsert(imported,{onConflict:'id',ignoreDuplicates:true});
        if(importError)throw importError;
      }
      const { data: confirmed, error } = await db.from('member_accounts').select('balance,profile').eq('username', username).single();
      if (error) throw error;
      return reply(200, { ok: true, token: await issueSession(username), username, balance: Number(confirmed.balance), profile: confirmed.profile || {} });
    }

    const token = text(req.headers.get('x-member-token'), 256);
    if (!token) return reply(401, { error: '会员会话已失效，请重新登录' });
    const { data: session } = await db.from('member_sessions').select('username').eq('token_hash', await digest(token)).gt('expires_at', new Date().toISOString()).maybeSingle();
    if (!token || !session || (username && username !== session.username)) return reply(401, { error: 'ä¼šå‘˜ä¼šè¯å·²å¤±æ•ˆï¼Œè¯·é‡æ–°ç™»å½•' });
    const member = session.username;
    if (action === 'mines_wager' || action === 'mines_cashout') {
      const game = text(body.game, 32), requestId = text(body.requestId, 80);
      const amount = Number(body.amount), mines = Number(body.mines || 0), safe = Number(body.safe || 0);
      if (!['caishen_mines', 'mines_battle', 'tomboom'].includes(game) || !/^[0-9a-f-]{36}$/i.test(requestId)) return reply(400, { error: '游戏请求无效' });
      if (action === 'mines_wager' && (!Number.isFinite(amount) || amount < (game === 'tomboom' ? 1 : 10) || amount > (game === 'tomboom' ? 100 : 10000) || !Number.isInteger(mines) || mines < 1 || mines > 24)) return reply(400, { error: '下注金额或地雷数无效' });
      if (action === 'mines_cashout' && (!Number.isFinite(amount) || amount < 0 || amount > 50000000 || !Number.isInteger(mines) || mines < 1 || mines > 24 || !Number.isInteger(safe) || safe < 1 || safe > 25-mines)) return reply(400, { error: '收款金额无效' });
      const { data, error } = await db.rpc('member_mines_transaction', { p_username: member, p_game: game, p_request_id: requestId, p_action: action === 'mines_wager' ? 'wager' : 'cashout', p_amount: amount, p_mines: mines, p_safe: safe });
      if (error) { const message = String(error.message || ''); if (message.includes('insufficient balance')) return reply(409, { error: '余额不足' }); if (message.includes('round already') || message.includes('round not found')) return reply(409, { error: '本局状态已变化，请刷新后重试' }); throw error; }
      return reply(200, data || {});
    }
    if (action === 'sand_temple_slot_state') {
      const {error:insertError}=await db.from('member_sand_temple_slot_state').upsert({username:member},{onConflict:'username',ignoreDuplicates:true});
      if(insertError)throw insertError;
      const {data,error}=await db.from('member_sand_temple_slot_state').select('free_spins,free_bet,orb_total').eq('username',member).single();
      if(error)throw error;
      return reply(200,{ok:true,freeSpins:Number(data.free_spins||0),freeBet:Number(data.free_bet||0),orbTotal:Number(data.orb_total||0)});
    }
    if (action === 'sand_temple_slot_spin') {
      const requestId=text(body.requestId,80),stake=Number(body.stake),buy=body.buy===true;
      const allowedStakes=[0.2,0.4,1,2,5,10,20,50,100];
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)||!allowedStakes.includes(stake))return reply(400,{error:'沙暴神殿下注金额或请求编号无效'});
      const {error:insertError}=await db.from('member_sand_temple_slot_state').upsert({username:member},{onConflict:'username',ignoreDuplicates:true});
      if(insertError)throw insertError;
      const {data:state,error:stateError}=await db.from('member_sand_temple_slot_state').select('free_spins,free_bet,orb_total').eq('username',member).single();
      if(stateError)throw stateError;
      const expectedFreeSpins=Number(state.free_spins||0),expectedOrbTotal=Number(state.orb_total||0),isFree=expectedFreeSpins>0;
      if(isFree&&buy)return reply(409,{error:'免费游戏进行中，暂不能购买免费游戏'});
      const effectiveStake=isFree?Number(state.free_bet||0):stake;
      if(!Number.isFinite(effectiveStake)||effectiveStake<=0)return reply(409,{error:'沙暴神殿免费游戏状态异常，请刷新后重试'});
      let round: ReturnType<typeof sandTempleSlotRound>;
      if(buy){do{round=sandTempleSlotRound(effectiveStake,false,0)}while(round.sc<4||round.steps.length>1);}
      else round=sandTempleSlotRound(effectiveStake,isFree,isFree?expectedOrbTotal:0);
      const freeAward=buy?15:isFree?(round.sc>=3?5:0):(round.sc>=4?15:0);
      const payout=Number((round.win*effectiveStake).toFixed(2));
      const outcome={round,freeAward,freeSpin:isFree,spinStake:effectiveStake,buyFreeGame:buy,orbTotal:round.orbTotal};
      const {data:played,error:playError}=await db.rpc('member_play_sand_temple_slot',{
        p_username:member,p_request_id:requestId,p_stake:isFree?0:stake,p_payout:payout,p_free_award:freeAward,
        p_is_free:isFree,p_is_buy:buy,p_expected_free_spins:expectedFreeSpins,p_expected_orb_total:expectedOrbTotal,
        p_orb_total:Number(round.orbTotal||0),p_outcome:outcome,
      });
      if(playError){const message=String(playError.message||'');if(message.includes('insufficient balance'))return reply(409,{error:'余额不足'});if(message.includes('sand temple state changed')||message.includes('free spin unavailable'))return reply(409,{error:'游戏状态已变化，请刷新后重试'});throw playError;}
      const confirmed=played.outcome||outcome;
      return reply(200,{...played,round:confirmed.round||round,payout:Number(played.payout??payout),freeAward:Number(confirmed.freeAward||0),freeSpin:Boolean(confirmed.freeSpin??isFree),spinStake:Number(confirmed.spinStake??effectiveStake),freeSpins:Number(played.freeSpins??0)});
    }
    if (action === 'ufo_slot_session') {
      const { data, error }=await db.from('member_accounts').select('balance,profile').eq('username',member).single();
      if(error)throw error;
      return reply(200,{ok:true,balance:Number(data.balance),sizes:[0.2,0.4,0.6,0.8,1,2,3,5,8,10,20,30,50,80,100]});
    }
    if (action === 'ufo_slot_history') {
      const {data,error}=await db.from('member_slot_spins').select('request_id,stake,payout,outcome,balance_after,created_at').eq('username',member).order('created_at',{ascending:false}).limit(30);
      if(error)throw error;
      return reply(200,{ok:true,items:(data||[]).map((row:any)=>({time:row.created_at,bet:Number(row.stake||0),win:Number(row.payout||0)}))});
    }
    if (action === 'lucky_imp_slot_session') {
      const { data, error } = await db.from('member_accounts').select('balance,profile').eq('username', member).single();
      if (error) throw error;
      return reply(200, { ok:true, balance:Number(data.balance), sizes:[0.2,0.5,1,1.5,2,3,5,7.5,10,15,20,25,50,75,100], multipliers:[1], buyX:100, buyMax:10, paytable: {} });
    }
    if (action === 'lucky_imp_slot_history') {
      const { data, error } = await db.from('member_slot_spins').select('request_id,stake,payout,outcome,balance_after,created_at').eq('username', member).order('created_at',{ascending:false}).limit(30);
      if (error) throw error;
      return reply(200,{ok:true,items:(data||[]).map((row:any)=>({time:row.created_at,bet:Number(row.stake||0),win:Number(row.payout||0)}))});
    }
    if (action === 'ufo_slot_spin') {
      const requestId=text(body.requestId,80), stake=Number(body.stake);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)||![0.2,0.4,0.6,0.8,1,2,3,5,8,10,20,30,50,80,100].includes(stake))return reply(400,{error:'UFO下注参数无效'});
      const {data:slotState,error:stateError}=await db.from('member_slot_state').select('free_spins,free_bet,multiplier_step').eq('username',member).maybeSingle();
      if(stateError)throw stateError;
      const isFree=Number(slotState?.free_spins||0)>0,effectiveStake=isFree?Number(slotState?.free_bet||0):stake;
      if(!Number.isFinite(effectiveStake)||effectiveStake<=0)return reply(409,{error:'免费旋转状态异常，请刷新后重试'});
      const outcome=ufoSlotOutcome(effectiveStake,isFree);
      const nextStep=isFree?Number(slotState?.multiplier_step||0):0;
      const savedOutcome={...outcome,freeSpin:isFree,spinStake:effectiveStake};
      const {data:played,error:playError}=await db.rpc('member_play_slot',{p_username:member,p_request_id:requestId,p_stake:isFree?0:effectiveStake,p_payout:outcome.payout,p_free_award:outcome.freeAward,p_is_free:isFree,p_start_step:nextStep,p_next_step:nextStep,p_outcome:savedOutcome});
      if(playError){const message=String(playError.message||'');if(message.includes('insufficient balance'))return reply(409,{error:'余额不足'});if(message.includes('slot spin state changed')||message.includes('free spin unavailable'))return reply(409,{error:'游戏状态已变化，请刷新后重试'});throw playError;}
      const confirmed=played.outcome||savedOutcome;
      return reply(200,{ok:true,...played,balance:Number(played.balance||0),grid:confirmed.grid||outcome.grid,boards:confirmed.boards||outcome.boards,spins:confirmed.spins||outcome.spins,totalWin:Number(confirmed.payout||outcome.payout),payout:Number(confirmed.payout||outcome.payout),freeLeft:Number(played.freeSpins||0),freeAward:Number(confirmed.freeAward||outcome.freeAward)});
    }
    if (action === 'lucky_imp_slot_spin') {
      if (body.buy === true) return reply(400,{error:'购买奖金游戏功能暂未开放，请使用正式旋转'});
      const requestId=text(body.requestId,80), stake=Number(body.stake), size=Number(body.size), mult=Number(body.mult);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)||![.2,.5,1,1.5,2,3,5,7.5,10,15,20,25,50,75,100].includes(size)||mult!==1)return reply(400,{error:'幸运捣蛋鬼下注参数无效'});
      const total=Number((size*mult).toFixed(2));
      const {data:slotState,error:stateError}=await db.from('member_slot_state').select('free_spins,free_bet,multiplier_step').eq('username',member).maybeSingle();
      if(stateError)throw stateError;
      const isFree=Number(slotState?.free_spins||0)>0;
      const effectiveStake=isFree?Number(slotState?.free_bet||0):total;
      if(!Number.isFinite(effectiveStake)||effectiveStake<=0)return reply(409,{error:'免费旋转状态异常，请刷新后重试'});
      const outcome=luckyImpSlotOutcome(effectiveStake,isFree);
      const nextStep=isFree?Number(slotState?.multiplier_step||0):0;
      const savedOutcome={...outcome,freeSpin:isFree,spinStake:effectiveStake};
      const {data:played,error:playError}=await db.rpc('member_play_slot',{p_username:member,p_request_id:requestId,p_stake:isFree?0:effectiveStake,p_payout:outcome.payout,p_free_award:outcome.freeAward,p_is_free:isFree,p_start_step:nextStep,p_next_step:nextStep,p_outcome:savedOutcome});
      if(playError){const message=String(playError.message||'');if(message.includes('insufficient balance'))return reply(409,{error:'余额不足'});if(message.includes('slot spin state changed')||message.includes('free spin unavailable'))return reply(409,{error:'游戏状态已变化，请刷新后重试'});throw playError;}
      const confirmed=played.outcome||savedOutcome;
      return reply(200,{ok:true,...played,balance:Number(played.balance||0),spins:confirmed.spins||outcome.spins,totalWin:Number(confirmed.payout||outcome.payout),payout:Number(confirmed.payout||outcome.payout),freeLeft:Number(played.freeSpins||0),capped:Number(confirmed.payout||0)>=effectiveStake*5000});
    }
    if (action === 'thunder_slot_state') {
      const [{data:account,error:accountError},{data:slot,error:slotError}]=await Promise.all([db.from('member_accounts').select('balance').eq('username',member).single(),db.from('member_thunder_slot_state').select('free_spins,free_bet').eq('username',member).maybeSingle()]);
      if(accountError)throw accountError;if(slotError)throw slotError;
      return reply(200,{ok:true,balance:Number(account.balance||0),freeSpins:Number(slot?.free_spins||0),freeBet:Number(slot?.free_bet||0)});
    }
    if (action === 'thunder_slot_spin') {
      const requestId=text(body.requestId,80),stake=Number(body.stake);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)||![2,5,10,20,50,100].includes(stake))return reply(400,{error:'invalid thunder slot wager'});
      const {data:slot,error:slotError}=await db.from('member_thunder_slot_state').select('free_spins,free_bet').eq('username',member).maybeSingle();if(slotError)throw slotError;
      const isFree=Number(slot?.free_spins||0)>0,effectiveStake=isFree?Number(slot?.free_bet||0):stake,random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
      // These weights target 96.8% overall RTP after applying the board multiplier and 10 free spins on 1.2% of paid spins.
      const multipliers=[0,0,0,0.25,0.5,1,2,5,10,25,100],weights=[42,25,3.36135275,24.63864725,5,0,0,0,0,0,0];let multiplier,comboSymbol=-1,comboCount=0;
      if(random()<.3){comboSymbol=Math.floor(random()*5);comboCount=8;multiplier=[.2,.25,.3,.4,.5][comboSymbol];}else{let roll=random()*weights.reduce((sum,n)=>sum+n,0),index=0;while(index<weights.length-1&&roll>=weights[index])roll-=weights[index++];multiplier=multipliers[index];}
      const multSymbols=[2,5,10,25,50,100,500],multWeights=[45,27,15,8,3.5,1.2,.3],multiplierValues=[];
      if(comboCount)for(let i=0;i<30;i++)if(random()<.025){let roll=random()*100,index=0;while(index<multWeights.length-1&&roll>=multWeights[index])roll-=multWeights[index++];multiplierValues.push(multSymbols[index]);}
      const multiplierSum=multiplierValues.reduce((sum,value)=>sum+value,0)||1,payout=Number(Math.min(effectiveStake*multiplier*multiplierSum,effectiveStake*5000).toFixed(2)),scatterCount=isFree?Math.floor(random()*4):(random()<.012?4:Math.floor(random()*4)),freeAward=!isFree&&scatterCount>=4?10:0;
      const outcome={game:'thunder_slot',multiplier,multiplierValues,multiplierSum,comboSymbol,comboCount,scatterCount,freeSpin:isFree,freeAward,payout,stake:effectiveStake};
      const {data:played,error:playError}=await db.rpc('member_play_thunder_slot',{p_username:member,p_request_id:requestId,p_stake:isFree?0:stake,p_payout:payout,p_free_award:freeAward,p_is_free:isFree,p_outcome:outcome});
      if(playError){const message=String(playError.message||'');if(message.includes('insufficient balance'))return reply(409,{error:'Insufficient balance'});if(message.includes('thunder slot state changed')||message.includes('thunder free spin unavailable'))return reply(409,{error:'Game state changed; refresh and try again'});throw playError;}
      return reply(200,{ok:true,...played,stake:effectiveStake,payout:Number(played.payout||payout),freeSpins:Number(played.freeSpins||0),scatterCount:Number(played.outcome?.scatterCount??scatterCount),comboSymbol:Number(played.outcome?.comboSymbol??comboSymbol),comboCount:Number(played.outcome?.comboCount??comboCount),multiplierValues:Array.isArray(played.outcome?.multiplierValues)?played.outcome.multiplierValues:multiplierValues,multiplierSum:Number(played.outcome?.multiplierSum??multiplierSum)});
    }
    if (action === 'pirate_penguin_slot_spin') {
      const requestId=text(body.requestId,80),stake=Number(body.stake),buy=body.buy===true;
      const validStakes=new Set([0.2,0.5,1,2,3,4,5,8,10,12,15,20,25,30,35,40,45,50,60,70,80,90,95,98,100]);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)||!validStakes.has(stake))return reply(400,{error:'invalid pirate penguin wager'});
      const cost=Math.round(stake*(buy?15:1)*100)/100,outcome=piratePenguinSlotOutcome(stake,buy);
      const {data:played,error:playError}=await db.rpc('member_play_pirate_penguin',{p_username:member,p_request_id:requestId,p_stake:cost,p_payout:outcome.payout,p_outcome:{...outcome,cost}});
      if(playError){const message=String(playError.message||'');if(message.includes('insufficient balance'))return reply(409,{error:'Insufficient balance'});throw playError;}
      const confirmed=played.outcome||{...outcome,cost};
      return reply(200,{ok:true,...played,balance:Number(played.balance||0),stake,payout:Number(confirmed.payout||0),rounds:Array.isArray(confirmed.rounds)?confirmed.rounds:outcome.rounds});
    }
    if (action === 'money_sheep_slot_spin') {
      const requestId=text(body.requestId,80),stake=Number(body.stake);
      const validStakes=new Set([2,4,10,20,40,100,200,400,1000,2000,4000,10000,20000]);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)||!validStakes.has(stake))return reply(400,{error:'invalid money sheep wager'});
      const outcome=moneySheepSlotOutcome(stake);
      const {data:played,error:playError}=await db.rpc('member_play_money_sheep',{p_username:member,p_request_id:requestId,p_stake:stake,p_payout:outcome.payout,p_outcome:outcome});
      if(playError){const message=String(playError.message||'');if(message.includes('insufficient balance'))return reply(409,{error:'Insufficient balance'});throw playError;}
      const confirmed=played.outcome||outcome;
      return reply(200,{ok:true,...played,balance:Number(played.balance||0),payout:Number(confirmed.payout||0),feature:Boolean(confirmed.feature),rounds:Array.isArray(confirmed.rounds)?confirmed.rounds:outcome.rounds});
    }
    if (action === 'fruit_jungle_slot_spin') {
      const requestId=text(body.requestId,80),stake=Number(body.stake);
      const validStakes=new Set([0.2,0.5,1,2,3,4,5,8,10,12,15,20,25,30,35,40,45,50,60,70,80,90,95,98,100]);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)||!validStakes.has(stake))return reply(400,{error:'invalid fruit jungle wager'});
      const outcome=fruitJungleSlotOutcome(stake),savedOutcome={...outcome,spinStake:stake,freeSpin:false};
      const {data:played,error:playError}=await db.rpc('member_play_slot',{p_username:member,p_request_id:requestId,p_stake:stake,p_payout:outcome.payout,p_free_award:0,p_is_free:false,p_start_step:0,p_next_step:0,p_outcome:savedOutcome});
      if(playError){const message=String(playError.message||'');if(message.includes('insufficient balance'))return reply(409,{error:'Insufficient balance'});if(message.includes('slot spin state changed'))return reply(409,{error:'Game state changed; refresh and try again'});throw playError;}
      const confirmed=played.outcome||savedOutcome;
      return reply(200,{ok:true,...played,balance:Number(played.balance||0),payout:Number(confirmed.payout||0),rounds:Array.isArray(confirmed.rounds)?confirmed.rounds:outcome.rounds,freeAward:Number(confirmed.freeAward||0),spinStake:stake});
    }
    if (action === 'ice_slot_spin') {
      const requestId=text(body.requestId,80),stake=Number(body.stake);
      const validStakes=new Set([0.2,0.5,1,2,3,4,5,8,10,12,15,20,25,30,35,40,45,50,60,70,80,90,95,98,100]);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)||!validStakes.has(stake))return reply(400,{error:'invalid ice slot wager'});
      const outcome=iceSlotOutcome(stake),savedOutcome={...outcome,spinStake:stake,freeSpin:false};
      const {data:played,error:playError}=await db.rpc('member_play_slot',{p_username:member,p_request_id:requestId,p_stake:stake,p_payout:outcome.payout,p_free_award:0,p_is_free:false,p_start_step:0,p_next_step:0,p_outcome:savedOutcome});
      if(playError){const message=String(playError.message||'');if(message.includes('insufficient balance'))return reply(409,{error:'Insufficient balance'});if(message.includes('slot spin state changed'))return reply(409,{error:'Game state changed; refresh and try again'});throw playError;}
      const confirmed=played.outcome||savedOutcome;
      return reply(200,{ok:true,...played,balance:Number(played.balance||0),payout:Number(confirmed.payout||0),rounds:Array.isArray(confirmed.rounds)?confirmed.rounds:outcome.rounds,spinStake:stake});
    }
    if (action === 'slot_spin') {
      const requestId = text(body.requestId, 80), stake = Number(body.stake);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) || ![0.2,0.5,1,2,5,10,20,50,100].includes(stake)) return reply(400,{error:'老虎机下注金额或请求编号无效'});
      const {data: slotState,error:stateError}=await db.from('member_slot_state').select('free_spins,free_bet,multiplier_step').eq('username',member).maybeSingle();
      if(stateError)throw stateError;
      const isFree=Number(slotState?.free_spins||0)>0, effectiveStake=isFree?Number(slotState?.free_bet||0):stake;
      if(!Number.isFinite(effectiveStake)||effectiveStake<=0)return reply(409,{error:'免费旋转状态异常，请刷新后重试'});
      const gameName=text(body.game,32),startStep=isFree?Number(slotState?.multiplier_step||0):0;
      if(gameName&&gameName!=='wild_five')return reply(400,{error:'invalid slot game'});
      const outcome=gameName==='wild_five'?wildFiveSlotOutcome(effectiveStake,startStep,isFree):caishenSlotOutcome(effectiveStake,startStep,isFree);
      const savedOutcome={...outcome,freeSpin:isFree,spinStake:effectiveStake,multiplierStart:startStep};
      const {data:played,error:playError}=await db.rpc('member_play_slot',{p_username:member,p_request_id:requestId,p_stake:isFree?0:stake,p_payout:outcome.payout,p_free_award:outcome.freeAward,p_is_free:isFree,p_start_step:startStep,p_next_step:outcome.nextStep,p_outcome:savedOutcome});
      if(playError){const message=String(playError.message||'');if(message.includes('insufficient balance'))return reply(409,{error:'余额不足'});if(message.includes('slot spin state changed')||message.includes('free spin unavailable'))return reply(409,{error:'游戏状态已变化，请刷新后重试'});throw playError;}
      const confirmed=played.outcome||savedOutcome;
      return reply(200,{...played,grid:confirmed.grid||outcome.grid,boards:confirmed.boards||outcome.boards,freeAward:Number(confirmed.freeAward||0),freeSpin:Boolean(confirmed.freeSpin??isFree),multiplierStart:Number(confirmed.multiplierStart??startStep),spinStake:Number(confirmed.spinStake??effectiveStake)});
    }
    if (action === 'mahjong_slot_spin') {
      const requestId=text(body.requestId,80),stake=Number(body.stake);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)||![0.2,0.5,1,2,5,10,20,50,100].includes(stake))return reply(400,{error:'麻将老虎机下注金额或请求编号无效'});
      const {data:slotState,error:stateError}=await db.from('member_mahjong_slot_state').select('free_spins,free_bet').eq('username',member).maybeSingle();
      if(stateError)throw stateError;
      const isFree=Number(slotState?.free_spins||0)>0,effectiveStake=isFree?Number(slotState?.free_bet||0):stake;
      if(!Number.isFinite(effectiveStake)||effectiveStake<=0)return reply(409,{error:'免费旋转状态异常，请刷新后重试'});
      const outcome={...mahjongSlotOutcome(effectiveStake,isFree),freeSpin:isFree,spinStake:effectiveStake};
      const {data:played,error:playError}=await db.rpc('member_play_mahjong_slot',{p_username:member,p_request_id:requestId,p_stake:isFree?0:stake,p_payout:outcome.payout,p_free_award:outcome.freeAward,p_is_free:isFree,p_outcome:outcome});
      if(playError){const message=String(playError.message||'');if(message.includes('insufficient balance'))return reply(409,{error:'余额不足'});if(message.includes('mahjong slot state changed')||message.includes('mahjong free spin unavailable'))return reply(409,{error:'游戏状态已变化，请刷新后重试'});throw playError;}
      const result=played.outcome||outcome;
      return reply(200,{...played,grid:result.grid||outcome.grid,boards:result.boards||outcome.boards,payout:Number(played.payout??outcome.payout),freeAward:Number(result.freeAward??outcome.freeAward),freeSpin:Boolean(result.freeSpin??isFree),spinStake:Number(result.spinStake??effectiveStake)});
    }
    if (action === 'balance') {
      const { data, error } = await db.from('member_accounts').select('balance,profile').eq('username', member).single();
      if (error) throw error;
      const { data: rebateData, error: rebateError } = await db.rpc('member_get_wager_rebate', { p_username: member });
      const rebateBalance = rebateError ? 0 : Number(rebateData || 0);
      const game = text(body.game, 24), { data: round, error: roundError } = await secureRound(game);
      if (roundError) throw roundError;
      let rouletteHistory: any[] = [];
      let baccaratHistory: any[] = [];
      let sicboHistory: any[] = [];
      let memberBets: any[] = [];
      if (game === 'roulette') {
        const { data: rows, error: historyError } = await db.from('secure_roulette_draws').select('issue,number').order('issue', { ascending: false }).limit(20);
        if (historyError) throw historyError;
        rouletteHistory = rows || [];
        const {data: betRows,error:betError}=await db.from('member_game_bets').select('id,issue,bet_type,target,amount,status,payout,created_at').eq('username',member).eq('game','roulette').order('created_at',{ascending:false}).limit(100);
        if(betError)throw betError;
        memberBets=(betRows||[]).map((row:any)=>({...row,targetLabel:row.bet_type==='roulette_spot'?`${row.target.split(',').length===1?'直注 ':''}${row.target}`:row.target}));
      }
      if (game === 'baccarat') {
        const { data: rows, error: historyError } = await db.from('secure_baccarat_draws').select('issue,result').order('issue',{ascending:false}).limit(100);
        if (historyError) throw historyError;
        baccaratHistory = rows || [];
        const pendingRows:any[]=[];
        for(let from=0;;from+=1000){
          const {data:page,error:pendingError}=await db.from('member_game_bets').select('id,issue,bet_type,target,amount,status,payout,created_at').eq('username',member).eq('game','baccarat').eq('status','PENDING').order('issue',{ascending:true}).range(from,from+999);
          if(pendingError)throw pendingError;
          pendingRows.push(...(page||[]));
          if(!page||page.length<1000)break;
        }
        const {data:recentRows,error:recentError}=await db.from('member_game_bets').select('id,issue,bet_type,target,amount,status,payout,created_at').eq('username',member).eq('game','baccarat').order('created_at',{ascending:false}).limit(100);
        if(recentError)throw recentError;
        memberBets=[...new Map([...(pendingRows||[]),...(recentRows||[])].map((row:any)=>[String(row.id),row])).values()];
      }
      if (game === 'sicbo') {
        const { data: rows, error: historyError } = await db.from('member_secure_draws').select('issue,result').eq('game','sicbo').order('issue',{ascending:false}).limit(12);
        if(historyError)throw historyError;
        sicboHistory=rows||[];
        const { data: betRows, error: betError } = await db.from('member_game_bets').select('id,issue,bet_type,target,amount,status,payout,created_at').eq('username',member).eq('game','sicbo').order('created_at',{ascending:false}).limit(100);
        if(betError)throw betError;
        memberBets=betRows||[];
      }
      return reply(200, { ok: true, balance: Number(data.balance), rebateBalance, profile: data.profile || {}, round: round ? { issue: Number(round.current_issue), opensAt: round.opens_at, closesAt: round.closes_at } : null, rouletteHistory, baccaratHistory, sicboHistory, memberBets, serverNow: new Date().toISOString() });
    }
    if (action === 'rebate_claim') {
      const { data, error } = await db.rpc('member_claim_wager_rebate', { p_username: member });
      if (error) return reply(400, { error: error.message.includes('no rebate') ? '暂无可领取返水' : '返水领取未完成' });
      return reply(200, { ok: true, balance: Number(data?.[0]?.balance || 0), rebate: Number(data?.[0]?.rebate || 0) });
    }
    if (action === 'wager_submit') {
      const game=text(body.game,24), issue=Number(body.issue), items=Array.isArray(body.bets)?body.bets:[];
      if (!Number.isSafeInteger(issue)||issue<=0||!items.length||items.length>100) return reply(400,{error:'æŠ•æ³¨èµ„æ–™æ— æ•ˆ'});
      const payload=await legacyPayload();
      const canonical=[];
      const { data: oddsRows, error: oddsError } = await db.from('member_game_odds').select('odds_key,odds_value');
      if (oddsError) throw oddsError;
      const secureOdds = Object.fromEntries((oddsRows || []).map((row: any) => [row.odds_key, Number(row.odds_value)]));
      if (game === 'horse_racing') {
        const { data: existingBets, error: existingBetsError } = await db.from('member_game_bets').select('bet_type,amount').eq('game', game).eq('issue', issue).eq('status', 'PENDING');
        if (existingBetsError) throw existingBetsError;
        secureOdds.horse_exacta_total = (existingBets || []).filter((row: any) => row.bet_type === 'exacta').reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0);
        secureOdds.horse_trifecta_total = (existingBets || []).filter((row: any) => row.bet_type === 'trifecta').reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0);
      }
      if (game === 'roulette') {
        const { data: round, error: roundError } = await secureRound(game);
        if (roundError || !round) return reply(503,{error:'轮盘期号暂不可用'});
        if (issue!==Number(round.current_issue)||Date.now()<Date.parse(round.opens_at)||Date.now()>=Date.parse(round.closes_at)-20000)
          return reply(409,{code:'round_changed',error:'本期已封盘，请等下一期',currentIssue:Number(round.current_issue),closesAt:round.closes_at,rejectedBetIds:items.map((b:any)=>String(b?.id||''))});
      }
      if (game === 'baccarat') {
        const { data: round, error: roundError } = await secureRound(game);
        if (roundError || !round) return reply(503,{error:'百家乐期号暂不可用'});
        if(issue!==Number(round.current_issue)||Date.now()<Date.parse(round.opens_at)||Date.now()>=Date.parse(round.closes_at)-20000)
          return reply(409,{code:'round_changed',error:'本期尚未开放或已封盘',currentIssue:Number(round.current_issue),closesAt:round.closes_at,rejectedBetIds:items.map((b:any)=>String(b?.id||''))});
      }
      const baccaratTargets=new Set<string>();
      for(const item of items){
        const id=text(item?.id,100),type=text(item?.type,40),target=text(item?.target,128),amount=Number(item?.amount),odds=expectedOdds(game,type,target,secureOdds);
        if(!id||!type||!target||!Number.isFinite(amount)||amount<0.01||!Number.isFinite(odds)||odds<=0)return reply(400,{error:'æŠ•æ³¨å†…å®¹æˆ–èµ”çŽ‡æ— æ•ˆ'});
        if(game==='baccarat'){
          const cap=target==='player'||target==='banker'?10000:1000;
          if(baccaratTargets.has(target)||amount>cap)return reply(400,{error:'百家乐单项金额超过限额或下注位置重复'});
          baccaratTargets.add(target);
        }
        canonical.push({id,type,target,amount,odds});
        if (game === 'horse_racing' && (type === 'exacta' || type === 'trifecta')) secureOdds[`horse_${type}_total`] = Number(secureOdds[`horse_${type}_total`] || 0) + amount;
      }
      const ids=canonical.map(b=>b.id);
      const {data:already,error:alreadyError}=await db.from('member_game_bets').select('id,username,status,payout').in('id',ids);
      if(alreadyError)throw alreadyError;
      if ((already || []).some((row: any) => row.username !== member)) return reply(409, { error: 'æŠ•æ³¨ç¼–å·å†²çª' });
      const alreadyIds=new Set((already||[]).map((row:any)=>String(row.id))),fresh=canonical.filter(b=>!alreadyIds.has(b.id));
      if(!fresh.length){const {data:account,error}=await db.from('member_accounts').select('balance').eq('username',member).single();if(error)throw error;const rows=new Map((already||[]).map((row:any)=>[String(row.id),row]));return reply(200,{ok:true,balance:Number(account.balance),duplicate:true,bets:canonical.map(b=>{const row=rows.get(b.id);return{id:b.id,status:row?.status||'PENDING',payout:Number(row?.payout||0)};})});}
      if (game==='marksix'||game==='ca28') {
        const {data:round,error}=await db.from('member_secure_rounds').select('current_issue,closes_at').eq('game',game).maybeSingle();
        if(error||!round)return reply(503,{error:'æœåŠ¡ç«¯æœŸå·æš‚ä¸å¯ç”¨'});
        if(issue!==Number(round.current_issue)||Date.now()>=Date.parse(round.closes_at)-20000)return reply(409,{code:'round_changed',error:`期号已同步到第 ${round.current_issue} 期，本次下注未扣款，请按当前期重新下注`,currentIssue:Number(round.current_issue),closesAt:round.closes_at,rejectedBetIds:fresh.map((bet:any)=>bet.id)});
      } else if (game === 'roulette') {
        // The round was checked above against the same server-managed round row.
      } else if (game === 'baccarat') {
        // The round was checked above against the server-managed baccarat round row.
      } else if (game === 'sicbo') {
        const { data: round, error: roundError } = await secureRound(game);
        if(roundError||!round)return reply(503,{error:'骰宝期号暂不可用'});
        if(Number(round.current_issue)!==issue||Date.now()<Date.parse(round.opens_at)||Date.now()>=Date.parse(round.closes_at)-20000)
          return reply(409,{code:'round_changed',error:`本期已封盘或期号已变化，请按第 ${round.current_issue} 期重新下注`,currentIssue:Number(round.current_issue),closesAt:round.closes_at,rejectedBetIds:fresh.map((bet:any)=>bet.id)});
      } else {
        const table=game==='bingo'?'secure_bingo_rounds':game==='l539'?'secure_l539_rounds':game==='digit09'?'secure_d09_rounds':game==='pk10'||game==='horse_racing'?'secure_race_rounds':'';
        if(!table)return reply(400,{error:'æ¸¸æˆæš‚ä¸æ”¯æŒæœåŠ¡ç«¯æŠ•æ³¨'});
        const key=game==='horse_racing'?'horse':game;
        const {data:round,error}=await db.from(table).select('current_issue,closes_at').eq('game',key).maybeSingle();
        if(error||!round)return reply(503,{error:'æœåŠ¡ç«¯æœŸå·æš‚ä¸å¯ç”¨'});
        if(Number(round.current_issue)!==issue||Date.now()>=Date.parse(round.closes_at)-20000)return reply(409,{code:'round_changed',error:`期号已同步到第 ${round.current_issue} 期，本次下注未扣款，请按当前期重新下注`,currentIssue:Number(round.current_issue),closesAt:round.closes_at,rejectedBetIds:fresh.map((bet:any)=>bet.id)});
      }
      const stableRequestId=`wager-${await sha256(`${game}:${issue}:${fresh.map(b=>b.id).sort().join('|')}`)}`;
      const {data:placed,error:placeError}=await db.rpc('member_place_game_bets',{p_username:member,p_game:game,p_issue:issue,p_request_id:stableRequestId,p_bets:fresh});
      if(placeError)return reply(400,{error:placeError.message.includes('insufficient')?'ä½™é¢ä¸è¶³':'æŠ•æ³¨æ‰£æ¬¾æœªå®Œæˆ'});
      const balance=Number(placed?.[0]?.balance||0),localBets=Array.isArray(payload.bets)?payload.bets:[];
      const known=new Set(localBets.map((bet:any)=>String(bet?.id||'')));
      for(const item of fresh)if(!known.has(item.id))localBets.unshift({...items.find((b:any)=>String(b.id)===item.id),...item,user:member,game,issue,status:'PENDING',payout:0,createdAt:Date.now()});
      payload.bets=localBets.slice(0,5000);
      if(payload.users?.[member])payload.users[member].balance=balance;
      try { await savePayload(payload); } catch (mirrorError) { console.error('wager mirror sync failed', mirrorError); }
      return reply(200,{ok:true,balance,duplicate:Boolean(placed?.[0]?.duplicate),bets:canonical.map(b=>({id:b.id,status:'PENDING',payout:0}))});
    }
    if(action==='draw_resolve'){
      const game=text(body.game,24);
      if(game==='roulette') {
        const randomBelow=(limit:number)=>{const buf=new Uint32Array(1),cap=Math.floor(0x100000000/limit)*limit;do{crypto.getRandomValues(buf)}while(buf[0]>=cap);return buf[0]%limit};
        const {data,error}=await db.rpc('member_resolve_roulette_draw',{p_result:randomBelow(37)});
        if(error)throw error;
        return reply(200,{...data,result:data?.result==null?undefined:Number(data.result),lastResult:data?.lastResult==null?undefined:Number(data.lastResult),opensAt:data?.opensAt,serverNow:data?.serverNow||new Date().toISOString()});
      }
      if(game==='baccarat') {
        const {data,error}=await db.rpc('member_resolve_baccarat_draw',{p_result:secureBaccaratResult()});
        if(error)throw error;
        const cardCodes=(result:any)=>result?{...result,player:(result.player||[]).map((c:any)=>`${c.r}|${c.s}`),banker:(result.banker||[]).map((c:any)=>`${c.r}|${c.s}`)}:undefined;
        return reply(200,{...data,result:cardCodes(data?.result),lastResult:cardCodes(data?.lastResult),serverNow:data?.serverNow||new Date().toISOString()});
      }
      if(game==='sicbo') {
        const randomBelow=(limit:number)=>{const buf=new Uint32Array(1),cap=Math.floor(0x100000000/limit)*limit;do{crypto.getRandomValues(buf)}while(buf[0]>=cap);return buf[0]%limit};
        const result=[randomBelow(6)+1,randomBelow(6)+1,randomBelow(6)+1];
        const {data,error}=await db.rpc('member_resolve_extra_draw',{p_game:'sicbo',p_result:result});
        if(error)throw error;
        return reply(200,{...data,result:data?.result,lastResult:data?.lastResult,closesAt:data?.closesAt?Date.parse(data.closesAt):undefined,serverNow:new Date().toISOString()});
      }
      if(game!=='marksix'&&game!=='ca28')return reply(400,{error:'ä¸æ”¯æŒçš„å¼€å¥–æ¸¸æˆ'});
      const randomBelow=(limit:number)=>{const buf=new Uint32Array(1),cap=Math.floor(0x100000000/limit)*limit;do{crypto.getRandomValues(buf)}while(buf[0]>=cap);return buf[0]%limit};
      let result:any;
      if(game==='ca28')result={numbers:[randomBelow(10),randomBelow(10),randomBelow(10)]};
      else {const pool=Array.from({length:49},(_,i)=>i+1),normal:number[]=[];for(let i=0;i<6;i++)normal.push(pool.splice(randomBelow(pool.length),1)[0]);result={normal,special:pool[randomBelow(pool.length)]};}
      const {data,error}=await db.rpc('member_resolve_extra_draw',{p_game:game,p_result:result});
      if(error)throw error;
      return reply(200,{...data,closesAt:data?.closesAt?Date.parse(data.closesAt):undefined});
    }
    if (action === 'game_settle') {
      const game=text(body.game,24),issue=Number(body.issue);
      if(!Number.isSafeInteger(issue)||issue<=0)return reply(400,{error:'æœŸå·æ— æ•ˆ'});
      let raw:any=null;
      if(game==='bingo'){const {data,error}=await db.from('secure_bingo_draws').select('numbers').eq('issue',issue).maybeSingle();if(error)throw error;raw=data?.numbers;}
      else if(game==='l539'){const {data,error}=await db.from('secure_l539_draws').select('numbers').eq('issue',issue).maybeSingle();if(error)throw error;raw=data?.numbers;}
      else if(game==='digit09'){const {data,error}=await db.from('secure_d09_draws').select('number').eq('issue',issue).maybeSingle();if(error)throw error;raw=data?.number;}
      else if(game==='pk10'||game==='horse_racing'){const {data,error}=await db.from('secure_race_draws').select('result').eq('game',game==='horse_racing'?'horse':'pk10').eq('issue',issue).maybeSingle();if(error)throw error;raw=data?.result;}
      else if(game==='marksix'||game==='ca28'){const {data,error}=await db.from('member_secure_draws').select('result').eq('game',game).eq('issue',issue).maybeSingle();if(error)throw error;raw=data?.result;}
      else if(game==='roulette'){const {data,error}=await db.from('secure_roulette_draws').select('number').eq('issue',issue).maybeSingle();if(error)throw error;raw=data?.number;}
      else if(game==='sicbo'){const {data,error}=await db.from('member_secure_draws').select('result').eq('game','sicbo').eq('issue',issue).maybeSingle();if(error)throw error;raw=data?.result;}
      else if(game==='baccarat'){const {data,error}=await db.from('secure_baccarat_draws').select('result').eq('issue',issue).maybeSingle();if(error)throw error;raw=data?.result;}
      else return reply(409,{error:'è¯¥æ¸¸æˆå°šæœªæŽ¥å…¥æœåŠ¡ç«¯å¯ä¿¡å¼€å¥–ç»“ç®—'});
      if(raw==null)return reply(409,{error:'æœåŠ¡ç«¯å°šæ— è¯¥æœŸå¯ä¿¡å¼€å¥–ç»“æžœ'});
      const bets:any[]=[];
      for(let from=0;;from+=1000){
        const {data:page,error:betError}=await db.from('member_game_bets').select('id,username,bet_type,target,odds,amount').eq('game',game).eq('issue',issue).eq('status','PENDING').order('id').range(from,from+999);
        if(betError)throw betError;
        bets.push(...(page||[]));
        if(!page||page.length<1000)break;
      }
      const results=bets.map((bet:any)=>calculatePayout(game,bet,raw)).filter(Boolean);
      const {data:settled,error:settleError}=await db.rpc('member_settle_game_bets',{p_game:game,p_issue:issue,p_results:results});
      if(settleError)throw settleError;
      if((settled||[]).length){
        const payload=await legacyPayload(),byId=new Map((settled||[]).map((row:any)=>[String(row.id),row]));
        for(const bet of (payload.bets||[])){const row=byId.get(String(bet?.id));if(row){bet.status=row.status;bet.payout=Number(row.payout||0);}}
        try { await savePayload(payload); } catch (mirrorError) { console.error('settlement mirror sync failed', mirrorError); }
      }
      const {data:account,error:accountError}=await db.from('member_accounts').select('balance').eq('username',member).single();
      if(accountError)throw accountError;
      return reply(200,{ok:true,balance:Number(account.balance),settled:(settled||[]).map((row:any)=>({id:row.id,username:row.username,status:row.status,payout:Number(row.payout||0)})),count:(settled||[]).length});
    }
    if (action === 'wallet_bind') {
      const network = text(body.network, 40), address = text(body.address, 128);
      if (!network || !address) return reply(400, { error: 'é’±åŒ…èµ„æ–™æ— æ•ˆ' });
      const payload = await legacyPayload(), user = payload.users?.[member];
      if (!user) return reply(404, { error: 'ä¼šå‘˜ä¸å­˜åœ¨' });
      user.walletPending = { network, address, status: 'PENDING', submitTime: new Date().toLocaleString('sv-SE').replace('T', ' '), rejectReason: '' };
      user.walletLastSubmitAt = Date.now();
      await savePayload(payload);
      return reply(200, { ok: true, synced: true });
    }
    if (action === 'transaction') {
      const tx = body.transaction || {}, id = text(tx.id, 100), type = text(tx.type, 16).toUpperCase(), amount = Number(tx.amount);
      if (!id || !['DEPOSIT', 'WITHDRAW'].includes(type) || !Number.isFinite(amount) || amount < 0.01) return reply(400, { error: 'äº¤æ˜“èµ„æ–™æ— æ•ˆ' });
      const { data: committed, error: commitError } = await db.rpc('member_submit_transaction', {
        p_username: member, p_id: id, p_type: type, p_amount: amount,
        p_details: { channel: text(tx.channel, 80), address: text(tx.address, 160), screenshot: text(tx.screenshot, 200000), time: text(tx.time, 40) },
      });
      if (commitError) return reply(400, { error: commitError.message.includes('insufficient') ? 'ä½™é¢ä¸è¶³' : 'äº¤æ˜“æäº¤å¤±è´¥' });
      const balance = Number(committed?.[0]?.balance || 0);
      const payload = await legacyPayload(), transactions = Array.isArray(payload.transactions) ? [...payload.transactions] : [];
      if (transactions.some((entry: any) => String(entry.id) === id)) return reply(200, { ok: true, balance, transaction: { id, user: member, type, amount } });
      transactions.unshift({ ...tx, id, user: member, type, amount, status: 'PENDING' });
      payload.transactions = transactions;
      try { await savePayload(payload); } catch (mirrorError) { console.error('transaction mirror sync failed', mirrorError); }
      return reply(200, { ok: true, balance, transaction: { id, user: member, type, amount } });
    }
    return reply(400, { error: 'æœªçŸ¥ä¼šå‘˜æ“ä½œ' });
  } catch (error) {
    console.error('member-api:', error);
    return reply(500, { error: '会员服务暂时不可用' });
  }
});
