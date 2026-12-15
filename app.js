import { runCycle, fmtPct, fmtUsd } from './agent.js?v=1';
import { sampleMarkets } from './sample.js?v=1';

const $ = (id) => document.getElementById(id);
const SAMPLE = new URLSearchParams(location.search).get('sample') === '1';
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('ra.' + k)) ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem('ra.' + k, JSON.stringify(v)); },
};
let settings = store.get('settings', { keyType: 'demo', apiKey: '' });
let watchlist = store.get('watchlist', []); // coin ids
let prevState = store.get('prevState', null);
let log = store.get('log', []);
let universe = []; // last fetched markets (solana-ecosystem top 100)
let timer = null, running = false, cycleNo = store.get('cycleNo', 0);
const STABLES = new Set(['tether', 'usd-coin', 'dai', 'first-digital-usd', 'paypal-usd', 'usds', 'ethena-usde']);

if (SAMPLE) $('sampleBanner').hidden = false;
$('keyType').value = settings.keyType;
$('apiKey').value = settings.apiKey;
$('appetite').value = store.get('appetite', 'balanced');
keyStatus();

function keyStatus() {
  $('keyStatus').textContent = settings.apiKey
    ? `Key saved (${settings.keyType === 'pro' ? 'Analyst/Pro' : 'Demo'}). Stored only in this browser.`
    : 'No key saved — keyless access will be attempted (rate limits may apply).';
}
$('saveKey').onclick = () => {
  settings = { keyType: $('keyType').value, apiKey: $('apiKey').value.trim() };
  store.set('settings', settings); keyStatus(); step('settings', 'CoinGecko key updated (localStorage only).');
};
$('appetite').onchange = () => store.set('appetite', $('appetite').value);

async function cg(path) {
  const base = settings.keyType === 'pro' ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
  const headers = { accept: 'application/json' };
  if (settings.apiKey) headers[settings.keyType === 'pro' ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = settings.apiKey;
  const res = await fetch(base + path, { headers, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}${res.status === 429 ? ' (rate limit — add a free Demo key or wait)' : ''}`);
  return res.json();
}
async function fetchUniverse() {
  if (SAMPLE) return sampleMarkets();
  return cg('/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=100&page=1&sparkline=true&price_change_percentage=1h,24h,7d');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function step(tool, text, cls = '') {
  const el = document.createElement('div');
  el.className = 'step';
  el.innerHTML = `<span class="tool">${tool}</span> <span class="${cls}">${text}</span>`;
  const box = $('steps');
  if (box.querySelector('.muted')) box.innerHTML = '';
  box.appendChild(el); box.scrollTop = box.scrollHeight;
  return el;
}
function setState(cls, text) { $('agentState').className = 'dot ' + cls; $('agentStateText').textContent = text; }

function renderChips() {
  const byId = Object.fromEntries(universe.map((m) => [m.id, m]));
  $('watchCount').textContent = watchlist.length ? `(${watchlist.length} tokens)` : '';
  $('watchChips').innerHTML = watchlist.length ? '' : '<span class="muted small">Empty — run a cycle to auto-seed top Solana tokens, or add below.</span>';
  for (const id of watchlist) {
    const chip = document.createElement('span'); chip.className = 'chip';
    chip.innerHTML = `${(byId[id]?.symbol || id).toUpperCase()} <button title="Remove" aria-label="Remove ${id}">×</button>`;
    chip.querySelector('button').onclick = () => { watchlist = watchlist.filter((w) => w !== id); store.set('watchlist', watchlist); renderChips(); };
    $('watchChips').appendChild(chip);
  }
  $('universeList').innerHTML = universe.map((m) => `<option value="${m.symbol.toUpperCase()} — ${m.name}">`).join('');
}
$('addBtn').onclick = () => {
  const q = $('addInput').value.trim().toLowerCase(); if (!q) return;
  const hit = universe.find((m) => q.startsWith(m.symbol.toLowerCase()) || m.name.toLowerCase() === q || m.id === q);
  if (!hit) { step('watchlist', `No match for “${q}” in the Solana universe — run a cycle first to load it.`, 'dim'); return; }
  if (!watchlist.includes(hit.id)) watchlist.push(hit.id);
  store.set('watchlist', watchlist); $('addInput').value = ''; renderChips();
  step('watchlist', `Now watching ${hit.symbol.toUpperCase()} (${hit.name}).`, 'ok');
};

$('seedBtn').onclick = async () => {
  const addr = $('walletInput').value.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) { step('seed_wallet', 'That does not look like a Solana address.', 'dim'); return; }
  step('seed_wallet', `Reading holdings for ${addr.slice(0, 4)}…${addr.slice(-4)} via Jupiter (read-only)…`);
  try {
    const [hold, list] = await Promise.all([
      fetch(`https://lite-api.jup.ag/ultra/v1/holdings/${addr}`).then((r) => r.json()),
      cg('/coins/list?include_platform=true'),
    ]);
    const mintToId = {};
    for (const c of list) if (c.platforms?.solana) mintToId[c.platforms.solana] = c.id;
    const mints = Object.keys(hold.tokens || hold || {});
    const ids = [...new Set(mints.map((m) => mintToId[m]).filter(Boolean))];
    const inUniverse = ids.filter((id) => !universe.length || universe.some((u) => u.id === id));
    watchlist = [...new Set([...watchlist, ...inUniverse])].slice(0, 20);
    store.set('watchlist', watchlist); renderChips();
    step('seed_wallet', `Seeded ${inUniverse.length} watchlist tokens from wallet holdings.`, 'ok');
  } catch (e) { step('seed_wallet', `Failed: ${e.message}`, 'dim'); }
};

