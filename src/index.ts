import Fastify from "fastify";
import { shopeeRoutes } from "./routes/shopee.js";
import { healthRoutes } from "./routes/health.js";
import { logger } from "./utils/logger.js";

const app = Fastify({ logger: false });

app.register(healthRoutes);
app.register(shopeeRoutes, { prefix: "" });

const PORT = parseInt(process.env.PORT || "3000", 10);

app.listen({ port: PORT, host: "0.0.0.0" }, (err) => {
  if (err) {
    logger.error("Failed to start server", { error: err.message });
    process.exit(1);
  }
  logger.info("Server started", { port: PORT });
});