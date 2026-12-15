import { test } from 'node:test';
import assert from 'node:assert/strict';
import { momentumScore, riskScore, decide, runCycle, briefing, snapshot } from './agent.js';

const mkt = (over = {}) => ({
  id: 'test', symbol: 'tst', name: 'Test', current_price: 10, market_cap: 1e9,
  total_volume: 5e7, ath_change_percentage: -40,
  price_change_percentage_1h_in_currency: 0,
  price_change_percentage_24h_in_currency: 0,
  price_change_percentage_7d_in_currency: 0,
  sparkline_in_7d: { price: Array.from({ length: 168 }, (_, i) => 10 + Math.sin(i / 9) * 0.05) },
  ...over,
});

test('momentum: flat = 50, pump > 50, dump < 50', () => {
  assert.equal(momentumScore(mkt()), 50);
  assert.ok(momentumScore(mkt({ price_change_percentage_1h_in_currency: 10 })) > 58);
  assert.ok(momentumScore(mkt({ price_change_percentage_24h_in_currency: -30 })) < 40);
});
test('risk: volatile illiquid deep-drawdown scores higher than calm liquid', () => {
  const calm = riskScore(mkt());
  const wild = riskScore(mkt({
    ath_change_percentage: -95, total_volume: 1e4,
    sparkline_in_7d: { price: Array.from({ length: 168 }, (_, i) => 10 * (1 + (i % 2 ? 0.12 : -0.1))) },
  }));
  assert.ok(wild > calm + 20, `${wild} vs ${calm}`);
  assert.ok(calm >= 0 && wild <= 100);
});
test('decide: sharp 1h drop = ALERT with cited data', () => {
  const d = decide(snapshot(mkt({ price_change_percentage_1h_in_currency: -11 })), null, 'balanced');
  assert.equal(d.level, 'ALERT');
  assert.match(d.reasons.join(' '), /-11\.0%/);
});
test('decide: appetite changes thresholds', () => {
  const s = snapshot(mkt({ price_change_percentage_1h_in_currency: -6 }));
  assert.equal(decide(s, null, 'conservative').level, 'ALERT');
  assert.equal(decide(s, null, 'aggressive').level, 'CLEAR');
});
test('decide: calm token = CLEAR with tolerances cited', () => {
  const d = decide(snapshot(mkt()), null, 'balanced');
  assert.equal(d.level, 'CLEAR');
  assert.match(d.reasons[0], /within Balanced tolerances/);
});
test('decide: risk jump vs previous cycle = ALERT', () => {
  const prev = { ...snapshot(mkt()), risk: 30 };
  const curr = { ...snapshot(mkt()), risk: 52 };
  const d = decide(curr, prev, 'balanced');
  assert.equal(d.level, 'ALERT');
  assert.match(d.reasons.join(' '), /risk jumped \+22/);
});
test('decide: volume spike on falling price = ALERT', () => {
  const prev = { ...snapshot(mkt()), volume: 1e7 };
  const curr = { ...snapshot(mkt({ price_change_percentage_1h_in_currency: -2 })), volume: 4e7 };
  assert.equal(decide(curr, prev, 'balanced').level, 'ALERT');
});
test('runCycle: state carries over, briefing counts add up', () => {
  const markets = [mkt({ id: 'a', symbol: 'aaa' }), mkt({ id: 'b', symbol: 'bbb', price_change_percentage_1h_in_currency: -15 })];
  const r1 = runCycle(markets, null, 'balanced');
  assert.equal(r1.briefing.alerts, 1);
  assert.equal(r1.briefing.alerts + r1.briefing.watches + r1.briefing.clear, 2);
  const r2 = runCycle(markets, r1.nextState, 'balanced');
  assert.equal(r2.decisions.length, 2);
  assert.ok(r2.nextState.a && r2.nextState.b);
});
test('briefing: empty watchlist does not crash', () => {
  const b = briefing([]);
  assert.equal(b.alerts, 0);
  assert.match(b.lines[0], /Watching 0/);
});
