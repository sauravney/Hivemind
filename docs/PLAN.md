# Hivemind: AI Company Plan

Hivemind becomes a Slack-like workspace where you run a company of AI employees. They sit in an org chart, you talk to them in channels and DMs, and they discuss with each other, create and work through tickets, and write docs. Risky actions wait for your approval.

This plan turns the existing codebase into that product in 8 phases. Each phase ends with a working app, passing checks, and one commit, so any phase can be reviewed or undone on its own.

## Decisions (defaults, change any time)

| Decision          | Default                                                                                                                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Default company   | General startup: CEO → CTO, CMO, CFO, COO → Engineer, Designer, Marketer, Analyst, Ops lead                                                                                                   |
| Employee autonomy | Act freely on tickets, comments, and drafts. Ask before creating or publishing docs, deleting anything, or touching outside apps. Each workspace can change this per tool.                    |
| Design            | Keep the current look (colours, fonts, themes, tile pattern, components). Remove a screen only when it has no use left.                                                                       |
| Cost guardrails   | Daily spend cap per workspace (exists), plus caps on agent turns per request and replies per thread                                                                                           |
| Removed           | Voice, image and video, artifacts and app builder, knowledge graph, billing, admin app, MCP server for outside clients, personal access tokens, 2FA, phone and social login, the pricing page |
| Kept for later    | MCP connectors (GitHub, Linear, Notion) so employees can work in real tools in Phase 7                                                                                                        |

## Core concepts

| Concept      | What it is                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| Company      | A workspace. Humans are members; AI employees belong to it.                                                       |
| Employee     | An AI with a name, title, department, manager, personality, model, tools, playbook (skill), and its own memory.   |
| Channel / DM | A conversation. Channels have human and AI members; DMs are you and one employee. Any message can open a thread.  |
| Ticket       | A unit of work: title, description, status, priority, owner (human or AI), parent ticket, comments, activity log. |
| Doc          | A Markdown document written by a person or an employee, with versions, searchable by employees.                   |
| Run          | One employee working on something: replying, working a ticket, or delegating. Visible live, pausable by approval. |

## What is reused

| Need                      | Existing code                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Login, companies, humans  | `backend/src/{routes,controllers,services,repositories}/{auth,users,workspaces,members}.*`                   |
| Messages and live replies | `backend/src/services/chat.*` (threads, messages, SSE streaming, agent runs)                                 |
| Employees using tools     | `backend/src/lib/ai/agent/react.ts`, tool registry, approvals that survive restarts                          |
| Managers delegating       | `backend/src/lib/ai/agent/orchestrator.ts` team mode                                                         |
| Docs and search           | `backend/src/services/documents.service.ts`, `backend/src/lib/storage`, `backend/src/workers/ingest`, Qdrant |
| Role playbooks            | `backend/src/services/skills.service.ts`                                                                     |
| Employee memory           | `backend/src/lib/memory`                                                                                     |
| Background work           | `backend/src/workers`, `backend/src/lib/queue` (BullMQ)                                                      |
| Cost control              | Usage ledger and daily spend cap in `backend/src/lib/ai`                                                     |
| Tool approval settings    | `backend/src/services/policies.service.ts`                                                                   |

---

## Phase 0: Baseline

Know the starting state so later breakage is visible.

- Install dependencies, run `pnpm typecheck`, `pnpm lint`, and the unit tests; record what passes.
- Install Docker Desktop (needed for Postgres, Redis, Qdrant, and the API integration tests).
- Run `pnpm infra:up && pnpm db:migrate && pnpm dev` and confirm login and chat work.

**Done when:** the baseline results are written down and the app runs locally.

## Phase 1: Strip down

Remove everything outside the product, keep everything above.

- **Apps:** delete `apps/voice`, `apps/admin`, `apps/mcp-server`.
- **Packages:** delete `packages/graph`, `packages/evals` (re-added in Phase 7 for agent behaviour).
- **API modules:** delete `voice`, `media`, `billing`, `admin`, `graph`, `oauth`, `access-tokens`; in `auth`, remove `two-factor`, `phone`, `social` and their routes. Unwire them in `apps/api/src/app.ts`.
- **Chat:** remove media, voice, artifact, and graph tools and code paths from `chat.tools.ts`, `chat.stream.ts`, `chat.service.ts`. Let team-mode workers run without tools (today `orchestrator.ts` drops a worker that has none).
- **Worker:** remove video and media jobs; keep document ingestion and memory jobs.
- **Contracts and api-client:** remove schemas, endpoints, and hooks for the deleted modules.
- **Web:** remove gallery, voice, artifacts, app runtime, billing and plan, access tokens, 2FA, phone and social sign-in, the pricing page. Keep the design, layout, and the other marketing pages (their wording is updated in Phase 8).
- **Database:** unused tables stay for now. Dropping them means rewriting the `app.run_maintenance` and `app.reset_unverified_account` SQL functions, which needs a real Postgres to test, so it moves to Phase 2.
- **Infra:** remove LiveKit, Neo4j, and the admin, voice, and MCP services from Docker Compose, Caddy, deploy and build scripts, CI smoke test, and env examples.
- **Docs:** update README and ARCHITECTURE to the new scope.

**Done when:** typecheck, lint, and tests pass; login and chat with the team mode still work.

## Phase 2: Org chart and employees

