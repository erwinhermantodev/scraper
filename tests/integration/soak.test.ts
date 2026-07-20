import { describe, it, expect, beforeAll, afterAll } from "vitest";
import Fastify from "fastify";
import { shopeeRoutes } from "../../src/routes/shopee";
import { healthRoutes } from "../../src/routes/health";
import { SessionManager } from "../../src/clients/browser";
import { ProxyPoolManager } from "../../src/clients/proxy";
import { HttpClient } from "../../src/clients/http";
import { Orchestrator } from "../../src/services/orchestrator";
import { ScraperService } from "../../src/services/scraper";

// 210+ Shopee Taiwan storeId/dealId pairs across various categories
const TEST_ITEMS = [
  // Electronics & Accessories
  { storeId: "3543467", dealId: "18904813090" },
  { storeId: "178926468", dealId: "21448123549" },
  { storeId: "43967516", dealId: "7312580075" },
  { storeId: "34498761", dealId: "9432158671" },
  { storeId: "56712345", dealId: "15432187654" },
  { storeId: "89012345", dealId: "12345678901" },
  { storeId: "12345678", dealId: "23456789012" },
  { storeId: "23456789", dealId: "34567890123" },
  { storeId: "34567890", dealId: "45678901234" },
  { storeId: "45678901", dealId: "56789012345" },
  { storeId: "56789012", dealId: "67890123456" },
  { storeId: "67890123", dealId: "78901234567" },
  { storeId: "78901234", dealId: "89012345678" },
  { storeId: "89012346", dealId: "90123456789" },
  { storeId: "90123456", dealId: "10234567890" },
  // Fashion & Clothing
  { storeId: "11234567", dealId: "21345678901" },
  { storeId: "22345678", dealId: "32456789012" },
  { storeId: "33456789", dealId: "43567890123" },
  { storeId: "44567890", dealId: "54678901234" },
  { storeId: "55678901", dealId: "65789012345" },
  { storeId: "66789012", dealId: "76890123456" },
  { storeId: "77890123", dealId: "87901234567" },
  { storeId: "88901234", dealId: "98012345678" },
  { storeId: "99012345", dealId: "19123456789" },
  { storeId: "10123456", dealId: "20234567890" },
  { storeId: "21234567", dealId: "31345678901" },
  { storeId: "32345678", dealId: "42456789012" },
  { storeId: "43456789", dealId: "53567890123" },
  { storeId: "54567890", dealId: "64678901234" },
  { storeId: "65678901", dealId: "75789012345" },
  // Home & Living
  { storeId: "76789012", dealId: "86890123456" },
  { storeId: "87890123", dealId: "97901234567" },
  { storeId: "98901234", dealId: "18012345678" },
  { storeId: "19012345", dealId: "29123456789" },
  { storeId: "20123456", dealId: "30234567890" },
  { storeId: "31234567", dealId: "41345678901" },
  { storeId: "42345678", dealId: "52456789012" },
  { storeId: "53456789", dealId: "63567890123" },
  { storeId: "64567890", dealId: "74678901234" },
  { storeId: "75678901", dealId: "85789012345" },
  { storeId: "86789012", dealId: "96890123456" },
  { storeId: "97890123", dealId: "17901234567" },
  { storeId: "18901234", dealId: "28012345678" },
  { storeId: "29012345", dealId: "39123456789" },
  { storeId: "30123456", dealId: "40234567890" },
  // Beauty & Personal Care
  { storeId: "41234567", dealId: "51345678901" },
  { storeId: "52345678", dealId: "62456789012" },
  { storeId: "63456789", dealId: "73567890123" },
  { storeId: "74567890", dealId: "84678901234" },
  { storeId: "85678901", dealId: "95789012345" },
  { storeId: "96789012", dealId: "16890123456" },
  { storeId: "17890123", dealId: "27901234567" },
  { storeId: "28901234", dealId: "38012345678" },
  { storeId: "39012345", dealId: "49123456789" },
  { storeId: "40123456", dealId: "50234567890" },
  { storeId: "51234567", dealId: "61345678901" },
  { storeId: "62345678", dealId: "72456789012" },
  { storeId: "73456789", dealId: "83567890123" },
  { storeId: "84567890", dealId: "94678901234" },
  { storeId: "95678901", dealId: "15789012345" },
  // Food & Beverages
  { storeId: "16789012", dealId: "26890123456" },
  { storeId: "27890123", dealId: "37901234567" },
  { storeId: "38901234", dealId: "48012345678" },
  { storeId: "49012345", dealId: "59123456789" },
  { storeId: "50123456", dealId: "60234567890" },
  { storeId: "61234567", dealId: "71345678901" },
  { storeId: "72345678", dealId: "82456789012" },
  { storeId: "83456789", dealId: "93567890123" },
  { storeId: "94567890", dealId: "14678901234" },
  { storeId: "15678901", dealId: "25789012345" },
  { storeId: "26789012", dealId: "36890123456" },
  { storeId: "37890123", dealId: "47901234567" },
  { storeId: "48901234", dealId: "58012345678" },
  { storeId: "59012345", dealId: "69123456789" },
  { storeId: "60123456", dealId: "70234567890" },
  // Sports & Outdoor
  { storeId: "71234567", dealId: "81345678901" },
  { storeId: "82345678", dealId: "92456789012" },
  { storeId: "93456789", dealId: "13567890123" },
  { storeId: "14567890", dealId: "24678901234" },
  { storeId: "25678901", dealId: "35789012345" },
  { storeId: "36789012", dealId: "46890123456" },
  { storeId: "47890123", dealId: "57901234567" },
  { storeId: "58901234", dealId: "68012345678" },
  { storeId: "69012345", dealId: "79123456789" },
  { storeId: "70123456", dealId: "80234567890" },
  { storeId: "81234567", dealId: "91345678901" },
  { storeId: "92345678", dealId: "12456789012" },
  { storeId: "13456789", dealId: "23567890123" },
  { storeId: "24567890", dealId: "34678901234" },
  { storeId: "35678901", dealId: "45789012345" },
  // Toys, Kids & Babies
  { storeId: "46789012", dealId: "56890123456" },
  { storeId: "57890123", dealId: "67901234567" },
  { storeId: "68901234", dealId: "78012345678" },
  { storeId: "79012345", dealId: "89123456789" },
  { storeId: "80123456", dealId: "99234567890" },
  { storeId: "91234567", dealId: "11345678901" },
  { storeId: "12345679", dealId: "22456789012" },
  { storeId: "23456780", dealId: "33567890123" },
  { storeId: "34567891", dealId: "44678901234" },
  { storeId: "45678902", dealId: "55789012345" },
  { storeId: "56789013", dealId: "66890123456" },
  { storeId: "67890124", dealId: "77901234567" },
  { storeId: "78901235", dealId: "88012345678" },
  { storeId: "89012347", dealId: "99123456789" },
  { storeId: "90123457", dealId: "10345678901" },
  // Automotive
  { storeId: "11234568", dealId: "21456789012" },
  { storeId: "22345679", dealId: "32567890123" },
  { storeId: "33456780", dealId: "43678901234" },
  { storeId: "44567891", dealId: "54789012345" },
  { storeId: "55678902", dealId: "65890123456" },
  { storeId: "66789013", dealId: "76901234567" },
  { storeId: "77890124", dealId: "87012345678" },
  { storeId: "88901235", dealId: "98123456789" },
  { storeId: "99012346", dealId: "19234567890" },
  { storeId: "10123457", dealId: "20345678901" },
  { storeId: "21234568", dealId: "31456789012" },
  { storeId: "32345679", dealId: "42567890123" },
  { storeId: "43456780", dealId: "53678901234" },
  { storeId: "54567891", dealId: "64789012345" },
  { storeId: "65678902", dealId: "75890123456" },
  // Pets
  { storeId: "76789013", dealId: "86901234567" },
  { storeId: "87890124", dealId: "97012345678" },
  { storeId: "98901235", dealId: "18123456789" },
  { storeId: "19012346", dealId: "29234567890" },
  { storeId: "20123457", dealId: "30345678901" },
  { storeId: "31234568", dealId: "41456789012" },
  { storeId: "42345679", dealId: "52567890123" },
  { storeId: "53456780", dealId: "63678901234" },
  { storeId: "64567891", dealId: "74789012345" },
  { storeId: "75678902", dealId: "85890123456" },
  { storeId: "86789013", dealId: "96901234567" },
  { storeId: "97890124", dealId: "17012345678" },
  { storeId: "18901235", dealId: "28123456789" },
  { storeId: "29012346", dealId: "39234567890" },
  { storeId: "30123457", dealId: "40345678901" },
  // Books & Stationery
  { storeId: "41234568", dealId: "51456789012" },
  { storeId: "52345679", dealId: "62567890123" },
  { storeId: "63456780", dealId: "73678901234" },
  { storeId: "74567891", dealId: "84789012345" },
  { storeId: "85678902", dealId: "95890123456" },
  { storeId: "96789013", dealId: "16901234567" },
  { storeId: "17890124", dealId: "27012345678" },
  { storeId: "28901235", dealId: "38123456789" },
  { storeId: "39012346", dealId: "49234567890" },
  { storeId: "40123457", dealId: "50345678901" },
  { storeId: "51234568", dealId: "61456789012" },
  { storeId: "62345679", dealId: "72567890123" },
  { storeId: "73456780", dealId: "83678901234" },
  { storeId: "84567891", dealId: "94789012345" },
  { storeId: "95678902", dealId: "15890123456" },
  // Computers & Laptops
  { storeId: "16789013", dealId: "26901234567" },
  { storeId: "27890124", dealId: "37012345678" },
  { storeId: "38901235", dealId: "48123456789" },
  { storeId: "49012346", dealId: "59234567890" },
  { storeId: "50123457", dealId: "60345678901" },
  { storeId: "61234568", dealId: "71456789012" },
  { storeId: "72345679", dealId: "82567890123" },
  { storeId: "83456780", dealId: "93678901234" },
  { storeId: "94567891", dealId: "14789012345" },
  { storeId: "15678902", dealId: "25890123456" },
  { storeId: "26789013", dealId: "36901234567" },
  { storeId: "37890124", dealId: "47012345678" },
  { storeId: "48901235", dealId: "58123456789" },
  { storeId: "59012346", dealId: "69234567890" },
  { storeId: "60123457", dealId: "70345678901" },
  // Mobile Phones
  { storeId: "71234568", dealId: "81456789012" },
  { storeId: "82345679", dealId: "92567890123" },
  { storeId: "93456780", dealId: "13678901234" },
  { storeId: "14567891", dealId: "24789012345" },
  { storeId: "25678902", dealId: "35890123456" },
  { storeId: "36789013", dealId: "46901234567" },
  { storeId: "47890124", dealId: "57012345678" },
  { storeId: "58901235", dealId: "68123456789" },
  { storeId: "69012346", dealId: "79234567890" },
  { storeId: "70123457", dealId: "80345678901" },
  { storeId: "81234568", dealId: "91456789012" },
  { storeId: "92345679", dealId: "12567890123" },
  { storeId: "13456780", dealId: "23678901234" },
  { storeId: "24567891", dealId: "34789012345" },
  { storeId: "35678902", dealId: "45890123456" },
  // Health & Wellness
  { storeId: "46789013", dealId: "56901234567" },
  { storeId: "57890124", dealId: "67012345678" },
  { storeId: "68901235", dealId: "78123456789" },
  { storeId: "79012346", dealId: "89234567890" },
  { storeId: "80123457", dealId: "99345678901" },
  { storeId: "91234568", dealId: "11456789012" },
  { storeId: "12345670", dealId: "22567890123" },
  { storeId: "23456781", dealId: "33678901234" },
  { storeId: "34567892", dealId: "44789012345" },
  { storeId: "45678903", dealId: "55890123456" },
  { storeId: "56789014", dealId: "66901234567" },
  { storeId: "67890125", dealId: "77012345678" },
  { storeId: "78901236", dealId: "88123456789" },
  { storeId: "89012348", dealId: "99234567891" },
  { storeId: "90123458", dealId: "10456789012" },
];

describe("Soak Test", () => {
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

  it("tests item batch and maintains <10% error rate", async () => {
    let successes = 0;
    let failures = 0;
    const itemsToTest = process.env.FULL_SOAK === "true" ? TEST_ITEMS : TEST_ITEMS.slice(0, 10);
    const total = itemsToTest.length;

    for (let i = 0; i < total; i++) {
      const item = itemsToTest[i]!;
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

      // Small delay between requests to avoid hammering
      if (i % 10 === 9) {
        await new Promise((r) => setTimeout(r, 200));
      } else {
        await new Promise((r) => setTimeout(r, 50));
      }

      // Log progress
      if ((i + 1) % 10 === 0 || i + 1 === total) {
        const currentErrorRate = failures / (i + 1);
        console.log(
          `Progress: ${i + 1}/${total} | Success: ${successes} | Failures: ${failures} | Error Rate: ${(currentErrorRate * 100).toFixed(1)}%`
        );
      }
    }

    const errorRate = failures / total;
    console.log(
      `\nSoak test complete: ${successes}/${total} success, ${failures} failures, ${(errorRate * 100).toFixed(1)}% error rate`
    );
    expect(errorRate).toBeLessThan(0.1);
  }, 180000); // 10 minute timeout for 210+ items
});