import { z } from "zod";
import { partySchema } from "./tickets";

/** A Markdown doc written by a person or an employee, shared with the company. */
export const docSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  /** Goes up by one with every saved change. */
  version: z.number().int().min(1),
  /** The start of the text, for lists. */
  excerpt: z.string(),
  createdBy: partySchema.nullable(),
  updatedBy: partySchema.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const docSchema = docSummarySchema.extend({
  content: z.string(),
  /** Whether you can delete it: whoever created it, owners, and admins. */
  canDelete: z.boolean(),
});

export const docVersionSummarySchema = z.object({
  version: z.number().int().min(1),
  title: z.string(),
  author: partySchema.nullable(),
  characterCount: z.number().int().min(0),
  createdAt: z.iso.datetime(),
});

export const docVersionSchema = docVersionSummarySchema.extend({ content: z.string() });

export const docListResponseSchema = z.object({ docs: z.array(docSummarySchema) });
export const docVersionListResponseSchema = z.object({
  versions: z.array(docVersionSummarySchema),
});

/** Most characters in one doc. */
export const MAX_DOC_CHARACTERS = 200_000;

const title = z
  .string()
  .trim()
  .min(1, "Give the doc a title")
  .max(200, "Keep the title under 200 characters");
const content = z
  .string()
  .max(MAX_DOC_CHARACTERS, "Keep the doc under 200,000 characters");

export const createDocRequestSchema = z.object({
  title,
  content: content.default(""),
});

export const updateDocRequestSchema = z
  .object({
    title,
    content,
    /**
     * The version the change was made on. When someone saved in between,
     * the update is refused instead of overwriting their work.
     */
    baseVersion: z.number().int().min(1),
  })
  .partial()
  .refine((value) => value.title !== undefined || value.content !== undefined, "Nothing to change");

export const docListQuerySchema = z.object({
  /** Words in the title. */
  q: z.string().trim().max(200).optional(),
});

export const docParamsSchema = z.object({
  workspaceId: z.uuid("Invalid workspace ID"),
  docId: z.uuid("Invalid doc ID"),
});

export const docVersionParamsSchema = docParamsSchema.extend({
  version: z.coerce.number().int().min(1),
});

export type DocSummary = z.infer<typeof docSummarySchema>;
export type Doc = z.infer<typeof docSchema>;
export type DocVersionSummary = z.infer<typeof docVersionSummarySchema>;
export type DocVersion = z.infer<typeof docVersionSchema>;
export type CreateDocRequest = z.input<typeof createDocRequestSchema>;
export type UpdateDocRequest = z.infer<typeof updateDocRequestSchema>;
