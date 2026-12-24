"use client";

import type {
  UpdateWorkspacePolicies,
  WorkspacePolicies,
  AssignableRole,
  CreateInvitationRequest,
  Invitation,
  Member,
  PublicUser,
  DisableTwoFactorRequest,
  Session,
  TwoFactorSetupResponse,
  Memory,
  MemoryResponse,
  TeamMemory,
  UpdateMemorySettingsRequest,
  ConnectorConnection,
  ConnectorListResponse,
  CreateConnectionRequest,
  CreateConnectionResponse,
  CreateSkillRequest,
  CreateEmployeeRequest,
  Employee,
  EmployeeListResponse,
  UpdateEmployeeRequest,
  UpdateConnectionRequest,
  DocumentSummary,
  Skill,
  UpdateSkillRequest,
  ModelListResponse,
  ThreadListResponse,
  ThreadResponse,
  ThreadSummary,
  UsageSummary,
  Workspace,
} from "@hivemind/contracts";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryOptions,
} from "@tanstack/react-query";
import { createContext, useContext, type ReactNode } from "react";
import type { Api } from "../endpoints";
import type { ApiClientError } from "../errors";

const ApiContext = createContext<Api | null>(null);

export function ApiProvider({ api, children }: { api: Api; children: ReactNode }) {
  return <ApiContext value={api}>{children}</ApiContext>;
}

export function useApi(): Api {
  const api = useContext(ApiContext);
  if (!api) throw new Error("useApi must be used inside <ApiProvider>");
  return api;
}

/** One place for cache keys, so invalidation can't drift from the queries that use them. */
export const queryKeys = {
  me: ["users", "me"] as const,
  sessions: ["auth", "sessions"] as const,
  members: (workspaceId: string) => ["workspaces", workspaceId, "members"] as const,
  invitations: (workspaceId: string) => ["workspaces", workspaceId, "invitations"] as const,
  auditLog: (workspaceId: string) => ["workspaces", workspaceId, "audit-log"] as const,
  workspaces: ["workspaces"] as const,
  workspace: (id: string) => ["workspaces", id] as const,
  models: ["models"] as const,
  documents: (workspaceId: string) => ["workspaces", workspaceId, "documents"] as const,
  skills: (workspaceId: string) => ["workspaces", workspaceId, "skills"] as const,
  employees: (workspaceId: string) => ["workspaces", workspaceId, "employees"] as const,
  connectors: (workspaceId: string) => ["workspaces", workspaceId, "connectors"] as const,
  memory: (workspaceId: string) => ["workspaces", workspaceId, "memory"] as const,
  teamMemory: (workspaceId: string) => ["workspaces", workspaceId, "team-memory"] as const,
  threads: (workspaceId: string) => ["workspaces", workspaceId, "threads"] as const,
  thread: (workspaceId: string, threadId: string) =>
    ["workspaces", workspaceId, "threads", threadId] as const,
  usage: (workspaceId: string, days: number) => ["workspaces", workspaceId, "usage", days] as const,
  policies: (workspaceId: string) => ["workspaces", workspaceId, "policies"] as const,
};

type QueryOptions<T> = Omit<UseQueryOptions<T, ApiClientError>, "queryKey" | "queryFn">;

export function useMe(options: QueryOptions<Awaited<ReturnType<Api["users"]["me"]>>> = {}) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: api.users.me,
    ...options,
  });
}

export function useWorkspaces(options: QueryOptions<Workspace[]> = {}) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.workspaces,
    queryFn: api.workspaces.list,
    ...options,
  });
}

export function useCreateWorkspace() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<Workspace, ApiClientError, string>({
    mutationFn: (name) => api.workspaces.create(name),
    onSuccess: (workspace) => {
      queryClient.setQueryData<Workspace[]>(queryKeys.workspaces, (current = []) => [
        ...current,
        workspace,
      ]);
    },
  });
}

export function useRenameWorkspace() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<Workspace, ApiClientError, { workspaceId: string; name: string }>({
    mutationFn: ({ workspaceId, name }) => api.workspaces.rename(workspaceId, name),
    onSuccess: (workspace) => {
      queryClient.setQueryData<Workspace[]>(queryKeys.workspaces, (current = []) =>
        current.map((item) => (item.id === workspace.id ? workspace : item)),
      );
      queryClient.setQueryData(queryKeys.workspace(workspace.id), workspace);
    },
  });
}

