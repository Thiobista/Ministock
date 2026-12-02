import { describe, expect, it } from "vitest";
import { getClientIp } from "@/server/auth/client-ip";

const h = (xff?: string) => new Headers(xff === undefined ? {} : { "x-forwarded-for": xff });

describe("getClientIp", () => {
  it("ignores forwarding headers when no proxy is trusted", () => {
    expect(getClientIp(h("198.51.100.7"), 0)).toBeNull();
  });

  it("takes the entry appended by the trusted proxy (rightmost for one hop)", () => {
    expect(getClientIp(h("198.51.100.7"), 1)).toBe("198.51.100.7");
    // A client-forged entry on the left is ignored.
    expect(getClientIp(h("1.2.3.4, 198.51.100.7"), 1)).toBe("198.51.100.7");
  });

  it("supports multiple trusted hops", () => {
    expect(getClientIp(h("1.2.3.4, 198.51.100.7, 10.0.0.2"), 2)).toBe("198.51.100.7");
  });

  it("returns null when the header is missing, too short or invalid", () => {
    expect(getClientIp(h(), 1)).toBeNull();
    expect(getClientIp(h("198.51.100.7"), 2)).toBeNull();
    expect(getClientIp(h("not-an-ip"), 1)).toBeNull();
    expect(getClientIp(h("198.51.100.7, <script>"), 1)).toBeNull();
  });

  it("accepts IPv6", () => {
    expect(getClientIp(h("2001:db8::1"), 1)).toBe("2001:db8::1");
  });
});
