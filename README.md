# Hivemind

Run a company of AI employees. Hivemind is becoming a Slack-like workspace where AI employees sit in an org chart, talk with you in channels and DMs, discuss with each other, create and work through tickets, and write docs. Anything risky waits for your approval.

> **Status:** being rebuilt from an AI team workspace into the AI company product, in 8 phases. Phases 1 (strip down), 2 (org chart and employees), and 3 (channels and DMs) are done; see the [plan](docs/PLAN.md).

## Screenshots

| Log in                                                              | Workspace (desktop)                                                             | Navigation (phone)                                                 |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| ![Login page with the Hivemind tile pattern](docs/images/login.png) | ![A streamed chat reply with Markdown, a table, and code](docs/images/chat.png) | ![Navigation drawer on a phone](docs/images/mobile-navigation.png) |

## What it does today

- **Run a team of AI employees**: every company starts with a CEO, CTO, CMO, CFO, COO, and a specialist under each, shown as an org chart. Hire, edit, move, and let people go; each has a persona, a playbook, allowed tools, and their own memory.
- **Talk to them like in Slack**: every company starts with `#general` and a DM with the CEO. Create channels, DM any employee, `@mention` up to three in a message, and reply in threads. Employees answer as themselves with their own tools and memory, ask before risky actions, and replies, unread counts, and approvals arrive live in every open tab.
- **Chat** with streaming answers and a model picker across providers, with every model call capped, moderated, and recorded in a usage ledger.
- **Answer from your documents**: uploads go straight to S3, a worker indexes them, and hybrid search plus reranking finds the passages. Answers cite them inline.
- **Use tools and ask first**: the assistant searches documents, calculates, and creates or deletes documents. Anything that changes the workspace waits for Allow or Decline, and a pending question survives reloads and restarts.
- **Work as a team**: answer straight away, plan and work through steps, draft and review, or hand parts of the task to a team of specialists, including advisors that only think and give no tool calls.
- **Use skills**: built-in and team-written instructions for repeat work that the agent loads when a request matches.
- **Connect your apps through MCP**: GitHub, Notion, Linear, or any remote MCP server, with per-tool approval choices.
- **Remember context**: long chats are summarized, lasting facts carry across chats, and past conversations are searchable.

## Coming next

Tickets and docs, delegation down the org chart, and employees that keep working in the background. The order and details are in [docs/PLAN.md](docs/PLAN.md).

## Architecture

```mermaid
flowchart TB
  web["Web app<br/>Next.js"] -- "REST + SSE" --> api["API<br/>Express 5"]
  web -- "presigned upload" --> s3["S3 + SQS"]
  s3 -- "upload event" --> worker["Worker<br/>BullMQ"]
  api -- "jobs" --> worker
  api --> shared
  worker --> shared
  subgraph shared["Shared services"]
    gateway["Vercel AI Gateway"]
    data["Postgres · Qdrant · Redis"]
    apps["Connected apps"]
  end
```

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · Key choices and why: [docs/DECISIONS.md](docs/DECISIONS.md)

## Tech stack

| Area           | Choice                                                                               |
| -------------- | ------------------------------------------------------------------------------------ |
| Repo           | frontend/ + backend/ + shared/, pnpm workspaces, Turborepo, TypeScript (strict, ESM) |
| Frontend       | Next.js, React, Tailwind CSS, TanStack Query, Zustand                                |
| Backend        | Express 5, Zod, Drizzle ORM                                                          |
| AI             | LangChain, LangGraph, Vercel AI Gateway, AI SDK                                      |
| Data           | PostgreSQL, Qdrant, Redis (cache and queue), S3                                      |
| Jobs           | BullMQ, SQS                                                                          |
| Quality        | Vitest, Supertest, Playwright, ESLint, Prettier, GitHub Actions                      |
| Infrastructure | Docker, Amazon ECR, EC2                                                              |

## Repository layout

```text
frontend/                Next.js user app (@hivemind/frontend)
  src/app/               Routes: (marketing) public pages, (app) the signed-in app
  src/components/        Feature components; ui/ is the UI kit
  src/hooks/             React hooks
  src/lib/               Stores, helpers, api-client/ (axios, SSE, query hooks)
  e2e/                   Playwright tests
backend/                 Express 5 API and worker (@hivemind/backend)
  src/server.ts          API entry point
  src/worker.ts          Worker entry point (BullMQ jobs, SQS upload events)
  src/config/            Env loading and validation, app config, Redis clients
  src/routes/            One router per feature
  src/controllers/       Request in, response out
  src/services/          Business logic
  src/repositories/      Database access
  src/middlewares/       Auth, rate limits, logging, errors
  src/utils/             Errors, mailer, audit, tokens, passwords
  src/db/                Drizzle schema and database client
  src/workers/           Job processors and upload ingestion
  src/lib/               ai, memory, queue, storage, mcp, logger
  src/scripts/           migrate, grant-admin
  migrations/            SQL migrations
  tests/                 API integration tests
shared/contracts/        Zod schemas shared by frontend and backend (@hivemind/contracts)
infra/docker/            Dockerfiles and local data services
infra/deploy/            Production Compose stack, Caddy, deploy script
infra/aws/               AWS setup guide, IAM policies, EC2 bootstrap
docs/                    Plan, architecture, decisions, roadmap, backlog
```

## Getting started

**Requirements:** Node.js 22.12 or later (24 recommended), pnpm 10, Docker.

```bash
pnpm install
cp .env.example .env
pnpm infra:up        # Postgres, Redis x2, Qdrant, S3 and SQS emulators
pnpm db:migrate      # apply migrations and set up the app database role
pnpm dev             # frontend :3000, api :4000, worker
```

AI features need an [AI Gateway](https://vercel.com/ai-gateway) key in `AI_GATEWAY_API_KEY`. To work offline, run the mock gateway and point the API at it:

```bash
pnpm mock-gateway   # then set AI_GATEWAY_API_KEY=mock and AI_GATEWAY_URL=http://127.0.0.1:4300/v1
```

Check that everything is connected:

```bash
curl localhost:4000/health/ready
```

## Scripts

| Command                                | What it does                                     |
| -------------------------------------- | ------------------------------------------------ |
| `pnpm dev`                             | Run every app in watch mode                      |
| `pnpm build`                           | Build every app                                  |
| `pnpm check`                           | Lint, format check, typecheck, and tests         |
| `pnpm test`                            | Run all tests                                    |
| `pnpm test:e2e`                        | Run browser tests on desktop and phone viewports |
| `pnpm infra:up`                        | Start local data services and wait until healthy |
| `pnpm infra:down`                      | Stop local data services                         |
| `pnpm db:generate` / `pnpm db:migrate` | Create and apply database migrations             |

## Deployment

Pushes to `main` that pass CI deploy automatically to AWS: images go to ECR and run on EC2 with Docker Compose, behind Caddy with automatic HTTPS. Every pull request also builds the production images and boots the full stack in CI. One-time setup: [infra/aws/README.md](infra/aws/README.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).
