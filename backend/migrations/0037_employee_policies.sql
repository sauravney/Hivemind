-- The write policy from 0034 checked the manager with a subquery on
-- employees itself, which Postgres rejects as infinite recursion. The check
-- now goes through a SECURITY DEFINER function, and the policy is split by
-- command so reads only ever use employees_select.

CREATE OR REPLACE FUNCTION app.employee_workspace(target_employee uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT workspace_id FROM employees WHERE id = target_employee;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.employee_workspace(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.employee_workspace(uuid) TO hivemind_app;
--> statement-breakpoint
DROP POLICY IF EXISTS employees_write ON employees;
--> statement-breakpoint
CREATE POLICY employees_insert ON employees FOR INSERT TO hivemind_app
  WITH CHECK (
    app.workspace_role(workspace_id) IN ('owner', 'admin')
    AND (manager_id IS NULL OR app.employee_workspace(manager_id) = workspace_id)
  );
--> statement-breakpoint
CREATE POLICY employees_update ON employees FOR UPDATE TO hivemind_app
  USING (app.workspace_role(workspace_id) IN ('owner', 'admin'))
  WITH CHECK (
    app.workspace_role(workspace_id) IN ('owner', 'admin')
    AND (manager_id IS NULL OR app.employee_workspace(manager_id) = workspace_id)
  );
--> statement-breakpoint
CREATE POLICY employees_delete ON employees FOR DELETE TO hivemind_app
  USING (app.workspace_role(workspace_id) IN ('owner', 'admin'));
