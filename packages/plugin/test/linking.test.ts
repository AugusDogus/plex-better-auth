import { describe, expect, test } from "bun:test";

import { fakeAccount } from "./fake-plex";
import { createApp, useFakePlex } from "./harness";

useFakePlex();

const verifyAllEmails = (app: Awaited<ReturnType<typeof createApp>>) =>
  app.database.run(`update "user" set emailVerified = 1`);

describe("signing in with the email of an existing user", () => {
  test("links when both sides have verified the email", async () => {
    const app = await createApp();
    await app.browser().signUpWithEmail("ada@example.com");
    verifyAllEmails(app);

    const browser = app.browser();
    expect(await browser.signIn(fakeAccount({ email: "Ada@Example.com" }))).toBe("/dashboard");
    expect(app.rows("user")).toHaveLength(1);
    expect(app.rows("account").map((row) => row["providerId"])).toEqual(["credential", "plex"]);
  });

  test.each([
    ["Plex has not confirmed the email", { confirmed: false }, true, {}],
    ["the existing user has not verified the email", {}, false, {}],
    ["linking is disabled", {}, true, { enabled: false }],
    ["implicit linking is disabled", {}, true, { disableImplicitLinking: true }],
  ])("is refused when %s", async (_name, account, verified, accountLinking) => {
    const app = await createApp({ auth: { account: { accountLinking } } });
    await app.browser().signUpWithEmail("ada@example.com");
    if (verified) verifyAllEmails(app);

    const browser = app.browser();
    expect(await browser.signIn(fakeAccount(account))).toBe("/login?error=account_not_linked");
    expect(await browser.session()).toBeNull();
    expect(app.rows("account")).toHaveLength(1);
  });
});

const otherEmail = () => fakeAccount({ email: "other@example.com" });

describe("linking Plex to the signed-in user", () => {
  test("adds the account without replacing the session", async () => {
    const app = await createApp();
    const browser = app.browser();
    await browser.signUpWithEmail("ada@example.com");
    const before = await browser.session();

    expect(await browser.link(fakeAccount())).toBe("/dashboard");

    expect((await browser.session())?.user["id"]).toBe(before?.user["id"]);
    expect(app.rows("session")).toHaveLength(1);
    expect(app.rows("account")).toHaveLength(2);
    // Plex now works as a way in to the same user.
    const other = app.browser();
    await other.signIn();
    expect((await other.session())?.user["id"]).toBe(before?.user["id"]);
  });

  test("requires a session", async () => {
    const response = await (await createApp()).browser().post("/link-social", { provider: "plex" });
    expect(response.status).toBe(401);
  });

  test("updates the token when the account is already linked", async () => {
    const app = await createApp();
    const browser = app.browser();
    await browser.signIn();
    const latest = fakeAccount();
    expect(await browser.link(latest)).toBe("/dashboard");
    expect(app.rows("account")).toMatchObject([{ accessToken: latest.token }]);
  });

  test("allows a different email only when the app does", async () => {
    const strict = await createApp();
    const browser = strict.browser();
    await browser.signUpWithEmail("ada@example.com");
    expect(await browser.link(otherEmail())).toBe("/login?error=email_does_not_match");
    expect(strict.rows("account")).toHaveLength(1);

    const relaxed = await createApp({
      auth: { account: { accountLinking: { allowDifferentEmails: true } } },
    });
    const other = relaxed.browser();
    await other.signUpWithEmail("ada@example.com");
    expect(await other.link(otherEmail())).toBe("/dashboard");
    expect((await other.session())?.user["email"]).toBe("ada@example.com");
  });

  test("is refused when Plex has not confirmed the email", async () => {
    const app = await createApp();
    const browser = app.browser();
    await browser.signUpWithEmail("ada@example.com");
    expect(await browser.link(fakeAccount({ confirmed: false }))).toBe(
      "/login?error=unable_to_link_account",
    );
  });

  test("cannot take a Plex account from another user", async () => {
    const app = await createApp({
      auth: { account: { accountLinking: { allowDifferentEmails: true } } },
    });
    await app.browser().signIn();
    const [owner] = app.rows("account");

    const browser = app.browser();
    await browser.signUpWithEmail("grace@example.com");
    expect(await browser.link(fakeAccount())).toBe(
      "/login?error=account_already_linked_to_different_user",
    );
    const plexAccounts = app.rows("account").filter((row) => row["providerId"] === "plex");
    expect(plexAccounts).toMatchObject([{ userId: owner?.["userId"] }]);
  });

  test("can copy the profile without changing the email or account id", async () => {
    const app = await createApp({
      auth: {
        account: { accountLinking: { allowDifferentEmails: true, updateUserInfoOnLink: true } },
      },
    });
    const browser = app.browser();
    await browser.signUpWithEmail("grace@example.com");
    const before = await browser.session();
    expect(await browser.link(fakeAccount())).toBe("/dashboard");
    expect((await browser.session())?.user).toMatchObject({
      id: before?.user["id"],
      name: "Ada Lovelace",
      email: "grace@example.com",
    });
  });
});
