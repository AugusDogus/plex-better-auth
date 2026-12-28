# Example app

A small Next.js app that signs you in with Plex and shows your Plex account. The Plex token is only used
on the server.

You need [Bun](https://bun.sh) and Node.js 24 or newer. From the root of the repository:

```bash
bun install
cp apps/example/.env.example apps/example/.env
```

Set `BETTER_AUTH_SECRET` in `apps/example/.env` to the output of `openssl rand -base64 32`, then:

```bash
bun run dev
```

Open <http://localhost:3000>. Accounts are stored in `apps/example/example.db`. Delete that file to start
over.

| File                                                       | What it shows                          |
| ---------------------------------------------------------- | -------------------------------------- |
| [`src/lib/auth.ts`](src/lib/auth.ts)                       | Setting up the plugin                  |
| [`src/app/sign-in-button.tsx`](src/app/sign-in-button.tsx) | Starting a sign-in                     |
| [`src/app/page.tsx`](src/app/page.tsx)                     | Showing sign-in errors and the session |
| [`src/lib/plex-account.ts`](src/lib/plex-account.ts)       | Calling Plex as the signed-in user     |
