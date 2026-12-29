import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};

const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

function respond(status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), { status, headers: corsHeaders });
}

function secureShuffle(count: number) {
  const values = Array.from({ length: count }, (_, index) => index + 1);
  const random = new Uint32Array(1);
  for (let index = values.length - 1; index > 0; index--) {
    const range = index + 1;
    const limit = Math.floor(0x100000000 / range) * range;
    let value: number;
    do {
      crypto.getRandomValues(random);
      value = random[0];
    } while (value >= limit);
    const swap = value % range;
    [values[index], values[swap]] = [values[swap], values[index]];
  }
  return values;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond(405, { error: 'method_not_allowed' });

  try {
    const body = await request.json();
    const game = String(body?.game || '');
    // This endpoint is deliberately scoped to PK10. Horse racing has its own
    // already-working result path and must not be advanced by PK10 clients.
    if (game !== 'pk10') return respond(400, { error: 'unsupported_game' });

    const { data: round, error: roundError } = await supabase
      .from('secure_race_rounds')
      .select('current_issue, closes_at')
      .eq('game', game)
      .maybeSingle();
    if (roundError || !round) return respond(503, { error: 'round_unavailable' });

    const closesAt = Date.parse(round.closes_at);
    if (!Number.isFinite(closesAt)) return respond(503, { error: 'invalid_round_clock' });
    if (Date.now() < closesAt) {
      const { data: lastDraw } = await supabase
        .from('secure_race_draws')
        .select('issue, result')
        .eq('game', game)
        .eq('issue', Number(round.current_issue) - 1)
        .maybeSingle();
      return respond(200, {
        status: 'waiting',
        issue: Number(round.current_issue),
        closesAt,
        lastResultIssue: lastDraw?.issue ?? null,
        lastResult: lastDraw?.result ?? null,
      });
    }

    const candidate = { ranks: secureShuffle(10) };
    const { data, error } = await supabase.rpc('resolve_secure_race_draw', {
      p_game: game,
      p_candidate: candidate,
    });
    if (error || !data) return respond(503, { error: 'draw_resolution_failed' });
    return respond(200, {
      ...data,
      closesAt: data.closesAt ? Date.parse(data.closesAt) : undefined,
    });
  } catch {
    return respond(400, { error: 'invalid_request' });
  }
});
