import { describe, expect, it } from "vitest";
import { parseServerEnv } from "@/lib/env";

const valid = {
  DATABASE_URL: "postgresql://ministock:pw@localhost:5432/ministock",
  APP_URL: "http://localhost:3000",
  CRON_SECRET: "y".repeat(16),
};

describe("parseServerEnv", () => {
  it("accepts the minimum required configuration without WhatsApp credentials", () => {
    const env = parseServerEnv(valid);
    expect(env.DATABASE_URL).toBe(valid.DATABASE_URL);
    expect(env.WHATSAPP_ACCESS_TOKEN).toBeUndefined();
    expect(env.TRUSTED_PROXY_HOPS).toBe(0);
  });

  it("normalizes APP_URL to a bare origin", () => {
    expect(parseServerEnv({ ...valid, APP_URL: "https://shop.example.com/some/path?x=1" }).APP_URL).toBe(
      "https://shop.example.com",
    );
    expect(parseServerEnv({ ...valid, APP_URL: "http://localhost:3000/" }).APP_URL).toBe("http://localhost:3000");
  });

  it("rejects a non-http APP_URL", () => {
    expect(() => parseServerEnv({ ...valid, APP_URL: "javascript:alert(1)" })).toThrow(/APP_URL/);
    expect(() => parseServerEnv({ ...valid, APP_URL: "not a url" })).toThrow(/APP_URL/);
  });

  it("coerces and bounds TRUSTED_PROXY_HOPS", () => {
    expect(parseServerEnv({ ...valid, TRUSTED_PROXY_HOPS: "1" }).TRUSTED_PROXY_HOPS).toBe(1);
    expect(() => parseServerEnv({ ...valid, TRUSTED_PROXY_HOPS: "-1" })).toThrow(/TRUSTED_PROXY_HOPS/);
    expect(() => parseServerEnv({ ...valid, TRUSTED_PROXY_HOPS: "1.5" })).toThrow(/TRUSTED_PROXY_HOPS/);
  });

  it("treats blank optional values as unset", () => {
    const env = parseServerEnv({ ...valid, WHATSAPP_ACCESS_TOKEN: "  ", WHATSAPP_API_VERSION: "" });
    expect(env.WHATSAPP_ACCESS_TOKEN).toBeUndefined();
    expect(env.WHATSAPP_API_VERSION).toBeUndefined();
  });

  it("rejects missing required variables and names them", () => {
    expect(() => parseServerEnv({})).toThrow(/DATABASE_URL[\s\S]*APP_URL[\s\S]*CRON_SECRET/);
  });

  it("rejects a recipient number with '+' or formatting", () => {
    expect(() => parseServerEnv({ ...valid, WHATSAPP_RECIPIENT_NUMBER: "+251 911 000000" })).toThrow(
      /WHATSAPP_RECIPIENT_NUMBER/,
    );
    expect(parseServerEnv({ ...valid, WHATSAPP_RECIPIENT_NUMBER: "251911000000" }).WHATSAPP_RECIPIENT_NUMBER).toBe(
      "251911000000",
    );
  });

  it("never echoes secret values in validation errors", () => {
    const secret = "postgresql-but-not-really-SECRET-VALUE";
    expect(() => parseServerEnv({ ...valid, DATABASE_URL: secret })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining(secret) }),
    );
  });
});
