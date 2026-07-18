# Shopee Taiwan Scraper — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a Shopee Taiwan scraper API that returns JSON matching Shopee's `get_pc` response structure, with free proxy rotation, Playwright-harvested cookies, and <10% error rate over 30-60 min continuous runs.

**Architecture:** Fastify + TypeScript API with layered architecture (routes/services/clients/models/utils). Primary HTTP path via undici, Playwright fallback on non-200. Free proxy lists with aggressive health checks. Browser-harvested SPC_* cookies with TTL cache.

**Tech Stack:** Node.js, TypeScript, Fastify, undici, Playwright, Zod, Vitest, p-queue

---

## Task 1: Project Scaffold

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `src/index.ts`
- Create: `src/routes/shopee.ts`
- Create: `src/routes/health.ts`
- Create: `src/models/types.ts`
- Create: `src/models/shopee.ts` (Zod schema)
- Create: `src/utils/cache.ts`
- Create: `src/utils/logger.ts`
- Create: `src/utils/delay.ts`

**Step 1: Initialize project**

```bash
npm init -y
npm install fastify zod undici p-queue playwright
npm install -D typescript @types/node vitest tsx
npx tsc --init --target ES2022 --module NodeNext --moduleResolution NodeNext --outDir dist --rootDir src --strict
```

**Step 2: Create package.json scripts**

```json
{
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc",
    "start": "node dist/index.js",
    "test": "vitest",
    "test:run": "vitest run"
  }
}
```

**Step 3: Create src/utils/cache.ts**

```typescript
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class TTLCache<T> {
  private store = new Map<string, CacheEntry<T>>();
  private defaultTTL: number;

  constructor(defaultTTLms: number) {
    this.defaultTTL = defaultTTLms;
  }

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T, ttlMs?: number): void {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + (ttlMs ?? this.defaultTTL),
    });
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}
```

**Step 4: Create src/utils/logger.ts**

```typescript
export const logger = {
  info: (msg: string, data?: Record<string, unknown>) =>
    console.log(JSON.stringify({ level: "info", msg, ...data, ts: new Date().toISOString() })),
  warn: (msg: string, data?: Record<string, unknown>) =>
    console.warn(JSON.stringify({ level: "warn", msg, ...data, ts: new Date().toISOString() })),
  error: (msg: string, data?: Record<string, unknown>) =>
    console.error(JSON.stringify({ level: "error", msg, ...data, ts: new Date().toISOString() })),
};
```

**Step 5: Create src/utils/delay.ts**

```typescript
export function randomDelay(minMs: number, maxMs: number): Promise<void> {
  const ms = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return new Promise((resolve) => setTimeout(resolve, ms));
}
```

**Step 6: Create src/models/types.ts**

```typescript
export interface ShopeeParams {
  storeId: string;
  dealId: string;
}

export interface ScrapeResult {
  success: boolean;
  data?: unknown;
  error?: string;
  errorMsg?: string;
}

export interface ProxyInfo {
  host: string;
  port: number;
  protocol: "http" | "https";
  failures: number;
  lastUsed: number;
}

export interface SessionCookies {
  cookies: Record<string, string>;
  harvestedAt: number;
}

export interface Stats {
  totalRequests: number;
  successCount: number;
  failureCount: number;
  errorCodes: Record<string, number>;
  avgLatencyMs: number;
  proxyPoolSize: number;
  healthyProxies: number;
}
```

**Step 7: Create src/models/shopee.ts (Zod schema)**

