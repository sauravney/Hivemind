-- Tickets and docs are the company's shared work: every member can see them,
-- create them, and change them. Whoever reported a ticket (or created a doc),
-- owners, and admins can delete it. Comments, the activity log, and doc
-- versions follow their ticket or doc; the log and versions are append only.
--
-- Employees work on behalf of the person whose message started them, so
-- their writes are checked as that person.
--
-- Lookups go through SECURITY DEFINER functions (run as the table owner) so
-- a policy never queries its own table, which Postgres rejects as recursion.

CREATE OR REPLACE FUNCTION app.ticket_workspace(target_ticket uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT workspace_id FROM tickets WHERE id = target_ticket;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.doc_workspace(target_doc uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT workspace_id FROM docs WHERE id = target_doc;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.ticket_workspace(uuid), app.doc_workspace(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.ticket_workspace(uuid), app.doc_workspace(uuid) TO hivemind_app;
--> statement-breakpoint

ALTER TABLE tickets ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tickets_select ON tickets FOR SELECT TO hivemind_app
  USING (app.workspace_role(workspace_id) IS NOT NULL);
--> statement-breakpoint
CREATE POLICY tickets_insert ON tickets FOR INSERT TO hivemind_app
  WITH CHECK (
    app.workspace_role(workspace_id) IS NOT NULL
    AND reporter_user_id = app.current_user_id()
    AND (owner_employee_id IS NULL OR app.employee_workspace(owner_employee_id) = workspace_id)
    AND (reporter_employee_id IS NULL OR app.employee_workspace(reporter_employee_id) = workspace_id)
    AND (parent_id IS NULL OR app.ticket_workspace(parent_id) = workspace_id)
  );
--> statement-breakpoint
CREATE POLICY tickets_update ON tickets FOR UPDATE TO hivemind_app
  USING (app.workspace_role(workspace_id) IS NOT NULL)
  WITH CHECK (
    app.workspace_role(workspace_id) IS NOT NULL
    AND (owner_employee_id IS NULL OR app.employee_workspace(owner_employee_id) = workspace_id)
    AND (parent_id IS NULL OR app.ticket_workspace(parent_id) = workspace_id)
  );
--> statement-breakpoint
CREATE POLICY tickets_delete ON tickets FOR DELETE TO hivemind_app
  USING (
    app.workspace_role(workspace_id) IS NOT NULL
    AND (reporter_user_id = app.current_user_id()
      OR app.workspace_role(workspace_id) IN ('owner', 'admin'))
  );
--> statement-breakpoint

ALTER TABLE ticket_comments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ticket_comments_select ON ticket_comments FOR SELECT TO hivemind_app
  USING (app.workspace_role(workspace_id) IS NOT NULL);
--> statement-breakpoint
-- People comment as themselves; employee comments are written by the API on
-- behalf of whoever started the employee.
CREATE POLICY ticket_comments_insert ON ticket_comments FOR INSERT TO hivemind_app
  WITH CHECK (
    app.workspace_role(workspace_id) IS NOT NULL
    AND app.ticket_workspace(ticket_id) = workspace_id
    AND (author_user_id = app.current_user_id()
      OR (author_user_id IS NULL AND author_employee_id IS NOT NULL
        AND app.employee_workspace(author_employee_id) = workspace_id))
  );
--> statement-breakpoint
CREATE POLICY ticket_comments_delete ON ticket_comments FOR DELETE TO hivemind_app
  USING (
    app.workspace_role(workspace_id) IS NOT NULL
    AND (author_user_id = app.current_user_id()
      OR app.workspace_role(workspace_id) IN ('owner', 'admin'))
  );
--> statement-breakpoint

ALTER TABLE ticket_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ticket_events_select ON ticket_events FOR SELECT TO hivemind_app
  USING (app.workspace_role(workspace_id) IS NOT NULL);
--> statement-breakpoint
CREATE POLICY ticket_events_insert ON ticket_events FOR INSERT TO hivemind_app
  WITH CHECK (
    app.workspace_role(workspace_id) IS NOT NULL
    AND app.ticket_workspace(ticket_id) = workspace_id
    AND (actor_user_id = app.current_user_id()
      OR (actor_user_id IS NULL AND actor_employee_id IS NOT NULL
        AND app.employee_workspace(actor_employee_id) = workspace_id))
  );
--> statement-breakpoint

ALTER TABLE docs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY docs_select ON docs FOR SELECT TO hivemind_app
  USING (app.workspace_role(workspace_id) IS NOT NULL);
--> statement-breakpoint
CREATE POLICY docs_insert ON docs FOR INSERT TO hivemind_app
  WITH CHECK (
    app.workspace_role(workspace_id) IS NOT NULL
    AND (created_by_user_id = app.current_user_id()
      OR (created_by_user_id IS NULL AND created_by_employee_id IS NOT NULL
        AND app.employee_workspace(created_by_employee_id) = workspace_id))
  );
--> statement-breakpoint
CREATE POLICY docs_update ON docs FOR UPDATE TO hivemind_app
  USING (app.workspace_role(workspace_id) IS NOT NULL)
  WITH CHECK (
    app.workspace_role(workspace_id) IS NOT NULL
    AND (updated_by_employee_id IS NULL
      OR app.employee_workspace(updated_by_employee_id) = workspace_id)
  );
--> statement-breakpoint
CREATE POLICY docs_delete ON docs FOR DELETE TO hivemind_app
  USING (
    app.workspace_role(workspace_id) IS NOT NULL
    AND (created_by_user_id = app.current_user_id()
      OR app.workspace_role(workspace_id) IN ('owner', 'admin'))
  );
--> statement-breakpoint

ALTER TABLE doc_versions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY doc_versions_select ON doc_versions FOR SELECT TO hivemind_app
  USING (app.workspace_role(workspace_id) IS NOT NULL);
--> statement-breakpoint
CREATE POLICY doc_versions_insert ON doc_versions FOR INSERT TO hivemind_app
  WITH CHECK (
    app.workspace_role(workspace_id) IS NOT NULL
    AND app.doc_workspace(doc_id) = workspace_id
    AND (author_user_id = app.current_user_id()
      OR (author_user_id IS NULL AND author_employee_id IS NOT NULL
        AND app.employee_workspace(author_employee_id) = workspace_id))
  );
--> statement-breakpoint

-- Employees hired before tickets and docs existed get the new tools: everyone
-- can work tickets and read docs; whoever could create documents can also
-- write docs (which still waits for approval by default).
UPDATE employees
SET tools = tools || ARRAY(
  SELECT t FROM unnest(ARRAY[
    'list_tickets', 'create_ticket', 'update_ticket', 'assign_ticket',
    'comment_on_ticket', 'search_docs', 'read_doc'
  ]::text[]) AS t
  WHERE NOT t = ANY(tools)
);
--> statement-breakpoint
UPDATE employees
SET tools = tools || ARRAY(
  SELECT t FROM unnest(ARRAY['create_doc', 'edit_doc']::text[]) AS t
  WHERE NOT t = ANY(tools)
)
WHERE 'create_document' = ANY(tools);
