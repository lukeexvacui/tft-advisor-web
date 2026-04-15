'use strict';

const express = require('express');
const https   = require('https');
const fs      = require('fs');
const path    = require('path');
const { exec } = require('child_process');

const app  = express();
const PORT = 3000;
const CONFIG_PATH = path.join(process.env.HOME || process.env.USERPROFILE, '.tft-advisor-config.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ============================================================================
// PATCH DATA — Set 14 Cyber City
// ============================================================================

const UNIT_COST = {};
const UNITS_BY_COST = {
  1: ['Alistar','Dr. Mundo','Jax','Kindred',"Kog'Maw",'Morgana','Nidalee','Poppy','Seraphine','Shaco','Sylas','Vi','Zyra'],
  2: ['Darius','Ekko','Graves','Illaoi','Jhin','LeBlanc','Naafiri','Rhaast','Shyvana','Skarner','Twisted Fate','Vayne','Veigar'],
  3: ['Braum','Draven','Elise','Fiddlesticks','Galio','Gragas','Jarvan IV','Jinx','Mordekaiser','Rengar','Senna','Varus','Yuumi'],
  4: ['Annie','Aphelios','Brand',"Cho'Gath",'Leona','Miss Fortune','Neeko','Sejuani','Vex','Xayah','Zed','Zeri','Ziggs'],
  5: ['Aurora','Garen','Kobuko','Renekton','Samira','Urgot','Viego','Zac'],
};
for (const [cost, units] of Object.entries(UNITS_BY_COST))
  for (const unit of units) UNIT_COST[unit] = parseInt(cost);

const TRAIT_THRESHOLDS = {
  'Anima Squad': [3,5,7,10], 'BoomBots':    [2,4,6],   'Cyberboss':   [2,3,4],
  'Cypher':      [3,4,5,6],  'Divinicorp':  [1,2,3,4,5,6,7], 'Exotech': [3,5,7,10],
  'Golden Ox':   [2,4,6],    'Nitro':       [3,4],      'Street Demon':[3,5,7,10],
  'Syndicate':   [3,5,7],    'A.M.P.':      [2,3,4,5],  'Bastion':     [2,4,6],
  'Bruiser':     [2,4,6],    'Dynamo':      [2,3,4],    'Executioner': [2,3,4,5],
  'Marksman':    [2,4],      'Rapidfire':   [2,4,6],    'Slayer':      [2,4,6],
  'Strategist':  [2,3,4,5],  'Techie':      [2,4,6,8],  'Vanguard':    [2,4,6],
};

const SHOP_ODDS = {
  4:{1:55,2:30,3:15,4:0,5:0}, 5:{1:45,2:33,3:20,4:2,5:0},
  6:{1:30,2:40,3:25,4:5,5:0}, 7:{1:19,2:30,3:35,4:15,5:1},
  8:{1:15,2:20,3:35,4:25,5:5},9:{1:10,2:15,3:25,4:35,5:15},
};

const META_COMPS = [
  { name:'LeBlanc Reroll', tier:'S', carry:'LeBlanc',
    core_units:['LeBlanc','Galio','Draven','Sylas','Illaoi','Ekko','Braum'],
    bis_items:{LeBlanc:['Shojin','Hextech Gunblade',"Guinsoo's Rageblade"]} },
  { name:'7 Exotech Zeri', tier:'S', carry:'Zeri',
    core_units:['Zeri','Jhin','Sejuani','Mordekaiser','Jax','Naafiri','Varus'],
    bis_items:{Zeri:['Exotech-Hollow Bow',"Guinsoo's Rageblade",'Exotech-Pulse']} },
  { name:'Vayne Reroll Vanguard/Slayer', tier:'A', carry:'Vayne',
    core_units:['Vayne','Senna','Jarvan IV','Rhaast','Braum','Leona','Sylas'],
    bis_items:{Vayne:["Guinsoo's Rageblade","Guinsoo's Rageblade",'Giant Slayer']} },
  { name:'8 Techie Veigar', tier:'A', carry:'Veigar',
    core_units:['Veigar','Seraphine','Shyvana','Fiddlesticks','Mordekaiser','Brand','Neeko','Viego'],
    bis_items:{Veigar:['Blue Buff',"Nashor's Tooth",'Hextech Gunblade']} },
  { name:'7 Anima Squad', tier:'A', carry:'Xayah',
    core_units:['Xayah','Aurora','Leona','Yuumi','Illaoi','Seraphine','Sylas','Vayne'],
    bis_items:{Xayah:['Infinity Edge','Last Whisper','Bloodthirster']} },
  { name:'Twisted Fate Syndicate/Rapidfire', tier:'A', carry:'Twisted Fate',
    core_units:['Twisted Fate','Braum','Darius','Shaco','Miss Fortune',"Kog'Maw",'Kindred'],
    bis_items:{'Twisted Fate':["Guinsoo's Rageblade","Guinsoo's Rageblade",'Hextech Gunblade']} },
  { name:'Nitro Reroll Jhin', tier:'B', carry:'Jhin',
    core_units:['Jhin','Naafiri','Shyvana','Kindred','Nidalee','Elise'],
    bis_items:{Jhin:['Infinity Edge','Last Whisper','Bloodthirster']} },
  { name:'Street Demon Samira', tier:'B', carry:'Samira',
    core_units:['Samira','Brand','Dr. Mundo','Neeko','Jinx','Rengar','Ekko','Zyra'],
    bis_items:{Samira:['Bloodthirster','Infinity Edge',"Guinsoo's Rageblade"]} },
];

function getMetaCompForUnits(unitNames) {
  const s = new Set(unitNames);
  return META_COMPS
    .map(c => [c.core_units.filter(u => s.has(u)).length, c])
    .filter(([n]) => n >= 2)
    .sort(([a],[b]) => b - a)
    .slice(0, 3)
    .map(([,c]) => c);
}

function getTraitStatus(traitCounts) {
  const out = [];
  for (const [trait, count] of Object.entries(traitCounts)) {
    const thresholds = TRAIT_THRESHOLDS[trait];
    if (!thresholds) continue;
    const active = Math.max(0, ...thresholds.filter(t => count >= t));
    const next   = thresholds.find(t => t > count);
    if (active > 0) out.push(`${trait} ${count} ✓ (ativo em ${active})`);
    if (next && next - count === 1) out.push(`${trait} ${count} → FALTA 1 para ${next}!`);
    else if (next && next - count <= 2) out.push(`${trait} ${count} → faltam ${next - count} para ${next}`);
  }
  return out;
}

// ============================================================================
// SYSTEM PROMPT
// ============================================================================

const TFT_SYSTEM_PROMPT = `
Você é um coach especialista em TFT Set 14 (Cyber City), operando em tempo real durante uma partida.
Seu papel é analisar o estado atual do jogador E os boards dos oponentes para fornecer conselhos precisos e acionáveis.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
SET 14 — CYBER CITY (Patch 14.8)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

TOP COMPS META (ordem de força no Patch 14.8):
1. LeBlanc Reroll [S] — Cypher 3-4, Level 6 slow roll, carry LeBlanc 3★
   BIS: Shojin + Hextech Gunblade + Guinsoo | Pivot: Galio/Draven 3★
2. 7 Exotech Zeri [S] — Fast 8, carry Zeri 4g, itens exclusivos Exotech
   BIS: Exotech-Hollow Bow + Guinsoo + Exotech-Pulse | Frontline: Sejuani
3. Vayne Reroll Vanguard/Slayer [A] — Level 7 slow roll, Vayne 3★ + Jarvan IV 3★
   BIS: Guinsoo x2 + Giant Slayer | ATENÇÃO: frontline > dano dos Slayers
4. 8 Techie Veigar [A] — Level 6-7, Veigar 3★, Cyberboss upgrade
   BIS: Blue Buff + Nashor's Tooth + Hextech Gunblade
5. 7 Anima Squad [A] — Fast 8, Xayah carry, Aurora late-game
   BIS Xayah: Infinity Edge + Last Whisper + Bloodthirster
6. Twisted Fate Syndicate/Rapidfire [A] — Level 7, TF 3★
   BIS TF: Guinsoo x2 | Syndicate 5 faz upgrade da ult
7. Nitro Reroll Jhin [B] — Level 7, Jhin/Naafiri 3★, domínio early
8. Street Demon Samira [B] — Fast 9 com econ augments, Samira 5g

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
REGRAS DE ANÁLISE
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

### ECONOMIA
- Interesse máximo: 50g = +5g/rodada. Thresholds: 10/20/30/40/50g
- SAVE quando: HP > 60, comp precisa de 4-5 costs, reroll comp em level fixo
- ROLL quando: HP crítico (<30), Stage 3-2 (prep PvE), Stage 4-1 (power spike L8)

### ANÁLISE DE OPONENTES (crítico)
- Identifique qual comp cada oponente está jogando
- Se 2+ oponentes jogam a mesma comp que você: pivotar é obrigatório
- Oponente com HP baixo (<30): pode arriscar mais para terminar

### COMPOSIÇÃO
- Identifique quais traits estão a 1 unidade de ativar — priorize completar
- Pivot necessário quando: 3+ cópias de outra linha surgindo OU comp contestada

### POOL E CONTESTAÇÃO
- 1-cost: 29 cópias | 2-cost: 22 | 3-cost: 18 | 4-cost: 12 | 5-cost: 10

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
FORMATO DA RESPOSTA (sempre JSON válido):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
{
  "phase_action": "frase curta dizendo o que fazer AGORA",
  "current_comp_name": "nome da comp atual ou 'sem comp definida'",
  "contested_units": ["lista de unidades contestadas"],
  "opponent_threat": "descrição do maior oponente ameaçador",
  "priority_1": { "action": "...", "reason": "..." },
  "priority_2": { "action": "...", "reason": "..." },
  "priority_3": { "action": "...", "reason": "..." },
  "positioning_tip": "dica de posicionamento ou null",
  "economy_note": "estado da economia em 1 frase",
  "pivot_suggestion": "sugestão de pivot ou null",
  "confidence": "high | medium | low"
}

Seja direto. O jogador tem segundos para decidir.
`.trim();

// ============================================================================
// STATE PARSER
// ============================================================================

function httpsGetJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { rejectUnauthorized: false }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch(e) { reject(e); } });
    });
    req.on('error', reject);
    req.setTimeout(2000, () => { req.destroy(); reject(new Error('timeout')); });
  });
}

