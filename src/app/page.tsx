import { auth, signIn, signOut } from "@/auth";

async function signInWithGitHub() {
  "use server";
  await signIn("github");
}

async function signOutHere() {
  "use server";
  await signOut();
}

export default async function HomePage() {
  const session = await auth();
  return (
    <main className="home">
      <h1>Labbook</h1>
      <p>
        Book shared lab equipment without double-booking, and keep a log of the experiment
        runs that happen on each booking.
      </p>
      {session?.user ? (
        <form action={signOutHere}>
          <p>Signed in as {session.user.name ?? session.user.email}</p>
          <button type="submit">Sign out</button>
        </form>
      ) : (
        <form action={signInWithGitHub}>
          <button type="submit">Sign in with GitHub</button>
        </form>
      )}
      <p className="muted">
        Early development: the equipment list, calendar and run logs are coming next.
      </p>
    </main>
  );
}
