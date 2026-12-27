"use client";

import { useRef, useState } from "react";

import { authClient } from "../lib/auth-client";

/** Asks for the Plex page to send the person to, without going there yet. */
async function prepareSignIn(): Promise<string | null> {
  const { data } = await authClient.signIn.social({
    provider: "plex",
    callbackURL: "/",
    errorCallbackURL: "/",
    disableRedirect: true,
  });
  return data?.url ?? null;
}

export function SignInButton() {
  // Prepared when the person reaches for the button, so the click itself is instant.
  const prepared = useRef<{ url: Promise<string | null>; at: number } | null>(null);
  const [status, setStatus] = useState<"idle" | "pending" | "failed">("idle");

  function prepare() {
    if (prepared.current && Date.now() - prepared.current.at < 60_000) return prepared.current.url;
    const url = prepareSignIn().catch(() => null);
    prepared.current = { url, at: Date.now() };
    return url;
  }

  async function signIn() {
    setStatus("pending");
    const url = await prepare();
    if (url) {
      window.location.assign(url);
      return;
    }
    prepared.current = null;
    setStatus("failed");
  }

  return (
    <>
      <button
        type="button"
        className="primary"
        disabled={status === "pending"}
        aria-busy={status === "pending"}
        onPointerEnter={() => void prepare()}
        onFocus={() => void prepare()}
        onClick={() => void signIn()}
      >
        {status === "pending" ? <span className="spinner" aria-hidden /> : null}
        Continue with Plex
      </button>
      {status === "failed" ? (
        <p role="alert" className="error">
          Could not reach Plex. Check your connection and try again.
        </p>
      ) : null}
    </>
  );
}
