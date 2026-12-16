import { employeeParamsSchema, workspaceParamsSchema } from "@hivemind/contracts";
import { Router, type Request, type RequestHandler } from "express";
import { getAuth } from "../middlewares/require-auth";
import type { Actor, EmployeesService } from "../services/employees.service";

function actorFor(req: Request): Actor {
  const { workspaceId } = workspaceParamsSchema.parse(req.params);
  return { userId: getAuth(req).userId, workspaceId, requestId: req.requestId };
}

const employeeIdOf = (req: Request) => employeeParamsSchema.parse(req.params).employeeId;

/** Routes under /workspaces/:workspaceId/employees. */
export function createEmployeesRouter({
  service,
  authenticate,
}: {
  service: EmployeesService;
  authenticate: RequestHandler;
}): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);
  router.get("/", async (req, res) => {
    res.json(await service.list(actorFor(req)));
  });
  // Hire someone.
  router.post("/", async (req, res) => {
    res.status(201).json(await service.create(actorFor(req), req.body));
  });
  // For companies with nobody employed: add the default team.
  router.post("/default-team", async (req, res) => {
    res.status(201).json(await service.addDefaultTeam(actorFor(req)));
  });
  router.get("/:employeeId", async (req, res) => {
    res.json(await service.get(actorFor(req), employeeIdOf(req)));
  });
  // Edit, move (managerId), let go (active: false), or bring back (active: true).
  router.patch("/:employeeId", async (req, res) => {
    res.json(await service.update(actorFor(req), employeeIdOf(req), req.body));
  });
  return router;
}
