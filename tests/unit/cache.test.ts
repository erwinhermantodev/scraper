import { describe, it, expect } from "vitest";
import { TTLCache } from "../../src/utils/cache";

describe("TTLCache", () => {
  it("stores and retrieves values", () => {
    const cache = new TTLCache<string>(1000);
    cache.set("key", "value");
    expect(cache.get("key")).toBe("value");
  });

  it("returns undefined for missing keys", () => {
    const cache = new TTLCache<string>(1000);
    expect(cache.get("missing")).toBeUndefined();
  });

  it("expires entries after TTL", async () => {
    const cache = new TTLCache<string>(50);
    cache.set("key", "value");
    await new Promise((r) => setTimeout(r, 60));
    expect(cache.get("key")).toBeUndefined();
  });

  it("respects custom TTL", async () => {
    const cache = new TTLCache<string>(10000);
    cache.set("key", "value", 50);
    await new Promise((r) => setTimeout(r, 60));
    expect(cache.get("key")).toBeUndefined();
  });

  it("deletes entries", () => {
    const cache = new TTLCache<string>(1000);
    cache.set("key", "value");
    cache.delete("key");
    expect(cache.get("key")).toBeUndefined();
  });

  it("clears all entries", () => {
    const cache = new TTLCache<string>(1000);
    cache.set("a", "1");
    cache.set("b", "2");
    cache.clear();
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBeUndefined();
  });
});
