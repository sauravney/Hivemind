import {
  aiOptionsFromEnv,
  createAi,
  createLiveModelRegistry,
  readModelsConfig,
  syncLiveRegistry,
  createQdrantIndex,
  redisKeyValueCache,
  withSearchCache,
  createSpendGuard,
  redisSpendStore,
  spendLimitsFromEnv,
} from "./lib/ai";
import { loadEnvFiles, parseEnv } from "./config/load-env";
import { createDatabase, createUsageLedger, loadModelConfig, pingDatabase } from "./db";
import { createSecretBox } from "./lib/mcp";
import { createQdrantEpisodeIndex } from "./lib/memory";
import { createMemoryQueue, createQueueConnection } from "./lib/queue";
import { createS3ObjectStore, createSqsUploadQueue } from "./lib/storage";
import { createLogger } from "./lib/logger";
import { RedisStore } from "rate-limit-redis";
import { createApp } from "./app";
import { createOutboxMailer, createSesMailer } from "./utils/mailer";
import { connectorCatalog } from "./services/connectors.catalog";
import { configFromEnv } from "./config/config";
import { envSchema } from "./config/env";
import { createCheck } from "./services/health.checks";
import { createRedisClient } from "./config/redis";
import { createRedisEventBus } from "./lib/events";

const SHUTDOWN_TIMEOUT_MS = 10_000;

loadEnvFiles();
const env = parseEnv(envSchema);
// These default to localhost for development. Unset in production, sign-in and
// connector redirects would quietly point at localhost, so refuse to start.
if (env.NODE_ENV === "production") {
  const missing = ["WEB_ORIGIN", "API_PUBLIC_URL"].filter((name) => !process.env[name]);
  if (missing.length) {
    throw new Error(`Set ${missing.join(" and ")} to the public addresses before starting`);
  }
}
const config = configFromEnv(env);
const logger = createLogger(config.service);

const database = createDatabase({ url: env.DATABASE_URL });
const redisCache = createRedisClient(env.REDIS_CACHE_URL, "redis-cache", logger);
const redisQueue = createRedisClient(env.REDIS_QUEUE_URL, "redis-queue", logger);
// Rate limiting fails open: if Redis is slow or down, requests go through
// after a short timeout instead of failing.
const rateLimitRedis = createRedisClient(env.REDIS_CACHE_URL, "rate-limit", logger, {
  offlineQueue: true,
  commandTimeoutMs: 250,
});

// Spend counters live in the cache Redis; the Postgres ledger is the source
// of truth and is read instead whenever Redis is unavailable.
const ledger = createUsageLedger(database.db);
const spend = createSpendGuard({
  store: redisSpendStore(redisCache),
  limits: spendLimitsFromEnv(env),
  logger,
  ledgerFallback: ledger.spentSince,
});
// Embeddings and search results are cached in the cache Redis (failing open).
const cache = redisKeyValueCache(redisCache, { prefix: "hivemind:" });
const events = createRedisEventBus({
  publisher: redisCache,
  subscriber: createRedisClient(env.REDIS_CACHE_URL, "events", logger),
  logger,
});
// Models come from the saved registry when there is one, else models.json.
const registry = createLiveModelRegistry(readModelsConfig(env.AI_MODELS_FILE));
await syncLiveRegistry({
  registry,
  load: () => loadModelConfig(database.db),
  onError: (error) => logger.error({ err: error }, "Couldn't load the saved model registry"),
});
const ai = createAi(aiOptionsFromEnv(env, { spend, ledger, logger, cache, registry }));
if (!ai.isConfigured) {
  logger.warn("AI is off: set AI_GATEWAY_API_KEY (or a fallback provider key) to turn it on");
}

const objects = createS3ObjectStore(env);
const uploads = createSqsUploadQueue(env);
const vectorIndex = withSearchCache(
  createQdrantIndex({
    url: env.QDRANT_URL,
    collection: env.QDRANT_COLLECTION,
    dimensions: ai.registry.forRole("embedding").dimensions ?? 1536,
    ...(env.QDRANT_API_KEY ? { apiKey: env.QDRANT_API_KEY } : {}),
  }),
  cache,
);