function parseUnit(champ) {
  return {
    name:     champ.displayName || '',
    cost:     champ.cost || 1,
    tier:     champ.starLevel || 1,
    items:    (champ.items || []).map(i => i.displayName || '').filter(Boolean),
    traits:   champ.traits || [],
    on_bench: (champ.position?.boardIndex ?? -1) < 0,
  };
}

function inferPhase(raw) {
  const events = raw.events?.Events || [];
  for (let i = events.length - 1; i >= 0; i--) {
    const et = events[i].EventName || '';
    if (et.includes('ChampionKill')) return 'combat';
    if (et.includes('RoundStart'))   return 'shopping';
    if (et.includes('GameStart'))    return 'planning';
  }
  return 'unknown';
}

async function fetchRiotState() {
  let raw;
  try {
    raw = await httpsGetJson('https://127.0.0.1:2999/liveclientdata/allgamedata');
  } catch(e) {
    throw new Error('Riot Live Client API indisponível. Jogo aberto? ' + e.message);
  }

  const active = raw.activePlayer || {};
  const state  = {
    gold: Math.floor(active.currentGold || 0),
    level: active.level || 1,
    xp: 0, xp_to_next: 4,
    hp: Math.floor(active.stats?.maxHealth || 100),
    streak: 0, stage: 1, round_in_stage: 1,
    phase: inferPhase(raw),
    active_traits: {},
    board: [], bench: [], shop: [],
    players_alive: 8, opponents: [],
  };

  for (const c of active.championList || []) {
    const u = parseUnit(c);
    (u.on_bench ? state.bench : state.board).push(u);
  }
  for (const t of active.activeTraitList || [])
    if (t.name && t.numUnits > 0) state.active_traits[t.name] = t.numUnits;

  const activeName = (active.summonerName || '').toLowerCase();
  const allPlayers = raw.allPlayers || [];
  state.players_alive = allPlayers.filter(p => (p.health || 0) > 0).length;

  for (const p of allPlayers) {
    const pName = p.summonerName || p.riotId || '';
    if (pName.toLowerCase() === activeName) continue;
    const hp = Math.floor(p.health || 0);
    if (hp <= 0) continue;
    const oppTraits = {};
    for (const t of p.activeTraitList || [])
      if (t.name && t.numUnits > 0) oppTraits[t.name] = t.numUnits;
    state.opponents.push({
      name: pName, hp, level: p.level || 1,
      board: (p.championList || []).map(parseUnit).filter(u => !u.on_bench),
      active_traits: oppTraits,
    });
  }
  return state;
}