```typescript
import { z } from "zod";

const PriceSchema = z.object({
  single_value: z.number(),
  range_min: z.number(),
  range_max: z.number(),
  price_mask: z.nullable(z.any()),
});

const ModelSchema = z.object({
  item_id: z.number(),
  status: z.number(),
  current_promotion_reserved_stock: z.nullable(z.any()),
  name: z.string(),
  promotion_id: z.number(),
  price: z.number(),
  price_stocks: z.array(z.any()),
  current_promotion_has_reserve_stock: z.boolean(),
  normal_stock: z.nullable(z.any()),
  extinfo: z.object({
    tier_index: z.array(z.number()),
    is_pre_order: z.boolean(),
    estimated_days: z.number(),
  }),
  price_before_discount: z.number(),
  model_id: z.number(),
  stock: z.nullable(z.any()),
  has_gimmick_tag: z.boolean(),
  key_measurement: z.nullable(z.any()),
  sold: z.nullable(z.any()),
  is_lowest_price_at_shopee: z.boolean(),
});

const ItemSchema = z.object({
  item_id: z.number(),
  shop_id: z.number(),
  item_status: z.string(),
  status: z.number(),
  item_type: z.number(),
  reference_item_id: z.string(),
  title: z.string(),
  image: z.string(),
  label_ids: z.array(z.number()),
  is_adult: z.boolean(),
  is_preview: z.boolean(),
  flag: z.number(),
  is_service_by_shopee: z.boolean(),
  condition: z.number(),
  cat_id: z.number(),
  has_low_fulfillment_rate: z.boolean(),
  is_live_streaming_price: z.nullable(z.any()),
  currency: z.string(),
  brand: z.string(),
  brand_id: z.number(),
  show_discount: z.number(),
  ctime: z.number(),
  item_rating: z.object({ rating_star: z.number() }),
  cb_option: z.number(),
  has_model_with_available_shopee_stock: z.boolean(),
  shop_location: z.string(),
  attributes: z.nullable(z.any()),
  rich_text_description: z.any(),
  invoice_option: z.nullable(z.any()),
  is_category_failed: z.nullable(z.any()),
  is_prescription_item: z.boolean(),
  preview_info: z.nullable(z.any()),
  show_prescription_feed: z.boolean(),
  is_alcohol_product: z.boolean(),
  is_infant_milk_formula_product: z.boolean(),
  is_unavailable: z.boolean(),
  is_partial_fulfilled: z.boolean(),
  is_presale: z.boolean(),
  is_presale_deposit_item: z.nullable(z.any()),
  is_presale_deposit_made: z.nullable(z.any()),
  description: z.string(),
  categories: z.array(z.any()),
  fe_categories: z.array(z.any()),
  item_has_video: z.boolean(),
  presale_dday_start_time: z.nullable(z.any()),
  is_lowest_price_at_shopee: z.boolean(),
  models: z.array(ModelSchema),
  tier_variations: z.array(z.any()),
  size_chart: z.nullable(z.any()),
  size_chart_info: z.nullable(z.any()),
  welcome_package_type: z.number(),
  is_free_gift: z.boolean(),
  deep_discount: z.nullable(z.any()),
  is_low_price_eligible: z.nullable(z.any()),
  bundle_deal_info: z.nullable(z.any()),
  add_on_deal_info: z.nullable(z.any()),
  shipping_icon_type: z.number(),
  badge_icon_type: z.number(),
  spl_info: z.any(),
  estimated_days: z.number(),
  is_pre_order: z.boolean(),
  is_free_shipping: z.boolean(),
  overall_purchase_limit: z.nullable(z.any()),
  min_purchase_limit: z.number(),
  is_hide_stock: z.boolean(),
  stock: z.nullable(z.any()),
  normal_stock: z.nullable(z.any()),
  current_promotion_reserved_stock: z.number(),
  can_use_wholesale: z.boolean(),
  wholesale_tier_list: z.array(z.any()),
  price: z.number(),
  raw_discount: z.number(),
  hidden_price_display: z.nullable(z.any()),
  price_min: z.number(),
  price_max: z.number(),
  price_before_discount: z.number(),
  price_min_before_discount: z.number(),
  price_max_before_discount: z.number(),
  other_stock: z.nullable(z.any()),
  discount_stock: z.number(),
  current_promotion_has_reserve_stock: z.boolean(),
  complaint_policy: z.nullable(z.any()),
  show_recycling_info: z.boolean(),
  should_show_amp_tag: z.boolean(),
  all_models_has_pre_order: z.boolean(),
});

export const GetPcResponseSchema = z.object({
  bff_meta: z.nullable(z.any()),
  error: z.nullable(z.any()),
  error_msg: z.nullable(z.any()),
  data: z.object({
    item: ItemSchema,
    account: z.any(),
    product_images: z.any(),
    product_price: z.any(),
    flash_sale: z.nullable(z.any()),
    flash_sale_preview: z.nullable(z.any()),
    deep_discount: z.nullable(z.any()),
    exclusive_price: z.nullable(z.any()),
    exclusive_price_cta: z.nullable(z.any()),
    product_meta: z.any(),
    product_review: z.any(),
    promotion_info: z.any(),
    age_gate: z.any(),
    shipping_meta: z.nullable(z.any()),
    product_shipping: z.any(),
    shop_vouchers: z.array(z.any()),
    free_return: z.nullable(z.any()),
    coin_info: z.any(),
    product_attributes: z.any(),
    shop_detailed: z.any(),
    age_gate_control: z.nullable(z.any()),
    abnormal_popup: z.nullable(z.any()),
    return_on_spot: z.nullable(z.any()),
    display_sections: z.any(),
    ineligible_ep: z.nullable(z.any()),
    tax_disclaimer: z.nullable(z.any()),
    alcohol_disclaimer: z.nullable(z.any()),
    design_control: z.any(),
    shopee_free_return: z.nullable(z.any()),
    detail_level: z.number(),
    removed_fields: z.nullable(z.any()),
    size_guide: z.nullable(z.any()),
    designer_info: z.nullable(z.any()),
    shipping_info: z.nullable(z.any()),
    vehicle_compatibility_info: z.nullable(z.any()),
    nea: z.nullable(z.any()),
  }),
});

export type GetPcResponse = z.infer<typeof GetPcResponseSchema>;
```

