# Shopee Taiwan Scraper — Refined Design

## Requirements (from brief)

| Requirement | Detail |
|---|---|
| Input | `GET /shopee?storeId=&dealId=` |
| Output | JSON matching Shopee's `get_pc` / `get_rw` structure exactly |
| Stack | JavaScript, TypeScript preferred |
| Hosting | Public URL via Ngrok for live testing |
| Success bar | 200+ items scraped, <10% error rate, stable for 30–60 min continuous run |
| Constraints | No provided proxies (source your own), no third-party scraping APIs |
| Deliverables | Public GitHub repo + README (setup, bypass techniques, usage examples) |

---

## 1. Architecture Overview

```
Client → Fastify API (TypeScript)
              │
              ▼
        Request Orchestrator
        (p-queue concurrency limiter, exponential backoff, circuit breaker)
              │
              ▼
    ┌─────────────────────────────┐
    │ Fetch Layer (2 tracks)       │
    │ A) undici HTTP client        │ ← primary (cheap, fast)
    │ B) Playwright browser        │ ← fallback on non-200
    └─────────────────────────────┘
              │
              ▼
        Proxy Pool Manager
        (free proxy list rotation, health checks, ban detection)
              │
              ▼
        Session Manager
        (Playwright-harvested SPC_* cookies, TTL cache)
              │
              ▼
        Response Normalizer
        (validate against get_pc schema via Zod, cache, return)
```

**Data flow:** `/shopee?storeId=&dealId=` → validate input → check cache → acquire session (cookie from cache or re-harvest) → acquire proxy → make request via undici → if non-200, retry with new proxy → if still failing, trigger Playwright fallback → normalize response → return JSON matching `get_pc` structure.

---

## 2. Project Structure (Layered Architecture)

```
shopee-scraper/
├── src/
│   ├── routes/            # API layer
│   │   ├── shopee.ts      # GET /shopee handler
│   │   └── health.ts      # GET /health, GET /stats
│   ├── services/          # Business logic
│   │   ├── orchestrator.ts    # Request queue, retry, circuit breaker
│   │   ├── scraper.ts         # Coordinates HTTP/browser fetch paths
│   │   └── normalizer.ts      # Response validation & transformation
│   ├── clients/           # External integrations
│   │   ├── http.ts        # undici HTTP client with header/TLS config
│   │   ├── browser.ts     # Playwright pool for cookie harvesting + fallback
│   │   └── proxy.ts       # Free proxy list fetcher, rotation, health tracking
│   ├── models/            # Data types & schemas
│   │   ├── shopee.ts      # Zod schemas for get_pc response
│   │   └── types.ts       # TypeScript interfaces
│   ├── utils/             # Shared helpers
│   │   ├── cache.ts       # In-memory TTL cache (Map-based)
│   │   ├── logger.ts      # Structured JSON logging
│   │   └── delay.ts       # Randomized sleep for rate limiting
│   └── index.ts           # Fastify bootstrap, plugin registration
├── tests/
│   ├── unit/              # Unit tests per component
│   │   ├── proxy.test.ts
│   │   ├── cache.test.ts
│   │   ├── normalizer.test.ts
│   │   └── schema.test.ts
│   └── integration/       # Full flow tests
│       ├── api.test.ts    # Hit /shopee, validate response shape
│       └── soak.test.ts   # 30-min continuous run test
├── docs/
│   └── plans/
├── package.json
├── tsconfig.json
└── README.md
```

---

## 3. Component Specifications

### 3a. Proxy Pool Manager (`src/clients/proxy.ts`)
- **Source:** Fetch free proxy lists from public APIs (e.g., `proxyscrape.com`, `free-proxy-list.net`)
- **Rotation:** Random selection per request, no proxy reused consecutively
- **Health tracking:** Track success/failure per proxy; retire after 3 consecutive failures
- **Refresh:** Re-fetch proxy list every 5 minutes (free lists update frequently)
- **Format:** Support HTTP/HTTPS proxies, validate they're alive with a quick HEAD request before use

### 3b. Session Manager (`src/clients/browser.ts`)
- **Harvesting:** On startup + every 30 minutes, launch Playwright, visit `shopee.tw`, let cookies set naturally
- **Cookies to capture:** `SPC_*`, `SC_*`, CSRF tokens, any `set-cookie` headers from Shopee domains
- **Caching:** Store cookies in memory with 25-minute TTL (refresh before expiry)
- **Fallback:** Same Playwright pool doubles as the fallback browser when HTTP client gets non-200

### 3c. HTTP Client (`src/clients/http.ts`)
- **Library:** `undici` (faster, more control over headers/TLS than axios)
- **Headers:** Mirror realistic Chrome headers, consistent User-Agent per session
- **On non-200:** Return error object, trigger proxy rotation; if 2+ consecutive failures, trigger Playwright fallback

### 3d. Request Orchestrator (`src/services/orchestrator.ts`)
- **Queue:** `p-queue` with concurrency limit of 3 (conservative for free proxies)
- **Backoff:** Exponential backoff with jitter: 1s, 2s, 4s, 8s, max 3 retries
- **Circuit breaker:** Per-proxy; open after 5 failures, half-open after 30s

