import { defineConfig } from "tsdown";

// One build for every backend process. Each entry becomes dist/<name>.mjs:
//   server       the API
//   worker       background jobs and upload events
//   migrate      the migration runner for the production `migrate` image
//   grant-admin  makes a user a platform admin
// Third-party packages stay external, so the production image installs them;
// `@hivemind/contracts` ships TypeScript source and is bundled in.
// The migrate bundle reads ../migrations, which resolves to backend/migrations.
export default defineConfig({
  entry: {
    server: "src/server.ts",
    worker: "src/worker.ts",
    migrate: "src/scripts/migrate.ts",
    "grant-admin": "src/scripts/grant-admin.ts",
  },
  format: "esm",
  platform: "node",
  target: "node22",
  sourcemap: true,
  deps: { alwaysBundle: [/^@hivemind\//] },
});
