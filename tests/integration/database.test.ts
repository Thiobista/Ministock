import { beforeEach, describe, expect, it } from "vitest";
import { GET as health } from "@/app/api/health/route";
import { getDb } from "@/server/db";
import { createAdmin, readJson, resetDatabase } from "./helpers";

describe("GET /api/health", () => {
  it("reports the database as up", async () => {
    const response = await health(new Request("http://localhost:3000/api/health"), undefined);
    expect(response.status).toBe(200);
    expect(await readJson(response)).toEqual({ data: { status: "ok", database: "up" } });
  });
});

describe("database CHECK constraints (defence in depth)", () => {
  beforeEach(resetDatabase);

  it("rejects non-normalized emails", async () => {
    await expect(
      getDb().user.create({ data: { email: "Admin@Example.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$x$y" } }),
    ).rejects.toThrow();
  });

  it("rejects a password column that is not an Argon2id hash", async () => {
    await expect(
      getDb().user.create({ data: { email: "admin@example.com", passwordHash: "plaintext-password" } }),
    ).rejects.toThrow();
  });

  it("rejects a raw (non-hash) session token", async () => {
    const admin = await createAdmin();
    await expect(
      getDb().session.create({
        data: {
          userId: admin.id,
          tokenHash: "A".repeat(64), // uppercase: not a lowercase hex digest
          expiresAt: new Date(Date.now() + 60_000),
        },
      }),
    ).rejects.toThrow();
  });

  it("allows only the singleton settings row with a valid report time", async () => {
    await getDb().setting.create({ data: { id: 1 } });
    await expect(getDb().setting.create({ data: { id: 2 } })).rejects.toThrow();
    await expect(getDb().setting.update({ where: { id: 1 }, data: { reportTime: "25:00" } })).rejects.toThrow();
    await expect(getDb().setting.update({ where: { id: 1 }, data: { recipientNumber: "+2519" } })).rejects.toThrow();
  });
});
