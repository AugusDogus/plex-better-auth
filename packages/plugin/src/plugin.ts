import type { AuthContext, BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, createAuthMiddleware } from "better-auth/api";
import { expireCookie, getAccountCookie } from "better-auth/cookies";
import { makeSignature } from "better-auth/crypto";
import { decryptOAuthToken } from "better-auth/oauth2";
import { z } from "zod";

import { PLEX_ERROR_CODES } from "./error-codes";
import type { PlexOptions } from "./options";
import { createPlexApi } from "./plex-api";
import { createPlexProvider, PLEX_PROVIDER_ID } from "./provider";

const DEFAULT_REQUEST_TIMEOUT = 10_000;

const redirectBodySchema = z.object({
  provider: z.literal(PLEX_PROVIDER_ID),
  callbackURL: z.string().optional(),
  newUserCallbackURL: z.string().optional(),
});

// The two ways to select an account in Better Auth's `/get-access-token`.
const tokenRequestSchema = z.union([
  z.object({ accountId: z.string() }),
  z.object({ useAccountCookie: z.literal(true) }),
]);

/** A Plex token and what is needed to use it. */
export type PlexAccessToken = {
  /** Send as `X-Plex-Token`. */
  accessToken: string;
  /** Send as `X-Plex-Client-Identifier`. */
  clientIdentifier: string;
  /** The Plex account's uuid. */
  accountId: string;
};

/** Adds Plex as a social provider, with the provider id `plex`. */
export const plex = (options: PlexOptions) => {
  return {
    id: "plex",

    async init(ctx) {
      const clientIdentifier = await resolveClientIdentifier(options, ctx);
      const api = createPlexApi({
        clientIdentifier,
        product: options.product,
        version: options.version,
        platform: options.platform ?? "Web",
        requestTimeout: options.requestTimeout ?? DEFAULT_REQUEST_TIMEOUT,
      });
      const provider = createPlexProvider({ api, clientIdentifier, logger: ctx.logger, options });
      return { context: { socialProviders: [provider, ...ctx.socialProviders] } };
    },

    endpoints: {
      /**
       * Read a user's Plex token on the server. Resolves to `null` if they have not connected Plex.
       *
       * It does not check who is asking, so take `userId` from a session you have verified. If the user
       * has several Plex accounts, the one used last is returned unless you pass its `accountId`.
       */
      getPlexAccessToken: createAuthEndpoint.serverOnly(
        {
          method: "POST",
          body: z.object({ userId: z.string(), accountId: z.string().optional() }),
        },
        async (ctx): Promise<PlexAccessToken | null> => {
          const { userId, accountId } = ctx.body;
          const accounts = await ctx.context.internalAdapter.findAccounts(userId);
          const [account] = accounts
            .filter((candidate) => candidate.providerId === PLEX_PROVIDER_ID)
            .filter((candidate) => !accountId || candidate.accountId === accountId)
            .toSorted((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
          if (!account?.accessToken) return null;

          return {
            accessToken: await decryptOAuthToken(account.accessToken, ctx.context),
            clientIdentifier: await resolveClientIdentifier(options, ctx.context),
            accountId: account.accountId,
          };
        },
      ),
    },

    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === "/sign-in/social" || ctx.path === "/link-social",
          // Better Auth already rejects other origins. This also rejects its own endpoints, so a
          // forged return path cannot chain a sign-in into another authentication step.
          handler: createAuthMiddleware(async (ctx) => {
            const body = redirectBodySchema.safeParse(ctx.body);
            if (!body.success) return;
            const { callbackURL, newUserCallbackURL } = body.data;
            for (const url of [callbackURL, newUserCallbackURL]) {
              if (url && isAuthEndpoint(url, ctx.context.baseURL)) {
                throw APIError.from("FORBIDDEN", PLEX_ERROR_CODES.PLEX_CALLBACK_URL_NOT_ALLOWED);
              }
            }
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/get-access-token",
          // Better Auth lets signed-in browsers read their provider tokens. A Plex token has no scopes:
          // it controls the whole Plex account and its servers, so keep it on the server. Direct
          // `auth.api` calls have no request and are not affected.
          handler: createAuthMiddleware(async (ctx) => {
            const selection = tokenRequestSchema.safeParse(ctx.body);
            if (!ctx.request || !selection.success) return;

            const account =
              "accountId" in selection.data
                ? await ctx.context.adapter.findOne<{ providerId: string }>({
                    model: "account",
                    where: [{ field: "id", value: selection.data.accountId }],
                  })
                : await getAccountCookie(ctx);
            if (account?.providerId === PLEX_PROVIDER_ID) {
              throw APIError.from("FORBIDDEN", PLEX_ERROR_CODES.PLEX_TOKEN_IS_SERVER_ONLY);
            }
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => ctx.path === "/callback/:id" && ctx.params?.["id"] === PLEX_PROVIDER_ID,
          // Better Auth keeps the attempt alive when the callback has the wrong state. End it, so every
          // attempt gets exactly one callback. The names cover both of its state storage strategies.
          handler: createAuthMiddleware(async (ctx) => {
            for (const name of ["state", "oauth_state"]) {
              expireCookie(ctx, ctx.context.createAuthCookie(name));
            }
          }),
        },
      ],
    },

    $ERROR_CODES: PLEX_ERROR_CODES,
  } satisfies BetterAuthPlugin;
};

/**
 * Plex needs an identifier that is unique to the app and the same on every server and restart. The
 * Better Auth secret is the one value every app has with those properties, so the default is an HMAC
 * keyed with it, the same construction that signs Better Auth's cookies. It does not reveal the secret.
 */
async function resolveClientIdentifier(
  options: PlexOptions,
  { secret }: Pick<AuthContext, "secret">,
): Promise<string> {
  if (options.clientIdentifier) return options.clientIdentifier;
  const signature = await makeSignature("plex-better-auth:client-identifier", secret);
  return `plex-better-auth-${signature.replaceAll(/[^a-zA-Z0-9]/g, "").slice(0, 32)}`;
}

function isAuthEndpoint(url: string, authBaseURL: string): boolean {
  if (!URL.canParse(authBaseURL) || !URL.canParse(url, authBaseURL)) return false;
  const base = new URL(authBaseURL);
  const target = new URL(url, base);
  if (target.origin !== base.origin) return false;

  const basePath = base.pathname.replace(/\/+$/, "");
  // Without a base path every page would count as an endpoint.
  if (!basePath) return false;
  const path = decodePath(target.pathname);
  return path === basePath || path.startsWith(`${basePath}/`);
}

function decodePath(path: string): string {
  try {
    return decodeURIComponent(path).replaceAll(/\/+/g, "/");
  } catch {
    return path;
  }
}
