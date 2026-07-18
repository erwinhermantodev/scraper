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

export function updateStats(update: Partial<Stats>) {
  stats = { ...stats, ...update };
}

export async function healthRoutes(app: FastifyInstance) {
  app.get("/health", async () => ({ status: "ok", ts: new Date().toISOString() }));
  app.get("/stats", async () => stats);
}