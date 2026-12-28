# plex-better-auth

Let people sign in to your app with their [Plex](https://www.plex.tv) account, using
[Better Auth](https://better-auth.com).

- Works with Better Auth's own `signIn.social` and `linkSocial`, so there is no client plugin to add.
- Follows your Better Auth settings for account linking, sign-up, bans and token encryption.
- Keeps Plex tokens on the server, with one function to read them.
- Needs no Plex developer account, API key or extra database columns.

## Install

```bash
npm install plex-better-auth
```

You also need `better-auth` 1.7.32 or newer. The package is ESM only.

## Set up the server

```ts
// auth.ts
import { betterAuth } from "better-auth";
import { plex } from "plex-better-auth";

export const auth = betterAuth({
  database, // your database
  account: {
    encryptOAuthTokens: true, // recommended, see "Security"
  },
  plugins: [
    plex({
      product: "My App", // shown to people when they approve the sign-in
    }),
  ],
});
```

Set `BETTER_AUTH_URL` to your app's address, for example `http://localhost:3000` in development. Plex
sends people back to `/api/auth/callback/plex` there. You do not have to register that address with Plex.

If your app does not have Better Auth's tables yet, create them with `npx auth migrate`, or
`npx auth generate` if you use Prisma or Drizzle.

## Set up the client

Any Better Auth client works as it is:

```ts
// auth-client.ts
import { createAuthClient } from "better-auth/react"; // or /vue, /svelte, /solid, /client

export const authClient = createAuthClient();
```

```ts
const { error } = await authClient.signIn.social({
  provider: "plex",
  callbackURL: "/dashboard",
  errorCallbackURL: "/login",
});
if (error) {
  // Plex could not be reached, so the browser is still on your page.
}
```

This sends the browser to Plex. Once the person approves, they come back signed in at `callbackURL`. If
something goes wrong after they leave, they come back to `errorCallbackURL` with an
[`error` code](#troubleshooting) in the URL.

### Link Plex to a signed-in user

```ts
await authClient.linkSocial({
  provider: "plex",
  callbackURL: "/settings",
  errorCallbackURL: "/settings",
});
```

## Use the Plex token

On the server, `getPlexAccessToken` returns what you need to call Plex for a user, or `null` if they have
not connected Plex:

```ts
const session = await auth.api.getSession({ headers: request.headers });
if (!session) return new Response(null, { status: 401 });

const plexToken = await auth.api.getPlexAccessToken({ body: { userId: session.user.id } });
if (!plexToken) return new Response("Connect Plex first", { status: 409 });

const servers = await fetch("https://clients.plex.tv/api/v2/resources?includeHttps=1", {
  headers: {
    Accept: "application/json",
    "X-Plex-Token": plexToken.accessToken,
    "X-Plex-Client-Identifier": plexToken.clientIdentifier,
  },
});
```

`getPlexAccessToken` does not check who is asking. Always take `userId` from a session, as above, and
never from the request.

If a user has linked several Plex accounts, you get the one they used last. Pass `accountId` (the Plex
account's `uuid`) in `body` to choose another.

These tokens do not expire on a fixed date, but people can revoke them in their Plex settings. If Plex answers
with a 401, ask the user to sign in with Plex again, which stores a new token.

## Options

| Option                     | Default                              | What it does                                                                                            |
| -------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `product`                  | Required                             | Your app's name. Plex shows it on the approval page and in the person's list of authorized devices.     |
| `clientIdentifier`         | Derived from your Better Auth secret | Identifies your app to Plex. See [below](#the-client-identifier).                                       |
| `version`                  | Not sent                             | Your app's version, for the list of authorized devices.                                                 |
| `platform`                 | `"Web"`                              | The platform, for the list of authorized devices.                                                       |
| `requestTimeout`           | `10000`                              | How long to wait for each request to Plex, in milliseconds.                                             |
| `disableSignUp`            | `false`                              | Only let people sign in if they already have a user.                                                    |
| `disableImplicitSignUp`    | `false`                              | Only create a user when `signIn.social` is called with `requestSignUp: true`.                           |
| `overrideUserInfoOnSignIn` | `false`                              | Replace the user's name, email and image with the ones from Plex every time they sign in.               |
| `mapProfileToUser`         | None                                 | Change or add user fields based on the Plex profile. See [examples](#store-more-from-the-plex-profile). |

### The client identifier

Plex uses this value to tell apps apart. It is public, has to be unique to your app, and should stay the
same. The default has these properties on every server and restart, as long as your Better Auth secret
does not change. If the identifier changes, sign-in still works, but people see a second entry for your
app in their Plex device list.

To control it yourself, generate a UUID once and put it in your code:

```ts
plex({ product: "My App", clientIdentifier: "paste-your-uuid-here" });
```

Do not copy one from another app, and do not generate it at startup.

## Database fields

The plugin adds no tables or columns. It uses Better Auth's `account` table:

| Column        | Value                                                                |
| ------------- | -------------------------------------------------------------------- |
| `providerId`  | `plex`                                                               |
| `accountId`   | The Plex account's `uuid`, which stays the same if the email changes |
| `accessToken` | The Plex token, encrypted if `account.encryptOAuthTokens` is on      |

New users get their `name`, `email`, `emailVerified` and `image` from Plex.

### Store more from the Plex profile

Add the field to your user table and fill it with `mapProfileToUser`:

```ts
export const auth = betterAuth({
  user: {
    additionalFields: {
      plexUsername: { type: "string", required: false },
    },
  },
  plugins: [
    plex({
      product: "My App",
      mapProfileToUser: (profile) => ({ plexUsername: profile.username }),
    }),
  ],
});
```

The field is filled when the user is created. Set `overrideUserInfoOnSignIn` to keep it up to date.

Users can change a field like this through Better Auth's `updateUser`, so do not use it to decide what
someone may do. Use the account's `accountId` for that. Better Auth does not let providers fill fields
marked `input: false`.

## Accounts and email addresses

**The email already belongs to a user.** Better Auth links the two only if both Plex and your app have
verified the address. Otherwise the sign-in fails with `account_not_linked`, and the person can sign in
the way they did before and then use `linkSocial`. You can change this with Better Auth's
[account linking settings](https://www.better-auth.com/docs/concepts/users-accounts#account-linking).
Do not add `plex` to `trustedProviders`: that links accounts even when Plex has not confirmed the email,
which lets someone take over a user by registering their address on Plex.

**Linking an account with a different email** is refused unless you set
`account.accountLinking.allowDifferentEmails`.

**Accounts without an email**, such as managed users in a Plex Home, are refused with `email_not_found`,
because Better Auth users need one. To let them in, give them a placeholder:

```ts
plex({
  product: "My App",
  mapProfileToUser: ({ email, uuid }) => ({ email: email ?? `${uuid}@plex.invalid` }),
});
```

To refuse all managed users, even ones with an email, return `{ email: null }` when `profile.restricted`
is `true`.

## Security

**Tokens stay on the server.** A Plex token has no scopes. It gives full access to the person's Plex
account and servers, so it is worth protecting like a password. The plugin never puts it in a session,
cookie the browser can read, URL, log or error. Better Auth normally lets a signed-in browser fetch its own provider tokens from
`/get-access-token`. The plugin turns that off for Plex.

**Encrypt tokens in the database.** Better Auth stores provider tokens as plain text unless you set
`account.encryptOAuthTokens: true`. Turn it on so that a leaked database does not leak Plex accounts.

**Each sign-in works once, in the browser that started it.** Better Auth's state cookie ties the attempt
to that browser and expires within minutes. A callback that is replayed, altered or opened in another
browser is refused before anything is sent to Plex.

**PINs are not exposed.** Plex signs people in with a PIN, and whoever knows a PIN's id can collect its
token. The callback URL ends up in browser history and server logs, so the plugin encrypts the id with a
secret that only this attempt has.

**Return addresses are checked.** Better Auth only redirects to your own site and your `trustedOrigins`.
The plugin also refuses to return to Better Auth's own endpoints.

**What it cannot prevent.** Someone can start a sign-in themselves and trick another person into approving
it on Plex, which gives them that person's token. This is a limit of Plex's PIN flow and affects every app
that uses it. A clear `product` name helps people notice a request they did not make.

### Why it is built this way

Plex does not support OAuth. An app creates a PIN, the person approves it on plex.tv, and the app collects
the token. Those steps match the ones in OAuth closely enough to present Plex to Better Auth as a social
provider. That way Better Auth's own code handles state, linking, sign-up rules, bans and encryption, and
fixes to it reach you when you update Better Auth. The plugin only contains what is specific to Plex.

Plex also offers short-lived tokens that apps renew with a signing key. The plugin does not use them yet.

## Troubleshooting

After a failed sign-in, `errorCallbackURL` receives one of these as `?error=`. Your server log has the
details.

| Code                                       | Meaning                                                                                                                                                   |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid_code`                             | The sign-in was not approved on Plex, it expired, or Plex could not be reached. Try again.                                                                |
| `unable_to_get_user_info`                  | Plex approved the sign-in but its account details could not be read. Try again.                                                                           |
| `state_mismatch`                           | The sign-in expired, was already used, or was started in another browser or on another domain. Check that `BETTER_AUTH_URL` matches the address you open. |
| `email_not_found`                          | The Plex account has no email. See [Accounts and email addresses](#accounts-and-email-addresses).                                                         |
| `account_not_linked`                       | A user with this email exists, and it is not safe to link them automatically.                                                                             |
| `email_does_not_match`                     | `linkSocial` was used with a Plex account that has another email.                                                                                         |
| `unable_to_link_account`                   | Plex has not confirmed the account's email, or linking is turned off.                                                                                     |
| `account_already_linked_to_different_user` | This Plex account belongs to another user of your app.                                                                                                    |
| `signup_disabled`                          | The person has no user, and sign-up is turned off.                                                                                                        |
| `BANNED_USER`                              | The user is banned through Better Auth's admin plugin.                                                                                                    |

`signIn.social` and `linkSocial` can also fail before leaving your page:

| Code                            | Meaning                                                           |
| ------------------------------- | ----------------------------------------------------------------- |
| `PLEX_UNAVAILABLE`              | Plex could not be reached or did not answer in time.              |
| `PLEX_CALLBACK_URL_NOT_ALLOWED` | `callbackURL` points to one of Better Auth's own endpoints.       |
| `INVALID_CALLBACK_URL`          | `callbackURL` is on another site that is not in `trustedOrigins`. |

**The browser gets `PLEX_TOKEN_IS_SERVER_ONLY`.** Something on the page calls `getAccessToken` for a Plex
account. Call Plex from your server with [`getPlexAccessToken`](#use-the-plex-token) instead.

**Your app appears twice in Plex's device list.** The client identifier changed. Set
[`clientIdentifier`](#the-client-identifier) to a fixed value.

## Development

The plugin is in [`packages/plugin`](packages/plugin) and an example app is in
[`apps/example`](apps/example).

```bash
bun install
bun run check         # lint, format and types
bun run test          # tests against a fake Plex server
bun run test:package  # install the packed plugin into a new app
bun run dev           # run the example app, see its README first
```

To release, add notes to `CHANGELOG.md` under a heading with the new version, such as `## 0.2.0`, and commit
them. Then run `bun run release` and choose that version. It updates the package, commits, tags and pushes,
and GitHub Actions publishes the tag to npm.

## License

[MIT](LICENSE). This project is not affiliated with Plex.
