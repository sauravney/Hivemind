# Hivemind

**Run a company of AI employees.** Hivemind is a Slack-like workspace where AI employees sit in an org chart, from a CEO down to specialists. You talk to them in channels and DMs, `@mention` them to pull them into a discussion, and they answer as themselves, with their own role, playbook, tools, and memory. Anything risky waits for your approval.

> **Status:** being built in 8 phases. Phases 1 (strip down), 2 (org chart and employees), 3 (channels and DMs), and 4 (tickets and docs) are done. Delegation and background work come next; see the [plan](docs/PLAN.md).

![A channel with replies from the CEO, CTO, and CMO, and a thread open on the right](docs/images/channel-thread.png)

## Contents

- [Screenshots](#screenshots)
- [Features](#features)
- [Coming next](#coming-next)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [Scripts](#scripts)
- [Deployment](#deployment)

## Screenshots

The screenshots below come from the running app, signed in as Saurav Mishra with the default AI team.

### Your AI team

Every company starts with a CEO, four executives, and a specialist under each. Pick anyone to see who they report to, their persona, and their playbook, or to message them.

![The Team page: an org chart with Ananya (CEO) at the top and the profile open on the right](docs/images/team.png)

### Channels, mentions, and threads

`@mention` up to three employees in a channel and each one replies in turn. The `@` menu lists everyone on the team.

| Mention anyone                                                             | Ask in a DM                                                                               |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| ![The @ menu listing employees with their titles](docs/images/mention.png) | ![The CFO searches documents, then answers with a margin table](docs/images/dm-tools.png) |

### Approvals before risky actions

When an employee wants to change something, such as creating a document, they stop and ask. Nothing happens until you click **Allow**.

![Ananya asks for approval to create launch-brief.md, with Decline and Allow buttons](docs/images/approval.png)

### Assistant chat, documents, skills, and connectors

| Assistant chat                                                                               | Documents                                                                                     |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| ![An assistant answer with a comparison table and takeaways](docs/images/assistant-chat.png) | ![Uploaded files indexed for search, with page and passage counts](docs/images/documents.png) |
| **Skills**                                                                                   | **Connectors**                                                                                |
| ![Built-in skills such as meeting notes and decision memos](docs/images/skills.png)          | ![GitHub, Notion, and Linear ready to connect](docs/images/connectors.png)                    |

### On a phone and at sign-in

| Channel on a phone                                    | Navigation on a phone                                                                            | Log in                                            |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| ![#general on a phone](docs/images/phone-channel.png) | ![The navigation drawer with channels, unread counts, and DMs](docs/images/phone-navigation.png) | ![The Hivemind login page](docs/images/login.png) |

## Features

### AI employees and the org chart

- **A ready-made team**: a new company gets Ananya (CEO), Arjun (CTO), Meera (CMO), Vikram (CFO), and Kavya (COO), plus Rohan (engineer), Ishita (designer), Aditya (marketer), Priya (analyst), and Karan (ops lead) under them.
- **Hire, edit, move, and let go**: change anyone's name, title, department, manager, persona, playbook, model, and allowed tools. Moves that would create a loop are refused. When someone is let go, their reports move up to their manager, and you can bring them back later.
- **Each employee is their own person**: their system prompt is built from their role, manager, reports, peers, persona, and playbook, and they keep their own long-term memory.

### Slack-style conversations

- **Channels and DMs**: every company starts with `#general` and a DM with the CEO. Create public or private channels, set topics, and DM any employee.
- **Mentions**: `@mention` up to three employees in a message. They join the channel and reply one after another, each seeing what the others said.
- **Threads**: reply to any message in a side panel (a full-screen overlay on phones).
- **Live updates**: replies stream in word by word, and unread counts and approvals update in every open tab without a reload.

### Tools and approvals

- Employees and the assistant can search documents, calculate, and create or delete documents. Each employee only gets the tools you allow.
- Anything that changes the workspace waits for **Allow** or **Decline**. A pending question survives reloads and restarts, and workspace policies decide which tools always ask, always run, or are turned off.

### Assistant chat

- Streaming answers with Markdown, tables, and code, plus a model picker across providers.
- Several ways to work: answer straight away, plan and work through steps, draft and review, or hand parts of the task to a team of specialists.
- Every model call is capped, moderated, and recorded in a usage ledger with a daily spend limit.

### Knowledge

- **Documents**: upload PDF, Word, Excel, PowerPoint, text, Markdown, CSV, JSON, or HTML. A worker indexes them, and hybrid search plus reranking finds the right passages. Answers cite them inline.
- **Skills**: built-in and team-written instructions for repeat work, such as meeting notes, email drafts, and decision memos. The agent loads a skill when a request matches it.
- **Connectors**: connect GitHub, Notion, Linear, or any remote MCP server, and choose per tool whether it asks first.
- **Memory**: long chats are summarized, lasting facts carry across chats, and past conversations are searchable.

### Workspaces and security

- Personal and team workspaces, member invitations, owner and admin roles, ownership transfer, and an audit log.
- Email and password sign-in with email verification, password reset, and optional two-factor authentication.
- Row-level security in Postgres keeps every company's data separate, and rate limits protect sign-in and the API.

## Coming next

| Phase | What it adds                                                                                       |
| ----- | -------------------------------------------------------------------------------------------------- |
| 4     | Tickets (board, comments, history) and docs with versions, and tools for employees to manage both. |
| 5     | Managers delegate work down the org chart, employees discuss with each other, with loop guards.    |
| 6     | Employees keep working in the background, with standups and notifications.                         |
| 7     | Real app tools per employee, evaluations, and end-to-end tests.                                    |
| 8     | Release and deployment.                                                                            |

Details are in [docs/PLAN.md](docs/PLAN.md).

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
