import "server-only";

import type { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, verifyAdminSessionToken } from "./admin-auth";
import { isMediaWriteOrigin } from "./media-request-origin";

export function mediaAdminWriteStatus(request: NextRequest) {
  if (!verifyAdminSessionToken(request.cookies.get(ADMIN_SESSION_COOKIE)?.value)) return 401;
  // Next can use its bind hostname in nextUrl. Compare the browser Origin to the
  // request Host and scheme, rather than accepting the internal hostname.
  if (!isMediaWriteOrigin(request.headers.get("origin"), request.nextUrl.protocol, request.headers.get("host"))) return 403;
  return null;
}
