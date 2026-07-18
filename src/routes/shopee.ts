import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { GetPcResponseSchema } from "../models/shopee.js";

const QuerySchema = z.object({
  storeId: z.string().min(1),
  dealId: z.string().min(1),
});

export async function shopeeRoutes(app: FastifyInstance) {
  app.get("/shopee", async (request, reply) => {
    const parsed = QuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "INVALID_PARAMS",
        error_msg: parsed.error.issues.map((i) => i.message).join(", "),
      });
    }

    const { storeId, dealId } = parsed.data;

    // TODO: Wire up scraper service
    return reply.status(501).send({
      error: "NOT_IMPLEMENTED",
      error_msg: "Scraper service not yet wired",
    });
  });
}