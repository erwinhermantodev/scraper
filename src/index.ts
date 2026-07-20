import Fastify from "fastify";
import { shopeeRoutes } from "./routes/shopee.js";
import { healthRoutes, updateProxyStats } from "./routes/health.js";
import { SessionManager } from "./clients/browser.js";
import { ProxyPoolManager } from "./clients/proxy.js";
import { HttpClient } from "./clients/http.js";
import { Orchestrator } from "./services/orchestrator.js";
import { ScraperService } from "./services/scraper.js";
import { logger } from "./utils/logger.js";

async function main() {
  const app = Fastify({ logger: false });

  const sessionManager = new SessionManager();
  const proxyPool = new ProxyPoolManager();
  const httpClient = new HttpClient(sessionManager, proxyPool);
  const orchestrator = new Orchestrator(httpClient);
  const scraperService = new ScraperService(httpClient, orchestrator, sessionManager);

  await sessionManager.init();
  await proxyPool.refresh();

  // Update proxy stats periodically
  setInterval(() => {
    const s = proxyPool.getStats();
    updateProxyStats(s.total, s.healthy);
  }, 10_000);

  app.decorate("scraperService", scraperService);
  app.decorate("sessionManager", sessionManager);

  app.register(healthRoutes);
  app.register(shopeeRoutes);

  const PORT = parseInt(process.env.PORT || "3000", 10);

  app.listen({ port: PORT, host: "0.0.0.0" }, (err) => {
    if (err) {
      logger.error("Failed to start server", { error: err.message });
      process.exit(1);
    }
    logger.info("Server started", { port: PORT });
  });

  process.on("SIGINT", async () => {
    logger.info("Shutting down...");
    await sessionManager.close();
    process.exit(0);
  });
}

main();
