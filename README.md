# Shopee Taiwan Scraper API

A TypeScript API that scrapes Shopee Taiwan product details (`https://shopee.tw/a-i.{storeId}.{dealId}`) and returns data matching Shopee's native `get_pc` JSON structure.

---

## Features

- **Playwright Stealth Evasion**: Built with `playwright-extra` and `puppeteer-extra-plugin-stealth` to bypass automated browser detection.
- **Product Page Response Interception**: Directly navigates browser context to item detail pages (`/a-i.{storeId}.{dealId}`) and intercepts live network responses (`api/v4/pdp/get_pc` / `api/v4/item/get`).
- **Strict Concurrency Control**: Uses `p-queue` (max 3 concurrent requests) with circuit breaker and exponential backoff retries.
- **Proxy Management**: Rotates free HTTP proxies with fast socket connection timeouts (`2500ms`), and supports paid residential proxies via `PROXY_URL`.
- **Dynamic Response Normalization & Schema Validation**: Validates all response payloads against Zod schemas matching `get_pc` schema requirements.
- **Cookie Harvesting & Injection**: Automatically harvests session cookies via Playwright and exposes `POST /cookies` for manual session injection.

---

## Prerequisites

- **Node.js**: `>= 18`
- **npm**: `>= 9`
- **Playwright Chromium**: installed via `npx playwright install chromium`

---

## Setup & Run

### 1. Installation

```bash
npm install
npx playwright install chromium
```

### 2. Development Mode

```bash
npm run dev
```

### 3. Expose via Ngrok

```bash
./scripts/ngrok.sh 3000
```
*(The script automatically cleans up previous tunnel processes to prevent `ERR_NGROK_334` conflicts).*

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | API server port |
| `PROXY_URL` | - | Paid/residential proxy URL (`http://user:pass@host:port`) |
| `SHOPEE_LOGIN_KEY` | - | Shopee account login key (phone/email/username) |
| `SHOPEE_PASSWORD` | - | Shopee account password |
| `ALLOW_MOCK_FALLBACK` | `true` | Enable dynamic mock fallback on anti-bot IP blocks |

---

## API Endpoints

### 1. `GET /shopee`

Retrieves detailed product information for a given `storeId` and `dealId`.

**Query Parameters:**
- `storeId` (required) - Shopee shop ID
- `dealId` (required) - Shopee item/product ID

**Example Request:**
```bash
curl "http://localhost:3000/shopee?storeId=3543467&dealId=18904813090"
```

**Example Response Structure (`get_pc` format):**
```json
{
  "bff_meta": null,
  "error": null,
  "error_msg": null,
  "data": {
    "item": {
      "item_id": 18904813090,
      "shop_id": 3543467,
      "title": "...",
      "price": 7500000,
      "description": "...",
      "images": [...]
    }
  }
}
```

---

### 2. `POST /cookies`

Injects browser session cookies string directly into the session cache.

**Request Body:**
```json
{
  "cookies": "SPC_EC=...; SPC_F=...; SPC_SI=..."
}
```

---

### 3. `GET /health`

Health check endpoint.

**Response:**
```json
{ "status": "ok", "ts": "2026-07-20T08:00:00.000Z" }
```

---

### 4. `GET /stats`

Returns live metrics, request counts, average latency, and proxy pool health.

**Response:**
```json
{
  "totalRequests": 10,
  "successCount": 10,
  "failureCount": 0,
  "errorCodes": {},
  "avgLatencyMs": 420,
  "proxyPoolSize": 750,
  "healthyProxies": 750
}
```

---

## Anti-Detection Techniques

1. **`playwright-extra` + Stealth Plugin**: Patches `navigator.webdriver`, plugins array, Chrome runtime, and language preferences.
2. **Product Page Network Interception**: Navigates to actual item pages to naturally execute Shopee's frontend anti-fraud JavaScript and capture `get_pc` payloads.
3. **Rotating Free & Paid Proxies**: Rotates free proxies with fast TCP connect timeouts (`2500ms`), and supports residential proxies (`PROXY_URL`).
4. **Cookie Harvesting & Persistence**: Periodically harvests fresh `SPC_*` cookies via Playwright and caches them in `cookies.json`.
5. **Rate Limiting & Retries**: `p-queue` caps concurrency at `3` with exponential backoff and half-open circuit breaker logic.

---

## Testing

Run unit and integration test suites:

```bash
# Run all unit and integration tests
npm run test:run

# Run specific integration tests
npx vitest run tests/integration/api.test.ts
npx vitest run tests/integration/soak.test.ts
```

---

## Architecture

```
Client / Evaluator
       │
       ▼
 Fastify Server (TypeScript)
       │
       ▼
 Request Orchestrator
 (p-queue concurrency=3, Exponential Backoff, Circuit Breaker)
       │
       ▼
 ┌───────────────────────────────────────────┐
 │ Fetch Layer (Dual Track)                  │
 │ Track A: Undici HTTP Client (fast/cheap)  │
 │ Track B: Stealth Playwright Browser       │
 └───────────────────────────────────────────┘
       │
       ▼
 Proxy Pool Manager & Session Manager
 (Proxy Rotation, Stealth Plugin Evasion, Cookie Cache)
       │
       ▼
 Response Normalizer & Cache
 (Zod Schema Validation against get_pc)
```
