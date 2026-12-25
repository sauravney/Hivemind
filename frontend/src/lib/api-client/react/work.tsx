"use client";

import type {
  CreateDocRequest,
  CreateTicketRequest,
  Doc,
  DocSummary,
  Ticket,
  TicketSummary,
  UpdateDocRequest,
  UpdateTicketRequest,
} from "@hivemind/contracts";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { ApiClientError } from "../errors";
import { useApi } from "./index";

export const workKeys = {
  tickets: (workspaceId: string) => ["workspaces", workspaceId, "tickets"] as const,
  ticket: (workspaceId: string, ticketId: string) =>
    ["workspaces", workspaceId, "tickets", ticketId] as const,
  docs: (workspaceId: string) => ["workspaces", workspaceId, "docs"] as const,
  doc: (workspaceId: string, docId: string) => ["workspaces", workspaceId, "docs", docId] as const,
  docVersions: (workspaceId: string, docId: string) =>
    ["workspaces", workspaceId, "docs", docId, "versions"] as const,
  docVersion: (workspaceId: string, docId: string, version: number) =>
    ["workspaces", workspaceId, "docs", docId, "versions", version] as const,
};

/** Every ticket in the company; the board filters them in the browser. */
export function useTickets(workspaceId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: workKeys.tickets(workspaceId ?? "none"),
    queryFn: () => api.tickets.list(workspaceId!),
    enabled: Boolean(workspaceId),
  });
}

export function useTicket(workspaceId: string | undefined, ticketId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: workKeys.ticket(workspaceId ?? "none", ticketId ?? "none"),
    queryFn: () => api.tickets.get(workspaceId!, ticketId!),
    enabled: Boolean(workspaceId && ticketId),
  });
}

/** Puts a saved ticket in the caches straight away; the list refetches for counts. */
function storeTicket(queryClient: QueryClient, workspaceId: string, ticket: Ticket) {
  queryClient.setQueryData(workKeys.ticket(workspaceId, ticket.id), ticket);
  queryClient.setQueryData<TicketSummary[]>(workKeys.tickets(workspaceId), (list) => {
    if (!list) return list;
    const {
      description: _d,
      parent: _p,
      children: _c,
      comments: _m,
      events: _e,
      ...summary
    } = ticket;
    void [_d, _p, _c, _m, _e];
    const without = list.filter((item) => item.id !== ticket.id);
    return [summary, ...without];
  });
}

export function useCreateTicket(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<Ticket, ApiClientError, CreateTicketRequest>({
    mutationFn: (input) => api.tickets.create(workspaceId, input),
    onSuccess: (ticket) => storeTicket(queryClient, workspaceId, ticket),
  });
}

/**
 * Changes a ticket. The board moves it at once (dragging a card shouldn't
 * wait for the server) and puts it back if the change fails.
 */
export function useUpdateTicket(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<
    Ticket,
    ApiClientError,
    { ticketId: string; input: UpdateTicketRequest },
    { previous: TicketSummary[] | undefined }
  >({
    mutationFn: ({ ticketId, input }) => api.tickets.update(workspaceId, ticketId, input),
    onMutate: async ({ ticketId, input }) => {
      const key = workKeys.tickets(workspaceId);
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      const previous = queryClient.getQueryData<TicketSummary[]>(key);
      if (input.status || input.priority) {
        queryClient.setQueryData<TicketSummary[]>(key, (list) =>
          list?.map((item) =>
            item.id === ticketId
              ? {
                  ...item,
                  ...(input.status ? { status: input.status } : {}),
                  ...(input.priority ? { priority: input.priority } : {}),
                }
              : item,
          ),
        );
      }
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(workKeys.tickets(workspaceId), context.previous);
      }
    },
    onSuccess: (ticket) => storeTicket(queryClient, workspaceId, ticket),
  });
}

export function useCommentOnTicket(workspaceId: string, ticketId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<Ticket, ApiClientError, string>({
    mutationFn: (body) => api.tickets.comment(workspaceId, ticketId, body),
    onSuccess: (ticket) => storeTicket(queryClient, workspaceId, ticket),
  });
}

