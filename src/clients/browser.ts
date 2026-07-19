import { chromium, type Browser, type BrowserContext } from "playwright";
import { TTLCache } from "../utils/cache.js";
import type { SessionCookies } from "../models/types.js";
import { logger } from "../utils/logger.js";

const COOKIE_TTL_MS = 25 * 60 * 1000;
const HARVEST_INTERVAL_MS = 30 * 60 * 1000;

interface BrowserFetchResult {
  success: boolean;
  data?: unknown;
  error?: string;
}

export class SessionManager {
  private cookieCache = new TTLCache<SessionCookies>(COOKIE_TTL_MS);
  private browser: Browser | null = null;
  private harvestTimer: ReturnType<typeof setInterval> | null = null;
  private isLoggedIn = false;

  async init(): Promise<void> {
    this.browser = await chromium.launch({
      headless: true,
      args: ["--disable-blink-features=AutomationControlled"],
    });

    // Try login if credentials provided
    const loginKey = process.env.SHOPEE_LOGIN_KEY;
    const password = process.env.SHOPEE_PASSWORD;
    if (loginKey && password) {
      await this.login(loginKey, password);
    }

    await this.harvestCookies();
    this.harvestTimer = setInterval(() => this.harvestCookies(), HARVEST_INTERVAL_MS);
    logger.info("Session manager initialized", { loggedIn: this.isLoggedIn });
  }

  async login(loginKey: string, password: string): Promise<boolean> {
    if (!this.browser) throw new Error("Browser not initialized");

    const context = await this.browser.newContext({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
      viewport: { width: 1920, height: 1080 },
      locale: "zh-TW",
    });

    // Remove webdriver property
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => false });
    });

    const page = await context.newPage();

    try {
      logger.info("Attempting login", { loginKey: loginKey.substring(0, 3) + "***" });

      await page.goto("https://shopee.tw/buyer/login", {
        waitUntil: "networkidle",
        timeout: 30000,
      });

      // Close any modals/overlays
      await page.waitForTimeout(2000);
      await page.evaluate(() => {
        // Remove modal overlays
        const modals = document.querySelectorAll('[id="modal"], [class*="modal"], [class*="overlay"], [class*="mask"]');
        modals.forEach(m => (m as HTMLElement).style.display = "none");
      });
      await page.waitForTimeout(500);

      // Fill login form
      await page.fill('input[name="loginKey"]', loginKey);
      await page.fill('input[name="password"]', password);

      // Click login button with force to bypass overlay
      await page.click('button:has-text("登入"), button[type="submit"]', { force: true });

      // Wait for navigation
      await page.waitForTimeout(5000);

      // Check if login succeeded
      const currentUrl = page.url();
      const bodyText = await page.evaluate(() => document.body.innerText.substring(0, 500));

      if (bodyText.includes("登入") && !bodyText.includes("歡迎")) {
        logger.warn("Login may have failed", { url: currentUrl });
        return false;
      }

      // Harvest cookies from logged-in session
      const cookies = await context.cookies();
      const cookieMap: Record<string, string> = {};
      for (const c of cookies) {
        if (c.domain.includes("shopee")) {
          cookieMap[c.name] = c.value;
        }
      }

      this.cookieCache.set("current", {
        cookies: cookieMap,
        harvestedAt: Date.now(),
      });

      this.isLoggedIn = true;
      logger.info("Login succeeded", { cookies: Object.keys(cookieMap).length });
      return true;
    } catch (e) {
      logger.error("Login failed", { error: (e as Error).message });
      return false;
    } finally {
      await context.close();
    }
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

  async fetchViaBrowser(url: string): Promise<BrowserFetchResult> {
    if (!this.browser) {
      return { success: false, error: "Browser not initialized" };
    }

    const session = await this.getSession();
    const context = await this.browser.newContext({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    });

    // Remove webdriver property
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => false });
    });

    const page = await context.newPage();

    try {
      // Set cookies before navigation
      const cookieEntries = Object.entries(session.cookies).map(([name, value]) => ({
        name,
        value,
        domain: ".shopee.tw",
        path: "/",
      }));
      await context.addCookies(cookieEntries);

      // Navigate to shopee.tw first to establish origin
      await page.goto("https://shopee.tw", { waitUntil: "domcontentloaded", timeout: 15000 });

      // Make the API fetch from within the browser context
      const responseText = await page.evaluate(async (fetchUrl: string) => {
        const res = await fetch(fetchUrl, {
          credentials: "include",
          headers: {
            Accept: "application/json",
          },
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.text();
      }, url);

      const data = JSON.parse(responseText);
      logger.info("Browser fetch succeeded", { url });
      return { success: true, data };
    } catch (e) {
      logger.warn("Browser fetch failed", { url, error: (e as Error).message });
      return { success: false, error: (e as Error).message };
    } finally {
      await context.close();
    }
  }

  async close(): Promise<void> {
    if (this.harvestTimer) clearInterval(this.harvestTimer);
    if (this.browser) await this.browser.close();
  }
}
