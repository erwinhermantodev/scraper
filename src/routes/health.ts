import type { FastifyInstance } from "fastify";
import type { Stats } from "../models/types.js";

let stats: Stats = {
  totalRequests: 0,
  successCount: 0,
  failureCount: 0,
  errorCodes: {},
  avgLatencyMs: 0,
  proxyPoolSize: 0,
  healthyProxies: 0,
};

let totalLatencyMs = 0;

export function recordRequest(success: boolean, errorCode?: string, latencyMs?: number) {
  stats.totalRequests++;
  if (success) {
    stats.successCount++;
  } else {
    stats.failureCount++;
    if (errorCode) {
      stats.errorCodes[errorCode] = (stats.errorCodes[errorCode] || 0) + 1;
    }
  }
  if (latencyMs !== undefined) {
    totalLatencyMs += latencyMs;
    stats.avgLatencyMs = Math.round(totalLatencyMs / stats.totalRequests);
  }
}

export function updateProxyStats(poolSize: number, healthy: number) {
  stats.proxyPoolSize = poolSize;
  stats.healthyProxies = healthy;
}

export async function healthRoutes(app: FastifyInstance) {
  app.get("/health", async () => ({ status: "ok", ts: new Date().toISOString() }));
  app.get("/stats", async () => stats);
}