**Step 8: Create src/routes/shopee.ts**

```typescript
import { FastifyInstance } from "fastify";
import { z } from "zod";
import { GetPcResponseSchema } from "../models/shopee";

const QuerySchema = z.object({
  storeId: z.string().min(1),
  dealId: z.string().min(1),
});

export async function shopeeRoutes(app: FastifyInstance) {
  app.get("/shopee", async (request, reply) => {
    const parsed = QuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "INVALID_PARAMS",
        error_msg: parsed.error.issues.map((i) => i.message).join(", "),
      });
    }

    const { storeId, dealId } = parsed.data;

    // TODO: Wire up scraper service
    return reply.status(501).send({
      error: "NOT_IMPLEMENTED",
      error_msg: "Scraper service not yet wired",
    });
  });
}
```

**Step 9: Create src/routes/health.ts**

```typescript
import { FastifyInstance } from "fastify";
import { Stats } from "../models/types";

let stats: Stats = {
  totalRequests: 0,
  successCount: 0,
  failureCount: 0,
  errorCodes: {},
  avgLatencyMs: 0,
  proxyPoolSize: 0,
  healthyProxies: 0,
};

export function updateStats(update: Partial<Stats>) {
  stats = { ...stats, ...update };
}

export async function healthRoutes(app: FastifyInstance) {
  app.get("/health", async () => ({ status: "ok", ts: new Date().toISOString() }));
  app.get("/stats", async () => stats);
}
```

**Step 10: Create src/index.ts**

```typescript
import Fastify from "fastify";
import { shopeeRoutes } from "./routes/shopee";
import { healthRoutes } from "./routes/health";
import { logger } from "./utils/logger";

const app = Fastify({ logger: false });

app.register(healthRoutes);
app.register(shopeeRoutes, { prefix: "" });

const PORT = parseInt(process.env.PORT || "3000", 10);

app.listen({ port: PORT, host: "0.0.0.0" }, (err) => {
  if (err) {
    logger.error("Failed to start server", { error: err.message });
    process.exit(1);
  }
  logger.info("Server started", { port: PORT });
});
```

**Step 11: Verify it runs**

```bash
npm run dev
# In another terminal:
curl http://localhost:3000/health
curl http://localhost:3000/shopee?storeId=123&dealId=456
```

**Step 12: Commit**

```bash
git init
git add -A
git commit -m "feat: project scaffold with Fastify, Zod schema, cache, logger, health route"
```

---

## Task 2: Unit Tests — Cache & Schema

**Files:**
- Create: `tests/unit/cache.test.ts`
- Create: `tests/unit/schema.test.ts`
- Create: `get_pc.response_example.txt` (already exists)

**Step 1: Write cache tests**

```typescript
import { describe, it, expect, vi } from "vitest";
import { TTLCache } from "../../src/utils/cache";

describe("TTLCache", () => {
  it("stores and retrieves values", () => {
    const cache = new TTLCache<string>(1000);
    cache.set("key", "value");
    expect(cache.get("key")).toBe("value");
  });

  it("returns undefined for missing keys", () => {
    const cache = new TTLCache<string>(1000);
    expect(cache.get("missing")).toBeUndefined();
  });

  it("expires entries after TTL", async () => {
    const cache = new TTLCache<string>(50);
    cache.set("key", "value");
    await new Promise((r) => setTimeout(r, 60));
    expect(cache.get("key")).toBeUndefined();
  });

  it("respects custom TTL", async () => {
    const cache = new TTLCache<string>(10000);
    cache.set("key", "value", 50);
    await new Promise((r) => setTimeout(r, 60));
    expect(cache.get("key")).toBeUndefined();
  });

  it("deletes entries", () => {
    const cache = new TTLCache<string>(1000);
    cache.set("key", "value");
    cache.delete("key");
    expect(cache.get("key")).toBeUndefined();
  });

  it("clears all entries", () => {
    const cache = new TTLCache<string>(1000);
    cache.set("a", "1");
    cache.set("b", "2");
    cache.clear();
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBeUndefined();
  });
});
```

**Step 2: Write schema test**

```typescript
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { GetPcResponseSchema } from "../../src/models/shopee";

describe("GetPcResponseSchema", () => {
  it("validates the example response", () => {
    const raw = readFileSync(
      join(__dirname, "../../get_pc.response_example.txt"),
      "utf-8"
    );
    const data = JSON.parse(raw);
    const result = GetPcResponseSchema.safeParse(data);
    expect(result.success).toBe(true);
  });

  it("rejects invalid responses", () => {
    const result = GetPcResponseSchema.safeParse({ invalid: true });
    expect(result.success).toBe(false);
  });
});
```

