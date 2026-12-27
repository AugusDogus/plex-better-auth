import { describe, expect, test } from "bun:test";

import { fakeAccount } from "./fake-plex";
import { createApp, fakePlex, logs, useFakePlex } from "./harness";

useFakePlex();

const faults = [
  ["refuses connections", "refuse", "could not be reached"],
  ["does not answer", "hang", "did not respond in time"],
  ["answers with an error", { status: 500 }, "HTTP 500"],
  ["limits requests", { status: 429 }, "HTTP 429"],
  ["answers with something that is not JSON", { body: "<html>" }, "does not understand"],
  ["answers with unexpected JSON", { body: `{"id":"x"}` }, "does not understand"],
] as const;

describe.each(faults)("when Plex %s", (_name, fault, logged) => {
  const setup = { plex: { requestTimeout: 100 } };

  test("starting a sign-in returns a safe error the app can show", async () => {
    const browser = (await createApp(setup)).browser();
    fakePlex().breakRoute("create-pin", fault);
    const response = await browser.post("/sign-in/social", { provider: "plex", callbackURL: "/" });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      code: "PLEX_UNAVAILABLE",
      message: "Plex is not available right now. Please try again.",
    });
    expect(logs().join("\n")).toContain(logged);
  });

  test("finishing a sign-in returns to the app without signing in", async () => {
    const app = await createApp(setup);
    const browser = app.browser();
    const authUrl = await browser.start();
    fakePlex().breakRoute("check-pin", fault);
    expect(await browser.visit(fakePlex().approve(authUrl, fakeAccount()))).toBe(
      "/login?error=invalid_code",
    );
    expect(app.rows("user")).toHaveLength(0);
    expect(logs().join("\n")).toContain(logged);
  });

  test("reading the account returns to the app without signing in", async () => {
    const app = await createApp(setup);
    const browser = app.browser();
    const authUrl = await browser.start();
    fakePlex().breakRoute("user", fault);
    expect(await browser.visit(fakePlex().approve(authUrl, fakeAccount()))).toBe(
      "/login?error=unable_to_get_user_info",
    );
    expect(app.rows("user")).toHaveLength(0);
    expect(logs().join("\n")).toContain(logged);
  });
});

test("coming back without approving does not sign in", async () => {
  const app = await createApp();
  const browser = app.browser();
  const authUrl = await browser.start();
  const callback = fakePlex().approve(authUrl, fakeAccount());
  for (const pin of fakePlex().pins) pin.token = null;
  expect(await browser.visit(callback)).toBe("/login?error=invalid_code");
  expect(app.rows("user")).toHaveLength(0);
  expect(logs().join("\n")).toContain("not approved");
});

test("a PIN that Plex has expired does not sign in", async () => {
  const browser = (await createApp()).browser();
  const callback = fakePlex().approve(await browser.start(), fakeAccount());
  const pins = fakePlex().pins.splice(0);
  expect(await browser.visit(callback)).toBe("/login?error=invalid_code");
  fakePlex().pins.push(...pins);
});

test("a failure to save the account is reported, not ignored", async () => {
  const app = await createApp();
  const browser = app.browser();
  app.database.run(
    `create trigger broken before insert on account begin select raise(abort, 'disk full'); end`,
  );
  expect(await browser.signIn()).toBe("/login?error=unable_to_create_user");
  expect(await browser.session()).toBeNull();
});

test("errors go to Better Auth's error page without an errorCallbackURL", async () => {
  const app = await createApp();
  const browser = app.browser();
  fakePlex().breakRoute("user", { status: 500 });
  expect(await browser.signIn(fakeAccount(), { errorCallbackURL: undefined })).toBe(
    `${app.authURL}/error?error=unable_to_get_user_info`,
  );
});
