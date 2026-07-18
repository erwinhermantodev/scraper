import type { FastifyInstance } from "fastify";
import { z } from "zod";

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
    const scraper = (app as any).scraperService;
    const result = await scraper.scrape(storeId, dealId);

    if (!result.success) {
      return reply.status(502).send({
        error: result.error,
        error_msg: result.errorMsg,
      });
    }

    return result.data;
  });
}
