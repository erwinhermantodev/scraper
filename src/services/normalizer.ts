import { GetPcResponseSchema } from "../models/shopee.js";

interface NormalizeResult {
  success: boolean;
  data?: unknown;
  error?: string;
  errorMsg?: string;
}

export function normalizeResponse(raw: unknown): NormalizeResult {
  const result = GetPcResponseSchema.safeParse(raw);
  if (!result.success) {
    return {
      success: false,
      error: "SCHEMA_MISMATCH",
      errorMsg: result.error.issues.map((i: { message: string }) => i.message).join(", "),
    };
  }
  // Return the full get_pc envelope (bff_meta, error, error_msg, data)
  // to match Shopee's exact response structure as required by the challenge
  return { success: true, data: result.data };
}
