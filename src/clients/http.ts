import { request, ProxyAgent } from "undici";
import { SessionManager } from "./browser.js";
import { ProxyPoolManager } from "./proxy.js";
import { randomDelay } from "../utils/delay.js";
import { logger } from "../utils/logger.js";

const SHOPEE_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  Accept: "application/json",
  "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
  Referer: "https://shopee.tw/",
  "sec-ch-ua": '"Chromium";v="125", "Not=A?Brand";v="8", "Google Chrome";v="125"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "same-origin",
};

interface HttpRequestResult {
  success: boolean;
  status: number;
  data?: unknown;
  error?: string;
}

export class HttpClient {
  private proxyAgents = new Map<string, ProxyAgent>();

  constructor(
    private sessionManager: SessionManager,
    private proxyPool: ProxyPoolManager
  ) {}

  private getProxyAgent(proxyUrl: string): ProxyAgent {
    let agent = this.proxyAgents.get(proxyUrl);
    if (!agent) {
      agent = new ProxyAgent({ uri: proxyUrl });
      this.proxyAgents.set(proxyUrl, agent);
    }
    return agent;
  }

  async getJson(url: string): Promise<HttpRequestResult> {
    const session = await this.sessionManager.getSession();
    const proxy = this.proxyPool.getProxy();

    const cookieHeader = Object.entries(session.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");

    const proxyUrl = proxy
      ? `${proxy.protocol}://${proxy.host}:${proxy.port}`
      : undefined;

    const dispatcher = proxyUrl
      ? this.getProxyAgent(proxyUrl)
      : undefined;

    try {
      const res = await request(url, {
        headers: {
          ...SHOPEE_HEADERS,
          Cookie: cookieHeader,
        },
        headersTimeout: 15000,
        ...(dispatcher ? { dispatcher } : {}),
      });

      if (proxy) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          this.proxyPool.reportSuccess(proxy.host, proxy.port);
        } else {
          this.proxyPool.reportFailure(proxy.host, proxy.port);
        }
      }

      if (res.statusCode < 200 || res.statusCode >= 300) {
        return {
          success: false,
          status: res.statusCode,
          error: `HTTP ${res.statusCode}`,
        };
      }

      const body = await res.body.json();
      return { success: true, status: res.statusCode, data: body };
    } catch (e) {
      if (proxy) {
        this.proxyPool.reportFailure(proxy.host, proxy.port);
      }
      return {
        success: false,
        status: 0,
        error: (e as Error).message,
      };
    }
  }
}
