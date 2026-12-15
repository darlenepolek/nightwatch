// SAMPLE MODE — fictional tokens, simulated cycles. Clearly labeled in UI.
// Each simulated cycle evolves prices with deterministic shocks so the
// agent loop visibly produces ALERT / WATCH / CLEAR decisions offline.
const base = [
  ['sample-sol', 'SOLX', 'Solana X', 172.4, 8.9e10, 3.1e9, -62],
  ['sample-jup', 'JUPX', 'Jupiter X', 0.62, 1.9e9, 8.4e7, -78],
  ['sample-ray', 'RAYX', 'Raydium X', 2.41, 6.4e8, 3.9e7, -71],
  ['sample-bonk', 'BONKX', 'Bonk X', 0.000021, 1.4e9, 1.1e8, -84],
  ['sample-wif', 'WIFX', 'Dogwifhat X', 1.18, 1.2e9, 9.2e7, -88],
  ['sample-pump', 'PUMPX', 'Pump X', 0.0042, 1.5e9, 2.6e8, -55],
  ['sample-orca', 'ORCX', 'Orca X', 3.05, 1.7e8, 6.1e6, -90],
  ['sample-drift', 'DRFX', 'Drift X', 0.38, 1.1e8, 4.4e6, -93],
];
let cycle = 0;
const state = base.map(([id, symbol, name, price, mcap, vol, ath], i) => ({
  id, symbol, name: `${name} (sample)`, price, mcap, vol, ath, seed: 1234 + i * 777,
  spark: Array.from({ length: 168 }, (_, j) => price * (1 + Math.sin(j / 11 + i) * 0.02)),
}));
function rand(s) { s.seed = (s.seed * 1664525 + 1013904223) >>> 0; return s.seed / 4294967296; }

export function sampleMarkets() {
  cycle += 1;
  return state.map((s, i) => {
    // Scripted shocks: cycle 2 dumps WIFX, cycle 3 volume-spikes PUMPX, etc.
    let shock = (rand(s) - 0.52) * 0.03;
    let volMult = 0.9 + rand(s) * 0.3;
    if (cycle === 2 && s.symbol === 'WIFX') shock = -0.13;
    if (cycle === 2 && s.symbol === 'BONKX') shock = -0.055;
    if (cycle === 3 && s.symbol === 'PUMPX') { shock = 0.11; volMult = 4.2; }
    if (cycle === 3 && s.symbol === 'DRFX') shock = -0.09;
    if (cycle >= 4 && i === cycle % state.length) shock = -0.1;
    s.price = Math.max(s.price * (1 + shock), s.price * 0.01);
    s.vol *= volMult;
    s.spark = [...s.spark.slice(1), s.price];
    const ch = (back) => ((s.price / s.spark[s.spark.length - 1 - back]) - 1) * 100;
    return {
      id: s.id, symbol: s.symbol.toLowerCase(), name: s.name, image: '',
      current_price: s.price, market_cap: s.mcap, total_volume: s.vol,
      ath_change_percentage: s.ath,
      price_change_percentage_1h_in_currency: cycle === 1 ? (rand(s) - 0.5) * 2 : shock * 100,
      price_change_percentage_24h_in_currency: ch(24),
      price_change_percentage_7d_in_currency: ch(167),
      sparkline_in_7d: { price: [...s.spark] },
    };
  });
}
export const sampleCycleCount = () => cycle;
