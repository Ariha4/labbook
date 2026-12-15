/**
 * Login, via Auth.js. GitHub proves who someone is; what they may do in a lab is a
 * separate question, answered by their Membership row and not by anything here.
 */
import { PrismaAdapter } from "@auth/prisma-adapter";
import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import { getDb } from "@/server/db";

// The config is a function so it runs per request. `next build` imports this
// file, and must work without a database or secrets.
export const { handlers, auth, signIn, signOut } = NextAuth(() => ({
  adapter: PrismaAdapter(getDb()),
  // Sessions are database rows rather than signed JWTs. That costs a query per
  // request, but signing out or deleting a row takes effect immediately, while a
  // JWT stays valid until it expires.
  session: { strategy: "database" },
  providers: [
    GitHub({
      // Labbook never calls GitHub after login, so don't keep the access token
      // Auth.js would otherwise store: a leaked database then exposes no tokens.
      account: () => ({}),
    }),
  ],
  callbacks: {
    // This object is what GET /api/auth/session sends to the browser. With database
    // sessions the incoming `session` also carries the raw session token, which
    // page scripts must not see, so build the result field by field.
    session: ({ session, user }) => ({
      expires: session.expires,
      user: { id: user.id, name: user.name, email: user.email, image: user.image },
    }),
  },
}));
