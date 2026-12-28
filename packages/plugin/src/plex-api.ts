import { z } from "zod";

const PLEX_API = "https://clients.plex.tv/api/v2";

// Only the fields the plugin uses are described, and only the ones sign-in cannot work without are
// required, so unrelated changes to Plex's responses do not break sign-in.
const createdPinSchema = z.object({ id: z.number().int(), code: z.string().min(1) });

const checkedPinSchema = z.object({ authToken: z.string().min(1).nullable() });

/** Plex sends "" for values an account does not have, such as a managed user's email. */
const optionalText = z
  .string()
  .nullish()
  .transform((value) => (value?.trim() ? value : null))
  .catch(null);

const profileSchema = z.object({
  uuid: z.string().min(1),
  username: optionalText,
  title: optionalText,
  friendlyName: optionalText,
  email: optionalText,
  thumb: optionalText,
  confirmed: z.boolean().catch(false),
  restricted: z.boolean().catch(false),
});

/** The parts of a Plex account the plugin reads. It never contains a token. */
export type PlexProfile = {
  /** Stable account id. Stored as `accountId` in Better Auth's account table. */
  uuid: string;
  username: string | null;
  title: string | null;
  friendlyName: string | null;
  /** `null` for accounts without an email, such as Plex Home managed users. */
  email: string | null;
  /** Avatar URL. */
  thumb: string | null;
  /** Whether Plex has confirmed the email address. */
  confirmed: boolean;
  /** Whether this is a managed user in someone else's Plex Home. */
  restricted: boolean;
};

/**
 * Why a Plex request failed. Deliberately carries no URL, body or underlying error, because those can
 * contain tokens and PINs and this value is logged.
 */
export type PlexFailure =
  | { reason: "timeout" }
  | { reason: "network" }
  | { reason: "http"; status: number }
  | { reason: "unexpected-response" };

export type PlexResult<T> = { ok: true; value: T } | { ok: false; failure: PlexFailure };

export type PlexClientInfo = {
  clientIdentifier: string;
  product: string;
  version: string | undefined;
  platform: string;
  requestTimeout: number;
};

export type PlexApi = {
  createPin: () => Promise<PlexResult<{ id: number; code: string }>>;
  /** Resolves to `null` while the PIN has not been approved. */
  readPinToken: (pinId: string) => Promise<PlexResult<string | null>>;
  readProfile: (token: string) => Promise<PlexResult<PlexProfile>>;
};

/** The headers Plex expects on every request. */
export function plexHeaders(client: PlexClientInfo, token?: string): Headers {
  const headers = new Headers({
    Accept: "application/json",
    "X-Plex-Client-Identifier": client.clientIdentifier,
    "X-Plex-Product": encodeHeader(client.product),
    "X-Plex-Platform": encodeHeader(client.platform),
  });
  if (client.version) headers.set("X-Plex-Version", encodeHeader(client.version));
  if (token) headers.set("X-Plex-Token", token);
  return headers;
}

export function createPlexApi(client: PlexClientInfo): PlexApi {
  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    init: { method?: "POST"; token?: string } = {},
  ): Promise<PlexResult<T>> {
    try {
      const response = await fetch(`${PLEX_API}${path}`, {
        method: init.method ?? "GET",
        headers: plexHeaders(client, init.token),
        // The signal covers reading the body too.
        signal: AbortSignal.timeout(client.requestTimeout),
      });
      if (!response.ok) {
        await response.body?.cancel();
        return { ok: false, failure: { reason: "http", status: response.status } };
      }
      const parsed = schema.safeParse(JSON.parse(await response.text()));
      return parsed.success
        ? { ok: true, value: parsed.data }
        : { ok: false, failure: { reason: "unexpected-response" } };
    } catch (error) {
      return { ok: false, failure: { reason: classifyError(error) } };
    }
  }

  return {
    createPin: () => request("/pins?strong=true", createdPinSchema, { method: "POST" }),
    async readPinToken(pinId) {
      const pin = await request(`/pins/${encodeURIComponent(pinId)}`, checkedPinSchema);
      return pin.ok ? { ok: true, value: pin.value.authToken } : pin;
    },
    readProfile: (token) => request("/user", profileSchema, { token }),
  };
}

function classifyError(error: unknown): "timeout" | "network" | "unexpected-response" {
  if (error instanceof SyntaxError) return "unexpected-response";
  if (error instanceof Error && error.name === "TimeoutError") return "timeout";
  return "network";
}

/** Header values are bytes, so send names such as "Café" as UTF-8, which Plex expects. */
function encodeHeader(value: string): string {
  return String.fromCharCode(...new TextEncoder().encode(value));
}
