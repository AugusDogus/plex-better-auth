import { headers } from "next/headers";
import { Suspense } from "react";

import { auth } from "../lib/auth";
import { getPlexServers } from "../lib/plex-servers";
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
        <p>A small app that signs you in with Plex and lists your servers.</p>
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
          <p>{user.email}</p>
        </div>
      </header>
      <h2>Your Plex servers</h2>
      <Suspense fallback={<div className="skeleton" role="status" aria-label="Loading servers" />}>
        <Servers userId={user.id} />
      </Suspense>
      <SignOutButton />
    </section>
  );
}

async function Servers({ userId }: { userId: string }) {
  const servers = await getPlexServers(userId);
  if (!servers) return <p>Could not get your servers from Plex. Reload the page to try again.</p>;
  if (servers.length === 0) return <p>This Plex account has no servers.</p>;
  return (
    <ul>
      {servers.map(({ name, owned, presence }) => (
        <li key={name}>
          <span>{name}</span>
          <small>
            {owned ? "Yours" : "Shared with you"}, {presence ? "online" : "offline"}
          </small>
        </li>
      ))}
    </ul>
  );
}
