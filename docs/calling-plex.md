# Calling Plex

```ts
const plex = await auth.api.getPlex({ headers: request.headers });
const response = await plex?.fetch("/api/v2/user");
```

`plex.fetch` takes the same arguments as the normal `fetch` and returns the same `Response`. It adds the user's token and the other headers Plex expects, and asks for JSON unless you set `Accept`.

- **Paths** go to `https://clients.plex.tv`. For another Plex service, use a full URL, such as `https://discover.provider.plex.tv/...`.
- **Timeouts** follow the plugin's `requestTimeout` option, unless you pass your own `signal`.
- **Redirects** aren't followed, because the token would go with them. You get the 3xx response instead.

## Media servers

A user's own servers aren't on `plex.tv`, and each one has its own token. `/api/v2/resources` lists the servers with their addresses and an `accessToken` for each. Use that token with the normal `fetch`:

```ts
await fetch(`${connection.uri}/library/sections`, {
  headers: { Accept: "application/json", "X-Plex-Token": server.accessToken },
});
```

Those tokens are secrets too, so don't send the response of `/api/v2/resources` to the browser as it is.

## Users with several Plex accounts

You get the account that was used last. To pick another, pass its `accountId`, which is in Better Auth's `account` table:

```ts
await auth.api.getPlex({ headers: request.headers, query: { accountId } });
```

It only finds accounts that belong to the signed-in user.

## Background jobs

`getPlex` needs the user's request. When there isn't one, get the token by user ID:

```ts
const plexToken = await auth.api.getPlexAccessToken({ body: { userId } });
```

It returns `accessToken` and `clientIdentifier`, to send to Plex as `X-Plex-Token` and `X-Plex-Client-Identifier`, or `null` if the user hasn't connected Plex.

> [!WARNING]
> `getPlexAccessToken` doesn't check who's asking. Never pass it a user ID that came from a request.
