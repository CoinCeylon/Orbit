import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

export function proxy(request: NextRequest) {
  const development = process.env.NODE_ENV === "development";
  const nonce = randomBytes(18).toString("base64");
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'nonce-" + nonce + "' chrome-extension://gafhhkghbfjjkeiendhlofajokpaflmk/" +
      (development ? " 'unsafe-eval'" : ""),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'" + (development ? " ws: wss:" : ""),
    "frame-src https://www.youtube-nocookie.com",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
  const headers = new Headers(request.headers);
  headers.set("content-security-policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|orbit-tour.mp4|orbit-tour.vtt).*)",
  ],
};