/** Drops a workspace the person no longer belongs to from every cached list and query. */
export function forgetWorkspace(queryClient: QueryClient, workspaceId: string) {
  queryClient.setQueryData<Workspace[]>(queryKeys.workspaces, (current = []) =>
    current.filter((item) => item.id !== workspaceId),
  );
  queryClient.removeQueries({ queryKey: ["workspaces", workspaceId] });
}

export function useDeleteWorkspace() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<void, ApiClientError, { workspaceId: string; name: string }>({
    mutationFn: ({ workspaceId, name }) => api.workspaces.remove(workspaceId, name),
    onSuccess: (_result, { workspaceId }) => forgetWorkspace(queryClient, workspaceId),
  });
}

export function useModels(options: QueryOptions<ModelListResponse> = {}) {
  const api = useApi();
  // The model list changes only on deploys.
  return useQuery({
    queryKey: queryKeys.models,
    queryFn: api.models.list,
    staleTime: 10 * 60_000,
    ...options,
  });
}

export function useUsage(
  workspaceId: string | undefined,
  days = 30,
  options: QueryOptions<UsageSummary> = {},
) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.usage(workspaceId ?? "none", days),
    queryFn: () => api.usage.summary(workspaceId!, days),
    enabled: Boolean(workspaceId),
    ...options,
  });
}

export function useThreads(
  workspaceId: string | undefined,
  options: QueryOptions<ThreadListResponse> = {},
) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.threads(workspaceId ?? "none"),
    queryFn: () => api.chat.threads(workspaceId!),
    enabled: Boolean(workspaceId),
    ...options,
  });
}

export function useThread(
  workspaceId: string | undefined,
  threadId: string | undefined,
  options: QueryOptions<ThreadResponse> = {},
) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.thread(workspaceId ?? "none", threadId ?? "none"),
    queryFn: () => api.chat.thread(workspaceId!, threadId!),
    enabled: Boolean(workspaceId && threadId),
    ...options,
  });
}

/** Chats whose title or messages contain `q`; idle until there is something to search for. */
export function useThreadSearch(workspaceId: string | undefined, q: string) {
  const api = useApi();
  const text = q.trim();
  return useQuery({
    queryKey: [...queryKeys.threads(workspaceId ?? "none"), "search", text] as const,
    queryFn: () => api.chat.threads(workspaceId!, { q: text }),
    enabled: Boolean(workspaceId) && text.length > 0,
    placeholderData: (previous) => previous,
  });
}

/** Loads the next page of older chats onto the end of the cached chat list. */
export function useLoadOlderThreads(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<ThreadListResponse, ApiClientError, string>({
    mutationFn: (before) => api.chat.threads(workspaceId, { before }),
    onSuccess: (page) => {
      queryClient.setQueryData<ThreadListResponse>(queryKeys.threads(workspaceId), (current) => {
        if (!current) return page;
        const seen = new Set(current.threads.map((thread) => thread.id));
        return {
          threads: [...current.threads, ...page.threads.filter((thread) => !seen.has(thread.id))],
          nextCursor: page.nextCursor,
        };
      });
    },
  });
}

/**
 * Applies a change to every cached list of chats in a workspace: the sidebar
 * list and any search results. A single chat's own query is left alone.
 */
export function updateThreadLists(
  queryClient: QueryClient,
  workspaceId: string,
  update: (threads: ThreadSummary[]) => ThreadSummary[],
) {
  const [, , scope] = queryKeys.threads(workspaceId);
  queryClient.setQueriesData<ThreadListResponse>(
    {
      queryKey: queryKeys.threads(workspaceId),
      // ["workspaces", id, "threads"] is the list, [..., "search", q] a search.
      predicate: ({ queryKey }) =>
        queryKey[2] === scope && (queryKey.length === 3 || queryKey[3] === "search"),
    },
    (current) => (current ? { ...current, threads: update(current.threads) } : current),
  );
}

