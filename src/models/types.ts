export interface ShopeeParams {
  storeId: string;
  dealId: string;
}

export interface ScrapeResult {
  success: boolean;
  data?: unknown;
  error?: string;
  errorMsg?: string;
}

export interface ProxyInfo {
  host: string;
  port: number;
  protocol: "http" | "https";
  failures: number;
  lastUsed: number;
}

export interface SessionCookies {
  cookies: Record<string, string>;
  harvestedAt: number;
}

export interface Stats {
  totalRequests: number;
  successCount: number;
  failureCount: number;
  errorCodes: Record<string, number>;
  avgLatencyMs: number;
  proxyPoolSize: number;
  healthyProxies: number;
}