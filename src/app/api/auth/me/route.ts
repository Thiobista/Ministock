import { apiRoute } from "@/server/http/api-route";
import { jsonData } from "@/server/http/responses";

/** The signed-in administrator. 401 without a valid session (enforced by apiRoute). */
export const GET = apiRoute({ auth: "admin" }, async ({ admin }) => {
  return jsonData({
    user: { id: admin.id, email: admin.email },
    session: { expiresAt: admin.sessionExpiresAt.toISOString() },
  });
});
