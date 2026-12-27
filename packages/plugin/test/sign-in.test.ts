import { describe, expect, test } from "bun:test";

import { admin } from "better-auth/plugins";

import { authParams, fakeAccount } from "./fake-plex";
import { APP, createApp, fakePlex, useFakePlex } from "./harness";

useFakePlex();

describe("first sign-in", () => {
  test("creates a user, an account and a session", async () => {
    const app = await createApp();
    const browser = app.browser();

    expect(await browser.signIn()).toBe("/dashboard");

    expect((await browser.session())?.user).toMatchObject({
      name: "Ada Lovelace",
      email: "ada@example.com",
      emailVerified: true,
      image: "https://plex.tv/users/abc/avatar?c=1",
    });
    expect(app.rows("user")).toHaveLength(1);
    expect(app.rows("account")).toMatchObject([{ providerId: "plex", accountId: "ada-plex-uuid" }]);
  });

  test("sends new users to newUserCallbackURL", async () => {
    const browser = (await createApp()).browser();
    const body = { newUserCallbackURL: "/welcome" };
    expect(await browser.signIn(fakeAccount(), body)).toBe("/welcome");
    expect(await browser.signIn(fakeAccount(), body)).toBe("/dashboard");
  });

  test("tells Plex which app is asking", async () => {
    const app = await createApp({
      plex: { product: "Café", clientIdentifier: "my-app", version: "1.2.3", platform: "Kiosk" },
    });
    const params = authParams(await app.browser().start());

    expect(params.get("clientID")).toBe("my-app");
    expect(params.get("context[device][product]")).toBe("Café");
    const headers = fakePlex().requests[0]?.headers;
    expect(headers?.get("x-plex-client-identifier")).toBe("my-app");
    expect(Buffer.from(headers?.get("x-plex-product") ?? "", "latin1").toString()).toBe("Café");
    expect(headers?.get("x-plex-version")).toBe("1.2.3");
    expect(headers?.get("x-plex-platform")).toBe("Kiosk");
  });

  test.each([
    ["a custom base path", { auth: { basePath: "/auth" } }, `${APP}/auth/callback/plex`],
    [
      "a custom base URL",
      { baseURL: "http://localhost:4321" },
      "http://localhost:4321/api/auth/callback/plex",
    ],
  ])("works with %s", async (_name, setup, expected) => {
    const browser = (await createApp(setup)).browser();
    const callback = fakePlex().approve(await browser.start(), fakeAccount());
    expect(`${callback.origin}${callback.pathname}`).toBe(expected);
    expect(await browser.visit(callback)).toBe("/dashboard");
  });

  test("only depends on the Plex fields it needs", async () => {
    const browser = (await createApp()).browser();
    const account = {
      token: "bare-token",
      uuid: "bare",
      email: "bare@example.com",
      username: "bare",
    };
    expect(await browser.signIn(account)).toBe("/dashboard");
    expect((await browser.session())?.user).toMatchObject({ name: "bare", emailVerified: false });
  });
});

describe("returning", () => {
  test("signs in to the same user and stores the new token", async () => {
    const app = await createApp();
    await app.browser().signIn(fakeAccount());
    const [before] = app.rows("account");
    const latest = fakeAccount();

    const browser = app.browser();
    expect(await browser.signIn(latest)).toBe("/dashboard");

    expect(app.rows("user")).toHaveLength(1);
    const accounts = app.rows("account");
    expect(accounts).toHaveLength(1);
    // The row is updated, never deleted and recreated.
    expect(accounts[0]).toMatchObject({ id: before?.["id"], accessToken: latest.token });
  });

  test("recognises the account after its Plex email changes", async () => {
    const app = await createApp();
    await app.browser().signIn(fakeAccount());
    const browser = app.browser();
    await browser.signIn(fakeAccount({ email: "new@example.com" }));
    expect(app.rows("user")).toHaveLength(1);
    expect((await browser.session())?.user["email"]).toBe("ada@example.com");
  });

  test("refreshes the profile when overrideUserInfoOnSignIn is set", async () => {
    const app = await createApp({ plex: { overrideUserInfoOnSignIn: true } });
    await app.browser().signIn();
    const browser = app.browser();
    await browser.signIn(fakeAccount({ friendlyName: "Countess Ada" }));
    expect((await browser.session())?.user["name"]).toBe("Countess Ada");
  });
});

