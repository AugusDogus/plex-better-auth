import { headers } from "next/headers";
import { Suspense } from "react";

import { auth } from "../lib/auth";
import { getPlexAccount } from "../lib/plex-account";
import { SignInButton } from "./sign-in-button";
import { SignOutButton } from "./sign-out-button";

const ERRORS = new Map([
  ["invalid_code", "The sign-in was not approved on Plex, or it took too long."],
  ["state_mismatch", "That sign-in has expired or was started in another tab."],
  ["email_not_found", "This Plex account has no email address, so it cannot be used here."],
  [
    "account_not_linked",
    "An account with this email already exists. Sign in the way you did before.",
  ],
]);

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    const { error } = await searchParams;
    return (
      <section className="card">
        <h1>Sign in with Plex</h1>
        <p>A small app that signs you in with Plex and shows your account.</p>
        {error ? (
          <p role="alert" className="error">
            {ERRORS.get(String(error)) ?? "Something went wrong. Please try again."}
          </p>
        ) : null}
        <SignInButton />
      </section>
    );
  }

  const { user } = session;
  return (
    <section className="card">
      <header className="person">
        {user.image ? <img src={user.image} alt="" width={56} height={56} /> : null}
        <div>
          <h1>{user.name}</h1>
          <p>Signed in with Plex</p>
        </div>
      </header>
      <h2>Your Plex account</h2>
      <Suspense
        fallback={<div className="skeleton" role="status" aria-label="Loading your Plex account" />}
      >
        <Account userId={user.id} />
      </Suspense>
      <SignOutButton />
    </section>
  );
}

async function Account({ userId }: { userId: string }) {
  const account = await getPlexAccount(userId);
  if (!account) return <p>Could not read your account from Plex. Reload the page to try again.</p>;
  return (
    <dl>
      <div>
        <dt>Username</dt>
        <dd>{account.username}</dd>
      </div>
      <div>
        <dt>Member since</dt>
        <dd>{new Date(account.joinedAt * 1000).getUTCFullYear()}</dd>
      </div>
      <div>
        <dt>Plex Pass</dt>
        <dd>{account.subscription.active ? "Active" : "Not subscribed"}</dd>
      </div>
    </dl>
  );
}
