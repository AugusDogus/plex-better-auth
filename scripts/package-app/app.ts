// A minimal app that uses the published package: see ../test-package.sh.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { betterAuth } from "better-auth";
import { createAuthClient } from "better-auth/client";
import { getMigrations } from "better-auth/db/migration";
import {
  plex,
  type PlexAccessToken,
  type PlexConnection,
  type PlexOptions,
  type PlexProfile,
} from "plex-better-auth";

const options: PlexOptions = {
  product: "Package Test",
  mapProfileToUser: (profile: PlexProfile) => ({ name: profile.username ?? "nobody" }),
};
// @ts-expect-error -- the app's name is required
plex({});

const auth = betterAuth({
  baseURL: "http://localhost:3000",
  secret: "package-test-secret-0123456789-0123456789",
  database: new DatabaseSync(":memory:"),
  account: { encryptOAuthTokens: true },
  plugins: [plex(options)],
});
await (await getMigrations(auth.options)).runMigrations();

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const { origin, pathname } = new URL(input instanceof Request ? input.url : input);
  assert.equal(origin, "https://clients.plex.tv");
  if (init?.method === "POST") return Response.json({ id: 1, code: "pin-code", authToken: null });
  if (pathname.endsWith("/pins/1")) return Response.json({ id: 1, authToken: "plex-token" });
  return Response.json({ uuid: "u1", username: "ada", email: "ada@example.com", confirmed: true });
};

let cookies = "";
const client = createAuthClient({
  baseURL: "http://localhost:3000",
  fetchOptions: {
    customFetchImpl: async (input, init) => {
      const response = await auth.handler(new Request(input, init));
      cookies = response.headers
        .getSetCookie()
        .map((cookie) => cookie.split(";")[0])
        .join("; ");
      return response;
    },
  },
});
const { data, error } = await client.signIn.social({ provider: "plex", callbackURL: "/home" });
assert.equal(error, null);
const forwardUrl = new URLSearchParams(new URL(data?.url ?? "").hash.slice(2)).get("forwardUrl");
const callback = await auth.handler(
  new Request(forwardUrl ?? "", { headers: { cookie: cookies } }),
);
assert.equal(callback.headers.get("location"), "/home");

const headers = new Headers({
  cookie: callback.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; "),
});
const session = await auth.api.getSession({ headers });
assert.equal(session?.user.name, "ada");
const token: PlexAccessToken | null = await auth.api.getPlexAccessToken({
  body: { userId: session.user.id },
});
assert.equal(token?.accessToken, "plex-token");
const connection: PlexConnection | null = await auth.api.getPlex({ headers });
const profile = await connection?.fetch("/api/v2/user");
assert.equal(profile?.status, 200);
const plugin = (await auth.$context).getPlugin("plex");
assert.ok(plugin?.version && plugin.endpoints.getPlex);
globalThis.fetch = realFetch;
process.stdout.write("Signed in with the packed plugin\n");
