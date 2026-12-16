import {
  BookOpenCheck,
  Brain,
  Cable,
  Hash,
  type LucideIcon,
  MessageSquareText,
  Network,
  ShieldCheck,
  ShieldQuestion,
  Sparkles,
  Users,
} from "lucide-react";
import type { AvatarColor } from "@hivemind/contracts";
import type { ScreenshotName } from "./screenshot";

export interface Feature {
  id: string;
  /** A short name for lists of features. */
  nav: string;
  icon: LucideIcon;
  title: string;
  summary: string;
  points: readonly string[];
  /** A screenshot of the feature in the running app, if there is one. */
  screenshot?: ScreenshotName;
}

/** What Hivemind does, shared by the home and features pages. Mirrors the README. */
export const FEATURES: readonly Feature[] = [
  {
    id: "employees",
    nav: "AI employees",
    icon: Network,
    title: "A company of AI employees",
    summary:
      "Every company starts with a CEO, four executives, and a specialist under each. Pick anyone to see who they report to, their persona, and their playbook, or to message them.",
    points: [
      "A ready-made team: Ananya (CEO), Arjun (CTO), Meera (CMO), Vikram (CFO), and Kavya (COO), with a specialist under each",
      "Hire, edit, move, and let go: name, title, manager, persona, playbook, model, and tools",
      "Moves that would create a loop are refused, and anyone let go can be brought back",
      "Each employee answers as themselves and keeps their own long-term memory",
    ],
    screenshot: "team",
  },
  {
    id: "conversations",
    nav: "Channels and DMs",
    icon: Hash,
    title: "Channels, mentions, and threads",
    summary:
      "Talk to your team the way you talk to people. @mention up to three employees in a channel and each one replies in turn, seeing what the others said.",
    points: [
      "Every company starts with #general and a DM with the CEO",
      "Public and private channels with topics, and a DM with any employee",
      "Reply to any message in a thread beside the conversation",
      "Replies stream in word by word, and unread counts update in every tab",
    ],
    screenshot: "mention",
  },
  {
    id: "approvals",
    nav: "Tools and approvals",
    icon: ShieldQuestion,
    title: "Nothing risky without your Allow",
    summary:
      "Employees search documents, calculate, and create or delete documents. When one wants to change something, they stop and ask, and nothing happens until you click Allow.",
    points: [
      "Each employee only gets the tools you allow",
      "A pending question survives reloads and restarts",
      "Workspace policies decide which tools always ask, always run, or are off",
    ],
    screenshot: "approval",
  },
  {
    id: "assistant",
    nav: "Assistant chat",
    icon: MessageSquareText,
    title: "An assistant for everything else",
    summary:
      "A private chat with streaming answers in Markdown, tables, and code, and a model picker across providers.",
    points: [
      "Answer straight away, plan through steps, draft and review, or hand parts to specialists",
      "Every model call is capped, moderated, and recorded",
      "A daily spend limit keeps costs predictable",
    ],
    screenshot: "assistantChat",
  },
  {
    id: "documents",
    nav: "Documents",
    icon: BookOpenCheck,
    title: "Answers from your documents",
    summary:
      "Upload PDFs, Word, Excel, PowerPoint, Markdown, CSV, and more. Hybrid search and reranking find the right passages, and answers cite them inline.",
    points: [
      "Files are indexed in the background, with page and passage counts",
      "Employees search them before they answer",
      "Every citation opens the passage it came from",
    ],
    screenshot: "documents",
  },
  {
    id: "skills",
    nav: "Skills",
    icon: Sparkles,
    title: "Skills for repeat work",
    summary:
      "Built-in and team-written instructions for meeting notes, email drafts, decision memos, and more, loaded when a request matches.",
    points: [
      "Write a skill once, and the whole team gets it",
      "The right skill is picked for each request",
      "Edit or turn off any skill",
    ],
    screenshot: "skills",
  },
  {
    id: "connectors",
    nav: "Connected apps",
    icon: Cable,
    title: "Your apps, connected through MCP",
    summary:
      "Connect GitHub, Notion, Linear, or any remote MCP server, and choose per tool whether it asks first.",
    points: [
      "Sign in to each app with OAuth or a token",
      "Per-tool choices: always allow, ask first, or off",
    ],
    screenshot: "connectors",
  },
  {
    id: "memory",
    nav: "Memory",
    icon: Brain,
    title: "Memory that carries over",
    summary:
      "Long chats are summarized, lasting facts carry across chats, and past conversations are searchable.",
    points: [
      "Each employee remembers their own work",
      "See, edit, and delete what's remembered",
      "Switch memory off whenever you like",
    ],
  },
  {
    id: "teams",
    nav: "Workspaces",
    icon: Users,
    title: "Built for your real team too",
    summary:
      "Personal and team workspaces, member invitations, owner and admin roles, ownership transfer, and an audit log.",
    points: [
      "Owners and admins hire, edit, and let go; everyone can talk to the team",
      "Invite people by email",
      "An audit log of who did what",
    ],
  },
  {
    id: "security",
    nav: "Security",
    icon: ShieldCheck,
    title: "Private by design",
    summary:
      "Row-level security in Postgres keeps every company's data separate, and rate limits protect sign-in and the API.",
    points: [
      "Email verification, password reset, and optional two-factor sign-in",
      "Documents and tool results are treated as data, never as instructions",
      "Moderation and spend caps on every model call",
    ],
  },
];

interface TeamMember {
  name: string;
  title: string;
  color: AvatarColor;
}

/** The team every new company starts with (backend/src/services/employees.defaults.ts). */
export const DEFAULT_TEAM: {
  ceo: TeamMember;
  executives: readonly (TeamMember & { reports: readonly TeamMember[] })[];
} = {
  ceo: { name: "Ananya", title: "Chief Executive Officer", color: "green" },
  executives: [
    {
      name: "Arjun",
      title: "Chief Technology Officer",
      color: "blue",
      reports: [
        { name: "Rohan", title: "Software Engineer", color: "teal" },
        { name: "Ishita", title: "Product Designer", color: "orange" },
      ],
    },
    {
      name: "Meera",
      title: "Chief Marketing Officer",
      color: "rose",
      reports: [{ name: "Aditya", title: "Growth Marketer", color: "rose" }],
    },
    {
      name: "Vikram",
      title: "Chief Financial Officer",
      color: "amber",
      reports: [{ name: "Priya", title: "Financial Analyst", color: "amber" }],
    },
    {
      name: "Kavya",
      title: "Chief Operating Officer",
      color: "violet",
      reports: [{ name: "Karan", title: "Operations Lead", color: "slate" }],
    },
  ],
};
