import {
  conversationMessageParamsSchema,
  conversationParamsSchema,
  workspaceParamsSchema,
  type WorkspaceEvent,
} from "@hivemind/contracts";
import { Router, type Request, type RequestHandler } from "express";
import type { EventBus } from "../lib/events";
import { getAuth } from "../middlewares/require-auth";
import type { Actor, ConversationsService } from "../services/conversations.service";

function actorFor(req: Request): Actor {
  const { workspaceId } = workspaceParamsSchema.parse(req.params);
  return { userId: getAuth(req).userId, workspaceId, requestId: req.requestId };
}

const conversationIdOf = (req: Request) =>
  conversationParamsSchema.parse(req.params).conversationId;

const HEARTBEAT_MS = 15_000;

/** Routes under /workspaces/:workspaceId/conversations. */
export function createConversationsRouter({
  service,
  authenticate,
}: {
  service: ConversationsService;
  authenticate: RequestHandler;
}): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);
  router.get("/", async (req, res) => {
    res.json({ conversations: await service.list(actorFor(req)) });
  });
  router.post("/", async (req, res) => {
    res.status(201).json(await service.createChannel(actorFor(req), req.body));
  });
  // Opens (creating if needed) your DM with an employee.
  router.post("/dm", async (req, res) => {
    res.json(await service.openDm(actorFor(req), req.body));
  });
  router.get("/:conversationId", async (req, res) => {
    res.json(await service.get(actorFor(req), conversationIdOf(req)));
  });
  router.patch("/:conversationId", async (req, res) => {
    res.json(await service.updateChannel(actorFor(req), conversationIdOf(req), req.body));
  });
  router.delete("/:conversationId", async (req, res) => {
    await service.remove(actorFor(req), conversationIdOf(req));
    res.status(204).end();
  });
  router.post("/:conversationId/employees", async (req, res) => {
    res.json(await service.addEmployees(actorFor(req), conversationIdOf(req), req.body));
  });
  router.get("/:conversationId/messages", async (req, res) => {
    res.json(await service.messages(actorFor(req), conversationIdOf(req), req.query));
  });
  router.post("/:conversationId/messages", async (req, res) => {
    res.status(201).json(await service.post(actorFor(req), conversationIdOf(req), req.body));
  });
  router.post("/:conversationId/read", async (req, res) => {
    await service.markRead(actorFor(req), conversationIdOf(req));
    res.status(204).end();
  });
  router.post("/:conversationId/messages/:messageId/decision", async (req, res) => {
    const { conversationId, messageId } = conversationMessageParamsSchema.parse(req.params);
    res.json(await service.decide(actorFor(req), conversationId, messageId, req.body));
  });
  return router;
}

/**
 * GET /workspaces/:workspaceId/events: live updates as server-sent events.
 * Each event about a conversation goes out only if the user can see it;
 * the list of visible conversations refreshes when one is created or changed.
 */
export function createEventsRouter({
  service,
  events,
  authenticate,
}: {
  service: ConversationsService;
  events: EventBus;
  authenticate: RequestHandler;
}): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);
  router.get("/", async (req, res) => {
    const actor = actorFor(req);
    let visible = await service.visibleIds(actor);
    // Conversations checked and found hidden (others' DMs), so their tokens cost nothing.
    const hidden = new Set<string>();
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    const send = (event: WorkspaceEvent) => {
      if (!res.writableEnded) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    };
    // Events are handled in order, so a refresh of what's visible finishes
    // before the next event is checked against it.
    let queue = Promise.resolve();
    const unsubscribe = events.subscribe(actor.workspaceId, (event) => {
      queue = queue
        .then(async () => {
          if (event.type === "conversation") {
            visible = await service.visibleIds(actor);
            hidden.clear();
            send(event);
            return;
          }
          const conversationId =
            event.type === "message"
              ? event.message.conversationId
              : event.type === "token"
                ? event.conversationId
                : undefined;
          if (conversationId && !visible.has(conversationId)) {
            if (hidden.has(conversationId)) return;
            // A conversation made moments ago may not be in the list yet.
            visible = await service.visibleIds(actor);
            if (!visible.has(conversationId)) {
              hidden.add(conversationId);
              return;
            }
          }
          send(event);
        })
        .catch(() => undefined);
    });
    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(": keep-alive\n\n");
    }, HEARTBEAT_MS);
    res.once("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
    send({ type: "ready" });
  });
  return router;
}
