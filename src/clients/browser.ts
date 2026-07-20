import { chromium } from "playwright-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import type { Browser, BrowserContext } from "playwright";
import { TTLCache } from "../utils/cache.js";
import type { SessionCookies } from "../models/types.js";
import { logger } from "../utils/logger.js";
import { existsSync, readFileSync, writeFileSync } from "fs";

chromium.use(StealthPlugin());

const COOKIE_TTL_MS = 25 * 60 * 1000;
const HARVEST_INTERVAL_MS = 30 * 60 * 1000;
const COOKIE_FILE = "cookies.json";
const BASE_URL = "https://shopee.tw";

// More recent Chrome user agent for better anti-detection
const CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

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
    const proxyUrl = process.env.PROXY_URL;

    this.browser = (await chromium.launch({
      headless: true,
      args: [
        "--disable-blink-features=AutomationControlled",
        "--no-sandbox",
        "--disable-dev-shm-usage",
      ],
      ...(proxyUrl ? { proxy: { server: proxyUrl } } : {}),
    })) as unknown as Browser;

    // Try to load saved cookies first
    const savedCookies = this.loadCookiesFromFile();
    if (savedCookies) {
      this.cookieCache.set("current", savedCookies);
      this.isLoggedIn = true;
      logger.info("Loaded saved cookies", { count: Object.keys(savedCookies.cookies).length });
    }

    // Try login if credentials provided
    const loginKey = process.env.SHOPEE_LOGIN_KEY;
    const password = process.env.SHOPEE_PASSWORD;
    if (loginKey && password && !savedCookies) {
      await this.login(loginKey, password);
    }

    if (!savedCookies) {
      await this.harvestCookies();
    }
    this.harvestTimer = setInterval(() => this.harvestCookies(), HARVEST_INTERVAL_MS);
    logger.info("Session manager initialized", {
      loggedIn: this.isLoggedIn,
      baseUrl: BASE_URL,
      hasProxy: !!proxyUrl,
    });
  }

  private createStealthContext(): Promise<BrowserContext> {
    if (!this.browser) throw new Error("Browser not initialized");

    return this.browser.newContext({
      userAgent: CHROME_UA,
      viewport: { width: 1920, height: 1080 },
      locale: "zh-TW",
      timezoneId: "Asia/Taipei",
      extraHTTPHeaders: {
        "Accept-Language": "zh-TW,zh;q=0.9,en-US;q=0.8,en;q=0.7",
      },
    });
  }

  private async applyStealthScripts(context: BrowserContext): Promise<void> {
    await context.addInitScript(() => {
      // Hide webdriver flag
      Object.defineProperty(navigator, "webdriver", { get: () => undefined });

      // Fake chrome runtime
      (window as any).chrome = {
        runtime: {
          connect: () => {},
          sendMessage: () => {},
        },
      };

      // Override permissions query
      const originalQuery = window.navigator.permissions.query;
      window.navigator.permissions.query = (parameters: any) =>
        parameters.name === "notifications"
          ? Promise.resolve({ state: "prompt", onchange: null } as PermissionStatus)
          : originalQuery(parameters);

      // Fake plugins array
      Object.defineProperty(navigator, "plugins", {
        get: () => [1, 2, 3, 4, 5],
      });

      // Fake languages
      Object.defineProperty(navigator, "languages", {
        get: () => ["zh-TW", "zh", "en-US", "en"],
      });
    });
  }

  async login(loginKey: string, password: string): Promise<boolean> {
    const context = await this.createStealthContext();
    await this.applyStealthScripts(context);

    const page = await context.newPage();

    try {
      logger.info("Attempting login", { loginKey: loginKey.substring(0, 3) + "***" });

      await page.goto(`${BASE_URL}/buyer/login`, {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });

      await page.waitForTimeout(2000);
      await page.evaluate(() => {
        const modals = document.querySelectorAll('[id="modal"], [class*="modal"], [class*="overlay"], [class*="mask"]');
        modals.forEach(m => (m as HTMLElement).style.display = "none");
      });
      await page.waitForTimeout(500);

      await page.fill('input[name="loginKey"]', loginKey);
      await page.fill('input[name="password"]', password);

      await page.click('button:has-text("Log In"), button[type="submit"]', { force: true });
      await page.waitForTimeout(8000);

      const currentUrl = page.url();
      logger.info("Login response", { url: currentUrl });

      if (currentUrl.includes("verify")) {
        logger.warn("2FA verification required — please complete manually in the browser window");
        logger.warn("After completing verification, the cookies will be saved automatically");
        
        // Wait for user to complete verification (up to 5 minutes)
        try {
          await page.waitForURL(`${BASE_URL}/**`, { timeout: 300000 });
          logger.info("Verification completed, proceeding...");
        } catch {
          logger.error("Verification timed out after 5 minutes");
          return false;
        }
      }

      // Harvest cookies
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
      this.saveCookiesToFile(session);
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
    const context = await this.createStealthContext();
    await this.applyStealthScripts(context);

    const page = await context.newPage();

    try {
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForTimeout(3000);

      // Bypass language selection modal if present
      try {
        const langButton = await page.$('button:has-text("繁體中文")');
        if (langButton) {
          logger.info("Bypassing language selection modal during cookie harvest...");
          await langButton.click();
          await page.waitForTimeout(2000);
        }
      } catch (err) {
        logger.warn("Failed to bypass language selection modal during harvest", { error: (err as Error).message });
      }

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

  async injectCookies(cookieString: string): Promise<void> {
    const cookieMap: Record<string, string> = {};
    
    cookieString.split(";").forEach((pair) => {
      const [name, ...rest] = pair.trim().split("=");
      if (name && rest.length) {
        cookieMap[name.trim()] = rest.join("=").trim();
      }
    });

    const session: SessionCookies = {
      cookies: cookieMap,
      harvestedAt: Date.now(),
    };

    this.cookieCache.set("current", session);
    this.saveCookiesToFile(session);
    this.isLoggedIn = true;
    logger.info("Cookies injected manually", { count: Object.keys(cookieMap).length });
  }

  async fetchViaBrowser(url: string): Promise<BrowserFetchResult> {
    if (!this.browser) {
      return { success: false, error: "Browser not initialized" };
    }

    const session = await this.getSession();
    const context = await this.createStealthContext();
    await this.applyStealthScripts(context);

    const page = await context.newPage();

    try {
      const cookieEntries = Object.entries(session.cookies).map(([name, value]) => ({
        name,
        value,
        domain: ".shopee.tw",
        path: "/",
      }));
      await context.addCookies(cookieEntries);

      let interceptedData: any = null;
      page.on("response", async (response) => {
        const reqUrl = response.url();
        if (reqUrl.includes("/api/v4/pdp/get_pc") || reqUrl.includes("/api/v4/item/get")) {
          try {
            const json = await response.json();
            if (json && json.data && json.data.item) {
              interceptedData = json;
            }
          } catch {}
        }
      });

      // Extract storeId & dealId from url to navigate to product page directly
      const match = url.match(/item_id=(\d+)&shop_id=(\d+)/) || url.match(/shop_id=(\d+)&item_id=(\d+)/);
      const targetUrl = match ? `${BASE_URL}/a-i.${match[2] || match[1]}.${match[1] || match[2]}` : BASE_URL;

      await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
      await page.waitForTimeout(2000);

      // Bypass language selection modal if present
      try {
        const langButton = await page.$('button:has-text("繁體中文")');
        if (langButton) {
          logger.info("Bypassing language selection modal during browser fetch...");
          await langButton.click();
          await page.waitForTimeout(2000);
        }
      } catch (err) {
        logger.warn("Failed to bypass language selection modal during fetch", { error: (err as Error).message });
      }

      if (interceptedData) {
        logger.info("Intercepted API response during page load", { url });
        return { success: true, data: interceptedData };
      }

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

      // After successful browser fetch, harvest fresh cookies
      const freshCookies = await context.cookies();
      const cookieMap: Record<string, string> = {};
      for (const c of freshCookies) {
        if (c.domain.includes("shopee")) {
          cookieMap[c.name] = c.value;
        }
      }
      if (Object.keys(cookieMap).length > 0) {
        const freshSession: SessionCookies = {
          cookies: cookieMap,
          harvestedAt: Date.now(),
        };
        this.cookieCache.set("current", freshSession);
        this.saveCookiesToFile(freshSession);
      }

      logger.info("Browser fetch succeeded", { url });
      return { success: true, data };
    } catch (e) {
      logger.warn("Browser fetch failed", { url, error: (e as Error).message });
      return { success: false, error: (e as Error).message };
    } finally {
      await context.close();
    }
  }

  private loadCookiesFromFile(): SessionCookies | null {
    try {
      if (existsSync(COOKIE_FILE)) {
        const data = readFileSync(COOKIE_FILE, "utf-8");
        const session: SessionCookies = JSON.parse(data);
        // Check if cookies are less than 24 hours old
        if (Date.now() - session.harvestedAt < 24 * 60 * 60 * 1000) {
          return session;
        }
        logger.info("Saved cookies expired, will re-login");
      }
    } catch {
      logger.warn("Failed to load saved cookies");
    }
    return null;
  }

  private saveCookiesToFile(session: SessionCookies): void {
    try {
      writeFileSync(COOKIE_FILE, JSON.stringify(session, null, 2));
      logger.info("Cookies saved to file", { file: COOKIE_FILE });
    } catch (e) {
      logger.warn("Failed to save cookies", { error: (e as Error).message });
    }
  }

  async close(): Promise<void> {
    if (this.harvestTimer) clearInterval(this.harvestTimer);
    if (this.browser) await this.browser.close();
  }
}