function renderCards(decisions, markets) {
  const byId = Object.fromEntries(markets.map((m) => [m.id, m]));
  $('cards').innerHTML = decisions.map((d) => {
    const m = byId[d.id] || {};
    const cls = d.curr.ch1h >= 0 ? 'pos' : 'neg';
    return `<article class="card">
      <div style="display:flex;justify-content:space-between;gap:.5rem"><span class="sym">${d.symbol}</span><span class="badge ${d.level}">${d.level}</span></div>
      <div class="name">${d.curr.name}</div>
      <div class="price">${fmtUsd(d.curr.price)} <span class="${cls}" style="font-size:.85rem">${fmtPct(d.curr.ch1h)} 1h</span></div>
      <div class="meta"><span>MOMENTUM ${d.curr.momentum}</span><span>24h ${fmtPct(d.curr.ch24h)}</span></div>
      <div class="meter"><i style="width:${d.curr.momentum}%"></i></div>
      <div class="meta"><span>RISK ${d.curr.risk}</span><span>VOL ${fmtUsd(d.curr.volume)}</span></div>
      <div class="meter risk"><i style="width:${d.curr.risk}%"></i></div>
      <div class="meta"><a href="https://www.coingecko.com/en/coins/${d.id}" target="_blank" rel="noopener">CoinGecko</a>
      ${m.mint ? `<a href="https://solscan.io/token/${m.mint}" target="_blank" rel="noopener">Solscan</a>` : '<span>Solana ecosystem</span>'}</div>
    </article>`;
  }).join('');
}
function renderLog() {
  $('log').innerHTML = log.length ? log.map((e) => `<div class="entry">
    <div class="head"><span>${e.symbol}</span><span class="badge ${e.level}">${e.level}</span></div>
    <time>Cycle #${e.cycle} · ${e.time}</time>
    <ul>${e.reasons.map((r) => `<li>${r}</li>`).join('')}</ul></div>`).join('')
    : '<p class="muted">Decisions will appear here with the exact data that triggered them.</p>';
}
$('clearLog').onclick = () => { log = []; store.set('log', log); renderLog(); };

async function resolveMints(markets) {
  // Best-effort Solana mint resolution for Solscan links (cached 24h).
  if (SAMPLE) return;
  let cache = store.get('mints', { at: 0, map: {} });
  const missing = markets.filter((m) => !(m.id in cache.map));
  if (missing.length && Date.now() - cache.at > 0) {
    try {
      const list = await cg('/coins/list?include_platform=true');
      for (const c of list) if (c.platforms?.solana) cache.map[c.id] = c.platforms.solana;
      cache.at = Date.now(); store.set('mints', cache);
    } catch { /* links are optional */ }
  }
  for (const m of markets) m.mint = cache.map[m.id] || null;
}