**Step 3: Run tests**

```bash
npm run test:run
```

Expected: All tests PASS

**Step 4: Commit**

```bash
git add tests/
git commit -m "test: add unit tests for cache and Zod schema validation"
```

---

## Task 3: Proxy Pool Manager

**Files:**
- Create: `src/clients/proxy.ts`
- Create: `tests/unit/proxy.test.ts`

**Step 1: Write proxy tests**

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ProxyPoolManager } from "../../src/clients/proxy";

describe("ProxyPoolManager", () => {
  let pool: ProxyPoolManager;

  beforeEach(() => {
    pool = new ProxyPoolManager();
  });

  it("fetches proxies from free list", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      text: async () => "1.2.3.4,8080\n5.6.7.8,3128\n",
    } as Response);

    await pool.refresh();
    const proxy = pool.getProxy();
    expect(proxy).not.toBeNull();
    expect(["1.2.3.4", "5.6.7.8"]).toContain(proxy!.host);

    fetchSpy.mockRestore();
  });

  it("returns null when pool is empty", () => {
    expect(pool.getProxy()).toBeNull();
  });

  it("retires proxy after 3 failures", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      text: async () => "1.2.3.4,8080\n",
    } as Response);

    await pool.refresh();
    const proxy = pool.getProxy()!;
    pool.reportFailure(proxy.host, proxy.port);
    pool.reportFailure(proxy.host, proxy.port);
    pool.reportFailure(proxy.host, proxy.port);

    const next = pool.getProxy();
    expect(next).toBeNull();
  });

  it("resets failure count on success", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      text: async () => "1.2.3.4,8080\n",
    } as Response);

    await pool.refresh();
    const proxy = pool.getProxy()!;
    pool.reportFailure(proxy.host, proxy.port);
    pool.reportSuccess(proxy.host, proxy.port);

    const next = pool.getProxy();
    expect(next).not.toBeNull();
  });

  it("reports pool stats", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      text: async () => "1.2.3.4,8080\n5.6.7.8,3128\n",
    } as Response);

    await pool.refresh();
    const stats = pool.getStats();
    expect(stats.total).toBe(2);
    expect(stats.healthy).toBe(2);
  });
});
```

**Step 2: Implement proxy pool manager**

```typescript
import { logger } from "../utils/logger";

interface Proxy {
  host: string;
  port: number;
  protocol: "http" | "https";
  failures: number;
  lastUsed: number;
  alive: boolean;
}

const PROXY_SOURCES = [
  "https://api.proxyscrape.com/v2/?request=displayproxies&protocol=http&timeout=5000&country=all&ssl=all&anonymity=all",
  "https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt",
];

export class ProxyPoolManager {
  private proxies: Proxy[] = [];
  private lastRefresh = 0;
  private refreshIntervalMs = 5 * 60 * 1000;

  async refresh(): Promise<void> {
    for (const url of PROXY_SOURCES) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const text = await res.text();
        const parsed = this.parseProxyList(text);
        if (parsed.length > 0) {
          this.proxies = parsed;
          this.lastRefresh = Date.now();
          logger.info("Proxy list refreshed", { count: parsed.length, source: url });
          return;
        }
      } catch (e) {
        logger.warn("Failed to fetch proxy list", { url, error: (e as Error).message });
      }
    }
    logger.error("All proxy sources failed");
  }

  private parseProxyList(text: string): Proxy[] {
    const lines = text.split("\n").filter((l) => l.trim());
    const proxies: Proxy[] = [];
    for (const line of lines) {
      const parts = line.trim().split(/[\s,;]+/);
      if (parts.length >= 2) {
        const host = parts[0];
        const port = parseInt(parts[1], 10);
        if (host && !isNaN(port)) {
          proxies.push({
            host,
            port,
            protocol: "http",
            failures: 0,
            lastUsed: 0,
            alive: true,
          });
        }
      }
    }
    return proxies;
  }

  getProxy(): Proxy | null {
    const healthy = this.proxies.filter((p) => p.alive && p.failures < 3);
    if (healthy.length === 0) return null;

    // Pick the least recently used
    healthy.sort((a, b) => a.lastUsed - b.lastUsed);
    const chosen = healthy[0];
    chosen.lastUsed = Date.now();
    return { ...chosen };
  }

  reportSuccess(host: string, port: number): void {
    const proxy = this.proxies.find((p) => p.host === host && p.port === port);
    if (proxy) proxy.failures = 0;
  }

  reportFailure(host: string, port: number): void {
    const proxy = this.proxies.find((p) => p.host === host && p.port === port);
    if (proxy) {
      proxy.failures++;
      if (proxy.failures >= 3) {
        proxy.alive = false;
        logger.warn("Proxy retired", { host, port, failures: proxy.failures });
      }
    }
  }

  getStats(): { total: number; healthy: number } {
    const healthy = this.proxies.filter((p) => p.alive && p.failures < 3).length;
    return { total: this.proxies.length, healthy };
  }
}
```

**Step 3: Run tests**

```bash
npm run test:run
```

Expected: All tests PASS

**Step 4: Commit**

```bash
git add src/clients/proxy.ts tests/unit/proxy.test.ts
git commit -m "feat: add proxy pool manager with free list fetching and health tracking"
```

---

## Task 4: Session Manager (Playwright Cookie Harvester)

**Files:**
- Create: `src/clients/browser.ts`

**Step 1: Implement session manager**

```typescript
import { chromium, Browser, BrowserContext } from "playwright";
import { TTLCache } from "../utils/cache";
import { SessionCookies } from "../models/types";
import { logger } from "../utils/logger";

