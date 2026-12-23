import "server-only";
import type { NextRequest } from "next/server";

export function requestOrigin(request: NextRequest): string {
  // An explicit dev bind address (0.0.0.0) can appear in NextRequest's URL.
  // Use the address the browser actually requested for local development.
  if (process.env.NODE_ENV === "development") {
    const host = request.headers.get("host");
    if (host && /^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::[0-9]+)?$/i.test(host)) {
      try {
        return new URL(`${request.nextUrl.protocol}//${host}`).origin;
      } catch {
        // An invalid Host must not change the expected origin.
      }
    }
  }
  return request.nextUrl.origin;
}
