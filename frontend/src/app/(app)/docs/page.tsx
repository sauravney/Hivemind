"use client";

import {
  Button,
  cn,
  Dialog,
  DialogClose,
  DialogContent,
  Spinner,
  TextField,
} from "@/components/ui";
import { NotebookText, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { FormError } from "@/components/form-error";
import { formatTime } from "@/components/conversations/message-item";
import { PartyAvatar, selectClass } from "@/components/work/party";
import { useCreateDoc, useDocs } from "@/lib/api-client/react";
import { useCurrentWorkspace } from "@/hooks/use-current-workspace";

function NewDocDialog({ workspaceId, onClose }: { workspaceId: string; onClose: () => void }) {
  const create = useCreateDoc(workspaceId);
  const router = useRouter();
  const [title, setTitle] = useState("");
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        title="New doc"
        description="You'll write it next. Everyone at the company can read and edit it."
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate(
              { title, content: "" },
              { onSuccess: (doc) => router.push(`/docs/${doc.id}?edit=1`) },
            );
          }}
        >
          <TextField
            label="Title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
            required
            autoFocus
          />
          <FormError message={create.error?.message} />
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button type="submit" loading={create.isPending} disabled={!title.trim()}>
              Create and edit
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function DocsPage() {
  const { current } = useCurrentWorkspace();
  const docs = useDocs(current?.id);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const id = useId();
  if (!current) return null;

  const all = docs.data ?? [];
  const words = query.trim().toLowerCase();
  const shown = words
    ? all.filter((doc) => `${doc.title} ${doc.excerpt}`.toLowerCase().includes(words))
    : all;

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-8 md:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Docs</h1>
          <p className="text-muted mt-2 max-w-prose">
            Plans, briefs, and notes written by you and your employees. Every save keeps a version,
            and employees can search and read every doc.
          </p>
        </div>
        <Button onClick={() => setCreating(true)} className="gap-2">
          <Plus className="size-4" aria-hidden="true" />
          New doc
        </Button>
      </div>

      {all.length ? (
        <div className="relative mt-8 max-w-sm" role="search">
          <label htmlFor={`${id}-query`} className="sr-only">
            Search docs
          </label>
          <Search
            className="text-muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            id={`${id}-query`}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by title or text"
            className={cn(selectClass, "w-full pl-9")}
          />
        </div>
      ) : null}

      <div className="mt-6">
        {docs.isPending ? (
          <Spinner label="Loading docs" />
        ) : docs.isError ? (
          <p className="text-danger text-sm">Docs couldn&apos;t be loaded. Refresh to try again.</p>
        ) : all.length === 0 ? (
          <section className="border-line rounded-2xl border border-dashed p-8 text-center">
            <h2 className="text-lg font-semibold">No docs yet</h2>
            <p className="text-muted mx-auto mt-2 max-w-md text-sm">
              Write one yourself, or ask an employee: “Write a launch brief as a doc.” They&apos;ll
              ask for your approval before saving it.
            </p>
          </section>
        ) : shown.length === 0 ? (
          <p className="text-muted text-sm" role="status">
            No docs match “{query}”.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {shown.map((doc) => (
              <li key={doc.id}>
                <Link
                  href={`/docs/${doc.id}`}
                  className="border-line hover:border-accent/50 focus-visible:outline-accent flex gap-3 rounded-2xl border p-4 transition-colors focus-visible:outline-2"
                >
                  <NotebookText className="text-muted mt-0.5 size-5 shrink-0" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate font-semibold">{doc.title}</h2>
                    {doc.excerpt ? (
                      <p className="text-muted mt-0.5 line-clamp-2 text-sm">{doc.excerpt}</p>
                    ) : null}
                    <p className="text-muted mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      {doc.updatedBy ? (
                        <span className="inline-flex items-center gap-1.5">
                          <PartyAvatar party={doc.updatedBy} />
                          {doc.updatedBy.name}
                        </span>
                      ) : null}
                      <span>
                        {doc.version > 1 ? "Edited" : "Created"} {formatTime(doc.updatedAt)}
                      </span>
                      <span>· Version {doc.version}</span>
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      {creating ? (
        <NewDocDialog workspaceId={current.id} onClose={() => setCreating(false)} />
      ) : null}
    </div>
  );
}
