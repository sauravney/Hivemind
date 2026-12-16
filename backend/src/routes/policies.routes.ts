import { workspaceParamsSchema } from "@hivemind/contracts";
import { Router, type Request, type RequestHandler } from "express";
import { getAuth } from "../middlewares/require-auth";
import type { Actor, PoliciesService } from "../services/policies.service";

function actorFor(req: Request): Actor {
  const { workspaceId } = workspaceParamsSchema.parse(req.params);
  return { userId: getAuth(req).userId, workspaceId, requestId: req.requestId };
}

/** Routes under /workspaces/:workspaceId/policies. */
export function createPoliciesRouter({
  service,
  authenticate,
}: {
  service: PoliciesService;
  authenticate: RequestHandler;
}): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);
  router.get("/", async (req, res) => {
    res.json(await service.get(actorFor(req)));
  });
  router.put("/", async (req, res) => {
    res.json(await service.update(actorFor(req), req.body));
  });
  return router;
}