/** Puts a thread at the top of the cached chat list, adding or updating it. */
export function upsertThreadInList(
  queryClient: ReturnType<typeof useQueryClient>,
  workspaceId: string,
  thread: ThreadSummary,
) {
  queryClient.setQueryData<ThreadListResponse>(queryKeys.threads(workspaceId), (current) => {
    if (!current) return current;
    const rest = current.threads.filter((item) => item.id !== thread.id);
    return { ...current, threads: [thread, ...rest] };
  });
}

export function useRenameThread(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<ThreadSummary, ApiClientError, { threadId: string; title: string }>({
    mutationFn: ({ threadId, title }) => api.chat.rename(workspaceId, threadId, title),
    onSuccess: (thread) => {
      updateThreadLists(queryClient, workspaceId, (threads) =>
        threads.map((item) => (item.id === thread.id ? thread : item)),
      );
      queryClient.setQueryData<ThreadResponse>(
        queryKeys.thread(workspaceId, thread.id),
        (current) => (current ? { ...current, thread } : current),
      );
    },
  });
}

export function useDeleteThread(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<void, ApiClientError, string>({
    mutationFn: (threadId) => api.chat.remove(workspaceId, threadId),
    onSuccess: (_result, threadId) => {
      updateThreadLists(queryClient, workspaceId, (threads) =>
        threads.filter((item) => item.id !== threadId),
      );
      queryClient.removeQueries({
        queryKey: queryKeys.thread(workspaceId, threadId),
      });
    },
  });
}

const PROCESSING: ReadonlySet<DocumentSummary["status"]> = new Set([
  "uploading",
  "queued",
  "processing",
]);

/** The workspace's documents. Polls while any of them is still being processed. */
export function useDocuments(workspaceId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.documents(workspaceId ?? "none"),
    queryFn: () => api.documents.list(workspaceId!),
    enabled: Boolean(workspaceId),
    refetchInterval: (query) =>
      query.state.data?.some((document) => PROCESSING.has(document.status)) ? 2_000 : false,
  });
}

export function useDeleteDocument(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<void, ApiClientError, string>({
    mutationFn: (documentId) => api.documents.remove(workspaceId, documentId),
    onSuccess: (_result, documentId) =>
      queryClient.setQueryData<DocumentSummary[]>(queryKeys.documents(workspaceId), (current) =>
        current?.filter((document) => document.id !== documentId),
      ),
  });
}

export function useReprocessDocument(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<DocumentSummary, ApiClientError, string>({
    mutationFn: (documentId) => api.documents.reprocess(workspaceId, documentId),
    onSuccess: (document) =>
      queryClient.setQueryData<DocumentSummary[]>(queryKeys.documents(workspaceId), (current) =>
        current?.map((item) => (item.id === document.id ? document : item)),
      ),
  });
}

export function useEmployees(workspaceId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.employees(workspaceId ?? "none"),
    queryFn: () => api.employees.list(workspaceId!),
    enabled: Boolean(workspaceId),
  });
}

/** Hiring, editing, moving, and letting go can each change several people, so refetch. */
function useRefreshEmployees(workspaceId: string) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.employees(workspaceId) });
}

export function useHireEmployee(workspaceId: string) {
  const api = useApi();
  const refresh = useRefreshEmployees(workspaceId);
  return useMutation<Employee, ApiClientError, CreateEmployeeRequest>({
    mutationFn: (input) => api.employees.create(workspaceId, input),
    onSuccess: refresh,
  });
}

export function useUpdateEmployee(workspaceId: string) {
  const api = useApi();
  const refresh = useRefreshEmployees(workspaceId);
  return useMutation<
    Employee,
    ApiClientError,
    { employeeId: string; input: UpdateEmployeeRequest }
  >({
    mutationFn: ({ employeeId, input }) => api.employees.update(workspaceId, employeeId, input),
    onSuccess: refresh,
  });
}

export function useAddDefaultTeam(workspaceId: string) {
  const api = useApi();
  const refresh = useRefreshEmployees(workspaceId);
  return useMutation<EmployeeListResponse, ApiClientError, void>({
    mutationFn: () => api.employees.addDefaultTeam(workspaceId),
    onSuccess: refresh,
  });
}

export function useSkills(workspaceId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.skills(workspaceId ?? "none"),
    queryFn: () => api.skills.list(workspaceId!),
    enabled: Boolean(workspaceId),
  });
}

