import "server-only";
import { z } from "zod";

import { auth } from "./auth";

const accountSchema = z.object({
  username: z.string(),
  joinedAt: z.number(),
  subscription: z.object({ active: z.boolean() }),
});

/** Uses the signed-in person's Plex token, which stays on the server. */
export async function getPlexAccount(userId: string) {
  const plex = await auth.api.getPlexAccessToken({ body: { userId } });
  if (!plex) return null;

  const response = await fetch("https://clients.plex.tv/api/v2/user", {
    headers: {
      Accept: "application/json",
      "X-Plex-Client-Identifier": plex.clientIdentifier,
      "X-Plex-Token": plex.accessToken,
    },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!response?.ok) return null;

  const account = accountSchema.safeParse(await response.json());
  return account.success ? account.data : null;
}
