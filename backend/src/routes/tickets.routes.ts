import { ticketParamsSchema, workspaceParamsSchema } from "@hivemind/contracts";
import { Router, type Request, type RequestHandler } from "express";
import { getAuth } from "../middlewares/require-auth";
import type { TicketsService } from "../services/tickets.service";
import type { WorkActor } from "../services/work.people";

function actorFor(req: Request): WorkActor {
  const { workspaceId } = workspaceParamsSchema.parse(req.params);
  return { userId: getAuth(req).userId, workspaceId, requestId: req.requestId };
}

const ticketIdOf = (req: Request) => ticketParamsSchema.parse(req.params).ticketId;

/** Routes under /workspaces/:workspaceId/tickets. */
export function createTicketsRouter({
  service,
  authenticate,
}: {
  service: TicketsService;
  authenticate: RequestHandler;
}): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);
  router.get("/", async (req, res) => {
    res.json({ tickets: await service.list(actorFor(req), req.query) });
  });
  router.post("/", async (req, res) => {
    res.status(201).json(await service.create(actorFor(req), req.body));
  });
  router.get("/:ticketId", async (req, res) => {
    res.json(await service.get(actorFor(req), ticketIdOf(req)));
  });
  router.patch("/:ticketId", async (req, res) => {
    res.json(await service.update(actorFor(req), ticketIdOf(req), req.body));
  });
  router.delete("/:ticketId", async (req, res) => {
    await service.remove(actorFor(req), ticketIdOf(req));
    res.status(204).end();
  });
  router.post("/:ticketId/comments", async (req, res) => {
    res.status(201).json(await service.comment(actorFor(req), ticketIdOf(req), req.body));
  });
  return router;
}
