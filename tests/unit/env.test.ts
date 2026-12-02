import { describe, expect, it } from "vitest";
import { parseServerEnv } from "@/lib/env";

const valid = {
  DATABASE_URL: "postgresql://ministock:pw@localhost:5432/ministock",
  SESSION_SECRET: "x".repeat(32),
  CRON_SECRET: "y".repeat(16),
};

describe("parseServerEnv", () => {
  it("accepts the minimum required configuration without WhatsApp credentials", () => {
    const env = parseServerEnv(valid);
    expect(env.DATABASE_URL).toBe(valid.DATABASE_URL);
    expect(env.WHATSAPP_ACCESS_TOKEN).toBeUndefined();
  });

  it("treats blank optional values as unset", () => {
    const env = parseServerEnv({ ...valid, WHATSAPP_ACCESS_TOKEN: "  ", WHATSAPP_API_VERSION: "" });
    expect(env.WHATSAPP_ACCESS_TOKEN).toBeUndefined();
    expect(env.WHATSAPP_API_VERSION).toBeUndefined();
  });

  it("rejects missing required variables and names them", () => {
    expect(() => parseServerEnv({})).toThrow(/DATABASE_URL[\s\S]*SESSION_SECRET[\s\S]*CRON_SECRET/);
  });

  it("rejects a short session secret", () => {
    expect(() => parseServerEnv({ ...valid, SESSION_SECRET: "short" })).toThrow(/SESSION_SECRET/);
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