describe("sign-up rules", () => {
  test("disableSignUp keeps new people out but lets existing users in", async () => {
    const app = await createApp({
      plex: { disableSignUp: true },
      auth: { account: { accountLinking: { requireLocalEmailVerified: false } } },
    });
    expect(await app.browser().signIn()).toBe("/login?error=signup_disabled");
    expect(app.rows("user")).toHaveLength(0);

    await app.browser().signUpWithEmail("ada@example.com");
    expect(await app.browser().signIn()).toBe("/dashboard");
  });

  test("disableImplicitSignUp requires requestSignUp", async () => {
    const app = await createApp({ plex: { disableImplicitSignUp: true } });
    expect(await app.browser().signIn()).toBe("/login?error=signup_disabled");
    expect(await app.browser().signIn(fakeAccount(), { requestSignUp: true })).toBe("/dashboard");
  });

  test("banned users cannot sign in", async () => {
    const app = await createApp({ plugins: [admin()] });
    await app.browser().signIn();
    app.database.run(`update "user" set banned = 1`);

    const browser = app.browser();
    const location = new URL(await browser.signIn(), APP);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("error")).toBe("BANNED_USER");
    expect(await browser.session()).toBeNull();
  });
});

const managedUser = () =>
  fakeAccount({
    uuid: "kid-uuid",
    username: "",
    title: "Kid",
    friendlyName: "Kid",
    email: "",
    confirmed: false,
    restricted: true,
  });

describe("accounts without an email", () => {
  test.each([[""], [null], [undefined]])("are rejected by default (%p)", async (email) => {
    const app = await createApp();
    const browser = app.browser();
    expect(await browser.signIn({ ...managedUser(), email })).toBe("/login?error=email_not_found");
    expect(app.rows("user")).toHaveLength(0);
    expect(await browser.session()).toBeNull();
  });

  test("can be let in with mapProfileToUser", async () => {
    const app = await createApp({
      plex: {
        mapProfileToUser: ({ email, uuid }) => ({ email: email ?? `${uuid}@plex.invalid` }),
      },
    });
    const browser = app.browser();
    expect(await browser.signIn(managedUser())).toBe("/dashboard");
    expect((await browser.session())?.user).toMatchObject({
      name: "Kid",
      email: "kid-uuid@plex.invalid",
      emailVerified: false,
    });
  });
});

test("managed users with an email can be refused with mapProfileToUser", async () => {
  const app = await createApp({
    plex: { mapProfileToUser: ({ restricted }) => (restricted ? { email: null } : {}) },
  });
  const managed = fakeAccount({ uuid: "kid-uuid", restricted: true });
  expect(await app.browser().signIn(managed)).toBe("/login?error=email_not_found");
  expect(await app.browser().signIn()).toBe("/dashboard");
});

describe("mapProfileToUser", () => {
  test("can fill additional user fields", async () => {
    const app = await createApp({
      auth: {
        user: { additionalFields: { plexUsername: { type: "string", required: false } } },
      },
      plex: { mapProfileToUser: ({ username }) => ({ plexUsername: username }) },
    });
    const browser = app.browser();
    await browser.signIn();
    expect((await browser.session())?.user["plexUsername"]).toBe("ada");
  });

  test("never sees the Plex token, and cannot change which account this is", async () => {
    let profile: object = {};
    const forged: object = { id: "someone-else" };
    const app = await createApp({
      plex: {
        mapProfileToUser: (received) => {
          profile = received;
          return { ...forged };
        },
      },
    });
    const account = fakeAccount();
    await app.browser().signIn(account);
    expect(JSON.stringify(profile)).not.toContain(account.token);
    expect(app.rows("account")).toMatchObject([{ accountId: "ada-plex-uuid" }]);
  });
});
