import { describe, it, expect } from "vitest";
import { normalizeResponse } from "../../src/services/normalizer";
import { readFileSync } from "fs";
import { join } from "path";

describe("normalizeResponse", () => {
  it("passes valid get_pc response through", () => {
    const raw = readFileSync(
      join(__dirname, "../../get_pc.response_example.txt"),
      "utf-8"
    );
    const data = JSON.parse(raw);
    const result = normalizeResponse(data);
    expect(result.success).toBe(true);
    expect(result.data).toBeDefined();
    expect((result.data as any).data.item.item_id).toBe(18904813090);
  });

  it("rejects invalid response shape", () => {
    const result = normalizeResponse({ invalid: true });
    expect(result.success).toBe(false);
    expect(result.error).toBe("SCHEMA_MISMATCH");
  });
});
