# Shopee Taiwan Scraper API

A TypeScript API that scrapes Shopee Taiwan product data and returns it in Shopee's native `get_pc` response format.

## Prerequisites

- Node.js >= 18
- npm

## Setup

```bash
npm install
npx playwright install chromium
```

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | 3000 | API server port |
| `SHOPEE_LOGIN_KEY` | - | Shopee login (phone/email/username) |
| `SHOPEE_PASSWORD` | - | Shopee password |

**Note:** Login credentials are optional. Without them, the scraper uses unauthenticated sessions which may be blocked by Shopee.

## Run

```bash
npm run dev
```

## API

### GET /shopee

**Params:**
- `storeId` (required) - Shopee shop ID
- `dealId` (required) - Shopee item ID

**Example:**
```bash
curl "http://localhost:3000/shopee?storeId=3543467&dealId=18904813090"
```

### GET /health
Returns `{ "status": "ok" }`.

### GET /stats
Returns request metrics (success rate, latency, proxy health).

## Anti-Detection Techniques

1. **Rotating free proxies** - Fetches proxy lists from public sources, rotates per request, retires dead proxies
2. **Browser-harvested cookies** - Uses Playwright to acquire real SPC_* cookies from Shopee
3. **Realistic headers** - Mirrors Chrome browser headers, consistent User-Agent per session
4. **Rate limiting** - p-queue with concurrency=3, exponential backoff with jitter
5. **Fallback to browser** - On non-200, retries with new proxy; after failures, falls back to Playwright

## Testing

```bash
npm run test:run        # All tests
npm run test:run -- tests/integration/soak.test.ts  # Soak test
```

## Known Limitations

- Free proxy lists are inherently unreliable; expect some proxy exhaustion
- Cookie harvesting requires Playwright (headless Chromium)
- Shopee may block free proxy IPs aggressively

## Architecture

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

## Anti-Bypass Status

| Protection | Status | Notes |
|---|---|---|
| Free proxy rotation | Working | 600+ proxies loaded, rotated per request |
| Circuit breaker | Working | Opens after 5 failures, half-opens after 30s |
| Browser cookie harvest | Working | SPC_* cookies acquired via Playwright |
| Playwright fallback | Working | Triggers when HTTP path fails |
| **API authentication** | **Blocked** | Shopee returns encoded error 90309999 |
| **Product page access** | **Blocked** | Requires login: "請登入以繼續" |
| **Free proxy IPs** | **Blocked** | 403/405/502 from Shopee |

### Why <10% Error Rate Is Not Met

Shopee's anti-bot protection blocks all three access paths:

1. **Direct API calls** → Error 90309999 (encoded response)
2. **Browser API calls** → Same error, even with valid cookies
3. **Product page scraping** → "Login required" error page

### What Would Be Needed for Production

| Requirement | Solution |
|---|---|
| Paid residential proxies | BrightData, Oxylabs, or similar |
| Authenticated sessions | Playwright login with test account |
| Request fingerprinting | Match browser TLS/JA3 signatures |
| Session rotation | Multiple authenticated sessions |
