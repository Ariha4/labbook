/**
 * Signing in for route handler tests. The GitHub flow itself is covered by
 * auth.test.ts; here a session row is inserted directly, which is all Auth.js
 * looks up when it reads the cookie on a request.
 */
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import type { PrismaClient } from "@/generated/prisma/client";

/** Auth.js prefixes this with `__Secure-` on https; tests run on http. */
export const SESSION_COOKIE = "authjs.session-token";

/** Start a session for the user and return the Cookie header that carries it. */
export async function sessionCookieFor(db: PrismaClient, userId: string) {
  const sessionToken = randomUUID();
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await db.session.create({ data: { sessionToken, userId, expires } });
  return `${SESSION_COOKIE}=${sessionToken}`;
}

/** A JSON API request, signed in when `cookie` is given. */
export function apiRequest(
  method: string,
  url: string,
  { body, cookie }: { body?: unknown; cookie?: string } = {},
): NextRequest {
  const headers = new Headers({ "content-type": "application/json" });
  if (cookie) headers.set("cookie", cookie);
  return new NextRequest(url, {
    method,
    headers,
    body:
      body === undefined
        ? undefined
        : typeof body === "string"
          ? body
          : JSON.stringify(body),
  });
}
