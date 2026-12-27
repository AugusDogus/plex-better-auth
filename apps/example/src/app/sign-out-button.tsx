"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { authClient } from "../lib/auth-client";

export function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    await authClient.signOut();
    setPending(false);
    router.refresh();
  }

  return (
    <button type="button" disabled={pending} aria-busy={pending} onClick={() => void signOut()}>
      {pending ? <span className="spinner" aria-hidden /> : null}
      Sign out
    </button>
  );
}
