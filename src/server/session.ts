/**
 * `withUser` wraps a route handler so it only runs for a signed-in user, and
 * hands it that user's id.
 *
 * It uses Auth.js's `auth(handler)` wrapper, which reads the session cookie from
 * the incoming request (rather than from Next's request-scoped `headers()`), so
 * tests can call the exported handler directly with a cookie. The wrapper also
 * forwards any refreshed session cookie Auth.js issues, keeping active users
 * signed in.
 *
 * When Auth.js can't produce a session (no cookie, an expired or deleted session,
 * or an error while reading it), `request.auth` is null and the route answers
 * 401: a broken session lookup fails closed, never open.
 */
import type { NextRequest } from "next/server";
import type { NextAuthRequest } from "next-auth";
import { auth } from "@/auth";
import { handleRouteError, UnauthorizedError } from "./http";

type UserHandler<Params> = (
  request: NextRequest,
  params: Params,
  userId: string,
) => Promise<Response>;

type AppRouteHandlerFn = (
  request: NextRequest,
  context: { params: Promise<unknown> },
) => Promise<Response | void>;

/** The shape Next.js calls a route handler with, for a route with these params. */
export type RouteHandler<Params> = (
  request: NextRequest,
  context: { params: Promise<Params> },
) => Promise<Response>;

export function withUser<Params>(handler: UserHandler<Params>): RouteHandler<Params> {
  const withSession = async (
    request: NextAuthRequest,
    context: { params: Promise<unknown> },
  ) => {
    try {
      const userId = request.auth?.user?.id;
      if (!userId) throw new UnauthorizedError("sign in required");
      // Next.js fills params from the route's folder names, which the generic
      // parameter states; Auth.js types them loosely.
      const params = (await context.params) as Params;
      return await handler(request, params, userId);
    } catch (error) {
      return handleRouteError(error);
    }
  };
  return async (request, context) => {
    // Because src/auth.ts passes NextAuth a config *function* (so builds work
    // without secrets), `auth(fn)` hands back the wrapped handler in a promise,
    // although its types say it returns it directly. Awaiting covers both.
    const wrapped = await (auth(withSession) as unknown as Promise<AppRouteHandlerFn>);
    // For a route handler the wrapper always builds a Response, never void.
    return (await wrapped(request, context)) as Response;
  };
}
