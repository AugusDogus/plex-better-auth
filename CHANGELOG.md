# Changelog

All notable changes to `plex-better-auth` are listed here. The project follows
[Semantic Versioning](https://semver.org). Before 1.0, minor versions can contain breaking changes.

## 0.2.0

- Add `auth.api.getPlex({ headers })`, which returns a `fetch` signed in to Plex as the current user. It finds the user from their session, adds Plex's headers, and only sends the token to Plex.
- `getPlexAccessToken` is unchanged. Use it for background jobs, where there is no signed-in user.
- The plugin reports its version to Better Auth, and `context.getPlugin("plex")` is typed. This adds `@better-auth/core`, which Better Auth already includes, as a peer dependency.

## 0.1.2

- README demo is now a recording of a real sign-in. No code changes.

## 0.1.1

- New README with a demo, and separate guides for accounts, errors and security.
- Raise the minimum `zod` version to 4.6.6, to match Better Auth 1.7.32.

## 0.1.0

First public release.

- Sign in with Plex as a Better Auth social provider, using `signIn.social` and `linkSocial`.
- Better Auth's own rules for account linking, sign-up, bans and token encryption.
- `auth.api.getPlexAccessToken` reads a user's Plex token on the server. Browsers cannot.
- Requires Better Auth 1.7.32 or newer.
