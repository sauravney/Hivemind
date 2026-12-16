CREATE TABLE "employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"title" text NOT NULL,
	"department" text NOT NULL,
	"manager_id" uuid,
	"persona" text NOT NULL,
	"playbook" text DEFAULT '' NOT NULL,
	"model_id" text,
	"tools" text[] DEFAULT '{}'::text[] NOT NULL,
	"avatar_color" text DEFAULT 'green' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_manager_id_employees_id_fk" FOREIGN KEY ("manager_id") REFERENCES "public"."employees"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "employees_workspace_name_idx" ON "employees" USING btree ("workspace_id",lower("name"));--> statement-breakpoint
CREATE INDEX "employees_workspace_manager_idx" ON "employees" USING btree ("workspace_id","manager_id");--> statement-breakpoint

-- Every member sees the company's employees; owners and admins hire, edit,
-- move, and let them go. A manager must work at the same company.
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY employees_select ON employees FOR SELECT TO hivemind_app
  USING (app.workspace_role(workspace_id) IS NOT NULL);
--> statement-breakpoint
CREATE POLICY employees_write ON employees FOR ALL TO hivemind_app
  USING (app.workspace_role(workspace_id) IN ('owner', 'admin'))
  WITH CHECK (
    app.workspace_role(workspace_id) IN ('owner', 'admin')
    AND (
      manager_id IS NULL
      OR EXISTS (
        SELECT 1 FROM employees manager
        WHERE manager.id = employees.manager_id AND manager.workspace_id = employees.workspace_id
      )
    )
  );
