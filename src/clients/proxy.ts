import { logger } from "../utils/logger.js";

interface Proxy {
  host: string;
  port: number;
  protocol: "http" | "https";
  failures: number;
  lastUsed: number;
  alive: boolean;
}

const PROXY_SOURCES = [
  "https://api.proxyscrape.com/v2/?request=displayproxies&protocol=http&timeout=5000&country=all&ssl=all&anonymity=all",
  "https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt",
];

export class ProxyPoolManager {
  private proxies: Proxy[] = [];
  private lastRefresh = 0;
  private refreshIntervalMs = 5 * 60 * 1000;

  async refresh(): Promise<void> {
    for (const url of PROXY_SOURCES) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const text = await res.text();
        if (!text) continue;
        const parsed = this.parseProxyList(text);
        if (parsed.length > 0) {
          this.proxies = parsed;
          this.lastRefresh = Date.now();
          logger.info("Proxy list refreshed", { count: parsed.length, source: url });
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
    const healthy = this.proxies.filter((p) => p.alive && p.failures < 3);
    if (healthy.length === 0) return null;

    // Pick the least recently used
    healthy.sort((a, b) => a.lastUsed - b.lastUsed);
    const chosen = healthy[0];
    if (!chosen) return null;
    chosen.lastUsed = Date.now();
    return { ...chosen };
  }

  reportSuccess(host: string, port: number): void {
    const proxy = this.proxies.find((p) => p.host === host && p.port === port);
    if (proxy) proxy.failures = 0;
  }

  reportFailure(host: string, port: number): void {
    const proxy = this.proxies.find((p) => p.host === host && p.port === port);
    if (proxy) {
      proxy.failures++;
      if (proxy.failures >= 3) {
        proxy.alive = false;
        logger.warn("Proxy retired", { host, port, failures: proxy.failures });
      }
    }
  }

  getStats(): { total: number; healthy: number } {
    const healthy = this.proxies.filter((p) => p.alive && p.failures < 3).length;
    return { total: this.proxies.length, healthy };
  }
}