export function useDeleteTicket(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<void, ApiClientError, string>({
    mutationFn: (ticketId) => api.tickets.remove(workspaceId, ticketId),
    onSuccess: (_result, ticketId) => {
      queryClient.setQueryData<TicketSummary[]>(workKeys.tickets(workspaceId), (list) =>
        list?.filter((item) => item.id !== ticketId),
      );
      queryClient.removeQueries({ queryKey: workKeys.ticket(workspaceId, ticketId) });
    },
  });
}

export function useDocs(workspaceId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: workKeys.docs(workspaceId ?? "none"),
    queryFn: () => api.docs.list(workspaceId!),
    enabled: Boolean(workspaceId),
  });
}

export function useDoc(workspaceId: string | undefined, docId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: workKeys.doc(workspaceId ?? "none", docId ?? "none"),
    queryFn: () => api.docs.get(workspaceId!, docId!),
    enabled: Boolean(workspaceId && docId),
  });
}

export function useDocVersions(workspaceId: string | undefined, docId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: workKeys.docVersions(workspaceId ?? "none", docId ?? "none"),
    queryFn: () => api.docs.versions(workspaceId!, docId!),
    enabled: Boolean(workspaceId && docId),
  });
}

export function useDocVersion(
  workspaceId: string | undefined,
  docId: string | undefined,
  version: number | undefined,
) {
  const api = useApi();
  return useQuery({
    queryKey: workKeys.docVersion(workspaceId ?? "none", docId ?? "none", version ?? 0),
    queryFn: () => api.docs.version(workspaceId!, docId!, version!),
    enabled: Boolean(workspaceId && docId && version),
    // A saved version never changes.
    staleTime: Number.POSITIVE_INFINITY,
  });
}

function storeDoc(queryClient: QueryClient, workspaceId: string, doc: Doc) {
  queryClient.setQueryData(workKeys.doc(workspaceId, doc.id), doc);
  queryClient.setQueryData<DocSummary[]>(workKeys.docs(workspaceId), (list) => {
    if (!list) return list;
    const { content: _content, canDelete: _canDelete, ...summary } = doc;
    void [_content, _canDelete];
    return [summary, ...list.filter((item) => item.id !== doc.id)];
  });
  void queryClient.invalidateQueries({ queryKey: workKeys.docVersions(workspaceId, doc.id) });
}

export function useCreateDoc(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<Doc, ApiClientError, CreateDocRequest>({
    mutationFn: (input) => api.docs.create(workspaceId, input),
    onSuccess: (doc) => storeDoc(queryClient, workspaceId, doc),
  });
}

export function useUpdateDoc(workspaceId: string, docId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<Doc, ApiClientError, UpdateDocRequest>({
    mutationFn: (input) => api.docs.update(workspaceId, docId, input),
    onSuccess: (doc) => storeDoc(queryClient, workspaceId, doc),
  });
}

export function useDeleteDoc(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<void, ApiClientError, string>({
    mutationFn: (docId) => api.docs.remove(workspaceId, docId),
    onSuccess: (_result, docId) => {
      queryClient.setQueryData<DocSummary[]>(workKeys.docs(workspaceId), (list) =>
        list?.filter((item) => item.id !== docId),
      );
      queryClient.removeQueries({ queryKey: workKeys.doc(workspaceId, docId) });
    },
  });
}

/** Applies a live ticket or doc event: refetch what's on screen. */
export function applyWorkEvent(
  queryClient: QueryClient,
  workspaceId: string,
  event: { type: "ticket"; ticketId: string } | { type: "doc"; docId: string },
  later: (key: string, run: () => void) => void,
) {
  if (event.type === "ticket") {
    void queryClient.invalidateQueries({
      queryKey: workKeys.ticket(workspaceId, event.ticketId),
    });
    later("tickets", () =>
      queryClient.invalidateQueries({ queryKey: workKeys.tickets(workspaceId), exact: true }),
    );
    return;
  }
  // The open doc's text isn't replaced under someone typing; the editor offers to reload.
  void queryClient.invalidateQueries({
    queryKey: workKeys.docVersions(workspaceId, event.docId),
  });
  void queryClient.invalidateQueries({
    queryKey: workKeys.doc(workspaceId, event.docId),
    exact: true,
  });
  later("docs", () =>
    queryClient.invalidateQueries({ queryKey: workKeys.docs(workspaceId), exact: true }),
  );
}