### 3e. Response Normalizer (`src/services/normalizer.ts`)
- **Schema:** Zod mirror of `get_pc_response_example.txt` structure
- **Validation:** Validate response matches schema; strip unnecessary fields for output
- **Caching:** Cache normalized responses keyed by `storeId:dealId` with 5-minute TTL

---

## 4. Error Handling

**API error responses** (Shopee-style format):

```json
{
  "error": "PROXY_EXHAUSTED",
  "error_msg": "All proxies in pool are unhealthy. Retrying in 30s."
}
```

**Error codes:**

| Code | Meaning |
|---|---|
| `INVALID_PARAMS` | Missing or invalid storeId/dealId |
| `PROXY_EXHAUSTED` | No healthy proxies available |
| `SESSION_EXPIRED` | Cookies rejected, re-harvesting |
| `SHOPEE_BLOCKED` | CAPTCHA/challenge detected |
| `SCRAPE_FAILED` | Request failed after all retries |
| `INTERNAL_ERROR` | Unexpected server error |

**Behavior:** Every failure path returns the structured error object (never raw stack traces) and triggers proxy/session rotation before retry. The `/stats` endpoint tracks error counts by code.

---

## 5. Testing Strategy

**Unit tests** (per component):
- `proxy.test.ts` — proxy fetch, health check, retirement logic
- `cache.test.ts` — TTL expiration, get/set, cache key generation
- `normalizer.test.ts` — response validation against Zod schema
- `schema.test.ts` — validate `get_pc_response_example.txt` passes schema

**Integration tests** (full flow):
- `api.test.ts` — hit `/shopee?storeId=X&dealId=Y` with known test IDs, validate response shape matches `get_pc` structure
- `soak.test.ts` — run 50-item batch, measure error rate, verify <10% threshold

**Framework:** Vitest (fast, TypeScript-native, good for this stack)

**Manual verification:** curl commands in README for quick testing, plus `/stats` endpoint to monitor live.

---

## 6. Milestones & Sequencing

| Day | Milestone | Exit criteria |
|---|---|---|
| 1 | Project scaffold: TS + Fastify + layered structure, `/shopee` route returns mock JSON matching schema | `npm run dev` serves valid mock |
| 1 | Unit tests: cache, schema validator | Tests pass |
| 1–2 | HTTP client (undici) + proxy pool manager (free list fetching, health tracking) | Single request succeeds through a rotated proxy |
| 2 | Session manager: Playwright cookie harvesting + TTL cache | Cookies acquired, reused across requests |
| 2 | Unit tests: proxy health, cache TTL | Tests pass |
| 3 | Orchestrator: p-queue concurrency, exponential backoff, circuit breaker | 50-item batch test runs, error rate measured |
| 3 | Integration test: api.test.ts | Full flow test passes |
| 3–4 | Browser fallback worker: Playwright pool, non-200 trigger | Fallback recovers failed sessions |
| 4 | Normalizer: Zod schema validation, response caching, `/stats` endpoint | Output diff-checked against `get_pc_response_example.txt` |
| 4 | Soak test: 200+ items, 30–60 min continuous | <10% error rate sustained |
| 5 | Ngrok hosting, README (setup, techniques, usage, limitations) | Public URL live, repo pushed |
| Buffer | Fix soak test issues (proxy exhaustion, rate-limit tuning) | — |

---

## 7. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| **Free proxies unreliable** | Aggressive health checks (retire after 3 failures), re-fetch list every 5 min, fallback to Playwright when proxy pool is thin |
| **Proxy list sources go down** | Maintain 2-3 free proxy list sources, failover between them |
| **Shopee blocks free proxy IPs** | Rotate frequently, don't reuse same proxy for consecutive requests, fallback to browser when challenged |
| **Cookie harvesting fails** | Retry with fresh Playwright context, log which cookies were captured vs missing |
| **Ngrok free-tier session limits** | Use static Ngrok domain, have restart script ready |
| **Response drift under load** | Keep soak test concurrency conservative (3), increase only after confirming error rate holds |
| **Playwright resource exhaustion** | Pool limited to 2-3 browser contexts, kill idle contexts after 5 min |

---

## 8. Key Technical Decisions Log

| Decision | Choice | Rationale |
|---|---|---|
| Language/Runtime | Node.js + TypeScript | Required by brief, Fastify has excellent TS support |
| HTTP Client | undici | Faster than axios, more control over headers/TLS |
| Browser | Playwright | Modern, reliable, good stealth plugin support |
| Proxy source | Free proxy lists | Zero cost, acceptable for hiring exercise with robust health checks |
| Session management | Browser-harvested cookies | Most reliable approach, Playwright handles JS challenges naturally |
| Fallback trigger | Non-200 response | Simple, deterministic, easy to debug |
| Error format | Shopee-style `{error, error_msg}` | Consistent with what we're scraping |
| Testing | Unit + Integration (Vitest) | Thorough coverage, Vitest is fast and TS-native |
| Project structure | Layered architecture | Clean separation, conventional, easy to navigate |
