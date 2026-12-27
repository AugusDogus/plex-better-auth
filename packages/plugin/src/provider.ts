import type { AuthContext, OAuthProvider } from "better-auth";
import { APIError } from "better-auth/api";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";

import { PLEX_ERROR_CODES } from "./error-codes";
import type { PlexOptions } from "./options";
import type { PlexApi, PlexFailure, PlexProfile } from "./plex-api";

export const PLEX_PROVIDER_ID = "plex";

/**
 * Presents Plex's PIN flow to Better Auth as an OAuth provider.
 *
 * Plex does not speak OAuth: the app creates a PIN, the person approves it on plex.tv, and the app
 * then reads the token from the PIN. The steps line up with an authorization code flow, though, so
 * wrapping them as a provider lets Better Auth do everything after that: state, sign-up rules, account
 * linking, bans, token encryption and error redirects.
 *
 * Whoever knows a PIN's id can read the resulting token, because the only other thing Plex asks for is
 * the public client identifier. The id therefore never appears in a URL as is. The callback's `code` is
 * the id encrypted with the attempt's `codeVerifier`, a random secret Better Auth keeps in its state.
 * That also means a `code` only works for the attempt it was made for.
 */
export function createPlexProvider({
  api,
  clientIdentifier,
  logger,
  options,
}: {
  api: PlexApi;
  clientIdentifier: string;
  logger: AuthContext["logger"];
  options: PlexOptions;
}): OAuthProvider<PlexProfile> {
  return {
    id: PLEX_PROVIDER_ID,
    name: "Plex",
    // Read from Plex's own profile, so `mapProfileToUser` cannot change which account this is.
    accountSubject: ({ profile }) => profile.uuid,
    disableSignUp: options.disableSignUp,
    disableImplicitSignUp: options.disableImplicitSignUp,
    options: {
      disableSignUp: options.disableSignUp,
      overrideUserInfoOnSignIn: options.overrideUserInfoOnSignIn,
    },

    async createAuthorizationURL({ state, codeVerifier, redirectURI }) {
      const pin = await api.createPin();
      if (!pin.ok) {
        logger.error(`Could not start Plex sign-in: ${describeFailure(pin.failure)}`);
        throw APIError.from("SERVICE_UNAVAILABLE", PLEX_ERROR_CODES.PLEX_UNAVAILABLE);
      }

      const forwardUrl = new URL(redirectURI);
      forwardUrl.searchParams.set("state", state);
      forwardUrl.searchParams.set(
        "code",
        await symmetricEncrypt({ key: codeVerifier, data: String(pin.value.id) }),
      );

      const authUrl = new URL("https://app.plex.tv/auth");
      // Plex reads these from the fragment, which browsers do not send to servers.
      authUrl.hash = `?${new URLSearchParams({
        clientID: clientIdentifier,
        code: pin.value.code,
        forwardUrl: forwardUrl.href,
        "context[device][product]": options.product,
      }).toString()}`;
      return authUrl;
    },

    // Better Auth turns `null` into an `invalid_code` error for the browser.
    async validateAuthorizationCode({ code, codeVerifier }) {
      const pinId = codeVerifier ? await decryptPinId(code, codeVerifier) : null;
      if (!pinId) {
        logger.warn("Plex sign-in rejected: the callback does not belong to this attempt.");
        return null;
      }

      const token = await api.readPinToken(pinId);
      if (!token.ok) {
        logger.error(`Could not finish Plex sign-in: ${describeFailure(token.failure)}`);
        return null;
      }
      if (!token.value) {
        logger.warn("Plex sign-in rejected: it was not approved on Plex.");
        return null;
      }
      return { accessToken: token.value };
    },

    async getUserInfo({ accessToken }) {
      if (!accessToken) return null;
      const profile = await api.readProfile(accessToken);
      if (!profile.ok) {
        logger.error(`Could not read the Plex account: ${describeFailure(profile.failure)}`);
        return null;
      }

      const { friendlyName, title, username, email, confirmed, thumb } = profile.value;
      const mapped = await options.mapProfileToUser?.(profile.value);
      return {
        user: {
          name: friendlyName ?? title ?? username ?? "",
          email,
          emailVerified: confirmed,
          image: thumb ?? undefined,
          ...mapped,
        },
        data: profile.value,
      };
    },
  };
}

async function decryptPinId(code: string, codeVerifier: string): Promise<string | null> {
  try {
    return await symmetricDecrypt({ key: codeVerifier, data: code });
  } catch {
    return null;
  }
}

function describeFailure(failure: PlexFailure): string {
  switch (failure.reason) {
    case "timeout":
      return "Plex did not respond in time.";
    case "network":
      return "Plex could not be reached.";
    case "http":
      return `Plex responded with HTTP ${failure.status}.`;
    case "unexpected-response":
      return "Plex sent a response this version of plex-better-auth does not understand.";
  }
}
