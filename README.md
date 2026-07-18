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
