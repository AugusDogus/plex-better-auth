<div align="center">
  <img src="https://raw.githubusercontent.com/AugusDogus/plex-better-auth/main/docs/media/icon.svg" alt="" width="88" height="88">
  <h1>plex-better-auth</h1>
  <p>Sign in with <a href="https://www.plex.tv">Plex</a> for <a href="https://better-auth.com">Better Auth</a>.</p>
  <p><a href="#get-started">Get started</a> · <a href="#call-plex">Call Plex</a> · <a href="#options">Options</a> · <a href="https://github.com/AugusDogus/plex-better-auth/tree/main/apps/example">Example app</a></p>
  <a href="https://augusdogus.github.io/plex-better-auth/media/demo-light.mp4">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/AugusDogus/plex-better-auth/main/docs/media/demo-dark.avif">
      <img src="https://raw.githubusercontent.com/AugusDogus/plex-better-auth/main/docs/media/demo-light.avif" width="960" alt="Demo: Augie clicks Continue with Plex in the example app, approves the sign-in on app.plex.tv, and comes back signed in, with their Plex username and Plex Pass status on the page. Play the video.">
    </picture>
  </a>
  <p><sub>Play the demo in 4K: <a href="https://augusdogus.github.io/plex-better-auth/media/demo-light.mp4">light</a> · <a href="https://augusdogus.github.io/plex-better-auth/media/demo-dark.mp4">dark</a></sub></p>
</div>

People approve the sign-in on Plex and come back signed in to your app. Your server gets their Plex token, so it can list their servers, read their libraries, or do anything else Plex lets them do.

## Get started

```sh
npm install plex-better-auth
```

1. **Add the plugin.** `product` is the name Plex shows when it asks someone to approve the sign-in.

   ```ts
   import { betterAuth } from "better-auth";
   import { plex } from "plex-better-auth";

   export const auth = betterAuth({
     // ...your existing config
     account: { encryptOAuthTokens: true },
     plugins: [plex({ product: "My App" })],
   });
   ```

2. **Add a button.** Any Better Auth client works, with no plugin of its own.

   ```ts
   await authClient.signIn.social({
     provider: "plex",
     callbackURL: "/dashboard",
     errorCallbackURL: "/login",
   });
   ```

3. **Set `BETTER_AUTH_URL`** to the address people use, because Plex sends them back there. There's nothing to register with Plex.

Already have Better Auth running? There's no migration: the plugin uses the tables you have. It needs Better Auth 1.7.32 or newer.

## Call Plex

`getPlexAccessToken` returns a user's token on the server, or `null` if they haven't connected Plex.

```ts
const session = await auth.api.getSession({ headers: request.headers });
if (!session) return new Response(null, { status: 401 });

const plexToken = await auth.api.getPlexAccessToken({ body: { userId: session.user.id } });
if (!plexToken) return new Response("Plex is not connected", { status: 409 });

const response = await fetch("https://clients.plex.tv/api/v2/resources", {
  headers: {
    Accept: "application/json",
    "X-Plex-Token": plexToken.accessToken,
    "X-Plex-Client-Identifier": plexToken.clientIdentifier,
  },
});
```

> [!IMPORTANT]
> It doesn't check who's asking. Take `userId` from the session, never from the request.

A 401 from Plex means the token was revoked. Ask the user to sign in with Plex again.

## Options

| Option                     | Default | What it does                                                          |
| -------------------------- | ------- | --------------------------------------------------------------------- |
| `product`                  |         | Your app's name. Required.                                            |
| `clientIdentifier`         | derived | Your app's ID on Plex, unique to your app.                            |
| `version`                  |         | App version, shown in people's Plex device list.                      |
| `platform`                 | `"Web"` | Platform, shown in people's Plex device list.                         |
| `requestTimeout`           | `10000` | Timeout for each request to Plex, in milliseconds.                    |
| `disableSignUp`            | `false` | Only let existing users in.                                           |
| `disableImplicitSignUp`    | `false` | Only create a user when sign-in is called with `requestSignUp: true`. |
| `overrideUserInfoOnSignIn` | `false` | Update name, email and image from Plex on every sign-in.              |
| `mapProfileToUser`         |         | Set user fields from the Plex profile.                                |

`clientIdentifier` comes from your Better Auth secret. If you might rotate the secret, set a fixed UUID instead, or your app will appear twice in people's Plex device lists.

## Guides

- [Users and accounts](https://github.com/AugusDogus/plex-better-auth/blob/main/docs/accounts.md): link Plex to an existing user, save more of the profile, and let in Plex Home users without an email.
- [Errors](https://github.com/AugusDogus/plex-better-auth/blob/main/docs/errors.md): what each `?error=` code means and how to fix it.
- [Security](https://github.com/AugusDogus/plex-better-auth/blob/main/docs/security.md): where tokens are kept, how a sign-in is protected, and what the plugin can't prevent.
- [Contributing](https://github.com/AugusDogus/plex-better-auth/blob/main/CONTRIBUTING.md): run the tests and the example app.

MIT. Not affiliated with Plex.
