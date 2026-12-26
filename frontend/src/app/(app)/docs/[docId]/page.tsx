"use client";

import { MAX_DOC_CHARACTERS, type Doc } from "@hivemind/contracts";
import { Button, cn, Dialog, DialogClose, DialogContent, Spinner } from "@/components/ui";
import { ArrowLeft, Eye, History, Pencil, RotateCcw, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useId, useState } from "react";
import { FormError } from "@/components/form-error";
import { Markdown } from "@/components/chat/markdown";
import { formatTime } from "@/components/conversations/message-item";
import { PartyAvatar } from "@/components/work/party";
import {
  useDeleteDoc,
  useDoc,
  useDocVersion,
  useDocVersions,
  useUpdateDoc,
} from "@/lib/api-client/react";
import { useCurrentWorkspace } from "@/hooks/use-current-workspace";

function Editor({
  workspaceId,
  doc,
  onDone,
}: {
  workspaceId: string;
  doc: Doc;
  onDone: () => void;
}) {
  const update = useUpdateDoc(workspaceId, doc.id);
  // The version editing started from: a save on top of someone else's is refused.
  const [base] = useState(doc.version);
  const [title, setTitle] = useState(doc.title);
  const [content, setContent] = useState(doc.content);
  const [preview, setPreview] = useState(false);
  const id = useId();
  const changed = title !== doc.title || content !== doc.content;
  const newer = doc.version > base;

  useEffect(() => {
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  const save = () =>
    update.mutate({ title: title.trim(), content, baseVersion: base }, { onSuccess: onDone });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      onKeyDown={(event) => {
        if (event.key === "s" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          save();
        }
      }}
    >
      <label htmlFor={`${id}-title`} className="sr-only">
        Title
      </label>
      <input
        id={`${id}-title`}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        maxLength={200}
        required
        className="font-display border-line focus:border-accent focus:outline-accent/25 rounded-lg border px-3 py-2 text-2xl font-semibold focus:outline-2"
      />
      {newer ? (
        <FormError
          message={`${doc.updatedBy?.name ?? "Someone"} saved version ${doc.version} while you were editing. Saving now would be refused; copy your changes, then cancel to see theirs.`}
        />
      ) : null}
      <div className="flex items-center gap-1" role="tablist" aria-label="Editor mode">
        <Button
          type="button"
          role="tab"
          aria-selected={!preview}
          variant={preview ? "ghost" : "secondary"}
          size="sm"
          className="gap-1.5"
          onClick={() => setPreview(false)}
        >
          <Pencil className="size-3.5" aria-hidden="true" />
          Write
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={preview}
          variant={preview ? "secondary" : "ghost"}
          size="sm"
          className="gap-1.5"
          onClick={() => setPreview(true)}
        >
          <Eye className="size-3.5" aria-hidden="true" />
          Preview
        </Button>
        <span className="text-muted ml-auto text-xs">
          {content.length.toLocaleString()} / {MAX_DOC_CHARACTERS.toLocaleString()}
        </span>
      </div>
      {preview ? (
        <div className="border-line min-h-80 rounded-lg border p-4">
          {content.trim() ? (
            <Markdown text={content} />
          ) : (
            <p className="text-muted">Nothing yet.</p>
          )}
        </div>
      ) : (
        <>
          <label htmlFor={`${id}-content`} className="sr-only">
            Content (Markdown)
          </label>
          <textarea
            id={`${id}-content`}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            maxLength={MAX_DOC_CHARACTERS}
            rows={22}
            autoFocus
            placeholder="Write in Markdown: # headings, - lists, **bold**, tables…"
            className="border-line bg-surface focus:border-accent focus:outline-accent/25 min-h-80 rounded-lg border px-4 py-3 font-mono text-sm leading-relaxed focus:outline-2"
          />
        </>
      )}
      <FormError message={update.error?.message} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={update.isPending} disabled={!changed || !title.trim()}>
          Save version {base + 1}
        </Button>
      </div>
    </form>
  );
}

function VersionHistory({
  workspaceId,
  doc,
  selected,
  onSelect,
  onClose,
}: {
  workspaceId: string;
  doc: Doc;
  selected: number | undefined;
  onSelect: (version: number | undefined) => void;
  onClose: () => void;
}) {
  const versions = useDocVersions(workspaceId, doc.id);
  return (
    <aside
      aria-label="Version history"
      className="border-line bg-surface rounded-2xl border p-4 lg:sticky lg:top-6"
    >
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">History</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close history"
          className="text-muted hover:text-ink hover:bg-ink/6 focus-visible:outline-accent flex size-8 items-center justify-center rounded-lg focus-visible:outline-2"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      {versions.isPending ? (
        <Spinner label="Loading versions" />
      ) : (
        <ol className="mt-3 flex flex-col gap-1">
          {(versions.data ?? []).map((version) => {
            const isCurrent = version.version === doc.version;
            const active = isCurrent ? selected === undefined : selected === version.version;
            return (
              <li key={version.version}>
                <button
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick={() => onSelect(isCurrent ? undefined : version.version)}
                  className={cn(
                    "hover:bg-ink/4 focus-visible:outline-accent flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left focus-visible:outline-2",
                    active && "bg-ink/8",
                  )}
                >
                  {version.author ? <PartyAvatar party={version.author} /> : null}
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">
                      Version {version.version}
                      {isCurrent ? <span className="text-accent"> · current</span> : null}
                    </span>
                    <span className="text-muted block truncate text-xs">
                      {version.author?.name ?? "Someone"} · {formatTime(version.createdAt)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </aside>
  );
}

function DocView() {
  const { docId } = useParams<{ docId: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const { current } = useCurrentWorkspace();
  const query = useDoc(current?.id, docId);
  const remove = useDeleteDoc(current?.id ?? "");
  const restore = useUpdateDoc(current?.id ?? "", docId);
  const [editing, setEditing] = useState(params.get("edit") === "1");
  const [showHistory, setShowHistory] = useState(false);
  const [viewing, setViewing] = useState<number>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const old = useDocVersion(current?.id, docId, viewing);
  if (!current) return null;

  if (query.isPending) {
    return (
      <div className="px-4 py-12 sm:px-8">
        <Spinner label="Loading the doc" />
      </div>
    );
  }
  const doc = query.data;
  if (!doc) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-8">
        <p className="text-danger text-sm">
          This doc couldn&apos;t be loaded. It may have been deleted.
        </p>
        <Link
          href="/docs"
          className="text-accent mt-3 inline-block text-sm font-medium hover:underline"
        >
          Back to docs
        </Link>
      </div>
    );
  }

  const shown = viewing && old.data ? old.data : undefined;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 md:py-10">
      <Link
        href="/docs"
        className="text-muted hover:text-ink inline-flex items-center gap-1.5 text-sm font-medium"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Docs
      </Link>

      <div
        className={cn(
          "mt-4 grid items-start gap-8",
          showHistory && !editing && "lg:grid-cols-[minmax(0,1fr)_18rem]",
        )}
      >
        <article className="min-w-0">
          {editing ? (
            <Editor
              key={doc.id}
              workspaceId={current.id}
              doc={doc}
              onDone={() => {
                setEditing(false);
                router.replace(`/docs/${doc.id}`, { scroll: false });
              }}
            />
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="text-3xl font-semibold tracking-tight [overflow-wrap:anywhere]">
                    {shown ? shown.title : doc.title}
                  </h1>
                  <p className="text-muted mt-1 flex flex-wrap items-center gap-x-2 text-sm">
                    {shown ? (
                      <>
                        Version {shown.version} by {shown.author?.name ?? "someone"},{" "}
                        {formatTime(shown.createdAt)}
                      </>
                    ) : (
                      <>
                        Version {doc.version}
                        {doc.updatedBy
                          ? ` · ${doc.version > 1 ? "edited" : "written"} by ${doc.updatedBy.name}`
                          : ""}{" "}
                        · {formatTime(doc.updatedAt)}
                      </>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="gap-1.5"
                    aria-pressed={showHistory}
                    onClick={() => {
                      setShowHistory(!showHistory);
                      setViewing(undefined);
                    }}
                  >
                    <History className="size-4" aria-hidden="true" />
                    History
                  </Button>
                  {!shown ? (
                    <Button size="sm" className="gap-1.5" onClick={() => setEditing(true)}>
                      <Pencil className="size-4" aria-hidden="true" />
                      Edit
                    </Button>
                  ) : null}
                </div>
              </div>

              {shown ? (
                <div className="border-accent/30 bg-accent/6 mt-5 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm">
                  <span className="flex-1">
                    You&apos;re looking at an earlier version. Restoring it saves it as version{" "}
                    {doc.version + 1}; nothing is lost.
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => setViewing(undefined)}>
                    Back to current
                  </Button>
                  <Button
                    size="sm"
                    className="gap-1.5"
                    loading={restore.isPending}
                    onClick={() =>
                      restore.mutate(
                        { title: shown.title, content: shown.content, baseVersion: doc.version },
                        { onSuccess: () => setViewing(undefined) },
                      )
                    }
                  >
                    <RotateCcw className="size-4" aria-hidden="true" />
                    Restore
                  </Button>
                  <FormError message={restore.error?.message} />
                </div>
              ) : null}

              <div className="mt-6">
                {viewing && old.isPending ? (
                  <Spinner label="Loading that version" />
                ) : (shown?.content ?? doc.content).trim() ? (
                  <Markdown text={shown?.content ?? doc.content} />
                ) : (
                  <p className="text-muted">
                    This doc is empty.{" "}
                    <button
                      type="button"
                      className="text-accent font-medium hover:underline"
                      onClick={() => setEditing(true)}
                    >
                      Start writing
                    </button>
                  </p>
                )}
              </div>

              {doc.canDelete && !shown ? (
                <div className="border-line mt-10 border-t pt-4">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-danger gap-1.5"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                    Delete doc
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </article>

        {showHistory && !editing ? (
          <VersionHistory
            workspaceId={current.id}
            doc={doc}
            selected={viewing}
            onSelect={setViewing}
            onClose={() => {
              setShowHistory(false);
              setViewing(undefined);
            }}
          />
        ) : null}
      </div>

      <Dialog
        open={confirmDelete}
        onOpenChange={(open) => {
          setConfirmDelete(open);
          if (!open) remove.reset();
        }}
      >
        <DialogContent
          title={`Delete “${doc.title}”?`}
          description="Every version goes, and employees can no longer find it. This can't be undone."
        >
          <FormError message={remove.error?.message} />
          <div className="mt-6 flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() => remove.mutate(doc.id, { onSuccess: () => router.push("/docs") })}
            >
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function DocPage() {
  return (
    <Suspense fallback={<Spinner label="Loading the doc" />}>
      <DocView />
    </Suspense>
  );
}