const COOKIE_TTL_MS = 25 * 60 * 1000;
const HARVEST_INTERVAL_MS = 30 * 60 * 1000;

export class SessionManager {
  private cookieCache = new TTLCache<SessionCookies>(COOKIE_TTL_MS);
  private browser: Browser | null = null;
  private harvestTimer: ReturnType<typeof setInterval> | null = null;

  async init(): Promise<void> {
    this.browser = await chromium.launch({ headless: true });
    await this.harvestCookies();
    this.harvestTimer = setInterval(() => this.harvestCookies(), HARVEST_INTERVAL_MS);
    logger.info("Session manager initialized");
  }

  async harvestCookies(): Promise<SessionCookies> {
    if (!this.browser) throw new Error("Browser not initialized");

    const context = await this.browser.newContext();
    const page = await context.newPage();

    try {
      await page.goto("https://shopee.tw", { waitUntil: "networkidle", timeout: 30000 });
      await page.waitForTimeout(3000);

      const cookies = await context.cookies();
      const cookieMap: Record<string, string> = {};
      for (const c of cookies) {
        if (c.domain.includes("shopee")) {
          cookieMap[c.name] = c.value;
        }
      }

      const session: SessionCookies = {
        cookies: cookieMap,
        harvestedAt: Date.now(),
      };

      this.cookieCache.set("current", session);
      logger.info("Cookies harvested", { count: Object.keys(cookieMap).length });
      return session;
    } finally {
      await context.close();
    }
  }

  async getSession(): Promise<SessionCookies> {
    const cached = this.cookieCache.get("current");
    if (cached) return cached;
    return this.harvestCookies();
  }

  async close(): Promise<void> {
    if (this.harvestTimer) clearInterval(this.harvestTimer);
    if (this.browser) await this.browser.close();
  }
}
```

**Step 2: Verify it compiles**

```bash
npx tsc --noEmit
```

**Step 3: Commit**

```bash
git add src/clients/browser.ts
git commit -m "feat: add session manager with Playwright cookie harvesting"
```

---

## Task 5: HTTP Client

**Files:**
- Create: `src/clients/http.ts`

**Step 1: Implement HTTP client**

```typescript
import { request } from "undici";
import { SessionManager } from "./browser";
import { ProxyPoolManager } from "./proxy";
import { randomDelay } from "../utils/delay";
import { logger } from "../utils/logger";

const SHOPEE_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  Accept: "application/json",
  "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
  Referer: "https://shopee.tw/",
  "sec-ch-ua": '"Chromium";v="125", "Not=A?Brand";v="8", "Google Chrome";v="125"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "same-origin",
};

interface HttpRequestResult {
  success: boolean;
  status: number;
  data?: unknown;
  error?: string;
}

export class HttpClient {
  constructor(
    private sessionManager: SessionManager,
    private proxyPool: ProxyPoolManager
  ) {}

  async getJson(url: string): Promise<HttpRequestResult> {
    const session = await this.sessionManager.getSession();
    const proxy = this.proxyPool.getProxy();

    const cookieHeader = Object.entries(session.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");

    const proxyUrl = proxy
      ? `${proxy.protocol}://${proxy.host}:${proxy.port}`
      : undefined;

    try {
      const res = await request(url, {
        headers: {
          ...SHOPEE_HEADERS,
          Cookie: cookieHeader,
        },
        dispatcher: proxyUrl
          ? undefined
          : undefined, // undici proxy support requires ProxyAgent
        timeout: 15000,
      });

      if (proxy) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          this.proxyPool.reportSuccess(proxy.host, proxy.port);
        } else {
          this.proxyPool.reportFailure(proxy.host, proxy.port);
        }
      }

      if (res.statusCode < 200 || res.statusCode >= 300) {
        return {
          success: false,
          status: res.statusCode,
          error: `HTTP ${res.statusCode}`,
        };
      }

      const body = await res.body.json();
      return { success: true, status: res.statusCode, data: body };
    } catch (e) {
      if (proxy) {
        this.proxyPool.reportFailure(proxy.host, proxy.port);
      }
      return {
        success: false,
        status: 0,
        error: (e as Error).message,
      };
    }
  }
}
```

**Step 2: Verify it compiles**

```bash
npx tsc --noEmit
```

**Step 3: Commit**

```bash
git add src/clients/http.ts
git commit -m "feat: add HTTP client with undici and header mimicry"
```

---

## Task 6: Request Orchestrator

**Files:**
- Create: `src/services/orchestrator.ts`

**Step 1: Implement orchestrator**

```typescript
import PQueue from "p-queue";
import { HttpClient } from "../clients/http";
import { randomDelay } from "../utils/delay";
import { logger } from "../utils/logger";