const episodes = createQdrantEpisodeIndex({
  url: env.QDRANT_URL,
  collection: env.QDRANT_EPISODES_COLLECTION,
  dimensions: ai.registry.forRole("embedding").dimensions ?? 1536,
  ...(env.QDRANT_API_KEY ? { apiKey: env.QDRANT_API_KEY } : {}),
});
const memoryQueue = createMemoryQueue(createQueueConnection(env.REDIS_QUEUE_URL));

// Emulators start empty: create the bucket, its CORS rules, and the queue.
// In AWS these are created once by the setup steps in infra/aws/README.md.
if (env.STORAGE_AUTO_CREATE) {
  await Promise.all([objects.ensureBucket(env.WEB_ORIGIN), uploads.ensureQueue()]).catch(
    (error: unknown) =>
      logger.error({ err: error }, "Could not create the storage bucket or upload queue"),
  );
}
await Promise.all([vectorIndex.ensureCollection(), episodes.ensureCollection()]).catch(
  (error: unknown) => logger.error({ err: error }, "Could not prepare the search indexes"),
);

const app = createApp({
  config,
  logger,
  db: database.db,
  ai,
  storage: {
    objects,
    uploads,
    uploadEvents: env.UPLOAD_EVENTS,
    multipart: {
      thresholdBytes: env.UPLOAD_MULTIPART_THRESHOLD_BYTES,
      partBytes: env.UPLOAD_PART_BYTES,
    },
  },
  vectorIndex,
  memory: { episodes, queue: memoryQueue },
  mailer:
    env.MAIL_TRANSPORT === "ses"
      ? createSesMailer({ region: env.AWS_REGION, from: env.MAIL_FROM })
      : createOutboxMailer({ logger }),
  connectors: {
    box: createSecretBox(env.ENCRYPTION_KEY),
    catalog: connectorCatalog({
      githubUrl: env.GITHUB_MCP_URL,
      githubClient: env.GITHUB_MCP_CLIENT_ID
        ? {
            clientId: env.GITHUB_MCP_CLIENT_ID,
            ...(env.GITHUB_MCP_CLIENT_SECRET ? { clientSecret: env.GITHUB_MCP_CLIENT_SECRET } : {}),
          }
        : undefined,
    }),
    redirectUrl: new URL("/connectors/oauth/callback", env.API_PUBLIC_URL).toString(),
    webOrigin: env.WEB_ORIGIN[0]!,
    allowPrivate: env.CONNECTORS_ALLOW_PRIVATE_NETWORKS,
  },
  // Live updates reach every API instance through Redis pub/sub.
  events,
  // Shared counters, so limits hold across every API instance.
  rateLimitStoreFactory: (name) =>
    new RedisStore({
      prefix: `rl:${name}:`,
      sendCommand: (command: string, ...args: string[]) =>
        rateLimitRedis.call(command, ...args) as Promise<number>,
    }),
  readinessChecks: [
    createCheck("postgres", () => pingDatabase(database.pool)),
    createCheck("redis-cache", () => redisCache.ping()),
    createCheck("redis-queue", () => redisQueue.ping()),
    createCheck("qdrant", () => vectorIndex.ping()),
    createCheck("s3", () => objects.ping()),
    createCheck("sqs", () => uploads.ping()),
  ],
});

const server = app.listen(env.API_PORT, () => {
  logger.info({ port: env.API_PORT }, "API listening");
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Shutting down");

  const forceExit = setTimeout(() => {
    logger.error("Shutdown timed out, forcing exit");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref();

  // Live-update streams never finish on their own: give normal requests a
  // moment, then close whatever is still open.
  const closeLeftovers = setTimeout(() => server.closeAllConnections(), 2_000);
  closeLeftovers.unref();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await Promise.allSettled([
    database.close(),
    redisCache.quit(),
    redisQueue.quit(),
    memoryQueue.close(),
    rateLimitRedis.quit(),
    events.close(),
  ]);
  logger.info("Shutdown complete");
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
