# NightWatch — the agent that watches your Solana tokens while you sleep

An autonomous watch agent for the CoinGecko × Superteam **Long Tail Hackathon**
(AI Agents track). You give NightWatch a watchlist of Solana tokens and a risk
appetite; it runs a visible decision loop — **observe → analyze → decide →
report** — on demand or on a timer, and alerts you with reasoning that cites
the exact data behind every call.

**Alerts only.** NightWatch never trades, never requests a signature, and
never touches your keys. It watches so you don't have to; you decide.

![Agent console](screenshots/console.png)
![Decision log](screenshots/decision-log.png)
![Mobile](screenshots/mobile.png)

## Run it

Zero-build static app. From this folder:

```bash
python3 -m http.server 8080
# open http://localhost:8080
```

- **Live mode:** paste a free CoinGecko Demo key (or Analyst/Pro key) in the
  settings panel. The key is stored only in your browser's `localStorage`
  and sent only as a header to CoinGecko. Keyless access is attempted if no
  key is saved (rate limits may apply).
- **Sample mode:** open `?sample=1` for labeled simulated cycles with
  fictional tokens — the full agent loop runs offline and visibly produces
  ALERT / WATCH / CLEAR decisions as the simulated market moves.
- **Tests:** `node --test agent.test.mjs` (9 tests, reasoning engine).

## The agent loop

Each cycle the agent shows its tool steps in the console:

1. `observe` — `fetch_markets(category="solana-ecosystem")` pulls the top
   100 Solana-ecosystem tokens from CoinGecko with price, 1h/24h/7d change,
   volume, market cap, ATH distance, and 7-day sparklines.
2. `analyze` — `score_token` computes a momentum score (weighted 1h/24h/7d)
   and a risk score (sparkline volatility, ATH drawdown, liquidity) per
   watched token; `compare_state` diffs against the previous cycle's
   snapshot persisted in `localStorage`.
3. `decide` — the reasoning engine emits **ALERT / WATCH / CLEAR** per token
   against your risk appetite (Conservative / Balanced / Aggressive
   thresholds), including stateful triggers: risk jumps, momentum
   deterioration, and volume spikes vs the previous cycle.
4. `report` — a portfolio-style briefing plus a persistent decision log.
   Every entry cites the exact numbers that triggered it (e.g. *"1h change
   -11.0% breached Balanced alert line -8%"*). Optional browser
   notifications fire on ALERT, so it can genuinely watch while you sleep.

The "brain" is a **transparent rule-based reasoning engine** (`agent.js`,
unit-tested) — deliberately not a black-box LLM. Every alert is auditable
back to CoinGecko data points.

## How CoinGecko is used

CoinGecko is the agent's senses — without it there is nothing to decide on.
`/coins/markets?category=solana-ecosystem&sparkline=true&
price_change_percentage=1h,24h,7d` (1 request per cycle) feeds every score
and trigger; `/coins/list?include_platform=true` resolves Solana mint
addresses for Solscan links and maps wallet holdings back to watchlist
tokens. Supports Demo (`x-cg-demo-api-key`) and Analyst/Pro
(`x-cg-pro-api-key`) keys.

## How Solana is used

The watchlist is Solana-native: every token comes from CoinGecko's
solana-ecosystem category, mint addresses resolve to Solscan links, and you
can seed the watchlist read-only from any Solana wallet address — holdings
are read via the Jupiter Ultra holdings API and mapped to CoinGecko ids.
Public address only; no signature is ever requested.

## Disclosure

Built 15 Dec 2026 during the Long Tail Hackathon for the AI Agents track.
A separate, distinct project from the author's Analytics-track entry
(one project, one track). Sample mode uses fictional tokens and simulated
cycles, clearly labeled in the UI; live mode uses real CoinGecko data only.

Data by CoinGecko · Powered by Solana · MIT licensed.
