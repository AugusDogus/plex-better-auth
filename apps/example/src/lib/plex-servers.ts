import "server-only";
import { z } from "zod";

import { auth } from "./auth";

const resourcesSchema = z.array(
  z.object({ name: z.string(), provides: z.string(), owned: z.boolean(), presence: z.boolean() }),
);

/** Uses the signed-in person's Plex token, which stays on the server. */
export async function getPlexServers(userId: string) {
  const plex = await auth.api.getPlexAccessToken({ body: { userId } });
  if (!plex) return null;

  const response = await fetch("https://clients.plex.tv/api/v2/resources", {
    headers: {
      Accept: "application/json",
      "X-Plex-Client-Identifier": plex.clientIdentifier,
      "X-Plex-Token": plex.accessToken,
    },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!response?.ok) return null;

  const resources = resourcesSchema.safeParse(await response.json());
  return resources.success
    ? resources.data.filter(({ provides }) => provides.split(",").includes("server"))
    : null;
}
