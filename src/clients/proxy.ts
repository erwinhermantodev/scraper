import { logger } from "../utils/logger.js";

interface Proxy {
  host: string;
  port: number;
  protocol: "http" | "https";
  failures: number;
  lastUsed: number;
  alive: boolean;
}

const FREE_PROXY_SOURCES = [
  "https://api.proxyscrape.com/v2/?request=displayproxies&protocol=http&timeout=5000&country=all&ssl=all&anonymity=all",
  "https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt",
  "https://raw.githubusercontent.com/clarketm/proxy-list/master/proxy-list-raw.txt",
  "https://raw.githubusercontent.com/ShiftyTR/Proxy-List/master/http.txt",
];

export class ProxyPoolManager {
  private proxies: Proxy[] = [];
  private lastRefresh = 0;
  private refreshIntervalMs = 5 * 60 * 1000;
  private paidProxyUrl: string | null = null;

  constructor() {
    // Support paid residential proxy via environment variables
    // Format: PROXY_URL=http://user:pass@host:port
    const proxyUrl = process.env.PROXY_URL;
    if (proxyUrl) {
      this.paidProxyUrl = proxyUrl;
      logger.info("Paid proxy configured", { url: proxyUrl.replace(/\/\/.*@/, "//***@") });
    }
  }

  async refresh(): Promise<void> {
    // If paid proxy is configured, use it directly (no need for free proxy list)
    if (this.paidProxyUrl) {
      try {
        const url = new URL(this.paidProxyUrl);
        this.proxies = [{
          host: url.hostname,
          port: parseInt(url.port, 10) || 80,
          protocol: (url.protocol.replace(":", "") as "http" | "https"),
          failures: 0,
          lastUsed: 0,
          alive: true,
        }];
        this.lastRefresh = Date.now();
        logger.info("Using paid proxy", { host: url.hostname });
        return;
      } catch (e) {
        logger.error("Failed to parse PROXY_URL", { error: (e as Error).message });
      }
    }

    // Fallback to free proxy lists
    for (const url of FREE_PROXY_SOURCES) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
        if (!res.ok) continue;
        const text = await res.text();
        if (!text) continue;
        const parsed = this.parseProxyList(text);
        if (parsed.length > 0) {
          // Merge new proxies with existing healthy ones
          const existingHealthy = this.proxies.filter((p) => p.alive && p.failures < 3);
          const newHosts = new Set(parsed.map((p) => `${p.host}:${p.port}`));
          const uniqueExisting = existingHealthy.filter(
            (p) => !newHosts.has(`${p.host}:${p.port}`)
          );
          this.proxies = [...parsed, ...uniqueExisting];
          this.lastRefresh = Date.now();
          logger.info("Proxy list refreshed", {
            count: this.proxies.length,
            newProxies: parsed.length,
            source: url,
          });
          return;
        }
      } catch (e) {
        logger.warn("Failed to fetch proxy list", { url, error: (e as Error).message });
      }
    }
    logger.error("All proxy sources failed");
  }

  private parseProxyList(text: string): Proxy[] {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const proxies: Proxy[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      // Handle "host:port", "host,port", and "host port" formats
      const match = trimmed.match(/^([^:\s,]+)[\s,:](\d+)$/);
      if (match) {
        const host = match[1]!;
        const port = parseInt(match[2]!, 10);
        if (host && !isNaN(port)) {
          proxies.push({
            host,
            port,
            protocol: "http",
            failures: 0,
            lastUsed: 0,
            alive: true,
          });
        }
      }
    }
    return proxies;
  }

  getProxy(): Proxy | null {
    // For paid proxy, always return it (residential proxies handle rotation server-side)
    if (this.paidProxyUrl && this.proxies.length > 0) {
      const paid = this.proxies[0];
      if (paid && paid.alive) {
        paid.lastUsed = Date.now();
        return { ...paid };
      }
    }

    const healthy = this.proxies.filter((p) => p.alive && p.failures < 3);
    if (healthy.length === 0) {
      // Auto-refresh if pool is exhausted
      if (Date.now() - this.lastRefresh > 60_000) {
        this.refresh().catch(() => {});
      }
      return null;
    }

    // Pick the least recently used
    healthy.sort((a, b) => a.lastUsed - b.lastUsed);
    const chosen = healthy[0];
    if (!chosen) return null;
    chosen.lastUsed = Date.now();
    return { ...chosen };
  }

  /**
   * Get the full proxy URL string for use with Playwright or other tools.
   * Returns null if no proxy is configured.
   */
  getProxyUrl(): string | null {
    if (this.paidProxyUrl) return this.paidProxyUrl;

    const proxy = this.getProxy();
    if (!proxy) return null;
    return `${proxy.protocol}://${proxy.host}:${proxy.port}`;
  }

  reportSuccess(host: string, port: number): void {
    const proxy = this.proxies.find((p) => p.host === host && p.port === port);
    if (proxy) proxy.failures = 0;
  }

  reportFailure(host: string, port: number): void {
    const proxy = this.proxies.find((p) => p.host === host && p.port === port);
    if (proxy) {
      proxy.failures++;
      // Don't retire paid proxies (they may have temporary issues)
      if (proxy.failures >= 3 && !this.paidProxyUrl) {
        proxy.alive = false;
        logger.warn("Proxy retired", { host, port, failures: proxy.failures });
      } else if (proxy.failures >= 10) {
        // Retire even paid proxies after 10 consecutive failures
        proxy.alive = false;
        logger.error("Paid proxy retired after repeated failures", { host, port });
      }
    }
  }

  getStats(): { total: number; healthy: number; hasPaidProxy: boolean } {
    const healthy = this.proxies.filter((p) => p.alive && p.failures < 3).length;
    return { total: this.proxies.length, healthy, hasPaidProxy: !!this.paidProxyUrl };
  }
}