import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { GetPcResponseSchema } from "../../src/models/shopee";

describe("GetPcResponseSchema", () => {
  it("validates the example response", () => {
    const raw = readFileSync(
      join(__dirname, "../../get_pc.response_example.txt"),
      "utf-8"
    );
    const data = JSON.parse(raw);
    const result = GetPcResponseSchema.safeParse(data);
    expect(result.success).toBe(true);
  });

  it("rejects invalid responses", () => {
    const result = GetPcResponseSchema.safeParse({ invalid: true });
    expect(result.success).toBe(false);
  });
});
