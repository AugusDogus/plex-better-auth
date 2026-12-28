import { z } from "zod";

const PLEX_API_ORIGIN = "https://clients.plex.tv";

/** Shaped like a real plex.tv account, including the fields the plugin ignores. */
export type FakeAccount = { token: string } & Record<string, unknown>;

export function fakeAccount(overrides: Record<string, unknown> = {}): FakeAccount {
  const token = `plex-token-${crypto.randomUUID()}`;
  return {
    id: 7,
    uuid: "ada-plex-uuid",
    username: "ada",
    title: "ada",
    friendlyName: "Ada Lovelace",
    email: "ada@example.com",
    confirmed: true,
    thumb: "https://plex.tv/users/abc/avatar?c=1",
    restricted: false,
    home: false,
    subscription: { active: true, features: ["webhooks"] },
    // Plex repeats the token in the account response.
    authToken: token,
    token,
    ...overrides,
  };
}

type Pin = { id: number; code: string; clientIdentifier: string; token: string | null };

type Route = "create-pin" | "check-pin" | "user";
type Fault = "refuse" | "hang" | { status: number } | { body: string } | { redirect: string };

/**
 * A plex.tv lookalike. Requests to the real host are sent to it, and requests to any other host fail,
 * so a test can never reach the internet.
 */
export class FakePlex {
  readonly requests: { route: Route; url: URL; headers: Headers }[] = [];
  readonly pins: Pin[] = [];
  readonly tokens = new Set<string>();
  readonly #accounts = new Map<string, FakeAccount>();
  readonly #faults = new Map<Route, Fault>();
  readonly #realFetch = globalThis.fetch;
  readonly #server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (request) => this.#handle(request),
  });

  constructor() {
    const redirected = async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.origin !== PLEX_API_ORIGIN) throw new Error(`Unexpected request to ${url.origin}`);
      if (this.#faults.get(routeOf(init?.method ?? "GET", url.pathname)) === "refuse") {
        // Bun and Node both attach request details to connection errors.
        throw Object.assign(new TypeError(`Unable to connect to ${url.href}`), {
          path: url.href,
          headers: [...new Headers(init?.headers)],
        });
      }
      return this.#realFetch(new URL(url.pathname + url.search, this.#server.url), init);
    };
    globalThis.fetch = Object.assign(redirected, { preconnect: this.#realFetch.preconnect });
  }

  async stop(): Promise<void> {
    globalThis.fetch = this.#realFetch;
    await this.#server.stop(true);
  }

  breakRoute(route: Route, fault: Fault): void {
    this.#faults.set(route, fault);
  }

  /** The person approves the sign-in on app.plex.tv. Returns where Plex sends their browser. */
  approve(authUrl: string, account: FakeAccount): URL {
    const params = authParams(authUrl);
    const pin = this.pins.find(({ code }) => code === params.get("code"));
    if (!pin) throw new Error("The auth URL has an unknown PIN");
    if (pin.clientIdentifier !== params.get("clientID")) throw new Error("Wrong client identifier");
    pin.token = account.token;
    this.#accounts.set(account.token, account);
    this.tokens.add(account.token);
    return forwardUrl(authUrl);
  }

  async #handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const route = routeOf(request.method, url.pathname);
    this.requests.push({ route, url, headers: request.headers });

    const fault = this.#faults.get(route);
    if (fault === "hang") {
      // Longer than any test's timeout. The client giving up ends it early.
      await Promise.race([
        Bun.sleep(5_000),
        new Promise((resolve) => request.signal.addEventListener("abort", resolve)),
      ]);
      return new Response(null, { status: 504 });
    }
    if (fault && fault !== "refuse") {
      if ("redirect" in fault) return Response.redirect(fault.redirect);
      return "status" in fault
        ? Response.json({ errors: [{ code: 1, message: "secret detail" }] }, fault)
        : new Response(fault.body);
    }

    const clientIdentifier = request.headers.get("x-plex-client-identifier");
    if (!clientIdentifier) return Response.json({ errors: [] }, { status: 400 });

    if (route === "create-pin") {
      const pin: Pin = {
        id: 4_815_162_342 + this.pins.length,
        code: `pin-code-${crypto.randomUUID()}`,
        clientIdentifier,
        token: null,
      };
      this.pins.push(pin);
      return Response.json(pinBody(pin), { status: 201 });
    }

    if (route === "check-pin") {
      // Real Plex checks the client identifier, but not the PIN's code.
      const pin = this.pins.find(
        (candidate) =>
          url.pathname.endsWith(`/${candidate.id}`) &&
          candidate.clientIdentifier === clientIdentifier,
      );
      return pin
        ? Response.json(pinBody(pin))
        : Response.json({ errors: [{ code: 1020, status: 404 }] }, { status: 404 });
    }

    const account = this.#accounts.get(request.headers.get("x-plex-token") ?? "");
    return account
      ? Response.json({ ...account, token: undefined })
      : Response.json({ errors: [{ code: 1001, status: 401 }] }, { status: 401 });
  }
}

function routeOf(method: string, path: string): Route {
  if (method === "POST" && path === "/api/v2/pins") return "create-pin";
  if (method === "GET" && path.startsWith("/api/v2/pins/")) return "check-pin";
  if (method === "GET" && path === "/api/v2/user") return "user";
  throw new Error(`Unexpected Plex request: ${method} ${path}`);
}

function pinBody(pin: Pin) {
  return {
    id: pin.id,
    code: pin.code,
    product: "Test App",
    trusted: false,
    qr: `https://plex.tv/api/v2/pins/qr/${pin.code}`,
    clientIdentifier: pin.clientIdentifier,
    location: { country: "United States" },
    expiresIn: 1800,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
    authToken: pin.token,
    newRegistration: null,
  };
}

/** The parameters app.plex.tv reads from the URL's fragment. */
export function authParams(authUrl: string): URLSearchParams {
  const url = new URL(authUrl);
  if (`${url.origin}${url.pathname}` !== "https://app.plex.tv/auth" || url.search) {
    throw new Error(`Not a Plex auth URL: ${url.origin}${url.pathname}`);
  }
  return new URLSearchParams(url.hash.replace(/^#\?/, ""));
}

export function forwardUrl(authUrl: string): URL {
  return new URL(z.string().parse(authParams(authUrl).get("forwardUrl")));
}
