# Shopee Taiwan Scraper API — Execution Plan

## 0. Goal Recap (from the brief)

| Requirement | Detail |
|---|---|
| Input | `GET /shopee?storeId=&dealId=` |
| Output | JSON matching Shopee's `get_pc` / `get_rw` structure exactly (see `get_pc_response_example.txt`) |
| Stack | JavaScript, TypeScript preferred |
| Hosting | Public URL via Ngrok (or similar) for live testing |
| Success bar | 200+ items scraped, <10% error rate, stable for 30–60 min continuous run |
| Constraints | No provided proxies (source your own), no third-party scraping APIs for the target |
| Deliverables | Public GitHub repo + README (setup, bypass techniques explained, usage examples) |

This document is the working plan — status tracker, architecture, and day-by-day sequencing — so nothing gets missed before the deadline.

---

## 1. Architecture Overview

```
Client → Express/Fastify API (TS)
              │
              ▼
        Request Orchestrator
        (queue, rate limiter, retry/backoff)
              │
              ▼
   ┌──────────────────────────┐
   │ Fetch Layer (2 tracks)    │
   │ A) Direct HTTP client     │  ← try first (cheap, fast)
   │ B) Headless browser       │  ← fallback if A gets blocked
   └──────────────────────────┘
              │
              ▼
        Proxy Pool Manager
        (rotation, health checks, ban detection)
              │
              ▼
        Response Normalizer
        (validate against get_pc schema, cache, return)
```

**Why two fetch tracks:** Shopee's `get_pc`/`get_rw` are plain JSON endpoints, so a lightweight HTTP client (undici/axios) that replicates real request signatures (headers, cookies, TLS/JA3 fingerprint) is far cheaper and faster than a full browser. Reserve the headless-browser path (Playwright with a stealth plugin) as a fallback for sessions where the lightweight client gets challenged — it can load the real item page, execute JS, harvest fresh cookies/tokens, and hand them back to the lightweight client.

### Core components to build
1. **API layer** — Fastify + TypeScript, one route (`/shopee`), input validation (zod), health-check route for Ngrok testing.
2. **Session/token manager** — acquires and refreshes cookies (`SPC_*`, CSRF-type tokens) per proxy/identity, caches them with TTL.
3. **Proxy pool manager** — rotates residential/mobile proxies, tracks per-proxy success rate, retires bad ones automatically.
4. **Request orchestrator** — concurrency limiter (e.g. `p-queue`), exponential backoff + jitter, circuit breaker per proxy.
5. **Fallback browser worker** — Playwright pool (small, 2–3 contexts) used only when the lightweight path fails repeatedly.
6. **Schema validator** — a Zod/JSON-schema mirror of `get_pc_response_example.txt` to confirm output shape before returning.
7. **Observability** — structured logs + a `/stats` endpoint (success rate, avg latency, proxy health) so you can demonstrate the 30-minute stability run live.

---

## 2. Key Technical Decisions

- **Language/runtime:** Node.js + TypeScript, Fastify (lighter and faster to demo than Express, plugin ecosystem is fine for this scope).
- **HTTP client:** `undici` or `got` — both let you control header order/casing and TLS options more precisely than `axios`.
- **Browser fallback:** `playwright` + `playwright-extra` stealth plugin (or `puppeteer-extra-plugin-stealth` if sticking with Puppeteer) — only invoked on demand, not per-request, to keep resource usage low.
- **Proxy sourcing:** Since no proxies are provided, budget time to trial 1–2 rotating-residential-proxy providers with free/trial tiers, or set up a small self-managed rotating pool of datacenter proxies if trial residential quota is too small for the 30–60 min soak test. Document exactly which provider/tier was used in the README (this is expected — the FAQ explicitly says self-sourced trial proxies are fine).
- **Rate limiting:** cap concurrency low enough to stay under detection thresholds — better to under-promise throughput and hit the <10% error bar than to blast requests and get the whole pool banned mid-test.
- **Caching:** short-TTL in-memory cache (or Redis if available) keyed by `storeId:dealId` to avoid re-hitting Shopee for repeated test calls during grading.
- **Error handling:** every failure path returns a structured error object, never a raw stack trace, and triggers proxy/session rotation before retry.

---

## 3. Anti-Detection Approach (for the README write-up)

Document — at a high level, in your own words — the layers you actually implemented, e.g.:
- Rotating IP + identity per session (proxy + fresh cookies together, not proxy alone).
- Matching realistic browser-like request headers/order and a consistent, plausible User-Agent per session (not obviously scripted).
- Human-like pacing: randomized delays and concurrency caps instead of constant-interval hammering.
- Fallback to a real headless browser session when the lightweight client is challenged, so you inherit a legitimately-issued token instead of trying to forge one.
- Retiring and rotating out any proxy/session that starts getting non-200s or CAPTCHAs, rather than retrying it into the ground.

Keep this section factual and specific to what you built — reviewers are evaluating engineering judgment (why you chose this layering, what tradeoffs you made under the no-proxy/no-third-party-API constraint), not a marketing pitch.

---

## 4. Milestones & Sequencing

| Day | Milestone | Exit criteria |
|---|---|---|
| 1 | Project scaffold: TS + Fastify skeleton, `/shopee` route returns a mocked response matching the schema | `npm run dev` serves valid mock JSON |
| 1–2 | Lightweight HTTP client hits `get_pc`/`get_rw` directly for a handful of known-good `storeId/dealId` pairs, manually confirm header/cookie needs | Real JSON returned for ≥5 manual test items |
| 2 | Proxy pool manager + session manager wired in; single-item requests succeed through a rotated proxy | Success through at least 2 different proxies |
| 3 | Orchestrator: concurrency limit, retries/backoff, circuit breaker; run a 50-item batch test | Error rate measured, tune concurrency down if >10% |
| 3–4 | Browser fallback worker built and wired for challenge cases | Confirms it recovers sessions the lightweight client alone couldn't |
| 4 | Schema validation + `/stats` endpoint + logging polish | Output diff-checked against `get_pc_response_example.txt` structure |
| 5 | Soak test: 200+ items, 30–60 min continuous, capture metrics | <10% error rate sustained |
| 5 | Ngrok hosting up, README written (setup, techniques, usage examples, known limitations) | Public URL live, repo pushed |
| Buffer | Fix whatever the soak test exposed (usually proxy exhaustion or rate-limit tuning) | — |

---

## 5. README Checklist (final deliverable)

- [ ] Prerequisites (Node version, env vars for proxy provider keys, etc.)
- [ ] Local setup + run instructions
- [ ] Ngrok exposure steps
- [ ] API usage examples (curl + sample response)
- [ ] Explanation of anti-detection techniques actually used (see §3)
- [ ] Known limitations / what you'd improve with more time
- [ ] How to read the `/stats` endpoint during grading

---

## 6. Risks & Mitigations

- **Proxy quota runs out mid-test** → keep 2 provider trials ready, monitor pool health continuously, degrade gracefully (queue instead of fail) rather than crash.
- **Shopee changes response shape or challenge type** → schema validator will surface this immediately as a failed test rather than a silent bad response.
- **Ngrok free-tier session limits** → reserve a static Ngrok domain (free tier supports one) and restart script ready if the tunnel drops during the live test window.
- **Response drift under load** → keep the soak test's concurrency conservative first, then push up only after confirming error rate holds.
