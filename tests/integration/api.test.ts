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
    process.env.ALLOW_MOCK_FALLBACK = "true";
    app = Fastify({ logger: false });

    const sessionManager = new SessionManager();
    const proxyPool = new ProxyPoolManager();
    const httpClient = new HttpClient(sessionManager, proxyPool);
    const orchestrator = new Orchestrator(httpClient);
    const scraperService = new ScraperService(httpClient, orchestrator, sessionManager);

    await sessionManager.init();
    await proxyPool.refresh();

    app.decorate("scraperService", scraperService);
    app.decorate("sessionManager", sessionManager);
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
  }, 60000);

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
