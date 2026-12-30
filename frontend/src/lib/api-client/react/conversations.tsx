"use client";

import type {
  Conversation,
  ConversationMessage,
  CreateChannelRequest,
  MessagePageResponse,
  UpdateChannelRequest,
  WorkspaceEvent,
} from "@hivemind/contracts";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { ApiClientError } from "../errors";
import { queryKeys, useApi } from "./index";
import { applyWorkEvent } from "./work";
import { useWorkingStore } from "../../working-store";

export const conversationKeys = {
  list: (workspaceId: string) => ["workspaces", workspaceId, "conversations"] as const,
  one: (workspaceId: string, conversationId: string) =>
    ["workspaces", workspaceId, "conversations", conversationId] as const,
  messages: (workspaceId: string, conversationId: string) =>
    ["workspaces", workspaceId, "conversations", conversationId, "messages"] as const,
  /** The main conversation ("main") or one thread (its parent's ID). */
  page: (workspaceId: string, conversationId: string, parentId: string | null) =>
    [...conversationKeys.messages(workspaceId, conversationId), parentId ?? "main"] as const,
};

/** Inserts or replaces a message, keeping time order. */
function upsert(page: MessagePageResponse, message: ConversationMessage): MessagePageResponse {
  const index = page.messages.findIndex((item) => item.id === message.id);
  if (index >= 0) {
    const messages = page.messages.slice();
    const current = messages[index]!;
    // A streamed message keeps its longer local text until the saved version catches up.
    const content =
      message.status === "streaming" && current.content.length > message.content.length
        ? current.content
        : message.content;
    messages[index] = { ...message, content };
    return { ...page, messages };
  }
  const messages = [...page.messages, message].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  return { ...page, messages };
}

export function useConversations(workspaceId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: conversationKeys.list(workspaceId ?? "none"),
    queryFn: () => api.conversations.list(workspaceId!),
    enabled: Boolean(workspaceId),
  });
}

export function useMessages(
  workspaceId: string | undefined,
  conversationId: string | undefined,
  parentId: string | null = null,
) {
  const api = useApi();
  return useQuery({
    queryKey: conversationKeys.page(workspaceId ?? "none", conversationId ?? "none", parentId),
    queryFn: () =>
      api.conversations.messages(workspaceId!, conversationId!, parentId ? { parentId } : {}),
    enabled: Boolean(workspaceId && conversationId),
  });
}

/** Loads the page of messages before the oldest one shown. */
export function useLoadEarlier(workspaceId: string, conversationId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<void, ApiClientError, string>({
    mutationFn: async (before) => {
      const older = await api.conversations.messages(workspaceId, conversationId, { before });
      queryClient.setQueryData<MessagePageResponse>(
        conversationKeys.page(workspaceId, conversationId, null),
        (current) =>
          current
            ? {
                messages: [
                  ...older.messages.filter((m) => !current.messages.some((c) => c.id === m.id)),
                  ...current.messages,
                ],
                hasMore: older.hasMore,
              }
            : older,
      );
    },
  });
}

export function usePostMessage(workspaceId: string, conversationId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<
    ConversationMessage,
    ApiClientError,
    { content: string; parentId?: string | null }
  >({
    mutationFn: ({ content, parentId = null }) =>
      api.conversations.post(workspaceId, conversationId, content, parentId),
    onSuccess: (message) =>
      queryClient.setQueryData<MessagePageResponse>(
        conversationKeys.page(workspaceId, conversationId, message.parentId),
        (current) => (current ? upsert(current, message) : current),
      ),
  });
}

export function useDecideInConversation(workspaceId: string, conversationId: string) {
  const api = useApi();
  return useMutation<
    ConversationMessage,
    ApiClientError,
    { messageId: string; callId: string; approved: boolean }
  >({
    mutationFn: ({ messageId, callId, approved }) =>
      api.conversations.decide(workspaceId, conversationId, messageId, callId, approved),
  });
}

export function useMarkRead(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<void, ApiClientError, string>({
    mutationFn: (conversationId) => api.conversations.markRead(workspaceId, conversationId),
    onSuccess: (_result, conversationId) =>
      queryClient.setQueryData<Conversation[]>(conversationKeys.list(workspaceId), (current) =>
        current?.map((item) => (item.id === conversationId ? { ...item, unreadCount: 0 } : item)),
      ),
  });
}

function useRefreshConversations(workspaceId: string) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: conversationKeys.list(workspaceId) });
}

