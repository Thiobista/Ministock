import { vi } from "vitest";

/**
 * Tests call Route Handlers directly, outside a Next.js request scope.
 * `connection()` only tells Next.js not to prerender a route; outside a request
 * scope it throws. Make it a no-op so the handler logic itself is tested.
 * Everything else from next/server is the real implementation.
 */
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: async () => undefined };
});