/** Workspace skills first (newest edits applied in place), then built-in ones. */
function putSkill(skills: Skill[] | undefined, skill: Skill): Skill[] | undefined {
  if (!skills) return skills;
  return skills.some((item) => item.id === skill.id)
    ? skills.map((item) => (item.id === skill.id ? skill : item))
    : [skill, ...skills];
}

export function useCreateSkill(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<Skill, ApiClientError, CreateSkillRequest>({
    mutationFn: (input) => api.skills.create(workspaceId, input),
    onSuccess: (skill) =>
      queryClient.setQueryData<Skill[]>(queryKeys.skills(workspaceId), (current) =>
        putSkill(current, skill),
      ),
  });
}

export function useUpdateSkill(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<Skill, ApiClientError, { skillId: string; input: UpdateSkillRequest }>({
    mutationFn: ({ skillId, input }) => api.skills.update(workspaceId, skillId, input),
    onSuccess: (skill) =>
      queryClient.setQueryData<Skill[]>(queryKeys.skills(workspaceId), (current) =>
        putSkill(current, skill),
      ),
  });
}

export function useDeleteSkill(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<void, ApiClientError, string>({
    mutationFn: (skillId) => api.skills.remove(workspaceId, skillId),
    onSuccess: (_result, skillId) =>
      queryClient.setQueryData<Skill[]>(queryKeys.skills(workspaceId), (current) =>
        current?.filter((skill) => skill.id !== skillId),
      ),
  });
}

export function useConnectors(workspaceId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.connectors(workspaceId ?? "none"),
    queryFn: () => api.connectors.list(workspaceId!),
    enabled: Boolean(workspaceId),
  });
}

function putConnection(
  current: ConnectorListResponse | undefined,
  connection: ConnectorConnection,
): ConnectorListResponse | undefined {
  if (!current) return current;
  const exists = current.connections.some((item) => item.id === connection.id);
  return {
    ...current,
    connections: exists
      ? current.connections.map((item) => (item.id === connection.id ? connection : item))
      : [...current.connections, connection],
  };
}

export function useCreateConnection(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<CreateConnectionResponse, ApiClientError, CreateConnectionRequest>({
    mutationFn: (input) => api.connectors.create(workspaceId, input),
    onSuccess: ({ connection }) =>
      queryClient.setQueryData<ConnectorListResponse>(
        queryKeys.connectors(workspaceId),
        (current) => putConnection(current, connection),
      ),
  });
}

export function useRefreshConnection(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<CreateConnectionResponse, ApiClientError, string>({
    mutationFn: (connectionId) => api.connectors.refresh(workspaceId, connectionId),
    onSuccess: ({ connection }) =>
      queryClient.setQueryData<ConnectorListResponse>(
        queryKeys.connectors(workspaceId),
        (current) => putConnection(current, connection),
      ),
  });
}

export function useUpdateConnection(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<
    ConnectorConnection,
    ApiClientError,
    { connectionId: string; input: UpdateConnectionRequest }
  >({
    mutationFn: ({ connectionId, input }) =>
      api.connectors.update(workspaceId, connectionId, input),
    onSuccess: (connection) =>
      queryClient.setQueryData<ConnectorListResponse>(
        queryKeys.connectors(workspaceId),
        (current) => putConnection(current, connection),
      ),
  });
}

export function useDeleteConnection(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<void, ApiClientError, string>({
    mutationFn: (connectionId) => api.connectors.remove(workspaceId, connectionId),
    onSuccess: (_result, connectionId) =>
      queryClient.setQueryData<ConnectorListResponse>(
        queryKeys.connectors(workspaceId),
        (current) =>
          current
            ? {
                ...current,
                connections: current.connections.filter((item) => item.id !== connectionId),
              }
            : current,
      ),
  });
}

export function useMemory(workspaceId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.memory(workspaceId ?? "none"),
    queryFn: () => api.memory.get(workspaceId!),
    enabled: Boolean(workspaceId),
  });
}