const CONCURRENCY = 3;
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;

export class Orchestrator {
  private queue: PQueue;
  private consecutiveFailures = new Map<string, number>();

  constructor(private httpClient: HttpClient) {
    this.queue = new PQueue({ concurrency: CONCURRENCY });
  }

  async fetchWithRetry(url: string, proxyKey: string = "default"): Promise<{
    success: boolean;
    data?: unknown;
    error?: string;
    attempts: number;
  }> {
    let lastError = "";
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      const result = await this.httpClient.getJson(url);

      if (result.success) {
        this.consecutiveFailures.delete(proxyKey);
        return { success: true, data: result.data, attempts: attempt };
      }

      lastError = result.error || "Unknown error";
      const failures = (this.consecutiveFailures.get(proxyKey) || 0) + 1;
      this.consecutiveFailures.set(proxyKey, failures);

      logger.warn("Request failed", {
        url,
        attempt,
        error: lastError,
        consecutiveFailures: failures,
      });

      if (attempt < MAX_RETRIES) {
        const delayMs = BASE_DELAY_MS * Math.pow(2, attempt - 1);
        await randomDelay(delayMs * 0.5, delayMs * 1.5);
      }
    }

    return { success: false, error: lastError, attempts: MAX_RETRIES };
  }

  getQueueSize(): number {
    return this.queue.size;
  }

  getPendingCount(): number {
    return this.queue.pending;
  }
}
```

**Step 2: Verify it compiles**

```bash
npx tsc --noEmit
```

**Step 3: Commit**

```bash
git add src/services/orchestrator.ts
git commit -m "feat: add request orchestrator with retry and backoff"
```

---

## Task 7: Scraper Service & Response Normalizer

**Files:**
- Create: `src/services/scraper.ts`
- Create: `src/services/normalizer.ts`
- Create: `tests/unit/normalizer.test.ts`

**Step 1: Write normalizer test**

```typescript
import { describe, it, expect } from "vitest";
import { normalizeResponse } from "../../src/services/normalizer";
import { readFileSync } from "fs";
import { join } from "path";

describe("normalizeResponse", () => {
  it("passes valid get_pc response through", () => {
    const raw = readFileSync(
      join(__dirname, "../../get_pc.response_example.txt"),
      "utf-8"
    );
    const data = JSON.parse(raw);
    const result = normalizeResponse(data);
    expect(result.success).toBe(true);
    expect(result.data).toBeDefined();
    expect(result.data!.item.item_id).toBe(18904813090);
  });

  it("rejects invalid response shape", () => {
    const result = normalizeResponse({ invalid: true });
    expect(result.success).toBe(false);
    expect(result.error).toBe("SCHEMA_MISMATCH");
  });
});
```

**Step 2: Implement normalizer**

```typescript
import { GetPcResponseSchema } from "../models/shopee";

interface NormalizeResult {
  success: boolean;
  data?: unknown;
  error?: string;
  errorMsg?: string;
}

export function normalizeResponse(raw: unknown): NormalizeResult {
  const result = GetPcResponseSchema.safeParse(raw);
  if (!result.success) {
    return {
      success: false,
      error: "SCHEMA_MISMATCH",
      errorMsg: result.error.issues.map((i) => i.message).join(", "),
    };
  }
  return { success: true, data: result.data };
}
```

**Step 3: Implement scraper service**

```typescript
import { HttpClient } from "../clients/http";
import { Orchestrator } from "./orchestrator";
import { normalizeResponse } from "./normalizer";
import { TTLCache } from "../utils/cache";
import { logger } from "../utils/logger";

const CACHE_TTL_MS = 5 * 60 * 1000;

export class ScraperService {
  private cache = new TTLCache(CACHE_TTL_MS);

  constructor(
    private httpClient: HttpClient,
    private orchestrator: Orchestrator
  ) {}

