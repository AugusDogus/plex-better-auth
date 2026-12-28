import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";

import { fakeAccount, forwardUrl } from "./fake-plex";
import { APP, createApp, fakePlex, useFakePlex, type Browser } from "./harness";

useFakePlex();
afterEach(() => {
  setSystemTime();
});

type App = Awaited<ReturnType<typeof createApp>>;

function changeLastCharacter(value: string): string {
  return value.slice(0, -1) + (value.endsWith("a") ? "b" : "a");
}

/** Visits a callback that must be refused before the plugin asks Plex for anything. */
async function expectRefused(app: App, browser: Browser, callback: URL, error: string) {
  const requestsBefore = fakePlex().requests.length;
  const users = app.rows("user").length;
  const sessions = app.rows("session").length;

  const location = new URL(await browser.visit(callback), APP);

  expect(location.searchParams.get("error")).toBe(error);
  expect(fakePlex().requests).toHaveLength(requestsBefore);
  expect(app.rows("user")).toHaveLength(users);
  expect(app.rows("session")).toHaveLength(sessions);
}

// Better Auth can keep the attempt in the database or in an encrypted cookie.
describe.each(["database", "cookie"] as const)("the sign-in attempt (%s state)", (storage) => {
  let app: App;
  let browser: Browser;

  beforeEach(async () => {
    app = await createApp({ auth: { account: { storeStateStrategy: storage } } });
    browser = app.browser();
  });

  const startAndApprove = async (from = browser) =>
    fakePlex().approve(await from.start(), fakeAccount());

  test("uses a short-lived cookie that scripts and other sites cannot use", async () => {
    const response = await browser.post("/sign-in/social", { provider: "plex", callbackURL: "/" });
    const [cookie = ""] = response.headers.getSetCookie();
    expect(cookie).toMatch(/^__Secure-better-auth\.(oauth_)?state=/);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Secure");
    const maxAge = Number(/Max-Age=(\d+)/.exec(cookie)?.[1]);
    expect(maxAge).toBeGreaterThan(0);
    expect(maxAge).toBeLessThanOrEqual(600);
  });

  test("keeps the PIN's id and code out of the callback URL", async () => {
    const callback = await startAndApprove();
    const [pin] = fakePlex().pins;
    expect([...callback.searchParams.keys()].toSorted()).toEqual(["code", "state"]);
    expect(callback.href).not.toContain(String(pin?.id));
    expect(callback.href).not.toContain(pin?.code ?? "missing");
  });

  test("completes in the browser that started it, once", async () => {
    const callback = await startAndApprove();
    expect(await browser.visit(callback)).toBe("/dashboard");
    await expectRefused(app, browser, callback, "state_mismatch");
  });

  test("is refused in another browser", async () => {
    await expectRefused(app, app.browser(), await startAndApprove(), "state_mismatch");
  });

  test("is refused in another browser that has its own attempt", async () => {
    const other = app.browser();
    await other.start();
    await expectRefused(app, other, await startAndApprove(), "state_mismatch");
  });

  test("is refused when the code is altered, and is used up", async () => {
    const callback = await startAndApprove();
    const altered = new URL(callback);
    altered.searchParams.set("code", changeLastCharacter(callback.searchParams.get("code") ?? ""));
    await expectRefused(app, browser, altered, "invalid_code");
    await expectRefused(app, browser, callback, "state_mismatch");
  });

  test("is refused when the state is altered, and is used up", async () => {
    const callback = await startAndApprove();
    const altered = new URL(callback);
    altered.searchParams.set(
      "state",
      changeLastCharacter(callback.searchParams.get("state") ?? ""),
    );
    await expectRefused(app, browser, altered, "state_mismatch");
    await expectRefused(app, browser, callback, "state_mismatch");
  });

  test("is refused with a PIN approved by someone else", async () => {
    // An attacker who gets their own code into a victim's callback would sign the victim in to the
    // attacker's account.
    const attacker = await startAndApprove(app.browser());
    const victim = await startAndApprove();
    victim.searchParams.set("code", attacker.searchParams.get("code") ?? "");
    await expectRefused(app, browser, victim, "invalid_code");
  });

  test("is refused with a PIN id that was not encrypted", async () => {
    const callback = await startAndApprove();
    callback.searchParams.set("code", String(fakePlex().pins[0]?.id));
    const location = await browser.visit(callback);
    expect(location).toBe("/login?error=invalid_code");
  });

  test("is refused without a state", async () => {
    const callback = await startAndApprove();
    callback.searchParams.delete("state");
    await expectRefused(app, browser, callback, "state_not_found");
  });

  test("is refused without a code", async () => {
    const callback = await startAndApprove();
    callback.searchParams.delete("code");
    await expectRefused(app, browser, callback, "no_code");
  });

  test("is refused when the cookie is altered", async () => {
    const callback = await startAndApprove();
    for (const [name, value] of browser.cookies) {
      browser.cookies.set(name, changeLastCharacter(value.slice(0, 21)) + value.slice(21));
    }
    await expectRefused(
      app,
      browser,
      callback,
      storage === "cookie" ? "state_invalid" : "state_mismatch",
    );
  });

  test("is refused after ten minutes", async () => {
    const callback = await startAndApprove();
    setSystemTime(Date.now() + 10 * 60 * 1000 + 1000);
    await expectRefused(app, browser, callback, "state_mismatch");
  });

  test("is replaced when the browser starts again", async () => {
    const first = await startAndApprove();
    const second = await startAndApprove();
    expect(first.searchParams.get("state")).not.toBe(second.searchParams.get("state"));
    expect(await browser.visit(second)).toBe("/dashboard");
    await expectRefused(app, browser, first, "state_mismatch");
  });
});

