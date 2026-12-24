import {
  createDocRequestSchema,
  docListQuerySchema,
  updateDocRequestSchema,
  type Doc,
  type DocSummary,
  type DocVersion,
  type DocVersionSummary,
} from "@hivemind/contracts";
import { and, desc, eq, ilike, sql } from "drizzle-orm";
import { chunkSections, sparseVector, type Ai, type VectorIndex } from "../lib/ai";
import {
  docs,
  docVersions,
  withUserContext,
  type Database,
  type DocRow,
  type Transaction,
} from "../db";
import type { EventBus } from "../lib/events";
import type { Logger } from "../lib/logger";
import { workspacesRepository } from "../repositories/workspaces.repository";
import { AppError, errors } from "../utils/errors";
import { authorColumns, loadPeople, type People, type WorkActor } from "./work.people";

const LIST_LIMIT = 500;
const EXCERPT_LENGTH = 180;
/** Docs searched at once; the search filter names each one. */
const SEARCH_SCOPE = 1_000;

const likeEscape = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Plain words from the start of a Markdown text, for lists. */
export function excerptOf(content: string): string {
  const plain = content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_`~|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > EXCERPT_LENGTH ? `${plain.slice(0, EXCERPT_LENGTH - 1).trimEnd()}…` : plain;
}

export interface DocSearchHit {
  docId: string;
  title: string;
  text: string;
  score: number;
}

/**
 * Docs: Markdown written by people and employees, versioned on every save.
 * Each saved version is indexed for search in the background, under the
 * doc's ID, next to uploaded documents.
 */
export function createDocsService({
  db,
  ai,
  index,
  events,
  logger,
}: {
  db: Database;
  ai: Ai;
  index: VectorIndex;
  events: EventBus;
  logger: Logger;
}) {
  /** Indexing work per doc, chained so saves are indexed in order. */
  const indexing = new Map<string, Promise<void>>();

  async function membership(tx: Transaction, actor: WorkActor) {
    const workspace = await workspacesRepository.findForUser(tx, actor.workspaceId, actor.userId);
    if (!workspace) throw errors.notFound("Workspace not found");
    return workspace;
  }

  async function found(tx: Transaction, actor: WorkActor, docId: string): Promise<DocRow> {
    const [row] = await tx
      .select()
      .from(docs)
      .where(and(eq(docs.workspaceId, actor.workspaceId), eq(docs.id, docId)));
    if (!row) throw errors.notFound("Doc not found");
    return row;
  }

  function toSummary(row: DocRow, people: People): DocSummary {
    return {
      id: row.id,
      title: row.title,
      version: row.version,
      excerpt: excerptOf(row.content),
      createdBy: people.party(row.createdByUserId, row.createdByEmployeeId),
      updatedBy: people.party(row.updatedByUserId, row.updatedByEmployeeId),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async function toDoc(tx: Transaction, actor: WorkActor, row: DocRow): Promise<Doc> {
    const workspace = await membership(tx, actor);
    const people = await loadPeople(tx, actor.workspaceId);
    return {
      ...toSummary(row, people),
      content: row.content,
      canDelete:
        workspace.role === "owner" ||
        workspace.role === "admin" ||
        row.createdByUserId === actor.userId,
    };
  }

  /** Indexes the doc's current text. Reads it fresh, so a later save is never undone. */
  async function indexNow(actor: WorkActor, docId: string): Promise<void> {
    const row = await withUserContext(db, actor.userId, async (tx) => {
      const [doc] = await tx.select().from(docs).where(eq(docs.id, docId));
      return doc;
    });
    if (!row) return;
    const chunks = await chunkSections([{ text: `# ${row.title}\n\n${row.content}` }]);
    const vectors = chunks.length
      ? await ai
          .embeddings({ userId: actor.userId, workspaceId: row.workspaceId, feature: "embedding" })
          .embedDocuments(chunks.map((chunk) => chunk.text))
      : [];
    await index.deleteDocument(row.workspaceId, row.id);
    if (chunks.length) {
      await index.upsert(
        chunks.map((chunk, position) => ({
          payload: {
            workspace_id: row.workspaceId,
            document_id: row.id,
            chunk_index: chunk.index,
            text: chunk.text,
            filename: row.title,
          },
          dense: vectors[position]!,
          sparse: sparseVector(chunk.text),
        })),
      );
    }
    const stillThere = await withUserContext(db, actor.userId, (tx) =>
      tx
        .update(docs)
        .set({ indexedAt: new Date(), updatedAt: row.updatedAt })
        .where(and(eq(docs.id, row.id), eq(docs.version, row.version)))
        .returning({ id: docs.id }),
    );
    if (!stillThere.length) {
      // Deleted (or saved again) meanwhile: a deleted doc mustn't stay searchable.
      const exists = await withUserContext(db, actor.userId, (tx) =>
        tx.select({ id: docs.id }).from(docs).where(eq(docs.id, row.id)),
      );
      if (!exists.length) await index.deleteDocument(row.workspaceId, row.id);
    }
  }

  function scheduleIndex(actor: WorkActor, docId: string) {
    if (!ai.isConfigured) return;
    const previous = indexing.get(docId) ?? Promise.resolve();
    const next = previous
      .then(() => indexNow(actor, docId))
      .catch((error: unknown) =>
        logger.warn({ err: error, docId }, "A doc couldn't be indexed for search"),
      )
      .finally(() => {
        if (indexing.get(docId) === next) indexing.delete(docId);
      });
    indexing.set(docId, next);
  }

  function announce(actor: WorkActor, docId: string) {
    events.publish(actor.workspaceId, { type: "doc", docId });
  }

  return {
    async list(actor: WorkActor, query: unknown = {}): Promise<DocSummary[]> {
      const { q } = docListQuerySchema.parse(query);
      return withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        const rows = await tx
          .select()
          .from(docs)
          .where(
            and(
              eq(docs.workspaceId, actor.workspaceId),
              q ? ilike(docs.title, `%${likeEscape(q)}%`) : undefined,
            ),
          )
          .orderBy(desc(docs.updatedAt))
          .limit(LIST_LIMIT);
        const people = await loadPeople(tx, actor.workspaceId);
        return rows.map((row) => toSummary(row, people));
      });
    },

    async get(actor: WorkActor, docId: string): Promise<Doc> {
      return withUserContext(db, actor.userId, async (tx) =>
        toDoc(tx, actor, await found(tx, actor, docId)),
      );
    },

    /** A doc by its exact title (ignoring case), newest first, for employees' tools. */
    async findByTitle(actor: WorkActor, title: string): Promise<Doc | undefined> {
      return withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        const [row] = await tx
          .select()
          .from(docs)
          .where(
            and(
              eq(docs.workspaceId, actor.workspaceId),
              sql`lower(${docs.title}) = lower(${title.trim()})`,
            ),
          )
          .orderBy(desc(docs.updatedAt))
          .limit(1);
        return row ? toDoc(tx, actor, row) : undefined;
      });
    },

    async create(actor: WorkActor, input: unknown): Promise<Doc> {
      const request = createDocRequestSchema.parse(input);
      const doc = await withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        const author = authorColumns(actor);
        const [row] = await tx
          .insert(docs)
          .values({
            workspaceId: actor.workspaceId,
            title: request.title,
            content: request.content,
            createdByUserId: author.userId,
            createdByEmployeeId: author.employeeId,
            updatedByUserId: author.userId,
            updatedByEmployeeId: author.employeeId,
          })
          .returning();
        await tx.insert(docVersions).values({
          docId: row!.id,
          workspaceId: actor.workspaceId,
          version: 1,
          title: row!.title,
          content: row!.content,
          authorUserId: author.userId,
          authorEmployeeId: author.employeeId,
        });
        return toDoc(tx, actor, row!);
      });
      announce(actor, doc.id);
      scheduleIndex(actor, doc.id);
      return doc;
    },

    /**
     * Saves a new version. With `baseVersion`, a change made on an older
     * version is refused rather than overwriting someone else's save.
     */
    async update(actor: WorkActor, docId: string, input: unknown): Promise<Doc> {
      const request = updateDocRequestSchema.parse(input);
      let changed = false;
      const doc = await withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        const row = await found(tx, actor, docId);
        if (request.baseVersion !== undefined && request.baseVersion !== row.version) {
          throw errors.conflict(
            "doc_changed",
            `Someone saved this doc since you opened it (now version ${row.version}). Reload to see their changes.`,
          );
        }
        const title = request.title ?? row.title;
        const content = request.content ?? row.content;
        if (title === row.title && content === row.content) return toDoc(tx, actor, row);

        const author = authorColumns(actor);
        const version = row.version + 1;
        const [updated] = await tx
          .update(docs)
          .set({
            title,
            content,
            version,
            indexedAt: null,
            updatedByUserId: author.userId,
            updatedByEmployeeId: author.employeeId,
          })
          .where(and(eq(docs.id, row.id), eq(docs.version, row.version)))
          .returning();
        if (!updated) {
          throw errors.conflict(
            "doc_changed",
            "Someone saved this doc at the same time. Try again.",
          );
        }
        await tx.insert(docVersions).values({
          docId: row.id,
          workspaceId: actor.workspaceId,
          version,
          title,
          content,
          authorUserId: author.userId,
          authorEmployeeId: author.employeeId,
        });
        changed = true;
        return toDoc(tx, actor, updated);
      });
      if (changed) {
        announce(actor, doc.id);
        scheduleIndex(actor, doc.id);
      }
      return doc;
    },

    async remove(actor: WorkActor, docId: string): Promise<void> {
      const row = await withUserContext(db, actor.userId, async (tx) => {
        const workspace = await membership(tx, actor);
        const row = await found(tx, actor, docId);
        const allowed =
          workspace.role === "owner" ||
          workspace.role === "admin" ||
          row.createdByUserId === actor.userId;
        if (!allowed) {
          throw errors.forbidden("Only whoever created the doc, owners, and admins can delete it");
        }
        await tx.delete(docs).where(eq(docs.id, row.id));
        return row;
      });
      await index
        .deleteDocument(row.workspaceId, row.id)
        .catch((error: unknown) =>
          logger.warn({ err: error, docId }, "Couldn't remove a deleted doc from search"),
        );
      announce(actor, docId);
    },

    async versions(actor: WorkActor, docId: string): Promise<DocVersionSummary[]> {
      return withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        await found(tx, actor, docId);
        const rows = await tx
          .select({
            version: docVersions.version,
            title: docVersions.title,
            authorUserId: docVersions.authorUserId,
            authorEmployeeId: docVersions.authorEmployeeId,
            characterCount: sql<number>`char_length(${docVersions.content})`,
            createdAt: docVersions.createdAt,
          })
          .from(docVersions)
          .where(eq(docVersions.docId, docId))
          .orderBy(desc(docVersions.version));
        const people = await loadPeople(tx, actor.workspaceId);
        return rows.map((row) => ({
          version: row.version,
          title: row.title,
          author: people.party(row.authorUserId, row.authorEmployeeId),
          characterCount: Number(row.characterCount),
          createdAt: row.createdAt.toISOString(),
        }));
      });
    },

    async version(actor: WorkActor, docId: string, version: number): Promise<DocVersion> {
      return withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        await found(tx, actor, docId);
        const [row] = await tx
          .select()
          .from(docVersions)
          .where(and(eq(docVersions.docId, docId), eq(docVersions.version, version)));
        if (!row) throw errors.notFound("That version doesn't exist");
        const people = await loadPeople(tx, actor.workspaceId);
        return {
          version: row.version,
          title: row.title,
          author: people.party(row.authorUserId, row.authorEmployeeId),
          characterCount: row.content.length,
          content: row.content,
          createdAt: row.createdAt.toISOString(),
        };
      });
    },

    /** Searches docs only (not uploaded documents) by meaning and keywords. */
    async search(actor: WorkActor, query: string, limit = 5): Promise<DocSearchHit[]> {
      const ids = await withUserContext(db, actor.userId, async (tx) => {
        await membership(tx, actor);
        const rows = await tx
          .select({ id: docs.id })
          .from(docs)
          .where(eq(docs.workspaceId, actor.workspaceId))
          .orderBy(desc(docs.updatedAt))
          .limit(SEARCH_SCOPE);
        return rows.map((row) => row.id);
      });
      if (!ids.length) return [];
      if (!ai.isConfigured) {
        throw new AppError(
          503,
          "ai_not_configured",
          "AI features are not configured on this server",
        );
      }
      const embeddings = ai.embeddings({
        userId: actor.userId,
        workspaceId: actor.workspaceId,
        feature: "search",
        ...(actor.requestId ? { requestId: actor.requestId } : {}),
      });
      const hits = await index.search({
        workspaceId: actor.workspaceId,
        dense: await embeddings.embedQuery(query),
        sparse: sparseVector(query),
        limit,
        documentIds: ids,
      });
      return hits.map((hit) => ({
        docId: hit.payload.document_id,
        title: hit.payload.filename,
        text: hit.payload.text,
        score: hit.score,
      }));
    },

    /** Resolves when every doc saved so far has been indexed (for tests and shutdown). */
    async idle() {
      while (indexing.size) await Promise.allSettled([...indexing.values()]);
    },
  };
}

export type DocsService = ReturnType<typeof createDocsService>;
