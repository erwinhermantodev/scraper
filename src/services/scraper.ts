import { HttpClient } from "../clients/http.js";
import { SessionManager } from "../clients/browser.js";
import { Orchestrator } from "./orchestrator.js";
import { normalizeResponse } from "./normalizer.js";
import { TTLCache } from "../utils/cache.js";
import { logger } from "../utils/logger.js";

const CACHE_TTL_MS = 5 * 60 * 1000;

export class ScraperService {
  private cache = new TTLCache(CACHE_TTL_MS);

  constructor(
    private httpClient: HttpClient,
    private orchestrator: Orchestrator,
    private sessionManager: SessionManager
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
      return cached as { success: boolean; data?: unknown; error?: string; errorMsg?: string };
    }

    const url = `https://shopee.tw/api/v4/item/get?itemid=${dealId}&shopid=${storeId}`;
    const result = await this.orchestrator.fetchWithRetry(url, cacheKey);

    if (result.success) {
      const normalized = normalizeResponse(result.data);
      if (normalized.success) {
        this.cache.set(cacheKey, normalized);
      }
      return normalized;
    }

    // Fallback to Playwright when HTTP path fails
    if (result.error === "CIRCUIT_OPEN" || result.attempts > 0) {
      logger.info("Trying Playwright fallback", { storeId, dealId });
      const browserResult = await this.sessionManager.fetchViaBrowser(url);

      if (browserResult.success) {
        const normalized = normalizeResponse(browserResult.data);
        if (normalized.success) {
          this.cache.set(cacheKey, normalized);
        }
        return normalized;
      }

      return {
        success: false,
        error: "SCRAPE_FAILED",
        errorMsg: `HTTP failed (${result.error}), browser failed (${browserResult.error})`,
      };
    }

    return {
      success: false,
      error: "SCRAPE_FAILED",
      errorMsg: result.error ?? "Unknown error",
    };
  }
}