- **Database cleanup (from Phase 1):** drop the billing, voice, media, OAuth server, access token, social and phone sign-in tables, and update the two SQL functions that reference them; test against Postgres.
- **Database:** `employees` table: workspace, name, title, department, manager (self-reference), persona, model, allowed tools, playbook skill, avatar colour, active flag. Row-level security like every other table.
- **Seed:** creating a company adds the default org (see Decisions) with written personas and playbooks for each role.
- **API:** `employees` module: list, get, create ("hire"), update, deactivate ("let go"), move under another manager. Prevent cycles in the hierarchy.
- **Agent profile:** build each employee's system prompt from persona, title, manager, direct reports, playbook, and the company context.
- **Memory:** scope long-term memory per employee, so each one remembers its own work.
- **Web:** Org chart page (tree), employee profile panel, hire and edit form.

**Done when:** a new company shows the default org chart; employees can be hired, edited, moved, and let go; tests cover the hierarchy rules.

## Phase 3: Slack-style conversations

- **Database:** evolve chat threads into `conversations` (kind: channel or DM, name, topic, private flag) with `conversation_members` (human or employee); messages gain author type (human or employee), author employee, and parent message for threads.
- **Reply engine:** when a message is a DM to an employee or `@mentions` one, that employee runs (ReAct agent with its profile and tools) and replies as itself. Several mentions run several employees.
- **Live updates:** a workspace event stream (SSE backed by Redis pub/sub) so messages from employees, ticket changes, and approvals appear without a reload, in every open tab.
- **Web:** Slack layout: sidebar (company, channels, DMs, unread counts), message pane with Markdown, thread side panel, `@` autocomplete for employees and people, approval cards inline, mobile drawer.
- **Defaults:** each company starts with `#general` and a DM with the CEO.

**Done when:** you can create channels, DM an employee, mention several employees in a channel, reply in threads, and see replies arrive live.

## Phase 4: Tickets and docs

- **Database:** `tickets` (number per company, title, description, status, priority, owner, reporter, parent, due date, linked conversation), `ticket_comments`, `ticket_events` (activity log). Docs: Markdown docs stored in Postgres with `doc_versions`, indexed for search through the existing pipeline.
- **API:** tickets and docs modules with list, filter, create, update, comment, and history.
- **Employee tools:** `create_ticket`, `update_ticket`, `comment_on_ticket`, `assign_ticket`, `list_tickets`, `create_doc`, `edit_doc`, `search_docs`, `read_doc`. Approval defaults per Decisions, editable in policies.
- **Web:** ticket board (To do, In progress, Review, Done) with drag and filters, ticket detail panel, docs list and editor with version history, rich links to tickets and docs inside messages.

**Done when:** an employee asked in chat creates a ticket and a doc (after approval), both appear live, and a human can edit either.

## Phase 5: Delegation and discussion

- **Delegation:** managers break work into tickets and assign them only to their direct reports (escalate to their own manager when stuck), using the team orchestrator driven by the org chart.
- **Discussion:** employees mention each other in threads to ask, challenge, or hand off ("@CFO this budget assumes…"). Each mention triggers one reply.
- **Guardrails:** max agent turns per request, max employee replies per thread, loop detection (same pair going back and forth), all within the daily spend cap. When a limit is hit, the employee says so and asks you.
- **Visibility:** each run shows its steps live (who is working on what), and every ticket links to the conversation that created it.

**Done when:** "@CEO plan our product launch" produces tickets assigned down the org chart, a short discussion between employees, and a summary back to you, without runaway loops.

## Phase 6: Background work

- **Worker runs:** move employee runs to the worker (one BullMQ job per run) so work continues after you close the tab; the API only starts runs and streams their events.
- **Ticket pickup:** an assigned ticket queues a run for its owner; the employee works it, comments progress, moves its status, and hands to review.
- **Approvals:** a run waiting for approval pauses; Allow or Decline resumes it in the worker.
- **Standup:** a daily summary per company in `#general`: done, in progress, blocked.
- **Notifications:** unread badges and a mentions/approvals inbox.

**Done when:** assigning a ticket to an employee gets it worked to Review with no browser open, and approvals resume correctly after a restart.

## Phase 7: Real tools and quality

- **Connectors:** per-employee access to MCP connectors (for example Engineer → GitHub, PM → Linear), with approvals.
- **Evals:** bring back an evals package for agent behaviour: stays in role, delegates down, respects approvals, ends discussions.
- **Tests:** end-to-end browser tests for the main flows (org chart, DM, mention, ticket board, docs, approvals).

**Done when:** an employee can open a real GitHub issue after approval, and evals and end-to-end tests pass in CI.

## Phase 8: Release

- Rewrite README, ARCHITECTURE, and DECISIONS for the new product; new screenshots.
- Production config: your own domain, email sender, env examples, deploy to AWS with the existing pipeline.
- Full check run and a live smoke test.

**Done when:** it's live on your domain and all checks pass.

---

## Progress

| Phase | Name                      | Status                                                         |
| ----- | ------------------------- | -------------------------------------------------------------- |
| 0     | Baseline                  | Done                                                           |
| 1     | Strip down                | Done (unused database tables are dropped in Phase 2's cleanup) |
| 2     | Org chart and employees   | Not started                                                    |
| 3     | Slack-style conversations | Not started                                                    |
| 4     | Tickets and docs          | Not started                                                    |
| 5     | Delegation and discussion | Not started                                                    |
| 6     | Background work           | Not started                                                    |
| 7     | Real tools and quality    | Not started                                                    |
| 8     | Release                   | Not started                                                    |