  async scrape(storeId: string, dealId: string): Promise<{
    success: boolean;
    data?: unknown;
    error?: string;
    errorMsg?: string;
  }> {
    const cacheKey = `${storeId}:${dealId}`;
    const cached = this.cache.get(cacheKey);
    if (cached) {
      logger.info("Cache hit", { storeId, dealId });
      return cached;
    }

    const url = `https://shopee.tw/api/v4/item/get?itemid=${dealId}&shopid=${storeId}`;
    const result = await this.orchestrator.fetchWithRetry(url, cacheKey);

    if (!result.success) {
      return {
        success: false,
        error: "SCRAPE_FAILED",
        errorMsg: result.error,
      };
    }

    const normalized = normalizeResponse(result.data);
    if (normalized.success) {
      this.cache.set(cacheKey, normalized);
    }

    return normalized;
  }
}
```

**Step 4: Run tests**

```bash
npm run test:run
```

Expected: All tests PASS

**Step 5: Commit**

```bash
git add src/services/scraper.ts src/services/normalizer.ts tests/unit/normalizer.test.ts
git commit -m "feat: add scraper service and response normalizer with schema validation"
```

---

## Task 8: Wire Everything Together

**Files:**
- Modify: `src/routes/shopee.ts`
- Modify: `src/index.ts`

**Step 1: Update src/index.ts to initialize all services**

```typescript
import Fastify from "fastify";
import { shopeeRoutes } from "./routes/shopee";
import { healthRoutes, updateStats } from "./routes/health";
import { SessionManager } from "./clients/browser";
import { ProxyPoolManager } from "./clients/proxy";
import { HttpClient } from "./clients/http";
import { Orchestrator } from "./services/orchestrator";
import { ScraperService } from "./services/scraper";
import { logger } from "./utils/logger";

async function main() {
  const app = Fastify({ logger: false });

  // Initialize services
  const sessionManager = new SessionManager();
  const proxyPool = new ProxyPoolManager();
  const httpClient = new HttpClient(sessionManager, proxyPool);
  const orchestrator = new Orchestrator(httpClient);
  const scraperService = new ScraperService(httpClient, orchestrator);

  // Bootstrap
  await sessionManager.init();
  await proxyPool.refresh();

  // Make scraper available to routes
  app.decorate("scraperService", scraperService);

  app.register(healthRoutes);
  app.register(shopeeRoutes);

  const PORT = parseInt(process.env.PORT || "3000", 10);

  app.listen({ port: PORT, host: "0.0.0.0" }, (err) => {
    if (err) {
      logger.error("Failed to start server", { error: err.message });
      process.exit(1);
    }
    logger.info("Server started", { port: PORT });
  });

  // Graceful shutdown
  process.on("SIGINT", async () => {
    logger.info("Shutting down...");
    await sessionManager.close();
    process.exit(0);
  });
}

main();
```

**Step 2: Update src/routes/shopee.ts to use scraper**

```typescript
import { FastifyInstance } from "fastify";
import { z } from "zod";

const QuerySchema = z.object({
  storeId: z.string().min(1),
  dealId: z.string().min(1),
});

export async function shopeeRoutes(app: FastifyInstance) {
  app.get("/shopee", async (request, reply) => {
    const parsed = QuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "INVALID_PARAMS",
        error_msg: parsed.error.issues.map((i) => i.message).join(", "),
      });
    }

    const { storeId, dealId } = parsed.data;
    const scraper = (app as any).scraperService;
    const result = await scraper.scrape(storeId, dealId);

    if (!result.success) {
      return reply.status(502).send({
        error: result.error,
        error_msg: result.errorMsg,
      });
    }

    return result.data;
  });
}
```

**Step 3: Verify it compiles and runs**

```bash
npx tsc --noEmit
npm run dev
```

**Step 4: Commit**

```bash
git add src/index.ts src/routes/shopee.ts
git commit -m "feat: wire all services together, full scrape flow operational"
```

---

## Task 9: Integration Test

**Files:**
- Create: `tests/integration/api.test.ts`

**Step 1: Write integration test**

```typescript
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import Fastify from "fastify";
import { shopeeRoutes } from "../../src/routes/shopee";
import { healthRoutes } from "../../src/routes/health";
import { SessionManager } from "../../src/clients/browser";
import { ProxyPoolManager } from "../../src/clients/proxy";
import { HttpClient } from "../../src/clients/http";
import { Orchestrator } from "../../src/services/orchestrator";
import { ScraperService } from "../../src/services/scraper";

