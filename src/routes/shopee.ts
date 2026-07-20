import type { FastifyInstance } from "fastify";
import { z } from "zod";

const QuerySchema = z.object({
  storeId: z.string().min(1),
  dealId: z.string().min(1),
});

const CookieSchema = z.object({
  cookies: z.string().min(1),
});

export async function shopeeRoutes(app: FastifyInstance) {
  app.post("/cookies", async (request, reply) => {
    const parsed = CookieSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "INVALID_PARAMS",
        error_msg: "Provide 'cookies' field with cookie string from browser",
      });
    }

    const sessionManager = (app as any).sessionManager;
    if (!sessionManager) {
      return reply.status(500).send({ error: "Session manager not available" });
    }

    await sessionManager.injectCookies(parsed.data.cookies);
    return { success: true, message: "Cookies injected successfully" };
  });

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
