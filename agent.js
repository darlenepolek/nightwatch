// NightWatch reasoning engine — pure, dependency-free, unit-tested.
//
// The agent's "brain" is a transparent rule-based engine, NOT an LLM.
// Every decision cites the exact CoinGecko data points that triggered it,
// so a human can audit why the agent alerted. No trades, no signatures:
// the agent observes, analyzes, decides, and reports. That is all it does.

export const APPETITES = {
  conservative: { label: 'Conservative', alertDrop1h: -5, watchDrop1h: -2.5, alertDrop24h: -12, riskWatch: 55, riskJump: 10 },
  balanced:     { label: 'Balanced',     alertDrop1h: -8, watchDrop1h: -4,   alertDrop24h: -20, riskWatch: 65, riskJump: 15 },
  aggressive:   { label: 'Aggressive',   alertDrop1h: -14, watchDrop1h: -7,  alertDrop24h: -32, riskWatch: 78, riskJump: 22 },
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);
export const fmtPct = (v) => `${v >= 0 ? '+' : ''}${num(v).toFixed(1)}%`;
export const fmtUsd = (v) => {
  if (!Number.isFinite(v)) return 'n/a';
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toPrecision(3)}`;
};

// Momentum 0..100 (50 = flat). Weighted 1h/24h/7d change from CoinGecko.
export function momentumScore(m) {
  const c1 = clamp(num(m.price_change_percentage_1h_in_currency), -30, 30);
  const c24 = clamp(num(m.price_change_percentage_24h_in_currency), -60, 60);
  const c7 = clamp(num(m.price_change_percentage_7d_in_currency), -90, 90);
  return Math.round(clamp(50 + c1 * 1.1 + c24 * 0.55 + c7 * 0.22, 0, 100) * 10) / 10;
}

// Risk 0..100 from 7d sparkline volatility, ATH drawdown, liquidity.
export function riskScore(m) {
  const spark = m.sparkline_in_7d?.price?.filter(Number.isFinite) ?? [];
  let vol = 50; // neutral when sparkline missing
  if (spark.length > 8) {
    const rets = [];
    for (let i = 1; i < spark.length; i++) if (spark[i - 1] > 0) rets.push(Math.log(spark[i] / spark[i - 1]));
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const sd = Math.sqrt(rets.reduce((a, r) => a + (r - mean) ** 2, 0) / rets.length);
    vol = clamp(sd * 1400, 0, 100); // hourly log-return stdev -> 0..100
  }
  const drawdown = clamp(-num(m.ath_change_percentage, -50), 0, 100);
  const liqRatio = m.market_cap > 0 ? num(m.total_volume) / m.market_cap : 0;
  const illiquid = clamp(70 - Math.log10(Math.max(liqRatio, 1e-5)) * 22, 0, 100);
  return Math.round(clamp(vol * 0.45 + drawdown * 0.3 + illiquid * 0.25, 0, 100) * 10) / 10;
}

export function snapshot(m) {
  return {
    id: m.id, symbol: (m.symbol || '').toUpperCase(), name: m.name,
    price: num(m.current_price), volume: num(m.total_volume),
    ch1h: num(m.price_change_percentage_1h_in_currency),
    ch24h: num(m.price_change_percentage_24h_in_currency),
    ch7d: num(m.price_change_percentage_7d_in_currency),
    momentum: momentumScore(m), risk: riskScore(m),
  };
}

// Decide for one token given current snapshot + previous cycle snapshot (or null).
export function decide(curr, prev, appetiteKey = 'balanced') {
  const a = APPETITES[appetiteKey] ?? APPETITES.balanced;
  const reasons = [];
  let level = 'CLEAR';
  const raise = (l) => { if (l === 'ALERT' || level === 'CLEAR') level = l; };

  if (curr.ch1h <= a.alertDrop1h) { raise('ALERT'); reasons.push(`1h change ${fmtPct(curr.ch1h)} breached ${a.label} alert line ${a.alertDrop1h}%`); }
  else if (curr.ch1h <= a.watchDrop1h) { raise('WATCH'); reasons.push(`1h change ${fmtPct(curr.ch1h)} below watch line ${a.watchDrop1h}%`); }
  if (curr.ch24h <= a.alertDrop24h) { raise('ALERT'); reasons.push(`24h change ${fmtPct(curr.ch24h)} breached alert line ${a.alertDrop24h}%`); }
  if (curr.risk >= a.riskWatch) { raise('WATCH'); reasons.push(`risk score ${curr.risk}/100 at/above ${a.riskWatch}`); }

  if (prev) {
    const riskDelta = Math.round((curr.risk - prev.risk) * 10) / 10;
    if (riskDelta >= a.riskJump) { raise('ALERT'); reasons.push(`risk jumped +${riskDelta} pts since last cycle (${prev.risk} → ${curr.risk})`); }
    const momDelta = Math.round((curr.momentum - prev.momentum) * 10) / 10;
    if (momDelta <= -15) { raise('WATCH'); reasons.push(`momentum deteriorated ${momDelta} pts since last cycle (${prev.momentum} → ${curr.momentum})`); }
    if (prev.volume > 0 && curr.volume >= prev.volume * 3 && curr.ch1h < 0) {
      raise('ALERT'); reasons.push(`volume spiked ${(curr.volume / prev.volume).toFixed(1)}× vs last cycle (${fmtUsd(prev.volume)} → ${fmtUsd(curr.volume)}) while price fell ${fmtPct(curr.ch1h)} in 1h`);
    }
    if (prev.volume > 0 && curr.volume >= prev.volume * 3 && curr.ch1h >= 8) {
      raise('ALERT'); reasons.push(`opportunity: volume ${(curr.volume / prev.volume).toFixed(1)}× vs last cycle with 1h ${fmtPct(curr.ch1h)}`);
    }
  }
  if (level === 'CLEAR') reasons.push(`within ${a.label} tolerances — 1h ${fmtPct(curr.ch1h)}, 24h ${fmtPct(curr.ch24h)}, risk ${curr.risk}/100, momentum ${curr.momentum}/100`);
  return { id: curr.id, symbol: curr.symbol, level, reasons, curr, prev: prev ?? null };
}

// Run one full agent cycle over watched markets. Pure: caller does I/O.
export function runCycle(markets, prevState, appetiteKey = 'balanced') {
  const snaps = markets.map(snapshot);
  const decisions = snaps.map((s) => decide(s, prevState?.[s.id] ?? null, appetiteKey));
  const nextState = Object.fromEntries(snaps.map((s) => [s.id, s]));
  return { decisions, nextState, briefing: briefing(decisions) };
}

export function briefing(decisions) {
  const alerts = decisions.filter((d) => d.level === 'ALERT');
  const watches = decisions.filter((d) => d.level === 'WATCH');
  const clear = decisions.filter((d) => d.level === 'CLEAR');
  const avgRisk = decisions.length ? Math.round(decisions.reduce((a, d) => a + d.curr.risk, 0) / decisions.length * 10) / 10 : 0;
  const avgMom = decisions.length ? Math.round(decisions.reduce((a, d) => a + d.curr.momentum, 0) / decisions.length * 10) / 10 : 0;
  const worst = [...decisions].sort((x, y) => x.curr.ch1h - y.curr.ch1h)[0];
  const lines = [
    `Watching ${decisions.length} Solana tokens · ${alerts.length} ALERT · ${watches.length} WATCH · ${clear.length} CLEAR`,
    `Average risk ${avgRisk}/100 · average momentum ${avgMom}/100`,
  ];
  if (alerts.length) lines.push(`Needs attention: ${alerts.map((d) => `${d.symbol} (${fmtPct(d.curr.ch1h)} 1h)`).join(', ')}`);
  else if (worst) lines.push(`Weakest right now: ${worst.symbol} at ${fmtPct(worst.curr.ch1h)} in 1h — still inside tolerances.`);
  lines.push('Agent stance: alerts only. No trades placed, no signatures requested — you decide.');
  return { alerts: alerts.length, watches: watches.length, clear: clear.length, avgRisk, avgMom, lines };
}
