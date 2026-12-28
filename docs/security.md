# Security

## Tokens

A Plex token has no scopes. It gives full access to someone's Plex account and servers.

Browsers can't read it. Better Auth normally lets a signed-in browser fetch its own provider tokens from `/get-access-token`, and the plugin blocks that for Plex. Tokens and PINs are never logged.

On your server, `getPlex` works out the user from their session, so nobody can ask for someone else's account. The token isn't on the object it returns, and `plex.fetch` only sends it to `plex.tv` and its subdomains, without following redirects.

Better Auth stores tokens in plain text by default. Turn on `account.encryptOAuthTokens` so a leaked database doesn't leak Plex accounts.

## The sign-in

Plex doesn't support OAuth. An app creates a PIN, the person approves it on plex.tv, and the app collects the token. The plugin presents those steps to Better Auth as a social provider, so Better Auth's own code handles state, linking, sign-up rules, bans and encryption.

- **One use, one browser.** A sign-in that is replayed, altered or opened in another browser is refused before Plex is asked for anything. Better Auth expires it within minutes.
- **The PIN stays hidden.** Anyone who knows a PIN's ID can collect its token, and callback URLs end up in browser history and server logs. The ID is encrypted with a secret that only that attempt has.
- **Safe return addresses.** People can only be sent back to your site or your `trustedOrigins`, and never to one of Better Auth's own endpoints.

## What it can't prevent

Someone can start a sign-in and trick another person into approving it on Plex, which gives them that person's token. This affects every app that uses Plex's PIN flow. A recognizable `product` name helps people spot it.

Plex also offers short-lived tokens that an app renews with a signing key. The plugin doesn't use them yet.