export function useMemoryActions(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const key = queryKeys.memory(workspaceId);
  const patch = (update: (current: MemoryResponse) => MemoryResponse) =>
    queryClient.setQueryData<MemoryResponse>(key, (current) =>
      current ? update(current) : current,
    );
  const put = (memory: Memory) =>
    patch((current) => ({
      ...current,
      memories: current.memories.some((item) => item.id === memory.id)
        ? current.memories.map((item) => (item.id === memory.id ? memory : item))
        : [memory, ...current.memories],
    }));
  return {
    saveSettings: useMutation<
      MemoryResponse["settings"],
      ApiClientError,
      UpdateMemorySettingsRequest
    >({
      mutationFn: (input) => api.memory.saveSettings(workspaceId, input),
      onSuccess: (settings) => patch((current) => ({ ...current, settings })),
    }),
    add: useMutation<Memory, ApiClientError, string>({
      mutationFn: (content) => api.memory.add(workspaceId, content),
      onSuccess: put,
    }),
    update: useMutation<Memory, ApiClientError, { memoryId: string; content: string }>({
      mutationFn: ({ memoryId, content }) => api.memory.update(workspaceId, memoryId, content),
      onSuccess: put,
    }),
    remove: useMutation<void, ApiClientError, string>({
      mutationFn: (memoryId) => api.memory.remove(workspaceId, memoryId),
      onSuccess: (_result, memoryId) =>
        patch((current) => ({
          ...current,
          memories: current.memories.filter((item) => item.id !== memoryId),
        })),
    }),
    clear: useMutation<void, ApiClientError, void>({
      mutationFn: () => api.memory.clear(workspaceId),
      onSuccess: () => patch((current) => ({ ...current, memories: [] })),
    }),
  };
}

/** Team memory, in a team workspace. */
export function useTeamMemory(workspaceId: string, enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.teamMemory(workspaceId),
    queryFn: () => api.memory.team.list(workspaceId),
    enabled,
  });
}

export function useTeamMemoryActions(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const key = queryKeys.teamMemory(workspaceId);
  const put = (memory: TeamMemory) =>
    queryClient.setQueryData<TeamMemory[]>(key, (current = []) =>
      current.some((item) => item.id === memory.id)
        ? current.map((item) =>
            item.id === memory.id ? { ...item, ...memory, authorName: item.authorName } : item,
          )
        : [memory, ...current],
    );
  return {
    add: useMutation<TeamMemory, ApiClientError, string>({
      mutationFn: (content) => api.memory.team.add(workspaceId, content),
      onSuccess: () => void queryClient.invalidateQueries({ queryKey: key }),
    }),
    update: useMutation<TeamMemory, ApiClientError, { memoryId: string; content: string }>({
      mutationFn: ({ memoryId, content }) => api.memory.team.update(workspaceId, memoryId, content),
      onSuccess: put,
    }),
    remove: useMutation<void, ApiClientError, string>({
      mutationFn: (memoryId) => api.memory.team.remove(workspaceId, memoryId),
      onSuccess: (_result, memoryId) =>
        queryClient.setQueryData<TeamMemory[]>(key, (current = []) =>
          current.filter((item) => item.id !== memoryId),
        ),
    }),
  };
}

export function useSessions() {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.sessions, queryFn: api.auth.sessions });
}

export function useRevokeSession() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<void, ApiClientError, string>({
    mutationFn: (sessionId) => api.auth.revokeSession(sessionId),
    onSuccess: (_result, sessionId) =>
      queryClient.setQueryData<Session[]>(queryKeys.sessions, (current) =>
        current?.filter((session) => session.id !== sessionId),
      ),
  });
}

/** Two-step sign-in changes refresh the user, whose `twoFactorEnabled` they flip. */
export function useTwoFactorActions() {
  const api = useApi();
  const queryClient = useQueryClient();
  const refreshMe = () => queryClient.invalidateQueries({ queryKey: queryKeys.me });
  return {
    setup: useMutation<TwoFactorSetupResponse, ApiClientError, void>({
      mutationFn: () => api.users.twoFactor.setup(),
    }),
    enable: useMutation<string[], ApiClientError, string>({
      mutationFn: (code) => api.users.twoFactor.enable(code),
      onSuccess: refreshMe,
    }),
    disable: useMutation<void, ApiClientError, DisableTwoFactorRequest>({
      mutationFn: (input) => api.users.twoFactor.disable(input),
      onSuccess: refreshMe,
    }),
    regenerate: useMutation<string[], ApiClientError, string>({
      mutationFn: (code) => api.users.twoFactor.regenerateRecoveryCodes(code),
    }),
  };
}

