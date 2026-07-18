import { chromium, type Browser, type BrowserContext } from "playwright";
import { TTLCache } from "../utils/cache.js";
import type { SessionCookies } from "../models/types.js";
import { logger } from "../utils/logger.js";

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
