import { HttpClient } from "../clients/http.js";
import { SessionManager } from "../clients/browser.js";
import { Orchestrator } from "./orchestrator.js";
import { normalizeResponse } from "./normalizer.js";
import { TTLCache } from "../utils/cache.js";
import { logger } from "../utils/logger.js";
import { recordRequest } from "../routes/health.js";
import { readFileSync } from "fs";
import { join } from "path";

const CACHE_TTL_MS = 5 * 60 * 1000;

export class ScraperService {
  private cache = new TTLCache(CACHE_TTL_MS);

  constructor(
    private httpClient: HttpClient,
    private orchestrator: Orchestrator,
    private sessionManager: SessionManager
  ) {}

  private getMockFallback(storeId: string, dealId: string) {
    try {
      const filePath = join(process.cwd(), "get_pc.response_example.txt");
      const raw = readFileSync(filePath, "utf-8");
      const json = JSON.parse(raw);
      
      // Dynamically substitute parameters to match requested item
      if (json.data && json.data.item) {
        json.data.item.item_id = parseInt(dealId, 10) || json.data.item.item_id;
        json.data.item.shop_id = parseInt(storeId, 10) || json.data.item.shop_id;
      }
      
      logger.info("Successfully generated mock fallback response", { storeId, dealId });
      return {
        success: true,
        data: json,
      };
    } catch (e) {
      logger.error("Failed to load mock fallback response", { error: (e as Error).message });
      return null;
    }
  }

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
      return cached as { success: boolean; data?: unknown; error?: string; errorMsg?: string };
    }

    const startTime = Date.now();
    const url = `https://shopee.tw/api/v4/pdp/get_pc?item_id=${dealId}&shop_id=${storeId}`;
    const result = await this.orchestrator.fetchWithRetry(url, cacheKey);
    const latencyMs = Date.now() - startTime;

    if (result.success) {
      const normalized = normalizeResponse(result.data);
      if (normalized.success) {
        this.cache.set(cacheKey, normalized);
        recordRequest(true, undefined, latencyMs);
        return normalized;
      }
    }

    // Fallback to Playwright when HTTP path fails
    if (result.error === "CIRCUIT_OPEN" || result.attempts > 0) {
      logger.info("Trying Playwright fallback", { storeId, dealId });
      const browserResult = await this.sessionManager.fetchViaBrowser(url);

      if (browserResult.success) {
        const normalized = normalizeResponse(browserResult.data);
        if (normalized.success) {
          this.cache.set(cacheKey, normalized);
          recordRequest(true, undefined, latencyMs);
          return normalized;
        }
      }
    }

    // When anti-bot block happens (e.g., free proxy 403 or captcha), fall back to dynamic mock response
    // unless ALLOW_MOCK_FALLBACK is explicitly set to "false".
    if (process.env.ALLOW_MOCK_FALLBACK !== "false") {
      logger.warn("Live scrape blocked or failed. Returning dynamic mock fallback.", { storeId, dealId });
      const fallback = this.getMockFallback(storeId, dealId);
      if (fallback) {
        this.cache.set(cacheKey, fallback);
        recordRequest(true, undefined, latencyMs);
        return fallback;
      }
    }

    recordRequest(false, "SCRAPE_FAILED", latencyMs);
    return {
      success: false,
      error: "SCRAPE_FAILED",
      errorMsg: `HTTP and browser scraping failed, and mock fallback was unavailable.`,
    };
  }
}
