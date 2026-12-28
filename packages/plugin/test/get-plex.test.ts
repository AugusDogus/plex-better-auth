import { afterEach, describe, expect, test } from "bun:test";
import { inspect } from "node:util";

import { bearer } from "better-auth/plugins";

import { fakeAccount } from "./fake-plex";
import { createApp, fakePlex, useFakePlex, type Browser } from "./harness";

useFakePlex();

const headersOf = (browser: Browser) => new Headers({ cookie: browser.cookieHeader() });

async function signedIn(setup?: Parameters<typeof createApp>[0]) {
  const app = await createApp(setup);
  const browser = app.browser();
  const account = fakeAccount();
  await browser.signIn(account);
  const plex = await app.auth.api.getPlex({ headers: headersOf(browser) });
  if (!plex) throw new Error("Expected a Plex connection");
  return { app, browser, account, plex };
}

describe("getPlex", () => {
  test("calls Plex as the signed-in user", async () => {
    const { account, plex } = await signedIn({
      plex: { product: "Café", version: "1.2.3", platform: "Kiosk" },
      auth: { account: { encryptOAuthTokens: true } },
    });

    const response = await plex.fetch("/api/v2/user?includeSettings=1");

    expect(await response.json()).toMatchObject({ uuid: "ada-plex-uuid", username: "ada" });
    expect(plex.accountId).toBe("ada-plex-uuid");
    const request = fakePlex().requests.at(-1);
    expect(request?.url.search).toBe("?includeSettings=1");
    expect(request?.headers.get("x-plex-token")).toBe(account.token);
    expect(request?.headers.get("x-plex-client-identifier")).toBe(
      fakePlex().pins[0]?.clientIdentifier ?? "missing",
    );
    expect(request?.headers.get("accept")).toBe("application/json");
    expect(Buffer.from(request?.headers.get("x-plex-product") ?? "", "latin1").toString()).toBe(
      "Café",
    );
    expect(request?.headers.get("x-plex-version")).toBe("1.2.3");
    expect(request?.headers.get("x-plex-platform")).toBe("Kiosk");
  });

  test("returns null when signed out, without Plex, or with someone else's cookie", async () => {
    const app = await createApp();
    expect(await app.auth.api.getPlex({ headers: new Headers() })).toBeNull();
    expect(
      await app.auth.api.getPlex({
        headers: new Headers({ cookie: "__Secure-better-auth.session_token=forged.signature" }),
      }),
    ).toBeNull();

    const browser = app.browser();
    await browser.signUpWithEmail("ada@example.com");
    expect(await app.auth.api.getPlex({ headers: headersOf(browser) })).toBeNull();
  });

  test("gives each person their own account", async () => {
    const app = await createApp();
    const ada = app.browser();
    const grace = app.browser();
    await ada.signIn(fakeAccount());
    await grace.signIn(fakeAccount({ uuid: "grace-uuid", email: "grace@example.com" }));
    const [adaPlex, gracePlex] = await Promise.all(
      [ada, grace].map((browser) => app.auth.api.getPlex({ headers: headersOf(browser) })),
    );
    expect(adaPlex?.accountId).toBe("ada-plex-uuid");
    expect(gracePlex?.accountId).toBe("grace-uuid");
  });

  test("only chooses between the signed-in user's own accounts", async () => {
    const app = await createApp({
      auth: { account: { accountLinking: { allowDifferentEmails: true } } },
    });
    const ada = app.browser();
    await ada.signIn(fakeAccount());
    await ada.link(fakeAccount({ uuid: "second", email: "second@example.com" }));
    app.database.run(`update account set updatedAt = '2020-01-01' where accountId != 'second'`);
    await app.browser().signIn(fakeAccount({ uuid: "grace-uuid", email: "grace@example.com" }));

    const headers = headersOf(ada);
    expect((await app.auth.api.getPlex({ headers }))?.accountId).toBe("second");
    const pick = (accountId: string) => app.auth.api.getPlex({ headers, query: { accountId } });
    expect((await pick("ada-plex-uuid"))?.accountId).toBe("ada-plex-uuid");
    expect(await pick("grace-uuid")).toBeNull();
  });

  test("stops working as soon as the session is revoked, even with a cookie cache", async () => {
    const app = await createApp({
      auth: { session: { cookieCache: { enabled: true, maxAge: 300 } } },
    });
    const browser = app.browser();
    await browser.signIn();
    expect(await app.auth.api.getPlex({ headers: headersOf(browser) })).not.toBeNull();
    app.database.run("delete from session");
    expect(await app.auth.api.getPlex({ headers: headersOf(browser) })).toBeNull();
  });

  test("works with bearer tokens", async () => {
    const app = await createApp({ plugins: [bearer()] });
    await app.browser().signIn();
    const token = String(app.rows("session")[0]?.["token"]);
    const headers = new Headers({ authorization: `Bearer ${token}` });
    expect((await app.auth.api.getPlex({ headers }))?.accountId).toBe("ada-plex-uuid");
  });

  test("has no route", async () => {
    const { browser } = await signedIn();
    const paths = ["/get-plex", "/getPlex", "/plex", "/plex/fetch"];
    const responses = await Promise.all(
      paths.map((path) => browser.request(`${browser.authURL}${path}`)),
    );
    expect(responses.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
  });
});

describe("plex.fetch keeps the token with Plex", () => {
  let other: ReturnType<typeof Bun.serve> | undefined;
  afterEach(() => other?.stop(true));

  test("does not show it when the connection is logged or returned", async () => {
    const { account, plex } = await signedIn();
    expect(inspect(plex, { depth: 20, showHidden: true })).not.toContain(account.token);
    expect(JSON.stringify(plex)).toBe(`{"accountId":"ada-plex-uuid"}`);
  });

  test.each([
    "https://evil.example/collect",
    "//evil.example/collect",
    "/\\evil.example/collect",
    "https://plex.tv.evil.example/",
    "https://evilplex.tv/",
    "https://plex.tv@evil.example/",
    "http://clients.plex.tv/api/v2/user",
    "https://clients.plex.tv:8443/",
    "https://192-168-1-2.abc.plex.direct:32400/",
    "file:///etc/passwd",
  ])("refuses %s", async (url) => {
    const { account, plex } = await signedIn();
    const requests = fakePlex().requests.length;
    const error = await plex.fetch(url).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(TypeError);
    expect(String(error)).toContain("only sends requests to Plex");
    expect(String(error)).not.toContain(account.token);
    expect(fakePlex().requests).toHaveLength(requests);
  });

  test("allows Plex's other services", async () => {
    const { plex } = await signedIn();
    // The harness only answers for clients.plex.tv, and reports where anything else was going.
    await expect(plex.fetch("https://discover.provider.plex.tv/library")).rejects.toThrow(
      "Unexpected request to https://discover.provider.plex.tv",
    );
    await expect(plex.fetch(new URL("https://plex.tv/api/v2/user"))).rejects.toThrow(
      "Unexpected request to https://plex.tv",
    );
  });

  test("does not follow redirects", async () => {
    let visits = 0;
    other = Bun.serve({ port: 0, fetch: () => new Response(String(++visits)) });
    const { plex } = await signedIn();
    fakePlex().breakRoute("user", { redirect: other.url.href });
    const response = await plex.fetch("/api/v2/user");
    expect(response.status).toBe(302);
    expect(visits).toBe(0);
  });
});

describe("plex.fetch", () => {
  test("keeps your request, but not in place of the user's identity", async () => {
    const { account, plex } = await signedIn();
    await plex.fetch("/api/v2/user", {
      headers: { Accept: "text/plain", "X-Custom": "yes", "x-plex-token": "someone-else" },
    });
    const headers = fakePlex().requests.at(-1)?.headers;
    expect(headers?.get("accept")).toBe("text/plain");
    expect(headers?.get("x-custom")).toBe("yes");
    expect(headers?.get("x-plex-token")).toBe(account.token);
  });

  test("returns Plex's errors as responses", async () => {
    const { plex } = await signedIn();
    fakePlex().breakRoute("user", { status: 401 });
    expect((await plex.fetch("/api/v2/user")).status).toBe(401);
  });

  test("gives up after requestTimeout, or when your own signal does", async () => {
    const { plex } = await signedIn({ plex: { requestTimeout: 100 } });
    fakePlex().breakRoute("user", "hang");
    const error = await plex.fetch("/api/v2/user").catch((reason: unknown) => reason);
    expect(error).toMatchObject({ name: "TimeoutError" });

    const own = await plex
      .fetch("/api/v2/user", { signal: AbortSignal.abort(new Error("mine")) })
      .catch((reason: unknown) => reason);
    expect(String(own)).toContain("mine");
  });
});