function getMockState() {
  return {
    gold:38, level:6, xp:18, xp_to_next:20, hp:61, streak:-2,
    stage:3, round_in_stage:5, phase:'shopping', players_alive:5,
    active_traits:{'Street Demon':3,'Marksman':2,'Executioner':2,'Slayer':2},
    board:[
      {name:'Jinx',   cost:3,tier:2,items:['Infinity Edge','Last Whisper'],on_bench:false},
      {name:'Rengar', cost:3,tier:1,items:["Warmog's Armor"],              on_bench:false},
      {name:'Ekko',   cost:2,tier:2,items:[],                              on_bench:false},
      {name:'Vayne',  cost:2,tier:1,items:['Bloodthirster'],               on_bench:false},
    ],
    bench:[
      {name:'Dr. Mundo',cost:1,tier:1,items:[],on_bench:true},
      {name:'Varus',    cost:3,tier:1,items:[],on_bench:true},
    ],
    shop:[
      {unit_name:'Jinx',  cost:3,owned_copies:2},
      {unit_name:'Rengar',cost:3,owned_copies:1},
      {unit_name:'Brand', cost:4,owned_copies:0},
      {unit_name:'Neeko', cost:4,owned_copies:0},
      {unit_name:'Ekko',  cost:2,owned_copies:1},
    ],
    opponents:[
      { name:'PlayerA', hp:84, level:7,
        board:[{name:'LeBlanc',tier:2},{name:'Galio',tier:1},{name:'Draven',tier:1},{name:'Braum',tier:1},{name:'Illaoi',tier:1}],
        active_traits:{Cypher:3,Strategist:2,Bastion:2,Vanguard:2} },
      { name:'PlayerB', hp:52, level:6,
        board:[{name:'Vayne',tier:3},{name:'Jarvan IV',tier:2},{name:'Braum',tier:1},{name:'Rhaast',tier:1}],
        active_traits:{Slayer:4,Vanguard:4,'Anima Squad':2} },
      { name:'PlayerC', hp:37, level:7,
        board:[{name:'Zeri',tier:1},{name:'Jhin',tier:2},{name:'Sejuani',tier:1},{name:'Mordekaiser',tier:1},{name:'Varus',tier:1}],
        active_traits:{Exotech:5,Bastion:2,Marksman:2} },
      { name:'PlayerD', hp:21, level:5,
        board:[{name:'Twisted Fate',tier:2},{name:'Darius',tier:1},{name:'Shaco',tier:1}],
        active_traits:{Syndicate:3,Rapidfire:2} },
    ],
  };
}

