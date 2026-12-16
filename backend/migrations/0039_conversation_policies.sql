-- Who sees what in channels and DMs. Public channels: every member of the
-- company. Private channels: their human members. DMs: the one person in
-- them. Messages, members, and read markers follow their conversation.
--
-- The checks go through SECURITY DEFINER functions (run as the table owner,
-- so row-level security doesn't apply inside them) to avoid policies that
-- query each other's tables, which Postgres rejects as recursion.

CREATE OR REPLACE FUNCTION app.conversation_visible(target_conversation uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM conversations c
    WHERE c.id = target_conversation
      AND app.workspace_role(c.workspace_id) IS NOT NULL
      AND (
        (c.kind = 'dm' AND c.dm_user_id = app.current_user_id())
        OR (
          c.kind = 'channel'
          AND (
            NOT c.is_private
            OR c.created_by = app.current_user_id()
            OR EXISTS (
              SELECT 1 FROM conversation_members m
              WHERE m.conversation_id = c.id AND m.user_id = app.current_user_id()
            )
          )
        )
      )
  );
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.conversation_manageable(target_conversation uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM conversations c
    WHERE c.id = target_conversation
      AND (
        app.workspace_role(c.workspace_id) IN ('owner', 'admin')
        OR (app.workspace_role(c.workspace_id) IS NOT NULL AND c.created_by = app.current_user_id())
        OR (c.kind = 'dm' AND c.dm_user_id = app.current_user_id())
      )
  );
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.conversation_visible(uuid), app.conversation_manageable(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.conversation_visible(uuid), app.conversation_manageable(uuid) TO hivemind_app;
--> statement-breakpoint

ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Written on the row itself (not through conversation_visible) so a new
-- row passes the check while it is being inserted.
CREATE POLICY conversations_select ON conversations FOR SELECT TO hivemind_app
  USING (
    app.workspace_role(workspace_id) IS NOT NULL
    AND (
      (kind = 'dm' AND dm_user_id = app.current_user_id())
      OR (kind = 'channel' AND (NOT is_private OR created_by = app.current_user_id()
          OR app.conversation_visible(id)))
    )
  );
--> statement-breakpoint
CREATE POLICY conversations_insert ON conversations FOR INSERT TO hivemind_app
  WITH CHECK (
    app.workspace_role(workspace_id) IS NOT NULL
    AND created_by = app.current_user_id()
    AND (kind = 'channel' OR dm_user_id = app.current_user_id())
  );
--> statement-breakpoint
CREATE POLICY conversations_update ON conversations FOR UPDATE TO hivemind_app
  USING (app.conversation_visible(id))
  WITH CHECK (app.workspace_role(workspace_id) IS NOT NULL);
--> statement-breakpoint
CREATE POLICY conversations_delete ON conversations FOR DELETE TO hivemind_app
  USING (app.conversation_manageable(id));
--> statement-breakpoint

ALTER TABLE conversation_members ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY conversation_members_select ON conversation_members FOR SELECT TO hivemind_app
  USING (app.conversation_visible(conversation_id));
--> statement-breakpoint
CREATE POLICY conversation_members_write ON conversation_members FOR ALL TO hivemind_app
  USING (app.conversation_visible(conversation_id))
  WITH CHECK (app.conversation_visible(conversation_id));
--> statement-breakpoint

ALTER TABLE conversation_messages ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY conversation_messages_select ON conversation_messages FOR SELECT TO hivemind_app
  USING (app.conversation_visible(conversation_id));
--> statement-breakpoint
-- People post as themselves; employee messages are written by the API on
-- behalf of whoever started the reply.
CREATE POLICY conversation_messages_insert ON conversation_messages FOR INSERT TO hivemind_app
  WITH CHECK (
    app.conversation_visible(conversation_id)
    AND (author_user_id = app.current_user_id()
      OR (author_user_id IS NULL AND author_employee_id IS NOT NULL))
  );
--> statement-breakpoint
CREATE POLICY conversation_messages_update ON conversation_messages FOR UPDATE TO hivemind_app
  USING (
    app.conversation_visible(conversation_id)
    AND (author_user_id = app.current_user_id() OR author_employee_id IS NOT NULL)
  )
  WITH CHECK (app.conversation_visible(conversation_id));
--> statement-breakpoint
CREATE POLICY conversation_messages_delete ON conversation_messages FOR DELETE TO hivemind_app
  USING (app.conversation_visible(conversation_id) AND author_user_id = app.current_user_id());
--> statement-breakpoint

ALTER TABLE conversation_reads ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY conversation_reads_own ON conversation_reads FOR ALL TO hivemind_app
  USING (user_id = app.current_user_id())
  WITH CHECK (user_id = app.current_user_id() AND app.conversation_visible(conversation_id));
