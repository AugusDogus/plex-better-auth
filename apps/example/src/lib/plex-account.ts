import "server-only";
import { headers } from "next/headers";
import { z } from "zod";

import { auth } from "./auth";

const accountSchema = z.object({
  username: z.string(),
  joinedAt: z.number(),
  subscription: z.object({ active: z.boolean() }),
});

/** Reads the signed-in person's Plex account. */
export async function getPlexAccount() {
  const plex = await auth.api.getPlex({ headers: await headers() });
  const response = await plex?.fetch("/api/v2/user").catch(() => null);
  if (!response?.ok) return null;

  const account = accountSchema.safeParse(await response.json());
  return account.success ? account.data : null;
}
