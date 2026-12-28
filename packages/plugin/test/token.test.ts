import { describe, expect, test } from "bun:test";

import { version } from "../package.json";
import { authParams, fakeAccount } from "./fake-plex";
import { createApp, fakePlex, useFakePlex } from "./harness";

useFakePlex();

type App = Awaited<ReturnType<typeof createApp>>;

const userId = (app: App) => String(app.rows("user")[0]?.["id"]);

describe("getPlexAccessToken", () => {
  test("returns the token and the identifier it was issued to", async () => {
    const app = await createApp();
    const account = fakeAccount();
    await app.browser().signIn(account);
    expect(await app.auth.api.getPlexAccessToken({ body: { userId: userId(app) } })).toEqual({
      accessToken: account.token,
      clientIdentifier: fakePlex().pins[0]?.clientIdentifier ?? "missing",
      accountId: "ada-plex-uuid",
    });
  });

  test("decrypts tokens when the app encrypts them", async () => {
    const app = await createApp({ auth: { account: { encryptOAuthTokens: true } } });
    const account = fakeAccount();
    await app.browser().signIn(account);
    expect(app.rows("account")[0]?.["accessToken"]).not.toContain(account.token);
    const result = await app.auth.api.getPlexAccessToken({ body: { userId: userId(app) } });
    expect(result?.accessToken).toBe(account.token);
  });

  test("returns null for users without Plex", async () => {
    const app = await createApp();
    await app.browser().signUpWithEmail("ada@example.com");
    expect(await app.auth.api.getPlexAccessToken({ body: { userId: userId(app) } })).toBeNull();
    expect(await app.auth.api.getPlexAccessToken({ body: { userId: "nobody" } })).toBeNull();
  });

  test("chooses between several Plex accounts", async () => {
    const app = await createApp({
      auth: { account: { accountLinking: { allowDifferentEmails: true } } },
    });
    const browser = app.browser();
    const first = fakeAccount();
    const second = fakeAccount({ uuid: "second", email: "second@example.com" });
    await browser.signIn(first);
    await browser.link(second);
    app.database.run(`update account set updatedAt = '2020-01-01' where accountId != 'second'`);

    const read = (body: { userId: string; accountId?: string }) =>
      app.auth.api.getPlexAccessToken({ body });
    expect((await read({ userId: userId(app) }))?.accessToken).toBe(second.token);
    const chosen = await read({ userId: userId(app), accountId: "ada-plex-uuid" });
    expect(chosen?.accessToken).toBe(first.token);
    expect(await read({ userId: userId(app), accountId: "unknown" })).toBeNull();
  });
});

describe("the browser", () => {
  test("has no route to getPlexAccessToken", async () => {
    const app = await createApp();
    const browser = app.browser();
    await browser.signIn();
    const responses = await Promise.all(
      ["/get-plex-access-token", "/getPlexAccessToken", "/plex/get-access-token", "/:virtual"].map(
        (path) => browser.post(path, { userId: userId(app) }),
      ),
    );
    expect(responses.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
  });

  test("cannot read the token through Better Auth's own endpoints", async () => {
    // The harness fails this test if any response contains the token.
    const app = await createApp({ auth: { account: { storeAccountCookie: true } } });
    const browser = app.browser();
    await browser.signIn();
    const [account] = app.rows("account");

    for (const body of [{ accountId: account?.["id"] }, { useAccountCookie: true }]) {
      // eslint-disable-next-line no-await-in-loop -- one browser, one request at a time
      const response = await browser.post("/get-access-token", body);
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "PLEX_TOKEN_IS_SERVER_ONLY" });
      // eslint-disable-next-line no-await-in-loop
      expect((await browser.post("/refresh-token", body)).status).toBe(400);
    }

    await browser.session();
    await browser.request(`${browser.authURL}/list-accounts`);
    await browser.request(`${browser.authURL}/list-sessions`);
    await browser.request(`${browser.authURL}/account-info?accountId=${String(account?.["id"])}`);
  });

  test("cannot use the old health check", async () => {
    const browser = (await createApp()).browser();
    expect((await browser.request(`${browser.authURL}/plex/health`)).status).toBe(404);
  });
});

test("the token is sent to Plex in a header, never in a URL", async () => {
  const account = fakeAccount();
  await (await createApp()).browser().signIn(account);
  const { requests } = fakePlex();
  expect(requests.map(({ route }) => route)).toEqual(["create-pin", "check-pin", "user"]);
  expect(requests[2]?.headers.get("x-plex-token")).toBe(account.token);
  for (const { url } of requests) expect(url.href).not.toContain(account.token);
});

const identifierFor = async (secret: string) => {
  const app = await createApp({ auth: { secret } });
  return authParams(await app.browser().start()).get("clientID") ?? "";
};

describe("the default client identifier", () => {
  test("is stable for an app, different between apps, and not the secret", async () => {
    const secret = "first-secret-0123456789-0123456789-abc";
    const first = await identifierFor(secret);
    expect(first).toMatch(/^plex-better-auth-[a-zA-Z0-9]{32}$/);
    expect(await identifierFor(secret)).toBe(first);
    expect(await identifierFor("other-secret-0123456789-0123456789-abc")).not.toBe(first);
    expect(first).not.toContain(secret);
  });
});

test("is registered with Better Auth, with its version", async () => {
  const { auth } = await createApp();
  const context = await auth.$context;
  // Typed through the registry: without it, `endpoints` would not exist here.
  const plugin = context.getPlugin("plex");
  expect(plugin?.version).toBe(version);
  expect(Object.keys(plugin?.endpoints ?? {})).toEqual(["getPlex", "getPlexAccessToken"]);
});
