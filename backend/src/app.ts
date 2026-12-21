import { createRagPipeline, type Ai, type VectorIndex } from "./lib/ai";
import type { Database } from "./db";
import type { Logger } from "./lib/logger";
import type { ObjectStore, UploadEventQueue } from "./lib/storage";
import cookieParser from "cookie-parser";
import cors from "cors";
import { createMemoryStore, type EpisodeIndex } from "./lib/memory";
import type { Mailer, OutboxMailer } from "./utils/mailer";
import express, { type Express } from "express";
import helmet from "helmet";
import type { AppConfig } from "./config/config";
import { errorHandler, notFoundHandler } from "./middlewares/error-handler";
import { createRateLimiter, type RateLimitStoreFactory } from "./middlewares/rate-limit";
import { requestId } from "./middlewares/request-id";
import { requestLogger } from "./middlewares/request-logger";
import { requireAuth } from "./middlewares/require-auth";
import { createAiController } from "./controllers/ai.controller";
import { createCompletionsRouter, createModelsRouter } from "./routes/ai.routes";
import { createAiService } from "./services/ai.service";
import { createAuthController } from "./controllers/auth.controller";
import { createAuthRouter } from "./routes/auth.routes";
import { createAuthService } from "./services/auth.service";
import { createTwoFactorService } from "./services/two-factor.service";
import { createRefreshCookie } from "./utils/cookies";
import { createPasswordHasher, type PasswordHasher } from "./utils/password";
import { createSessionTokens } from "./utils/tokens";
import type { DependencyCheckFn } from "./services/health.checks";
import { createChatController } from "./controllers/chat.controller";
import { createChatRouter } from "./routes/chat.routes";
import { createChatService } from "./services/chat.service";
import { createDocumentsController } from "./controllers/documents.controller";
import { createDocumentsRouter } from "./routes/documents.routes";
import { createConnectorCallbackRouter, createConnectorsRouter } from "./routes/connectors.routes";
import { createConnectorsService, type ConnectorsSettings } from "./services/connectors.service";
import { createMemoryRouter } from "./routes/memory.routes";
import { createPoliciesRouter } from "./routes/policies.routes";
import { createPoliciesService } from "./services/policies.service";
import { createMemoryService, type MemoryQueue } from "./services/memory.service";
import { createAuditRecorder } from "./utils/audit";
import { createInvitationLinksRouter, createMembersRouter } from "./routes/members.routes";
import { createMembersService } from "./services/members.service";
import { createSkillsRouter } from "./routes/skills.routes";
import { createSkillsService } from "./services/skills.service";
import { createEmployeesRouter } from "./routes/employees.routes";
import { createConversationsRouter, createEventsRouter } from "./routes/conversations.routes";
import {
  createConversationsService,
  type ConversationsService,
} from "./services/conversations.service";
import { createReplyEngine } from "./services/conversations.replies";
import { createMemoryEventBus, type EventBus } from "./lib/events";
import { createEmployeesService } from "./services/employees.service";
import { createDocumentsService } from "./services/documents.service";
import { createHealthRouter } from "./routes/health.routes";
import { createTicketsRouter } from "./routes/tickets.routes";
import { createDocsRouter } from "./routes/docs.routes";
import { createTicketsService } from "./services/tickets.service";
import { createDocsService } from "./services/docs.service";
import { createUsageController } from "./controllers/usage.controller";
import { createUsageRouter } from "./routes/usage.routes";
import { createUsageService } from "./services/usage.service";
import { createUsersController } from "./controllers/users.controller";
import { createUsersRouter } from "./routes/users.routes";
import { createUsersService } from "./services/users.service";
import { createWorkspacesController } from "./controllers/workspaces.controller";
import { createWorkspacesRouter } from "./routes/workspaces.routes";
import { createWorkspacesService } from "./services/workspaces.service";

export interface AppDependencies {
  config: AppConfig;
  logger: Logger;
  db: Database;
  /** Every model call goes through this: spend caps, moderation, usage ledger. */
  ai: Ai;
  /** S3 for files, SQS for upload events. */
  storage: {
    objects: ObjectStore;
    uploads: UploadEventQueue;
    uploadEvents: "s3" | "api";
    /** When files go up in parts, and how big each part is. */
    multipart?: { thresholdBytes: number; partBytes: number } | undefined;
  };
  /** Qdrant: document chunks for search. */
  vectorIndex: VectorIndex;
  readinessChecks: DependencyCheckFn[];
  /** Episodic memory (past chats) and the queue for memory work after replies. */
  memory: { episodes: EpisodeIndex; queue: MemoryQueue };
  /** Sends account emails: signup codes, password resets, security notices. */
  mailer: Mailer;
  /** MCP connectors: the catalog, credential encryption, and OAuth redirects. */
  connectors: ConnectorsSettings;
  /** Rate limit storage per limiter. Defaults to in-memory (single instance only). */
  rateLimitStoreFactory?: RateLimitStoreFactory;
  /** Override for tests, which use cheaper hashing settings. */
  passwordHasher?: PasswordHasher;
  /** Live updates. Defaults to in-memory (single instance only); production uses Redis. */
  events?: EventBus;
}

