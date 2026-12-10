import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  adminCookieOptions,
  createAdminSessionToken,
  createAdminRateLimitIdentifier,
  getAdminConfiguration,
  verifyAdminPasscode,
  verifyAdminSessionToken,
} from "../../../../lib/admin-auth";
import { clearAdminLoginFailures, getAdminLoginDelay, recordAdminLoginFailure } from "../../../../lib/admin-login-rate-limit";
import { isMediaWriteOrigin } from "../../../../lib/media-request-origin";

function clientAddress(request: NextRequest) {
  const forwarded = request.headers.get("x-vercel-forwarded-for")
    ?? request.headers.get("x-forwarded-for")
    ?? request.headers.get("x-real-ip")
    ?? "unknown";
  return forwarded.split(",")[0].trim().slice(0, 128) || "unknown";
}

function throttled(retryAfter: number) {
  return NextResponse.json(
    { error: "Too many unsuccessful sign-in attempts. Try again later." },
    { status: 429, headers: { "Retry-After": String(Math.max(1, retryAfter)) } },
  );
}

export async function GET(request: NextRequest) {
  const configuration = getAdminConfiguration();
  const authenticated = verifyAdminSessionToken(
    request.cookies.get(ADMIN_SESSION_COOKIE)?.value,
  );
  return NextResponse.json({ authenticated, configured: configuration.configured });
}

export async function POST(request: NextRequest) {
  if (!isMediaWriteOrigin(request.headers.get("origin"), request.nextUrl.protocol, request.headers.get("host"))) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }
  const configuration = getAdminConfiguration();
  if (!configuration.configured) {
    return NextResponse.json(
      { error: `Admin is not configured. Missing: ${configuration.missing.join(", ")}.` },
      { status: 503 },
    );
  }

  const identifier = createAdminRateLimitIdentifier(clientAddress(request));
  let retryAfter: number;
  try {
    retryAfter = await getAdminLoginDelay(identifier);
  } catch {
    return NextResponse.json({ error: "Admin sign-in protection is unavailable." }, { status: 503 });
  }
  if (retryAfter > 0) return throttled(retryAfter);

  const body = (await request.json().catch(() => null)) as { passcode?: unknown } | null;
  const passcode = typeof body?.passcode === "string" ? body.passcode : "";
  if (!verifyAdminPasscode(passcode)) {
    try {
      retryAfter = await recordAdminLoginFailure(identifier);
    } catch {
      return NextResponse.json({ error: "Admin sign-in protection is unavailable." }, { status: 503 });
    }
    if (retryAfter > 0) return throttled(retryAfter);
    return NextResponse.json({ error: "Passcode is not correct." }, { status: 401 });
  }

  try {
    await clearAdminLoginFailures(identifier);
  } catch {
    return NextResponse.json({ error: "Admin sign-in protection is unavailable." }, { status: 503 });
  }

  const response = NextResponse.json({ authenticated: true });
  response.cookies.set(ADMIN_SESSION_COOKIE, createAdminSessionToken(), adminCookieOptions);
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ authenticated: false });
  response.cookies.set(ADMIN_SESSION_COOKIE, "", {
    ...adminCookieOptions,
    maxAge: 0,
  });
  return response;
}
