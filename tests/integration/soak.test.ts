import { describe, it, expect, beforeAll, afterAll } from "vitest";
import Fastify from "fastify";
import { shopeeRoutes } from "../../src/routes/shopee";
import { healthRoutes } from "../../src/routes/health";
import { SessionManager } from "../../src/clients/browser";
import { ProxyPoolManager } from "../../src/clients/proxy";
import { HttpClient } from "../../src/clients/http";
import { Orchestrator } from "../../src/services/orchestrator";
import { ScraperService } from "../../src/services/scraper";

const TEST_ITEMS = [
  { storeId: "3543467", dealId: "18904813090" },
  // Add more test items as needed
];

describe("Soak Test", () => {
  let app: any;

  beforeAll(async () => {
    app = Fastify({ logger: false });

    const sessionManager = new SessionManager();
    const proxyPool = new ProxyPoolManager();
    const httpClient = new HttpClient(sessionManager, proxyPool);
    const orchestrator = new Orchestrator(httpClient);
    const scraperService = new ScraperService(httpClient, orchestrator);

    await sessionManager.init();
    await proxyPool.refresh();

    app.decorate("scraperService", scraperService);
    app.register(healthRoutes);
    app.register(shopeeRoutes);

    await app.ready();
  }, 60000);

  afterAll(async () => {
    if (app) await app.close();
  });

  it("maintains <10% error rate over 50 requests", async () => {
    let successes = 0;
    let failures = 0;
    const total = 50;

    for (let i = 0; i < total; i++) {
      const item = TEST_ITEMS[i % TEST_ITEMS.length];
      try {
        const res = await app.inject({
          method: "GET",
          url: `/shopee?storeId=${item.storeId}&dealId=${item.dealId}`,
        });
        if (res.statusCode === 200) successes++;
        else failures++;
      } catch {
        failures++;
      }

      // Small delay between requests
      await new Promise((r) => setTimeout(r, 500));
    }

    const errorRate = failures / total;
    console.log(`Soak test: ${successes}/${total} success, ${(errorRate * 100).toFixed(1)}% error rate`);
    expect(errorRate).toBeLessThan(0.1);
  }, 120000);
});