import {
  docParamsSchema,
  docVersionParamsSchema,
  workspaceParamsSchema,
} from "@hivemind/contracts";
import { Router, type Request, type RequestHandler } from "express";
import { getAuth } from "../middlewares/require-auth";
import type { DocsService } from "../services/docs.service";
import type { WorkActor } from "../services/work.people";

function actorFor(req: Request): WorkActor {
  const { workspaceId } = workspaceParamsSchema.parse(req.params);
  return { userId: getAuth(req).userId, workspaceId, requestId: req.requestId };
}

const docIdOf = (req: Request) => docParamsSchema.parse(req.params).docId;

/** Routes under /workspaces/:workspaceId/docs. */
export function createDocsRouter({
  service,
  authenticate,
}: {
  service: DocsService;
  authenticate: RequestHandler;
}): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);
  router.get("/", async (req, res) => {
    res.json({ docs: await service.list(actorFor(req), req.query) });
  });
  router.post("/", async (req, res) => {
    res.status(201).json(await service.create(actorFor(req), req.body));
  });
  router.get("/:docId", async (req, res) => {
    res.json(await service.get(actorFor(req), docIdOf(req)));
  });
  router.patch("/:docId", async (req, res) => {
    res.json(await service.update(actorFor(req), docIdOf(req), req.body));
  });
  router.delete("/:docId", async (req, res) => {
    await service.remove(actorFor(req), docIdOf(req));
    res.status(204).end();
  });
  router.get("/:docId/versions", async (req, res) => {
    res.json({ versions: await service.versions(actorFor(req), docIdOf(req)) });
  });
  router.get("/:docId/versions/:version", async (req, res) => {
    const { docId, version } = docVersionParamsSchema.parse(req.params);
    res.json(await service.version(actorFor(req), docId, version));
  });
  return router;
}
