import PQueue from "p-queue";
import { HttpClient } from "../clients/http.js";
import { randomDelay } from "../utils/delay.js";
import { logger } from "../utils/logger.js";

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