describe("return paths", () => {
  test.each([
    "https://evil.example/phish",
    "//evil.example/phish",
    "/\\evil.example",
    "/\\/evil.example",
    "javascript:alert(1)",
    "/api/auth",
    "/api/auth/callback/plex",
    "/api/auth?x=1",
    "/api/auth#x",
    `${APP}/api/auth/sign-out`,
    "/x/../api/auth/callback/plex",
    "/%61pi/auth/callback/plex",
  ])("cannot be %s", async (url) => {
    const app = await createApp();
    for (const field of ["callbackURL", "newUserCallbackURL"]) {
      // eslint-disable-next-line no-await-in-loop -- one browser, one request at a time
      const response = await app
        .browser()
        .post("/sign-in/social", { provider: "plex", [field]: url });
      expect(response.status).toBe(403);
    }
    expect(fakePlex().requests).toHaveLength(0);
  });

  test("cannot send errors to another site", async () => {
    const response = await (
      await createApp()
    )
      .browser()
      .post("/sign-in/social", { provider: "plex", errorCallbackURL: "https://evil.example" });
    expect(response.status).toBe(403);
  });

  test("keep their path and query", async () => {
    const browser = (await createApp()).browser();
    const callbackURL = "/media/1/library/2?tab=all";
    expect(await browser.signIn(fakeAccount(), { callbackURL })).toBe(callbackURL);
  });

  test("may start with /api outside the auth routes", async () => {
    const browser = (await createApp()).browser();
    expect(await browser.signIn(fakeAccount(), { callbackURL: "/api/authors" })).toBe(
      "/api/authors",
    );
  });
});

test("another site cannot start a sign-in for a visitor who has cookies", async () => {
  const browser = (await createApp()).browser();
  await browser.signIn();
  const response = await browser.post(
    "/sign-in/social",
    { provider: "plex", callbackURL: "/" },
    "https://evil.example",
  );
  expect(response.status).toBe(403);
});

test("a Plex token from another app cannot be used to sign in", async () => {
  const app = await createApp();
  const account = fakeAccount();
  fakePlex().approve(await app.browser().start(), account);
  const response = await app.browser().post("/sign-in/social", {
    provider: "plex",
    idToken: { token: account.token, accessToken: account.token },
  });
  expect(response.status).toBe(404);
  expect(app.rows("user")).toHaveLength(0);
});

test("the callback in the auth URL is where Plex sends the browser", async () => {
  const authUrl = await (await createApp()).browser().start();
  expect(forwardUrl(authUrl).origin).toBe(APP);
});