const DAY_MS = 86_400_000;

export function createApp({
  config,
  logger,
  db,
  ai,
  storage,
  vectorIndex,
  readinessChecks,
  connectors,
  memory,
  mailer,
  rateLimitStoreFactory,
  events = createMemoryEventBus(),
  passwordHasher = createPasswordHasher(),
}: AppDependencies): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);

  // Request pipeline, in order: ID, logging, security headers, CORS, body parsing.
  app.use(requestId);
  app.use(requestLogger(logger));
  app.use(helmet());

  const audit = createAuditRecorder({ db, logger });
  app.use(
    cors({
      origin: config.corsOrigins,
      credentials: true,
      exposedHeaders: ["x-request-id", "ratelimit", "ratelimit-policy", "retry-after"],
    }),
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  // Health checks stay outside rate limiting so probes never get throttled.
  app.use(
    createHealthRouter({
      service: config.service,
      readinessChecks,
      exposeCheckErrors: !config.isProduction,
    }),
  );
  app.use(
    createRateLimiter({
      name: "api",
      ...config.rateLimits.api,
      storeFactory: rateLimitStoreFactory,
    }),
  );

  // Services
  const sessionTokens = createSessionTokens({
    secret: config.auth.accessTokenSecret,
    ttlSeconds: config.auth.accessTokenTtlSeconds,
  });
  const refreshTokenTtlMs = config.auth.refreshTokenTtlDays * DAY_MS;
  const refreshCookie = createRefreshCookie({
    secure: config.auth.cookieSecure,
    maxAgeMs: refreshTokenTtlMs,
  });
  const authService = createAuthService({
    db,
    logger,
    passwords: passwordHasher,
    sessionTokens,
    refreshTokenTtlMs,
    refreshRotationGraceMs: config.auth.refreshRotationGraceMs,
    mailer,
    webOrigin: config.corsOrigins[0]!,
    box: connectors.box,
    audit,
  });
  const twoFactorService = createTwoFactorService({
    audit,
    db,
    box: connectors.box,
    passwords: passwordHasher,
    mailer,
    logger,
  });
  const usersService = createUsersService({ db });
  const workspacesService = createWorkspacesService({
    db,
    audit,
    logger,
    purge: async ({ workspaceId, documentIds }) => {
      // Search entries can't be reached once the workspace is gone, so a
      // failure there is logged; the files are the user's data and must go.
      const bestEffort = (what: string, work: () => Promise<unknown>) =>
        work().catch((error: unknown) =>
          logger.warn(
            { err: error, workspaceId },
            `Couldn't remove ${what} of a deleted workspace`,
          ),
        );
      for (const documentId of documentIds) {
        await bestEffort("search index entries", () =>
          vectorIndex.deleteDocument(workspaceId, documentId),
        );
      }
      await bestEffort("chat search entries", () => memory.episodes.removeWorkspace(workspaceId));
      await storage.objects.deletePrefix(`workspaces/${workspaceId}/`);
    },
  });
  const aiController = createAiController(createAiService({ db, ai }));
  const usageController = createUsageController(
    createUsageService({ db, spend: ai.spend, registry: ai.registry }),
  );
  const documentsService = createDocumentsService({
    audit,
    db,
    ai,
    objects: storage.objects,
    uploads: storage.uploads,
    uploadEvents: storage.uploadEvents,
    ...(storage.multipart ? { multipart: storage.multipart } : {}),
    index: vectorIndex,
    logger,
  });
  const documentsController = createDocumentsController(documentsService);
  const skillsService = createSkillsService({ db, ai });
  const employeesService = createEmployeesService({ db, ai, audit });
  const connectorsService = createConnectorsService({
    db,
    logger,
    settings: connectors,
    audit,
  });
  const memoryStore = createMemoryStore(db);
  const memoryService = createMemoryService({
    db,
    ai,
    logger,
    memory: { store: memoryStore, ...memory },
    audit,
  });
  const policiesService = createPoliciesService({ db, audit });
  const ticketsService = createTicketsService({ db, events });
  const docsService = createDocsService({ db, ai, index: vectorIndex, events, logger });
  // Tests wait on this for docs to finish indexing.
  app.locals.docs = docsService;
  const replyEngine = createReplyEngine({
    db,
    ai,
    documents: documentsService,
    tickets: ticketsService,
    docs: docsService,
    policies: policiesService,
    memory: memoryStore,
    events,
    logger,
    // Read only once replies start, after the service below exists.
    conversations: () => conversationsService,
  });
  const conversationsService: ConversationsService = createConversationsService({
    db,
    events,
    replies: replyEngine,
  });
  // Tests wait on this for background replies to finish.
  app.locals.replies = replyEngine;
  const chatController = createChatController({
    documents: documentsService,
    policies: policiesService,
    skills: skillsService,
    connectors: connectorsService,
    memory: memoryService,
    service: createChatService({
      db,
      ai,
      logger,
      objects: storage.objects,
      memory: memoryStore,
    }),
    ai,
    rag: createRagPipeline({
      ai,
      index: vectorIndex,
      logger,
    }),
    logger,
  });
  const authenticate = requireAuth(sessionTokens);

  // Feature modules
  app.use(
    "/auth",
    createAuthRouter({
      controller: createAuthController(authService, refreshCookie),
      rateLimits: config.rateLimits,
      storeFactory: rateLimitStoreFactory,
      allowedOrigins: config.corsOrigins,
      authenticate,
    }),
  );
  app.use(
    "/users",
    createUsersRouter({
      controller: createUsersController(usersService, authService, refreshCookie, twoFactorService),
      authenticate,
      passwordRateLimit: config.rateLimits.password,
      emailRateLimit: config.rateLimits.signup,
      storeFactory: rateLimitStoreFactory,
    }),
  );
  app.use(
    "/workspaces",
    createWorkspacesRouter({
      controller: createWorkspacesController(workspacesService),
      authenticate,
    }),
  );
  const membersService = createMembersService({
    db,
    logger,
    mailer,
    audit,
    webOrigin: config.corsOrigins[0]!,
  });
  app.use(
    "/workspaces/:workspaceId",
    createMembersRouter({
      service: membersService,
      authenticate,
      inviteRateLimit: config.rateLimits.signup,
      storeFactory: rateLimitStoreFactory,
    }),
  );
  app.use("/invitations", createInvitationLinksRouter({ service: membersService, authenticate }));
  app.use(
    "/workspaces/:workspaceId/completions",
    createCompletionsRouter({
      controller: aiController,
      authenticate,
      rateLimit: config.rateLimits.ai,
      storeFactory: rateLimitStoreFactory,
    }),
  );
  app.use(
    "/workspaces/:workspaceId/usage",
    createUsageRouter({ controller: usageController, authenticate }),
  );
  app.use(
    "/workspaces/:workspaceId",
    createChatRouter({
      controller: chatController,
      authenticate,
      rateLimit: config.rateLimits.ai,
      storeFactory: rateLimitStoreFactory,
    }),
  );
  app.use(
    "/workspaces/:workspaceId",
    createDocumentsRouter({
      controller: documentsController,
      authenticate,
      rateLimit: config.rateLimits.ai,
      storeFactory: rateLimitStoreFactory,
    }),
  );
  app.use(
    "/workspaces/:workspaceId/skills",
    createSkillsRouter({ service: skillsService, authenticate }),
  );
  app.use(
    "/workspaces/:workspaceId/employees",
    createEmployeesRouter({ service: employeesService, authenticate }),
  );
  app.use(
    "/workspaces/:workspaceId/conversations",
    createConversationsRouter({ service: conversationsService, authenticate }),
  );
  app.use(
    "/workspaces/:workspaceId/tickets",
    createTicketsRouter({ service: ticketsService, authenticate }),
  );
  app.use(
    "/workspaces/:workspaceId/docs",
    createDocsRouter({ service: docsService, authenticate }),
  );
  app.use(
    "/workspaces/:workspaceId/events",
    createEventsRouter({ service: conversationsService, events, authenticate }),
  );
  app.use(
    "/workspaces/:workspaceId/connectors",
    createConnectorsRouter({
      service: connectorsService,
      authenticate,
      cookieSecure: config.auth.cookieSecure,
    }),
  );
  app.use(
    "/workspaces/:workspaceId/policies",
    createPoliciesRouter({ service: policiesService, authenticate }),
  );
  app.use(
    "/workspaces/:workspaceId/memory",
    createMemoryRouter({ service: memoryService, authenticate }),
  );
  app.use(
    "/connectors",
    createConnectorCallbackRouter({
      service: connectorsService,
      cookieSecure: config.auth.cookieSecure,
    }),
  );
  // Development only: read the emails the outbox kept (codes, reset links).
  if (!config.isProduction) {
    const emailOutbox = "messages" in mailer ? (mailer as OutboxMailer) : undefined;
    app.get("/dev/outbox", (req, res) => {
      const to = typeof req.query.to === "string" ? req.query.to.toLowerCase() : undefined;
      const matches = (message: { to: string }) => !to || message.to.toLowerCase() === to;
      res.json({
        messages: (emailOutbox?.messages ?? []).filter(matches).slice(-20),
      });
    });
  }
  app.use("/models", createModelsRouter({ controller: aiController, authenticate }));

  app.use(notFoundHandler);
  app.use(errorHandler(logger));

  return app;
}