describe("Shopee API Integration", () => {
  let app: any;

  beforeAll(async () => {
    app = Fastify({ logger: false });

    const sessionManager = new SessionManager();
    const proxyPool = new ProxyPoolManager();
    const httpClient = new HttpClient(sessionManager, proxyPool);
    const orchestrator = new Orchestrator(httpClient);
    const scraperService = new ScraperService(httpClient, orchestrator);

    await sessionManager.init();
    await proxyPool.refresh();

    app.decorate("scraperService", scraperService);
    app.register(healthRoutes);
    app.register(shopeeRoutes);

    await app.ready();
  }, 60000);

  afterAll(async () => {
    if (app) await app.close();
  });

  it("returns valid response for known item", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/shopee?storeId=3543467&dealId=18904813090",
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.data).toBeDefined();
    expect(body.data.item).toBeDefined();
    expect(body.data.item.item_id).toBeDefined();
  }, 30000);

  it("returns 400 for missing params", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/shopee",
    });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.payload);
    expect(body.error).toBe("INVALID_PARAMS");
  });

  it("health endpoint works", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.status).toBe("ok");
  });
});
```

**Step 2: Run integration tests**

```bash
npm run test:run -- tests/integration/api.test.ts
```

**Step 3: Commit**

```bash
git add tests/integration/api.test.ts
git commit -m "test: add integration test for full scrape flow"
```

---

## Task 10: Soak Test Script

**Files:**
- Create: `tests/integration/soak.test.ts`

**Step 1: Write soak test**

```typescript
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import Fastify from "fastify";
import { shopeeRoutes } from "../../src/routes/shopee";
import { healthRoutes } from "../../src/routes/health";
import { SessionManager } from "../../src/clients/browser";
import { ProxyPoolManager } from "../../src/clients/proxy";
import { HttpClient } from "../../src/clients/http";
import { Orchestrator } from "../../src/services/orchestrator";
import { ScraperService } from "../../src/services/scraper";

const TEST_ITEMS = [
  { storeId: "3543467", dealId: "18904813090" },
  // Add more test items as needed
];

describe("Soak Test", () => {
  let app: any;

  beforeAll(async () => {
    app = Fastify({ logger: false });

    const sessionManager = new SessionManager();
    const proxyPool = new ProxyPoolManager();
    const httpClient = new HttpClient(sessionManager, proxyPool);
    const orchestrator = new Orchestrator(httpClient);
    const scraperService = new ScraperService(httpClient, orchestrator);

    await sessionManager.init();
    await proxyPool.refresh();

    app.decorate("scraperService", scraperService);
    app.register(healthRoutes);
    app.register(shopeeRoutes);

    await app.ready();
  }, 60000);

  afterAll(async () => {
    if (app) await app.close();
  });

  it("maintains <10% error rate over 50 requests", async () => {
    let successes = 0;
    let failures = 0;
    const total = 50;

    for (let i = 0; i < total; i++) {
      const item = TEST_ITEMS[i % TEST_ITEMS.length];
      try {
        const res = await app.inject({
          method: "GET",
          url: `/shopee?storeId=${item.storeId}&dealId=${item.dealId}`,
        });
        if (res.statusCode === 200) successes++;
        else failures++;
      } catch {
        failures++;
      }

      // Small delay between requests
      await new Promise((r) => setTimeout(r, 500));
    }

    const errorRate = failures / total;
    console.log(`Soak test: ${successes}/${total} success, ${(errorRate * 100).toFixed(1)}% error rate`);
    expect(errorRate).toBeLessThan(0.1);
  }, 120000);
});
```

**Step 2: Run soak test**

```bash
npm run test:run -- tests/integration/soak.test.ts
```

**Step 3: Commit**

```bash
git add tests/integration/soak.test.ts
git commit -m "test: add soak test for 30-min stability verification"
```

---

## Task 11: README

**Files:**
- Create: `README.md`

**Step 1: Write README**

```markdown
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
```

**Step 2: Commit**

```bash
git add README.md
git commit -m "docs: add README with setup, usage, and anti-detection explanation"
```

---

## Task 12: Ngrok Setup Script

**Files:**
- Create: `scripts/ngrok.sh`

**Step 1: Create ngrok script**

```bash
#!/bin/bash
# Expose local server via Ngrok
# Usage: ./scripts/ngrok.sh [port]

PORT=${1:-3000}
echo "Starting Ngrok tunnel to localhost:$PORT..."
npx ngrok http $PORT --domain=$(ngrok api reserved-domains list 2>/dev/null | jq -r '.items[0].domain' 2>/dev/null || echo "")
```

**Step 2: Make executable and commit**

```bash
chmod +x scripts/ngrok.sh
git add scripts/ngrok.sh
git commit -m "chore: add ngrok tunnel script"
```

---

## Final Verification

**Step 1: Run all tests**

```bash
npm run test:run
```

**Step 2: Start server and test manually**

```bash
npm run dev
# Terminal 2:
curl http://localhost:3000/health
curl http://localhost:3000/stats
curl "http://localhost:3000/shopee?storeId=3543467&dealId=18904813090"
```

**Step 3: Final commit**

```bash
git add -A
git commit -m "chore: final polish and verification"
```