export function useOpenDm(workspaceId: string) {
  const api = useApi();
  const refresh = useRefreshConversations(workspaceId);
  return useMutation<Conversation, ApiClientError, string>({
    mutationFn: (employeeId) => api.conversations.openDm(workspaceId, employeeId),
    onSuccess: refresh,
  });
}

export function useCreateChannel(workspaceId: string) {
  const api = useApi();
  const refresh = useRefreshConversations(workspaceId);
  return useMutation<Conversation, ApiClientError, CreateChannelRequest>({
    mutationFn: (input) => api.conversations.createChannel(workspaceId, input),
    onSuccess: refresh,
  });
}

export function useUpdateChannel(workspaceId: string) {
  const api = useApi();
  const refresh = useRefreshConversations(workspaceId);
  return useMutation<
    Conversation,
    ApiClientError,
    { conversationId: string; input: UpdateChannelRequest }
  >({
    mutationFn: ({ conversationId, input }) =>
      api.conversations.updateChannel(workspaceId, conversationId, input),
    onSuccess: refresh,
  });
}

export function useDeleteConversation(workspaceId: string) {
  const api = useApi();
  const refresh = useRefreshConversations(workspaceId);
  return useMutation<void, ApiClientError, string>({
    mutationFn: (conversationId) => api.conversations.remove(workspaceId, conversationId),
    onSuccess: refresh,
  });
}

export function useAddConversationEmployees(workspaceId: string) {
  const api = useApi();
  const refresh = useRefreshConversations(workspaceId);
  return useMutation<
    Conversation,
    ApiClientError,
    { conversationId: string; employeeIds: string[] }
  >({
    mutationFn: ({ conversationId, employeeIds }) =>
      api.conversations.addEmployees(workspaceId, conversationId, employeeIds),
    onSuccess: refresh,
  });
}

/** Applies one live event to the cached conversations and messages. */
function applyEvent(
  queryClient: QueryClient,
  workspaceId: string,
  event: WorkspaceEvent,
  later: (key: string, run: () => void) => void,
) {
  if (event.type === "conversation") {
    void queryClient.invalidateQueries({ queryKey: conversationKeys.list(workspaceId) });
    return;
  }
  if (event.type === "ticket" || event.type === "doc") {
    applyWorkEvent(queryClient, workspaceId, event, later);
    return;
  }
  if (event.type === "token") {
    queryClient.setQueriesData<MessagePageResponse>(
      { queryKey: conversationKeys.messages(workspaceId, event.conversationId) },
      (page) =>
        page && {
          ...page,
          messages: page.messages.map((message) =>
            message.id === event.messageId
              ? { ...message, content: message.content + event.text }
              : message,
          ),
        },
    );
    return;
  }
  if (event.type !== "message") return;
  const { message } = event;
  useWorkingStore.getState().track(message);
  queryClient.setQueryData<MessagePageResponse>(
    conversationKeys.page(workspaceId, message.conversationId, message.parentId),
    (page) => (page ? upsert(page, message) : page),
  );
  if (message.parentId) {
    // The parent's reply count changed; refresh the main conversation once things settle.
    later(`main:${message.conversationId}`, () =>
      queryClient.invalidateQueries({
        queryKey: conversationKeys.page(workspaceId, message.conversationId, null),
      }),
    );
  }
  later("list", () =>
    queryClient.invalidateQueries({ queryKey: conversationKeys.list(workspaceId) }),
  );
}

/**
 * Keeps a company's conversations live while the app is open: one event
 * stream per company, applied to the query cache. After a reconnection,
 * everything is refetched in case events were missed.
 */
export function useWorkspaceEvents(workspaceId: string | undefined) {
  const api = useApi();
  const queryClient = useQueryClient();
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    if (!workspaceId) return;
    const controller = new AbortController();
    const pending = timers.current;
    const later = (key: string, run: () => void) => {
      if (pending.has(key)) return;
      pending.set(
        key,
        setTimeout(() => {
          pending.delete(key);
          run();
        }, 400),
      );
    };
    void api.conversations.listen(workspaceId, {
      signal: controller.signal,
      onEvent: (event) => applyEvent(queryClient, workspaceId, event, later),
      onReconnect: () => {
        // Replies may have finished while disconnected.
        useWorkingStore.getState().clear();
        void queryClient.invalidateQueries({ queryKey: queryKeys.workspace(workspaceId) });
      },
    });
    return () => {
      controller.abort();
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    };
  }, [api, queryClient, workspaceId]);
}