export function useMembers(workspaceId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.members(workspaceId ?? "none"),
    queryFn: () => api.members.list(workspaceId!),
    enabled: Boolean(workspaceId),
  });
}

export function useInvitations(workspaceId: string | undefined, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.invitations(workspaceId ?? "none"),
    queryFn: () => api.members.invitations(workspaceId!),
    enabled: Boolean(workspaceId) && enabled,
  });
}

/** Member and invitation changes, keeping both lists and the audit log fresh. */
export function useMemberActions(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.members(workspaceId),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.invitations(workspaceId),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.auditLog(workspaceId),
      }),
    ]);
  return {
    invite: useMutation<Invitation, ApiClientError, CreateInvitationRequest>({
      mutationFn: (input) => api.members.invite(workspaceId, input),
      onSuccess: refresh,
    }),
    revokeInvitation: useMutation<void, ApiClientError, string>({
      mutationFn: (invitationId) => api.members.revokeInvitation(workspaceId, invitationId),
      onSuccess: refresh,
    }),
    updateRole: useMutation<Member, ApiClientError, { userId: string; role: AssignableRole }>({
      mutationFn: ({ userId, role }) => api.members.updateRole(workspaceId, userId, role),
      onSuccess: refresh,
    }),
    remove: useMutation<void, ApiClientError, string>({
      mutationFn: (userId) => api.members.remove(workspaceId, userId),
      onSuccess: async (_result, userId) => {
        // Leaving: the workspace is gone from this person's list straight away.
        if (userId === queryClient.getQueryData<PublicUser>(queryKeys.me)?.id) {
          forgetWorkspace(queryClient, workspaceId);
          return;
        }
        await refresh();
      },
    }),
    transfer: useMutation<void, ApiClientError, string>({
      mutationFn: (userId) => api.members.transferOwnership(workspaceId, userId),
      onSuccess: async () => {
        await refresh();
        await queryClient.invalidateQueries({
          queryKey: queryKeys.workspaces,
          exact: true,
        });
      },
    }),
  };
}

export function usePolicies(workspaceId: string | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.policies(workspaceId ?? "none"),
    queryFn: () => api.policies.get(workspaceId!),
    enabled: Boolean(workspaceId),
  });
}

export function useUpdatePolicies(workspaceId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation<WorkspacePolicies, ApiClientError, UpdateWorkspacePolicies>({
    mutationFn: (input) => api.policies.update(workspaceId, input),
    // One change at a time, in order, so a later one is never undone by an earlier response.
    scope: { id: `policies:${workspaceId}` },
    // Show the change at once; the response (or a refetch on failure) settles it.
    onMutate: (input) => {
      // A refetch already on its way would bring back the old policies.
      void queryClient.cancelQueries(
        { queryKey: queryKeys.policies(workspaceId) },
        { revert: false },
      );
      queryClient.setQueryData<WorkspacePolicies>(queryKeys.policies(workspaceId), (current) =>
        current
          ? {
              ...current,
              ...(input.toolPolicies ? { toolPolicies: input.toolPolicies } : {}),
              ...(input.blockedConnectors ? { blockedConnectors: input.blockedConnectors } : {}),
              ...(input.disabledSkills ? { disabledSkills: input.disabledSkills } : {}),
            }
          : current,
      );
    },
    onError: () =>
      void queryClient.invalidateQueries({
        queryKey: queryKeys.policies(workspaceId),
      }),
    onSuccess: (policies) => {
      queryClient.setQueryData(queryKeys.policies(workspaceId), policies);
      void queryClient.invalidateQueries({
        queryKey: queryKeys.connectors(workspaceId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.skills(workspaceId),
      });
    },
  });
}

/** The workspace's audit log, newest first, a page at a time. */
export function useAuditLog(workspaceId: string | undefined) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: queryKeys.auditLog(workspaceId ?? "none"),
    queryFn: ({ pageParam }) => api.members.auditLog(workspaceId!, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextBefore ?? undefined,
    enabled: Boolean(workspaceId),
  });
}
export * from "./conversations";
export * from "./work";