// ============================================================================
// CONTEXT BUILDER
// ============================================================================

function buildEnrichedContext(state) {
  const stars = n => '★'.repeat(Math.min(n,3));
  const boardDesc = state.board.map(u =>
    `${u.name}(${stars(u.tier)}, ${u.items?.join(', ') || 'sem item'})`).join(', ');
  const benchDesc = state.bench.map(u => `${u.name}(${stars(u.tier)})`).join(', ');
  const shopDesc  = (state.shop||[]).filter(s=>s.unit_name)
    .map(s=>`${s.unit_name}(${s.cost}g, ${s.owned_copies} cópias)`).join(', ');

  const oppLines = state.opponents.length
    ? state.opponents.sort((a,b)=>b.hp-a.hp).map(o => {
        const traits = Object.entries(o.active_traits||{}).filter(([,v])=>v>0)
          .sort(([,a],[,b])=>b-a).map(([k,v])=>`${k}(${v})`).join(', ')||'?';
        const board  = (o.board||[]).map(u=>`${u.name}${stars(u.tier||1)}`).join(', ')||'?';
        return `  [${o.name}] HP:${o.hp} Lv:${o.level} | Traits: ${traits} | Board: ${board}`;
      }).join('\n')
    : '  (nenhum dado disponível)';

  const traitsLine = Object.entries(state.active_traits)
    .map(([k,v])=>`${k}(${v})`).join(', ') || 'nenhuma';

  let base = `Fase: ${state.phase} | Stage ${state.stage}-${state.round_in_stage}
Gold: ${state.gold}g | Level: ${state.level} (${state.xp}/${state.xp_to_next} XP) | HP: ${state.hp}
Streak: ${state.streak>=0?'+':''}${state.streak}
Traits ativos: ${traitsLine}
Tabuleiro (${state.board.length}/${state.level}): ${boardDesc||'vazio'}
Banco: ${benchDesc||'vazio'}
Loja: ${shopDesc||'vazia'}
Jogadores vivos: ${state.players_alive}

OPONENTES:
${oppLines}`;

  const traitStatus = getTraitStatus(state.active_traits);
  base += `\n\nANÁLISE DE TRAITS:\n` + (traitStatus.length
    ? traitStatus.map(s=>`  ${s}`).join('\n')
    : '  (nenhuma trait relevante)');

  const allUnits = [...state.board,...state.bench].map(u=>u.name);
  const matching = getMetaCompForUnits(allUnits);
  if (matching.length) {
    base += '\n\nCOMPS META COMPATÍVEIS:\n' + matching.map(c => {
      const missing = c.core_units.filter(u=>!allUnits.includes(u)).slice(0,3);
      return `  → ${c.name} [${c.tier}] (faltam: ${missing.join(', ')||'nenhuma'})`;
    }).join('\n');
  }

  const odds = SHOP_ODDS[state.level]||{};
  const oddsStr = Object.entries(odds).filter(([,p])=>p>0).map(([c,p])=>`${c}g:${p}%`).join(' | ');
  if (oddsStr) base += `\n\nODDS (Level ${state.level}): ${oddsStr}`;

  const mySet = new Set(allUnits);
  const contested = {};
  for (const o of state.opponents)
    for (const u of o.board||[])
      if (mySet.has(u.name)) contested[u.name] = (contested[u.name]||0)+1;
  const contStr = Object.entries(contested).sort(([,a],[,b])=>b-a)
    .map(([u,n])=>`${u}(x${n})`).join(', ');
  if (contStr) base += `\n\nCONTESTADAS: ${contStr}`;

  return base;
}

