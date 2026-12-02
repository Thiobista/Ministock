import { describe, expect, it } from "vitest";
import { loginSchema, normalizeEmail, PASSWORD_MAX_LENGTH } from "@/lib/validation/auth";

describe("login input validation", () => {
  it("normalizes email (trim + lowercase)", () => {
    const parsed = loginSchema.parse({ email: "  Admin@MiniStock.Local ", password: "x" });
    expect(parsed.email).toBe("admin@ministock.local");
    expect(normalizeEmail(" A@B.C ")).toBe("a@b.c");
  });

  it("does not trim or alter the password", () => {
    expect(loginSchema.parse({ email: "a@b.co", password: " pass " }).password).toBe(" pass ");
  });

  it.each([
    [{ email: "not-an-email", password: "x" }, "email"],
    [{ email: "", password: "x" }, "email"],
    [{ email: "a@b.co", password: "" }, "password"],
    [{ email: "a@b.co" }, "password"],
    [{ email: "a@b.co", password: "x".repeat(PASSWORD_MAX_LENGTH + 1) }, "password"],
    [{ email: `${"a".repeat(250)}@b.co`, password: "x" }, "email"],
  ])("rejects %j (field: %s)", (input, field) => {
    const result = loginSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((issue) => issue.path[0] === field)).toBe(true);
  });

  it("rejects unexpected fields", () => {
    expect(loginSchema.safeParse({ email: "a@b.co", password: "x", isAdmin: true }).success).toBe(false);
  });
});
