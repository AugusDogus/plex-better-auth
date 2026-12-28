# Contributing

The plugin is in `packages/plugin`, and the example app in `apps/example` has its own README.

```sh
bun install
bun run check         # build, lint, format, types
bun run test          # runs against a fake Plex server
bun run test:package  # installs the packed plugin in a new app
```

## Releasing

Add notes to `CHANGELOG.md` under a heading for the new version, such as `## 0.2.0`, and commit them. Then
run `bun run release` and pick that version. It tags and pushes, and GitHub Actions publishes to npm.
