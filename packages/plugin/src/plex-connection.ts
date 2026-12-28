import { plexHeaders, type PlexClientInfo } from "./plex-api";

const PLEX_ORIGIN = "https://clients.plex.tv";

/** A signed-in user's Plex account. The token is deliberately not on it, so it is safe to log. */
export type PlexConnection = {
  /** The Plex account's uuid. */
  accountId: string;
  /**
   * `fetch`, signed in as the user. Give it a path on `clients.plex.tv`, or a full URL on another
   * `plex.tv` host. Anything else is refused, so the token cannot be sent elsewhere by mistake.
   *
   * Redirects are not followed, because `fetch` would send the token along with them.
   */
  fetch: (path: string | URL, init?: Omit<RequestInit, "redirect">) => Promise<Response>;
};

export function createPlexConnection(
  client: PlexClientInfo,
  { accountId, accessToken }: { accountId: string; accessToken: string },
): PlexConnection {
  return {
    accountId,
    async fetch(path, init) {
      const url = new URL(path, PLEX_ORIGIN);
      if (!isPlexUrl(url)) {
        throw new TypeError(
          `plex.fetch only sends requests to Plex (https://plex.tv and its subdomains), to keep the user's token safe. It was given a URL on ${url.host || url.protocol}. Use the global fetch for other servers.`,
        );
      }

      const headers = new Headers(init?.headers);
      for (const [name, value] of plexHeaders(client, accessToken)) {
        if (name !== "accept" || !headers.has(name)) headers.set(name, value);
      }
      return fetch(url, {
        ...init,
        headers,
        redirect: "manual",
        signal: init?.signal ?? AbortSignal.timeout(client.requestTimeout),
      });
    },
  };
}

function isPlexUrl({ protocol, hostname, port }: URL): boolean {
  return (
    protocol === "https:" &&
    port === "" &&
    (hostname === "plex.tv" || hostname.endsWith(".plex.tv"))
  );
}
