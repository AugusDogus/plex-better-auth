# Users and accounts

## What gets stored

The plugin adds no tables or columns. Each Plex account is a row in Better Auth's `account` table:

| Column        | Value                                                                 |
| ------------- | --------------------------------------------------------------------- |
| `providerId`  | `plex`                                                                |
| `accountId`   | The Plex user's `uuid`, which stays the same when their email changes |
| `accessToken` | The Plex token, encrypted if `account.encryptOAuthTokens` is on       |

New users get their `name`, `email`, `emailVerified` and `image` from Plex.

## Link Plex to a signed-in user

```ts
await authClient.linkSocial({
  provider: "plex",
  callbackURL: "/settings",
  errorCallbackURL: "/settings",
});
```

The Plex account must have the same email as the user. To allow a different one, set `account.accountLinking.allowDifferentEmails`.

A user can link several Plex accounts. `getPlexAccessToken` returns the one used last. To pick another, pass its `accountId` along with `userId`.

## When the email already belongs to a user

Better Auth links the two only if both Plex and your app have verified the email. Otherwise sign-in fails with `account_not_linked`. The person can sign in the way they did before, then link Plex.

> [!WARNING]
> Don't add `plex` to `trustedProviders`. That skips the check on Plex's side, so anyone could take over a user by putting that user's email on a Plex account.

## Save more of the profile

Declare the field, then map it:

```ts
betterAuth({
  user: {
    additionalFields: { plexUsername: { type: "string", required: false } },
  },
  plugins: [
    plex({
      product: "My App",
      mapProfileToUser: (profile) => ({ plexUsername: profile.username }),
    }),
  ],
});
```

It's saved when the user is created. Turn on `overrideUserInfoOnSignIn` to keep it current.

Users can edit fields like this through Better Auth's `updateUser`, so don't base permissions on them. Use `accountId` for that.

## Accounts without an email

Managed users in a Plex Home usually have no email. Better Auth requires one, so they're turned away with `email_not_found`. To let them in, return a placeholder:

```ts
plex({
  product: "My App",
  mapProfileToUser: ({ email, uuid }) => ({ email: email ?? `${uuid}@plex.invalid` }),
});
```

To turn away every managed user, even one with an email, return `{ email: null }` when `restricted` is true.
