import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect } from "bun:test";
import { inspect } from "node:util";

import { betterAuth, type BetterAuthOptions } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { z } from "zod";

import { plex, type PlexOptions } from "../src";
import { FakePlex, fakeAccount, type FakeAccount } from "./fake-plex";

export const APP = "https://app.example";

type Setup = {
  plex?: Partial<PlexOptions>;
  auth?: Omit<BetterAuthOptions, "database" | "logger" | "plugins">;
  plugins?: NonNullable<BetterAuthOptions["plugins"]>;
  baseURL?: string;
};

type TestState = { plex: FakePlex; output: string[] };
let state: TestState | undefined;

function current(): TestState {
  if (!state) throw new Error("Call useFakePlex() in the test file first");
  return state;
}

/** Gives every test its own fake Plex, and checks that it leaked no secrets. */
export function useFakePlex(): void {
  beforeEach(() => {
    state = { plex: new FakePlex(), output: [] };
  });
  afterEach(async () => {
    const { plex: server, output } = current();
    await server.stop();
    const everything = output.join("\n");
    for (const token of server.tokens) expect(everything).not.toContain(token);
    for (const pin of server.pins) {
      expect(everything).not.toContain(String(pin.id));
      expect(everything).not.toContain(pin.code);
    }
  });
}

export const fakePlex = () => current().plex;
export const logs = () => current().output;

const redirectBody = z.object({ url: z.string() });

export async function createApp({
  plex: plexOptions,
  auth: authOptions,
  plugins,
  baseURL,
}: Setup = {}) {
  const { output } = current();
  const database = new Database(":memory:");
  const auth = betterAuth({
    baseURL: baseURL ?? APP,
    secret: "test-only-secret-with-plenty-of-length-0123456789",
    ...authOptions,
    database,
    emailAndPassword: { enabled: true },
    // Better Auth turns these checks off under test unless told otherwise.
    advanced: { disableCSRFCheck: false, disableOriginCheck: false, ...authOptions?.advanced },
    logger: {
      level: "debug",
      log: (level, message, ...details: unknown[]) => {
        output.push(inspect([level, message, ...details], { depth: 20, showHidden: true }));
      },
    },
    plugins: [plex({ product: "Test App", ...plexOptions }), ...(plugins ?? [])],
  });
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();

  const authURL = `${(baseURL ?? APP).replace(/\/$/, "")}${authOptions?.basePath ?? "/api/auth"}`;

  function rows(table: "user" | "account" | "session"): Record<string, unknown>[] {
    return z
      .array(z.record(z.string(), z.unknown()))
      .parse(database.query(`select * from "${table}"`).all());
  }

  return { auth, authURL, database, rows, browser: () => new Browser(auth.handler, authURL) };
}

/** A browser on the app's site: it keeps cookies, and records what the server sends it. */
export class Browser {
  readonly cookies = new Map<string, string>();

  constructor(
    readonly handler: (request: Request) => Promise<Response>,
    readonly authURL: string,
  ) {}

  async request(url: string | URL, init: { body?: unknown; origin?: string } = {}) {
    const target = new URL(url, `${this.authURL}/`);
    const headers = new Headers({ origin: init.origin ?? target.origin });
    if (this.cookies.size > 0) headers.set("cookie", this.cookieHeader());
    if (init.body !== undefined) headers.set("content-type", "application/json");
    const response = await this.handler(
      new Request(target, {
        method: init.body === undefined ? "GET" : "POST",
        headers,
        body: init.body === undefined ? null : JSON.stringify(init.body),
      }),
    );
    for (const header of response.headers.getSetCookie()) this.#store(header);

    // The sign-in response has to contain the PIN's code, because the browser takes it to Plex. The
    // PIN's id and the token must never be in any response.
    const { pins } = fakePlex();
    const redact = (text: string) =>
      pins.reduce((result, pin) => result.replaceAll(pin.code, "[pin code]"), text);
    current().output.push(
      redact(inspect([...response.headers])),
      redact(await response.clone().text()),
    );
    return response;
  }

  post(path: string, body: unknown, origin?: string) {
    return this.request(`${this.authURL}${path}`, { body, ...(origin ? { origin } : {}) });
  }

  /** Clicks "Sign in with Plex" (or "Link Plex") and returns the Plex URL to visit. */
  async start(body: Record<string, unknown> = {}, path = "/sign-in/social"): Promise<string> {
    const response = await this.post(path, {
      provider: "plex",
      callbackURL: "/dashboard",
      errorCallbackURL: "/login",
      ...body,
    });
    expect(response.status).toBe(200);
    return redirectBody.parse(await response.json()).url;
  }

  /** Signs in all the way through and returns where the browser ends up. */
  async signIn(account: FakeAccount = fakeAccount(), body?: Record<string, unknown>) {
    return this.visit(fakePlex().approve(await this.start(body), account));
  }

  async link(account: FakeAccount, body?: Record<string, unknown>) {
    return this.visit(fakePlex().approve(await this.start(body, "/link-social"), account));
  }

  /** Follows a link and returns the redirect it leads to. */
  async visit(url: URL): Promise<string> {
    const response = await this.request(url);
    expect(response.status).toBe(302);
    return z.string().parse(response.headers.get("location"));
  }

  async signUpWithEmail(email: string) {
    const response = await this.post("/sign-up/email", {
      email,
      password: "password-1234",
      name: "Ada",
    });
    expect(response.status).toBe(200);
  }

  async session(): Promise<{ user: Record<string, unknown> } | null> {
    const response = await this.request(`${this.authURL}/get-session`);
    return z
      .object({ user: z.record(z.string(), z.unknown()) })
      .nullable()
      .parse(await response.json());
  }

  cookieHeader(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  #store(header: string): void {
    const [pair = "", ...attributes] = header.split(";");
    const separator = pair.indexOf("=");
    const name = pair.slice(0, separator);
    const value = pair.slice(separator + 1);
    const expired = attributes.some((attribute) => /^\s*max-age=0$/i.test(attribute));
    if (expired || value === "") this.cookies.delete(name);
    else this.cookies.set(name, value);
  }
}