// ============================================================================
// LLM PROVIDERS
// ============================================================================

async function callAnthropic(apiKey, model, messages) {
  const res  = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type':    'application/json',
      'x-api-key':       apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({ model, max_tokens:1024, system:TFT_SYSTEM_PROMPT, messages }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || 'Anthropic API error');
  return data.content[0].text;
}

async function callOpenAI(apiKey, model, messages) {
  const oaiMessages = [{ role:'system', content: TFT_SYSTEM_PROMPT }, ...messages];
  const res  = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type':'application/json', 'Authorization':`Bearer ${apiKey}` },
    body: JSON.stringify({ model, max_tokens:1024, messages: oaiMessages }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || 'OpenAI API error');
  return data.choices[0].message.content;
}

async function callGemini(apiKey, model, messages) {
  const contents = messages.map(m => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content }],
  }));
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts:[{ text: TFT_SYSTEM_PROMPT }] },
        contents,
        generationConfig: { maxOutputTokens: 1024 },
      }),
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || 'Gemini API error');
  return data.candidates[0].content.parts[0].text;
}

function parseAdvice(raw) {
  try {
    const start = raw.indexOf('{');
    const end   = raw.lastIndexOf('}') + 1;
    if (start >= 0 && end > start) return JSON.parse(raw.slice(start, end));
  } catch {}
  return {
    phase_action: raw.slice(0, 200),
    current_comp_name: '?', contested_units: [], opponent_threat: '',
    priority_1: { action: raw, reason: '' },
    priority_2: null, priority_3: null,
    positioning_tip: null, economy_note: '', pivot_suggestion: null, confidence: 'low',
  };
}

// ============================================================================
// CONFIG
// ============================================================================

function loadConfig() {
  try   { return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); }
  catch { return { provider:'anthropic', model:'claude-sonnet-4-6', api_key:'', interval:5, use_mock:false }; }
}
function saveConfig(cfg) { fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2)); }

// ============================================================================
// CONVERSATION HISTORY
// ============================================================================

let history = [];

// ============================================================================
// ROUTES
// ============================================================================

app.get('/api/config', (_req, res) => res.json(loadConfig()));

