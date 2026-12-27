import { DatabaseSync } from "node:sqlite";

import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { plex } from "plex-better-auth";

export const auth = betterAuth({
  database: new DatabaseSync("example.db"),
  account: { encryptOAuthTokens: true },
  plugins: [plex({ product: "plex-better-auth example" }), nextCookies()],
});
