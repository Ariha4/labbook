/**
 * The GitHub login flow through the real Auth.js route handlers and a real
 * Postgres. Only GitHub's own servers are stubbed.
 */
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/auth/[...nextauth]/route";
import { getDb } from "@/server/db";

const db = getDb();
/** Auth.js prefixes this with `__Secure-` on https; tests run on http. */
const SESSION_COOKIE = "authjs.session-token";

beforeEach(() => db.$executeRawUnsafe('TRUNCATE "Lab", "User" RESTART IDENTITY CASCADE'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => db.$disconnect());

describe("GitHub sign-in", () => {
  const ORIGIN = "http://localhost:3000";
  const cookiesFrom = (res: Response) =>
    res.headers.getSetCookie().map((cookie) => cookie.split(";")[0]!);

  const sessionCookie = (res: Response) =>
    cookiesFrom(res).find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`))!;

  /** What GET /api/auth/session tells the browser: JSON, or "null" if signed out. */
  async function readSession(cookie: string) {
    const url = `${ORIGIN}/api/auth/session`;
    return (await GET(new NextRequest(url, { headers: { cookie } }))).text();
  }

  /** Walk the OAuth flow as a browser would, with GitHub's replies stubbed. */
  async function signInWithGitHub(profile: { id: number; email: string }) {
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === "https://github.com/login/oauth/access_token")
        return Response.json({ access_token: "gh-secret", token_type: "bearer" });
      if (url === "https://api.github.com/user")
        return Response.json({
          login: "octo",
          name: "Octo",
          avatar_url: "a",
          ...profile,
        });
      throw new Error(`unexpected request to ${url}`);
    });
    const csrf = await GET(new NextRequest(`${ORIGIN}/api/auth/csrf`));
    const { csrfToken } = (await csrf.json()) as { csrfToken: string };
    const start = await POST(
      new NextRequest(`${ORIGIN}/api/auth/signin/github`, {
        method: "POST",
        headers: { cookie: cookiesFrom(csrf).join("; ") },
        body: new URLSearchParams({ csrfToken }),
      }),
    );
    const authorize = new URL(start.headers.get("location")!);
    expect(authorize.origin + authorize.pathname).toBe(
      "https://github.com/login/oauth/authorize",
    );
    const back = new URLSearchParams({ code: "one-time-code" });
    const state = authorize.searchParams.get("state");
    if (state) back.set("state", state);
    return GET(
      new NextRequest(`${ORIGIN}/api/auth/callback/github?${back}`, {
        headers: { cookie: [...cookiesFrom(csrf), ...cookiesFrom(start)].join("; ") },
      }),
    );
  }

  it("creates one user across logins, stores no GitHub token, hides the session token", async () => {
    await signInWithGitHub({ id: 42, email: "octo@example.com" });
    // Same GitHub account, new email: still the same person.
    const res = await signInWithGitHub({ id: 42, email: "renamed@example.com" });

    const user = await db.user.findUniqueOrThrow({
      where: { email: "octo@example.com" },
      include: { accounts: true, memberships: true },
    });
    expect(await db.user.count({ where: { name: "Octo" } })).toBe(1);
    expect(user.accounts).toMatchObject([
      { provider: "github", providerAccountId: "42" },
    ]);
    expect(JSON.stringify(user)).not.toContain("gh-secret");
    expect(user.memberships).toEqual([]); // logging in grants no lab access

    const cookie = sessionCookie(res);
    const body = await readSession(cookie);
    expect(JSON.parse(body)).toMatchObject({ user: { id: user.id, name: "Octo" } });
    expect(body).not.toContain(cookie.split("=")[1]);
  });

  it("won't take over an existing user who has the same email", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); // Auth.js logs the refusal
    await db.user.create({ data: { email: "admin@example.com" } });
    const res = await signInWithGitHub({ id: 99, email: "admin@example.com" });
    expect(res.headers.get("location")).toContain("error=OAuthAccountNotLinked");
    expect(await db.account.count()).toBe(0);
    expect(await db.session.count()).toBe(0);
  });

  it("ends a session when it expires or its row is deleted", async () => {
    const cookie = sessionCookie(
      await signInWithGitHub({ id: 42, email: "octo@example.com" }),
    );
    expect(await readSession(cookie)).toContain("octo@example.com");

    await db.session.updateMany({ data: { expires: new Date(Date.now() - 1000) } });
    expect(await readSession(cookie)).toBe("null");
    expect(await db.session.count()).toBe(0); // Auth.js cleans up the expired row

    const again = sessionCookie(
      await signInWithGitHub({ id: 42, email: "octo@example.com" }),
    );
    await db.session.deleteMany();
    expect(await readSession(again)).toBe("null");
  });
});
