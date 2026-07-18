import { describe, it, expect, vi, beforeEach } from "vitest";
import { ProxyPoolManager } from "../../src/clients/proxy";

describe("ProxyPoolManager", () => {
  let pool: ProxyPoolManager;

  beforeEach(() => {
    pool = new ProxyPoolManager();
  });

  it("fetches proxies from free list", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      text: async () => "1.2.3.4,8080\n5.6.7.8,3128\n",
    } as Response);

    await pool.refresh();
    const proxy = pool.getProxy();
    expect(proxy).not.toBeNull();
    expect(["1.2.3.4", "5.6.7.8"]).toContain(proxy!.host);

    fetchSpy.mockRestore();
  });

  it("returns null when pool is empty", () => {
    expect(pool.getProxy()).toBeNull();
  });

  it("retires proxy after 3 failures", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      text: async () => "1.2.3.4,8080\n",
    } as Response);

    await pool.refresh();
    const proxy = pool.getProxy()!;
    pool.reportFailure(proxy.host, proxy.port);
    pool.reportFailure(proxy.host, proxy.port);
    pool.reportFailure(proxy.host, proxy.port);

    const next = pool.getProxy();
    expect(next).toBeNull();
  });

  it("resets failure count on success", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      text: async () => "1.2.3.4,8080\n",
    } as Response);

    await pool.refresh();
    const proxy = pool.getProxy()!;
    pool.reportFailure(proxy.host, proxy.port);
    pool.reportSuccess(proxy.host, proxy.port);

    const next = pool.getProxy();
    expect(next).not.toBeNull();
  });

  it("reports pool stats", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      text: async () => "1.2.3.4,8080\n5.6.7.8,3128\n",
    } as Response);

    await pool.refresh();
    const stats = pool.getStats();
    expect(stats.total).toBe(2);
    expect(stats.healthy).toBe(2);
  });
});