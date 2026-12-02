import { beforeEach, describe, expect, it } from "vitest";
import { verifyPassword } from "@/server/auth/password";
import { createSession } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { DEFAULT_EXPENSE_CATEGORIES, runSeed, SeedConflictError } from "@/server/seed";
import { resetDatabase } from "./helpers";

const OPTIONS = { adminEmail: "  Owner@MiniStock.Test ", adminPassword: "initial-password-123" };

describe("seed", () => {
  beforeEach(resetDatabase);

  it("first run creates the administrator, settings and default expense categories", async () => {
    const summary = await runSeed(getDb(), OPTIONS);
    expect(summary).toEqual({
      admin: "created",
      settingsCreated: true,
      expenseCategoriesCreated: DEFAULT_EXPENSE_CATEGORIES.length,
    });

    const users = await getDb().user.findMany();
    expect(users).toHaveLength(1);
    expect(users[0]?.email).toBe("owner@ministock.test"); // normalized
    expect(users[0]?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(users[0]?.passwordHash ?? "", OPTIONS.adminPassword)).toBe(true);

    const settings = await getDb().setting.findUniqueOrThrow({ where: { id: 1 } });
    expect(settings).toMatchObject({ businessName: "MiniStock", reportEnabled: true, reportTime: "08:00" });

    const categories = await getDb().expenseCategory.findMany({ orderBy: { name: "asc" } });
    expect(categories.map((c) => c.name).sort()).toEqual([...DEFAULT_EXPENSE_CATEGORIES].sort());
    expect(categories.every((c) => c.isDefault)).toBe(true);
  });

  it("second run changes nothing and creates no duplicates", async () => {
    await runSeed(getDb(), OPTIONS);
    const before = await getDb().user.findFirstOrThrow();

    const summary = await runSeed(getDb(), OPTIONS);
    expect(summary).toEqual({ admin: "unchanged", settingsCreated: false, expenseCategoriesCreated: 0 });

    expect(await getDb().user.count()).toBe(1);
    expect(await getDb().setting.count()).toBe(1);
    expect(await getDb().expenseCategory.count()).toBe(DEFAULT_EXPENSE_CATEGORIES.length);
    expect((await getDb().user.findFirstOrThrow()).passwordHash).toBe(before.passwordHash);
  });

  it("does not silently change an existing password", async () => {
    await runSeed(getDb(), OPTIONS);
    await runSeed(getDb(), { ...OPTIONS, adminPassword: "a-different-password-456" });

    const user = await getDb().user.findFirstOrThrow();
    expect(await verifyPassword(user.passwordHash, OPTIONS.adminPassword)).toBe(true);
    expect(await verifyPassword(user.passwordHash, "a-different-password-456")).toBe(false);
  });

  it("replaces the password only with resetAdminPassword, and revokes existing sessions", async () => {
    await runSeed(getDb(), OPTIONS);
    const user = await getDb().user.findFirstOrThrow();
    await createSession(getDb(), { userId: user.id, userAgent: null, now: new Date() });

    const summary = await runSeed(getDb(), {
      ...OPTIONS,
      adminPassword: "a-different-password-456",
      resetAdminPassword: true,
    });
    expect(summary.admin).toBe("password-reset");

    const updated = await getDb().user.findFirstOrThrow();
    expect(await verifyPassword(updated.passwordHash, "a-different-password-456")).toBe(true);
    expect(await verifyPassword(updated.passwordHash, OPTIONS.adminPassword)).toBe(false);
    expect(await getDb().session.count()).toBe(0);
  });

  it("keeps edited settings and customized categories", async () => {
    await runSeed(getDb(), OPTIONS);
    await getDb().setting.update({ where: { id: 1 }, data: { businessName: "Abebe Shop", reportTime: "07:30" } });
    await getDb().expenseCategory.update({ where: { name: "Other" }, data: { isDefault: false } });

    await runSeed(getDb(), OPTIONS);
    expect(await getDb().setting.findUniqueOrThrow({ where: { id: 1 } })).toMatchObject({
      businessName: "Abebe Shop",
      reportTime: "07:30",
    });
    expect((await getDb().expenseCategory.findUniqueOrThrow({ where: { name: "Other" } })).isDefault).toBe(false);
  });

  it("refuses to create a second administrator with a different email", async () => {
    await runSeed(getDb(), OPTIONS);
    await expect(runSeed(getDb(), { ...OPTIONS, adminEmail: "someone-else@ministock.test" })).rejects.toBeInstanceOf(
      SeedConflictError,
    );
    expect(await getDb().user.count()).toBe(1);
  });
});