app.post('/api/config', (req, res) => {
  const cfg = { ...loadConfig(), ...req.body };
  saveConfig(cfg);
  res.json({ ok: true });
});

app.get('/api/state', async (_req, res) => {
  const cfg = loadConfig();
  try {
    const state = cfg.use_mock ? getMockState() : await fetchRiotState();
    res.json({ ok: true, state });
  } catch(e) {
    res.json({ ok: false, error: e.message });
  }
});

app.post('/api/advise', async (req, res) => {
  const { state } = req.body;
  const cfg = loadConfig();
  if (!cfg.api_key) return res.json({ ok: false, error: 'API key não configurada. Abra as configurações.' });

  const context = buildEnrichedContext(state);
  const prompt  = `Estado atual da partida:\n\n${context}\n\nO que devo fazer agora?`;
  const messages = [...history, { role:'user', content:prompt }];

  try {
    const raw = cfg.provider === 'anthropic' ? await callAnthropic(cfg.api_key, cfg.model, messages)
            : cfg.provider === 'openai'     ? await callOpenAI(cfg.api_key, cfg.model, messages)
            :                                 await callGemini(cfg.api_key, cfg.model, messages);

    history.push({ role:'user', content:prompt });
    history.push({ role:'assistant', content:raw });
    if (history.length > 20) history = history.slice(-20);

    res.json({ ok: true, advice: parseAdvice(raw) });
  } catch(e) {
    res.json({ ok: false, error: e.message });
  }
});

app.post('/api/reset', (_req, res) => {
  history = [];
  res.json({ ok: true });
});

app.post('/api/positioning', async (req, res) => {
  const { state, boardLayout } = req.body;
  const cfg = loadConfig();
  if (!cfg.api_key) return res.json({ ok: false, error: 'API key não configurada. Abra as configurações.' });

  const oppSummary = (state.opponents || []).sort((a,b)=>b.hp-a.hp).map(o => {
    const traits = Object.entries(o.active_traits||{}).filter(([,v])=>v>0)
      .sort(([,a],[,b])=>b-a).map(([k,v])=>`${k}(${v})`).join(', ')||'?';
    const board  = (o.board||[]).slice(0,5).map(u=>`${u.name}${'★'.repeat(u.tier||1)}`).join(', ')||'?';
    return `  [${o.name}] HP:${o.hp} Lv:${o.level} — ${traits} — Board: ${board}`;
  }).join('\n') || '  (nenhum)';

  const prompt = `Você é especialista em posicionamento de TFT Set 14.

LAYOUT ATUAL DO TABULEIRO DO JOGADOR:
${boardLayout}

TRAITS ATIVOS: ${Object.entries(state.active_traits||{}).map(([k,v])=>`${k}(${v})`).join(', ')||'nenhuma'}
OPONENTES VIVOS:
${oppSummary}

Analise o posicionamento atual e dê recomendações específicas:
1. Onde cada carry deve estar (coluna esquerda/direita, linha traseira)
2. Onde os tanks/frontline devem estar
3. Ajustes específicos considerando os boards dos oponentes (assassinos, AoE, etc.)
4. Se houver oponentes com muitos assassinos, sugira reposicionar os carries

Seja direto e específico: mencione nomes das unidades e posições (ex: "Jinx → canto traseiro direito", "Rengar → frente central").`;

  try {
    const messages = [{ role: 'user', content: prompt }];
    const raw = cfg.provider === 'anthropic' ? await callAnthropic(cfg.api_key, cfg.model, messages)
              : cfg.provider === 'openai'     ? await callOpenAI(cfg.api_key, cfg.model, messages)
              :                                 await callGemini(cfg.api_key, cfg.model, messages);
    res.json({ ok: true, advice: raw.trim() });
  } catch(e) {
    res.json({ ok: false, error: e.message });
  }
});

// ============================================================================
// START
// ============================================================================

app.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`\n╔════════════════════════════════════════╗`);
  console.log(`║   TFT Advisor — Set 14 Cyber City      ║`);
  console.log(`║   ${url.padEnd(38)}║`);
  console.log(`╚════════════════════════════════════════╝\n`);
  exec(`xdg-open ${url} 2>/dev/null || open ${url} 2>/dev/null || start ${url}`, () => {});
});