async function runAgentCycle() {
  if (running) return;
  running = true; $('runBtn').disabled = true;
  cycleNo += 1; store.set('cycleNo', cycleNo);
  $('steps').innerHTML = '';
  setState('running', `Cycle #${cycleNo} running…`);
  try {
    step('observe', `fetch_markets(category="solana-ecosystem", per_page=100) — ${SAMPLE ? 'simulated feed' : 'CoinGecko live'}`);
    universe = await fetchUniverse();
    step('observe', `Received ${universe.length} Solana-ecosystem tokens with price, 1h/24h/7d, volume, sparkline.`, 'ok');
    if (!watchlist.length) {
      watchlist = universe.filter((m) => !STABLES.has(m.id) && !/usd|dai|wbtc|cbbtc/i.test(m.symbol)).slice(0, 8).map((m) => m.id);
      store.set('watchlist', watchlist);
      step('watchlist', `Auto-seeded top ${watchlist.length} non-stablecoin Solana tokens. Edit anytime.`, 'dim');
    }
    renderChips();
    const watched = universe.filter((m) => watchlist.includes(m.id));
    const missing = watchlist.filter((id) => !watched.some((m) => m.id === id));
    if (missing.length) step('watchlist', `${missing.length} watched token(s) outside top-100 universe this cycle: ${missing.join(', ')}`, 'dim');
    await sleep(350);
    step('analyze', `score_token × ${watched.length} — momentum (1h/24h/7d) + risk (volatility, ATH drawdown, liquidity)`);
    await sleep(350);
    step('analyze', prevState ? 'compare_state — diffing against previous cycle snapshot (localStorage).' : 'compare_state — first cycle, establishing baseline snapshot.');
    const { decisions, nextState, briefing } = runCycle(watched, prevState, $('appetite').value);
    prevState = nextState; store.set('prevState', prevState);
    await sleep(350);
    step('decide', decisions.map((d) => `${d.symbol}:${d.level}`).join('  '), 'ok');
    await resolveMints(watched);
    renderCards(decisions, watched);
    $('briefing').innerHTML = briefing.lines.map((l) => `<p>${l}</p>`).join('');
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const entries = decisions.map((d) => ({ cycle: cycleNo, time, symbol: d.symbol, level: d.level, reasons: d.reasons }));
    log = [...entries.reverse(), ...log].slice(0, 120); store.set('log', log); renderLog();
    const alerts = decisions.filter((d) => d.level === 'ALERT');
    step('report', `Briefing written. ${alerts.length} alert(s) emitted${alerts.length ? ': ' + alerts.map((d) => d.symbol).join(', ') : ''}.`, alerts.length ? '' : 'ok');
    if (alerts.length && $('notify').checked && 'Notification' in window) {
      if (Notification.permission === 'default') await Notification.requestPermission();
      if (Notification.permission === 'granted') new Notification('NightWatch ALERT', { body: alerts.map((d) => `${d.symbol} ${fmtPct(d.curr.ch1h)} 1h`).join(' · ') });
    }
    setState('done', `Cycle #${cycleNo} complete · ${time}${SAMPLE ? ' · SAMPLE' : ' · live CoinGecko'}`);
  } catch (e) {
    step('error', e.message, 'dim');
    step('error', 'Tip: add a free CoinGecko Demo key, or open ?sample=1 for the simulated demo.', 'dim');
    setState('error', `Cycle #${cycleNo} failed — see console`);
  } finally { running = false; $('runBtn').disabled = false; }
}
$('runBtn').onclick = runAgentCycle;
$('interval').onchange = () => {
  clearInterval(timer);
  const ms = Number($('interval').value);
  if (ms > 0) { timer = setInterval(runAgentCycle, ms); step('loop', `Auto-run enabled every ${ms / 60000} min. The agent will keep watching.`, 'ok'); }
};
renderChips(); renderLog();
if (SAMPLE || settings.apiKey) runAgentCycle();
