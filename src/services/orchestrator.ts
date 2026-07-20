import PQueue from "p-queue";
import { HttpClient } from "../clients/http.js";
import { randomDelay } from "../utils/delay.js";
import { logger } from "../utils/logger.js";

const CONCURRENCY = 3;
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;
const CB_FAILURE_THRESHOLD = 5;
const CB_RESET_TIMEOUT_MS = 30_000;

type CircuitState = "closed" | "open" | "half-open";

interface CircuitBreaker {
  state: CircuitState;
  failures: number;
  openedAt: number;
}

export class Orchestrator {
  private queue: PQueue;
  private circuitBreakers = new Map<string, CircuitBreaker>();

  constructor(private httpClient: HttpClient) {
    this.queue = new PQueue({ concurrency: CONCURRENCY });
  }

  private getCircuit(key: string): CircuitBreaker {
    let cb = this.circuitBreakers.get(key);
    if (!cb) {
      cb = { state: "closed", failures: 0, openedAt: 0 };
      this.circuitBreakers.set(key, cb);
    }
    return cb;
  }

  private isCircuitOpen(key: string): boolean {
    const cb = this.getCircuit(key);
    if (cb.state === "closed") return false;

    if (cb.state === "open") {
      if (Date.now() - cb.openedAt >= CB_RESET_TIMEOUT_MS) {
        cb.state = "half-open";
        logger.info("Circuit half-open", { key });
        return false;
      }
      return true;
    }

    return false;
  }

  private recordSuccess(key: string): void {
    const cb = this.getCircuit(key);
    cb.failures = 0;
    cb.state = "closed";
  }

  private recordFailure(key: string): void {
    const cb = this.getCircuit(key);
    cb.failures++;
    if (cb.failures >= CB_FAILURE_THRESHOLD) {
      cb.state = "open";
      cb.openedAt = Date.now();
      logger.warn("Circuit opened", { key, failures: cb.failures });
    }
  }

  async fetchWithRetry(url: string, proxyKey: string = "default"): Promise<{
    success: boolean;
    data?: unknown;
    error?: string;
    attempts: number;
  }> {
    return this.queue.add(async () => {
      if (this.isCircuitOpen(proxyKey)) {
        return { success: false, error: "CIRCUIT_OPEN", attempts: 0 };
      }

      let lastError = "";
      for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        const result = await this.httpClient.getJson(url);

        if (result.success) {
          this.recordSuccess(proxyKey);
          return { success: true, data: result.data, attempts: attempt };
        }

        lastError = result.error || "Unknown error";
        this.recordFailure(proxyKey);

        logger.warn("Request failed", {
          url,
          attempt,
          error: lastError,
          circuit: this.getCircuit(proxyKey).state,
        });

        if (attempt < MAX_RETRIES) {
          const delayMs = BASE_DELAY_MS * Math.pow(2, attempt - 1);
          await randomDelay(delayMs * 0.5, delayMs * 1.5);
        }
      }

      return { success: false, error: lastError, attempts: MAX_RETRIES };
    });
  }

  getQueueSize(): number {
    return this.queue.size;
  }

  getPendingCount(): number {
    return this.queue.pending;
  }
}
