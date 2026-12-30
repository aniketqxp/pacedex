# Upgrading a deployment that had provider sign-ins

A fresh install has no stored sign-ins and needs none of this.

Deploying this version **deletes nothing**. It stops using the old sign-ins: the sign-in, token and relay routes are gone, and the cron contacts no provider. The encrypted `tokens:*` entries and old Worker secrets stay where they are until you remove them. **Clear readings** in the app doesn't touch them.

Each step below is yours to run, when you choose.

1. **Disconnect at the provider.** In your Claude and ChatGPT account settings, revoke the access Pacedex was given.
2. **Stop the old relay.** If your copy of the repository still has the `codex-usage` workflow, disable it under **Actions**. Delete its `WORKER_URL` and `RELAY_KEY` Actions secrets, and revoke the watchdog's GitHub token if you made one.
3. **Turn on collectors.** Run `npm run setup` to create `INGEST_KEY`, then follow [the collector guide](../collectors/README.md).
4. **Remove stored data (optional, permanent).** Once you won't roll back:
   ```sh
   npx wrangler kv key delete --binding USAGE --remote tokens:claude
   npx wrangler kv key delete --binding USAGE --remote tokens:codex
   npx wrangler secret delete ENC_KEY
   npx wrangler secret delete RELAY_KEY
   ```
   Also remove `GH_TOKEN` and `GH_REPO` the same way if you set them.
