import {
  SEED_AGENTS,
  SEED_CONVERSATIONS,
  SEED_KNOWLEDGE_SOURCES,
  SEED_MESSAGES,
  SEED_MODELS,
  SEED_SKILLS,
  SEED_WIDGET_CONFIG,
  type WebWidgetChannelConfig,
} from "../mocks/seed";
import type {
  Agent,
  AgentFolderToggleResult,
  AgentToggleResult,
  AgentWidgetPayload,
  AuthSession,
  ChatRequest,
  ChatResponse,
  Conversation,
  DiscoveredBedrockModel,
  KnowledgeFolder,
  KnowledgeSource,
  KnowledgeSourceDetail,
  Message,
  ModelConfig,
  PersonalityPreset,
  Skill,
  WhatsAppChannel,
  WhatsAppChannelUpdatePayload,
  WhatsAppQrResponse,
  WidgetLead,
} from "../types/kaio";
import { toKebabSlug } from "../utils/format";
import {
  computeEffectiveKnowledgeIds,
  getDescendantFolderIds,
} from "../utils/knowledgeTree";

const USE_MOCKS = import.meta.env.VITE_USE_MOCKS === "true";
const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:8000";
const WIDGET_CONFIG_STORAGE_KEY = "kaio_web_widget_config";

interface MockStore {
  agents: Agent[];
  knowledge: KnowledgeSource[];
  folders: KnowledgeFolder[];
  skills: Skill[];
  models: ModelConfig[];
  conversations: Conversation[];
  messages: Message[];
  widgetConfig: WebWidgetChannelConfig;
}

const store: MockStore = {
  agents: structuredClone(SEED_AGENTS),
  knowledge: structuredClone(SEED_KNOWLEDGE_SOURCES),
  folders: [],
  skills: structuredClone(SEED_SKILLS),
  models: structuredClone(SEED_MODELS),
  conversations: structuredClone(SEED_CONVERSATIONS),
  messages: structuredClone(SEED_MESSAGES),
  widgetConfig: structuredClone(SEED_WIDGET_CONFIG),
};

function wait(ms = 60): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function extractErrorMessage(response: Response): Promise<string> {
  const fallback = `API error ${response.status}: ${response.statusText}`;
  const contentType = response.headers.get("content-type") ?? "";
  try {
    if (contentType.includes("application/json")) {
      const data = (await response.json()) as {
        detail?: string | Array<{ msg?: string; loc?: unknown[] }>;
        message?: string;
      };
      if (typeof data.detail === "string" && data.detail.trim()) {
        return data.detail;
      }
      if (Array.isArray(data.detail) && data.detail.length > 0) {
        return data.detail
          .map((item) => item.msg || JSON.stringify(item))
          .join("; ");
      }
      if (typeof data.message === "string" && data.message.trim()) {
        return data.message;
      }
    } else {
      const text = (await response.text()).trim();
      if (text) return text;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

const UNSAFE_HTTP_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

interface RequestOptions {
  skipUnauthorizedHandler?: boolean;
}

async function requestJson<T>(
  path: string,
  init?: RequestInit,
  options?: RequestOptions
): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const isFormData = init?.body instanceof FormData;
  const headers = new Headers(init?.headers);
  if (!isFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (UNSAFE_HTTP_METHODS.has(method) && !headers.has("X-Requested-With")) {
    headers.set("X-Requested-With", "XMLHttpRequest");
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    method,
    headers,
    credentials: "include",
  });

  if (!response.ok) {
    const message = await extractErrorMessage(response);
    if (response.status === 401 && !options?.skipUnauthorizedHandler) {
      unauthorizedHandler?.();
    }
    throw new ApiError(message, response.status);
  }

  if (response.status === 204 || response.headers.get("content-length") === "0") {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export type CreateAgentPayload = Partial<
  Omit<Agent, "id" | "created_at" | "updated_at">
>;

export type CreateKnowledgePayload =
  | {
      title: string;
      source_type?: "text" | "pdf";
      content: string;
      folder_id?: string | null;
      file?: undefined;
    }
  | {
      title?: string;
      file: File;
      source_type?: "text" | "pdf";
      content?: string;
      folder_id?: string | null;
    };

export interface CreateKnowledgeUrlPayload {
  url: string;
  title?: string;
  folder_id?: string | null;
  crawl_subpages?: boolean;
  max_pages?: number;
}

export interface CreateFolderPayload {
  name: string;
  parent_id?: string | null;
}

export interface UpdateFolderPayload {
  name?: string;
  parent_id?: string | null;
}

export interface SaveSkillPayload {
  name: string;
  slug?: string;
  description: string;
  instructions: string;
}

export interface SaveModelPayload {
  display_name: string;
  model_id: string;
  provider: string;
  supports_vision: boolean;
  supports_temperature?: boolean;
  is_active: boolean;
}

const mockKnowledgeContent = new Map<string, string>();
const mockKnowledgeUpdatedAt = new Map<string, string>();
const mockWidgetLeads: WidgetLead[] = [];

let mockWhatsAppChannel: WhatsAppChannel = {
  id: "wa_mock_default",
  session_name: "default",
  agent_id: null,
  agent_name: null,
  is_enabled: false,
  status: "STOPPED",
  phone_number: null,
  push_name: null,
  last_error: null,
  waha_reachable: true,
  updated_at: new Date().toISOString(),
};

const DEFAULT_MOCK_SESSION: AuthSession = {
  user: {
    id: "usr_mock_admin",
    email: "admin@klaudsense.co.id",
    full_name: "Klaudsense Admin",
    is_active: true,
    is_superadmin: true,
    last_login_at: new Date().toISOString(),
  },
  workspace: {
    id: "ws_default",
    name: "Klaudsense Default Workspace",
    slug: "default",
    plan_tier: "internal",
  },
  role: "owner",
  entitlements: {
    knowledge: true,
    skills: true,
    models: true,
    agents: true,
    conversations: true,
    channels_web: true,
    channels_whatsapp: true,
    max_agents: 100,
    max_knowledge_sources: 5000,
    max_skills: 200,
    max_monthly_messages: 500000,
  },
};
let mockSession: AuthSession | null = structuredClone(DEFAULT_MOCK_SESSION);

export function getWidgetScriptOrigin(): string {
  try {
    if (API_BASE_URL.startsWith("http://") || API_BASE_URL.startsWith("https://")) {
      return new URL(API_BASE_URL).origin;
    }
  } catch {
    // Fall back to current origin
  }
  return typeof window !== "undefined" ? window.location.origin : "http://localhost:8000";
}

const PERSONALITY_PREFIX: Record<PersonalityPreset, string> = {
  sales: "Consultative sales response",
  professional: "Direct technical response",
  marketing: "Clear product-positioning response",
  custom: "Custom-prompt response",
};

function syncMockAgentKnowledge(agent: Agent): Agent {
  const docOverrides =
    agent.knowledge_overrides ??
    Object.fromEntries(agent.enabled_knowledge_ids.map((kid) => [kid, true]));
  const folderRules = agent.knowledge_folder_rules ?? {};
  const nextIds = computeEffectiveKnowledgeIds(
    store.knowledge,
    store.folders,
    docOverrides,
    folderRules
  );
  return {
    ...agent,
    enabled_knowledge_ids: nextIds,
    knowledge_count: nextIds.length,
  };
}

export const api = {
  async getCurrentSession(): Promise<AuthSession | null> {
    if (!USE_MOCKS) {
      try {
        return await requestJson<AuthSession>(
          "/api/auth/me",
          { method: "GET" },
          { skipUnauthorizedHandler: true }
        );
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          return null;
        }
        throw err;
      }
    }
    await wait(40);
    return mockSession ? structuredClone(mockSession) : null;
  },

  async login(email: string, password: string): Promise<AuthSession> {
    if (!USE_MOCKS) {
      return requestJson<AuthSession>(
        "/api/auth/login",
        {
          method: "POST",
          body: JSON.stringify({ email, password }),
        },
        { skipUnauthorizedHandler: true }
      );
    }
    await wait(80);
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !password) {
      throw new ApiError("Invalid email or password", 401);
    }
    mockSession = {
      ...structuredClone(DEFAULT_MOCK_SESSION),
      user: {
        ...DEFAULT_MOCK_SESSION.user,
        email: trimmed,
        last_login_at: new Date().toISOString(),
      },
    };
    return structuredClone(mockSession);
  },

  async logout(): Promise<void> {
    if (!USE_MOCKS) {
      await requestJson<{ status: string }>(
        "/api/auth/logout",
        { method: "POST" },
        { skipUnauthorizedHandler: true }
      );
      return;
    }
    await wait(40);
    mockSession = null;
  },

  async listAgents(q?: string): Promise<Agent[]> {
    const trimmed = q?.trim() ?? "";
    if (!USE_MOCKS) {
      const suffix = trimmed ? `?q=${encodeURIComponent(trimmed)}` : "";
      return requestJson<Agent[]>(`/api/agents${suffix}`);
    }
    await wait();
    const list = structuredClone(store.agents).map(syncMockAgentKnowledge);
    if (!trimmed) return list;
    const lower = trimmed.toLowerCase();
    return list.filter(
      (agent) =>
        agent.name.toLowerCase().includes(lower) ||
        agent.default_model_id.toLowerCase().includes(lower)
    );
  },

  async getAgent(id: string): Promise<Agent | null> {
    if (!USE_MOCKS) return requestJson<Agent>(`/api/agents/${id}`);
    await wait();
    const found = store.agents.find((agent) => agent.id === id);
    return found ? syncMockAgentKnowledge(structuredClone(found)) : null;
  },

  async createAgent(payload: CreateAgentPayload = {}): Promise<Agent> {
    const preset = payload.temperature_preset ?? "balance";
    const normalizedTemp =
      preset === "custom" ? (payload.temperature_value ?? 0.5) : null;
    if (!USE_MOCKS) {
      return requestJson<Agent>("/api/agents", {
        method: "POST",
        body: JSON.stringify({
          ...payload,
          temperature_preset: preset,
          temperature_value: normalizedTemp,
        }),
      });
    }
    await wait();
    const now = new Date().toISOString();
    const firstActiveModel =
      store.models.find((m) => m.is_active)?.id ??
      store.models[0]?.id ??
      "bedrock/global.amazon.nova-2-lite-v1:0";
    const draftNumber = store.agents.length + 1;

    const created: Agent = {
      id: `ag_${Date.now().toString(36)}`,
      name: payload.name?.trim() || `Untitled Agent ${draftNumber}`,
      description:
        payload.description?.trim() ||
        "Draft agent configuration. Set purpose, model routing, and knowledge grounding.",
      default_model_id: payload.default_model_id ?? firstActiveModel,
      fallback_model_id: payload.fallback_model_id ?? null,
      temperature_preset: preset,
      temperature_value: normalizedTemp,
      personality_preset: payload.personality_preset ?? "professional",
      system_prompt:
        payload.system_prompt ??
        "You are a helpful technical assistant configured in Kaio. Answer clearly using verified workspace knowledge.",
      behaviors: payload.behaviors ?? {
        allow_resolve_conversations: false,
        strict_rag_grounding: true,
        allow_silent_replies: false,
        auto_capture_leads: false,
        escalation_contact_url: null,
      },
      enabled_knowledge_ids: payload.enabled_knowledge_ids ?? [],
      enabled_skill_ids: payload.enabled_skill_ids ?? [],
      created_at: now,
      updated_at: now,
    };
    store.agents = [created, ...store.agents];
    return structuredClone(created);
  },

  async updateAgent(id: string, patch: Partial<Agent>): Promise<Agent> {
    const normalizedPatch: Partial<Agent> =
      patch.temperature_preset !== undefined
        ? {
            ...patch,
            temperature_value:
              patch.temperature_preset === "custom"
                ? (patch.temperature_value ?? 0.5)
                : null,
          }
        : patch;
    if (!USE_MOCKS) {
      return requestJson<Agent>(`/api/agents/${id}`, {
        method: "PATCH",
        body: JSON.stringify(normalizedPatch),
      });
    }
    await wait();
    const index = store.agents.findIndex((agent) => agent.id === id);
    if (index === -1) {
      throw new Error(`Agent not found: ${id}`);
    }
    const updated: Agent = {
      ...store.agents[index],
      ...normalizedPatch,
      id,
      updated_at: new Date().toISOString(),
    };
    store.agents[index] = updated;
    return structuredClone(updated);
  },

  async deleteAgent(id: string): Promise<void> {
    if (!USE_MOCKS) {
      await requestJson<void>(`/api/agents/${id}`, { method: "DELETE" });
      return;
    }
    await wait();
    store.agents = store.agents.filter((agent) => agent.id !== id);
  },

  async getKnowledgeFolders(): Promise<KnowledgeFolder[]> {
    if (!USE_MOCKS) {
      return requestJson<KnowledgeFolder[]>("/api/knowledge/folders");
    }
    await wait();
    return structuredClone(store.folders);
  },

  async createKnowledgeFolder(
    payload: CreateFolderPayload
  ): Promise<KnowledgeFolder> {
    if (!USE_MOCKS) {
      return requestJson<KnowledgeFolder>("/api/knowledge/folders", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
    await wait();
    const now = new Date().toISOString();
    const created: KnowledgeFolder = {
      id: `fld_${Date.now().toString(36)}`,
      workspace_id: "ws_default",
      parent_id: payload.parent_id ?? null,
      name: payload.name.trim(),
      created_at: now,
      updated_at: now,
    };
    store.folders = [...store.folders, created];
    return structuredClone(created);
  },

  async updateKnowledgeFolder(
    folderId: string,
    payload: UpdateFolderPayload
  ): Promise<KnowledgeFolder> {
    if (!USE_MOCKS) {
      return requestJson<KnowledgeFolder>(`/api/knowledge/folders/${folderId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    }
    await wait();
    const index = store.folders.findIndex((f) => f.id === folderId);
    if (index === -1) {
      throw new Error(`Folder '${folderId}' not found`);
    }
    const updated: KnowledgeFolder = {
      ...store.folders[index],
      ...payload,
      name: payload.name !== undefined ? payload.name.trim() : store.folders[index].name,
      updated_at: new Date().toISOString(),
    };
    store.folders[index] = updated;
    return structuredClone(updated);
  },

  async deleteKnowledgeFolder(folderId: string): Promise<void> {
    if (!USE_MOCKS) {
      await requestJson<void>(`/api/knowledge/folders/${folderId}`, {
        method: "DELETE",
      });
      return;
    }
    await wait();
    store.folders = store.folders.filter((f) => f.id !== folderId);
  },

  async moveKnowledgeSource(
    sourceId: string,
    folderId: string | null
  ): Promise<KnowledgeSource> {
    if (!USE_MOCKS) {
      return requestJson<KnowledgeSource>(`/api/knowledge/${sourceId}/move`, {
        method: "PATCH",
        body: JSON.stringify({ folder_id: folderId }),
      });
    }
    await wait();
    const index = store.knowledge.findIndex((ks) => ks.id === sourceId);
    if (index === -1) {
      throw new Error(`Knowledge source '${sourceId}' not found`);
    }
    const updated: KnowledgeSource = {
      ...store.knowledge[index],
      folder_id: folderId,
    };
    store.knowledge[index] = updated;
    return structuredClone(updated);
  },

  async getKnowledge(q?: string): Promise<KnowledgeSource[]> {
    const trimmed = q?.trim() ?? "";
    if (!USE_MOCKS) {
      const suffix = trimmed ? `?q=${encodeURIComponent(trimmed)}` : "";
      return requestJson<KnowledgeSource[]>(`/api/knowledge${suffix}`);
    }
    await wait();
    const list = structuredClone(store.knowledge);
    if (!trimmed) return list;
    const lower = trimmed.toLowerCase();
    return list.filter(
      (item) =>
        item.title.toLowerCase().includes(lower) ||
        item.content_preview.toLowerCase().includes(lower) ||
        Boolean(item.source_url?.toLowerCase().includes(lower))
    );
  },

  async getKnowledgeDetail(sourceId: string): Promise<KnowledgeSourceDetail> {
    if (!USE_MOCKS) {
      return requestJson<KnowledgeSourceDetail>(`/api/knowledge/${sourceId}`);
    }
    await wait();
    const found = store.knowledge.find((item) => item.id === sourceId);
    if (!found) {
      throw new Error(`Knowledge source '${sourceId}' not found`);
    }
    const fullContent =
      mockKnowledgeContent.get(found.id) ?? found.content_preview;
    return {
      ...structuredClone(found),
      content: fullContent,
      content_hash: null,
      embedding_model: "local/mock",
      error_message: null,
      updated_at: mockKnowledgeUpdatedAt.get(found.id) ?? found.created_at,
      chunks: [
        {
          id: `kc_${found.id}_0`,
          chunk_index: 0,
          content: fullContent,
          token_count: fullContent.split(/\s+/).filter(Boolean).length,
        },
      ],
    };
  },

  async updateKnowledgeSource(
    sourceId: string,
    payload: { title?: string; content?: string }
  ): Promise<KnowledgeSourceDetail> {
    if (!USE_MOCKS) {
      return requestJson<KnowledgeSourceDetail>(`/api/knowledge/${sourceId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    }
    await wait(120);
    const index = store.knowledge.findIndex((item) => item.id === sourceId);
    if (index === -1) {
      throw new Error(`Knowledge source '${sourceId}' not found`);
    }
    const existing = store.knowledge[index];
    const nextTitle = payload.title?.trim() || existing.title;
    const nextContent =
      payload.content !== undefined
        ? payload.content.trim()
        : (mockKnowledgeContent.get(sourceId) ?? existing.content_preview);
    const now = new Date().toISOString();
    mockKnowledgeContent.set(sourceId, nextContent);
    mockKnowledgeUpdatedAt.set(sourceId, now);
    const nextChunkCount = Math.max(1, Math.ceil(nextContent.length / 800));
    const updatedSource: KnowledgeSource = {
      ...existing,
      title: nextTitle,
      content_preview: nextContent.slice(0, 240),
      chunk_count: nextChunkCount,
      status: "ready",
    };
    store.knowledge[index] = updatedSource;
    return {
      ...structuredClone(updatedSource),
      content: nextContent,
      content_hash: null,
      embedding_model: "local/mock",
      error_message: null,
      updated_at: now,
      chunks: [
        {
          id: `kc_${sourceId}_0`,
          chunk_index: 0,
          content: nextContent,
          token_count: nextContent.split(/\s+/).filter(Boolean).length,
        },
      ],
    };
  },

  async listKnowledgeSources(): Promise<KnowledgeSource[]> {
    return this.getKnowledge();
  },

  async createKnowledge(payload: CreateKnowledgePayload): Promise<KnowledgeSource> {
    if (!USE_MOCKS) {
      if (payload.file) {
        const formData = new FormData();
        formData.append("file", payload.file);
        if (payload.title?.trim()) {
          formData.append("title", payload.title.trim());
        }
        if (payload.folder_id) {
          formData.append("folder_id", payload.folder_id);
        }
        return requestJson<KnowledgeSource>("/api/knowledge", {
          method: "POST",
          body: formData,
        });
      }
      return requestJson<KnowledgeSource>("/api/knowledge", {
        method: "POST",
        body: JSON.stringify({
          title: (payload.title ?? "").trim(),
          source_type: payload.source_type ?? "text",
          content: (payload.content ?? "").trim(),
          folder_id: payload.folder_id ?? null,
        }),
      });
    }
    await wait(120);
    const cleaned = (payload.content ?? "").trim();
    const preview =
      cleaned.length > 180 ? `${cleaned.slice(0, 177)}...` : cleaned;
    const chunkCount = Math.max(1, Math.ceil(cleaned.length / 450));
    const derivedType: "text" | "pdf" =
      payload.source_type ??
      (payload.file?.name.toLowerCase().endsWith(".pdf") ? "pdf" : "text");

    const created: KnowledgeSource = {
      id: `ks_${Date.now().toString(36)}`,
      folder_id: payload.folder_id ?? null,
      title: (payload.title ?? payload.file?.name ?? "Untitled Source").trim(),
      source_type: derivedType,
      content_preview: preview || "Uploaded document indexed for retrieval.",
      chunk_count: chunkCount,
      status: "ready",
      created_at: new Date().toISOString(),
    };
    store.knowledge = [created, ...store.knowledge];
    return structuredClone(created);
  },

  async createKnowledgeFromUrl(
    payload: CreateKnowledgeUrlPayload
  ): Promise<KnowledgeSource[]> {
    if (!USE_MOCKS) {
      return requestJson<KnowledgeSource[]>("/api/knowledge/url", {
        method: "POST",
        body: JSON.stringify({
          url: payload.url.trim(),
          title: payload.title?.trim() || undefined,
          folder_id: payload.folder_id ?? null,
          crawl_subpages: Boolean(payload.crawl_subpages),
          max_pages: payload.max_pages ?? 10,
        }),
      });
    }
    await wait(150);
    const cleanedUrl = payload.url.trim();
    const now = new Date().toISOString();
    const created: KnowledgeSource = {
      id: `ks_${Date.now().toString(36)}`,
      folder_id: payload.folder_id ?? null,
      title: payload.title?.trim() || cleanedUrl,
      source_type: "url",
      source_url: cleanedUrl,
      content_preview: `Extracted website content from ${cleanedUrl}`,
      chunk_count: 1,
      status: "ready",
      last_synced_at: now,
      created_at: now,
    };
    store.knowledge = [created, ...store.knowledge];
    return [structuredClone(created)];
  },

  async syncKnowledgeSource(sourceId: string): Promise<KnowledgeSource> {
    if (!USE_MOCKS) {
      return requestJson<KnowledgeSource>(`/api/knowledge/${sourceId}/sync`, {
        method: "POST",
      });
    }
    await wait(120);
    const index = store.knowledge.findIndex((item) => item.id === sourceId);
    if (index === -1) {
      throw new Error(`Knowledge source '${sourceId}' not found`);
    }
    const now = new Date().toISOString();
    const updated: KnowledgeSource = {
      ...store.knowledge[index],
      status: "ready",
      error_message: null,
      last_synced_at: now,
    };
    store.knowledge[index] = updated;
    return structuredClone(updated);
  },

  async deleteKnowledge(id: string): Promise<void> {
    if (!USE_MOCKS) {
      await requestJson<void>(`/api/knowledge/${id}`, { method: "DELETE" });
      return;
    }
    await wait();
    store.knowledge = store.knowledge.filter((item) => item.id !== id);
    store.agents = store.agents.map((agent) => ({
      ...agent,
      enabled_knowledge_ids: agent.enabled_knowledge_ids.filter(
        (kid) => kid !== id
      ),
    }));
  },

  async toggleAgentKnowledge(
    agentId: string,
    knowledgeId: string,
    enabled?: boolean
  ): Promise<AgentToggleResult> {
    if (!USE_MOCKS) {
      return requestJson<AgentToggleResult>(
        `/api/agents/${agentId}/knowledge/${knowledgeId}`,
        {
          method: "PATCH",
          body: JSON.stringify({ is_enabled: enabled }),
        }
      );
    }
    await wait(40);
    const index = store.agents.findIndex((agent) => agent.id === agentId);
    if (index === -1) {
      throw new Error(`Agent not found: ${agentId}`);
    }
    const current = store.agents[index];
    const baseOverrides =
      current.knowledge_overrides ??
      Object.fromEntries(current.enabled_knowledge_ids.map((kid) => [kid, true]));
    const currentlyEnabled =
      baseOverrides[knowledgeId] ?? current.enabled_knowledge_ids.includes(knowledgeId);
    const shouldEnable = enabled ?? !currentlyEnabled;
    const nextOverrides = {
      ...baseOverrides,
      [knowledgeId]: shouldEnable,
    };

    store.agents[index] = syncMockAgentKnowledge({
      ...current,
      knowledge_overrides: nextOverrides,
      updated_at: new Date().toISOString(),
    });
    return {
      agent_id: agentId,
      source_id: knowledgeId,
      is_enabled: shouldEnable,
    };
  },

  async clearAgentKnowledgeOverride(
    agentId: string,
    knowledgeId: string
  ): Promise<void> {
    if (!USE_MOCKS) {
      await requestJson<void>(`/api/agents/${agentId}/knowledge/${knowledgeId}`, {
        method: "DELETE",
      });
      return;
    }
    await wait(40);
    const index = store.agents.findIndex((agent) => agent.id === agentId);
    if (index === -1) return;
    const current = store.agents[index];
    const nextOverrides = { ...(current.knowledge_overrides ?? {}) };
    delete nextOverrides[knowledgeId];
    store.agents[index] = syncMockAgentKnowledge({
      ...current,
      knowledge_overrides: nextOverrides,
      updated_at: new Date().toISOString(),
    });
  },

  async toggleAgentFolder(
    agentId: string,
    folderId: string,
    isEnabled: boolean | null
  ): Promise<AgentFolderToggleResult> {
    if (!USE_MOCKS) {
      return requestJson<AgentFolderToggleResult>(
        `/api/agents/${agentId}/folders/${folderId}`,
        {
          method: "PATCH",
          body: JSON.stringify({ is_enabled: isEnabled }),
        }
      );
    }
    await wait(40);
    const index = store.agents.findIndex((agent) => agent.id === agentId);
    if (index === -1) {
      throw new Error(`Agent not found: ${agentId}`);
    }
    const current = store.agents[index];
    const subtreeIds = getDescendantFolderIds(store.folders, folderId);
    const nextRules = { ...(current.knowledge_folder_rules ?? {}) };
    for (const idToClear of subtreeIds) {
      delete nextRules[idToClear];
    }
    if (isEnabled !== null) {
      nextRules[folderId] = isEnabled;
    }
    const nextOverrides = { ...(current.knowledge_overrides ?? {}) };
    for (const source of store.knowledge) {
      if (source.folder_id && subtreeIds.has(source.folder_id)) {
        delete nextOverrides[source.id];
      }
    }
    store.agents[index] = syncMockAgentKnowledge({
      ...current,
      knowledge_folder_rules: nextRules,
      knowledge_overrides: nextOverrides,
      updated_at: new Date().toISOString(),
    });
    return {
      agent_id: agentId,
      folder_id: folderId,
      is_enabled: isEnabled,
    };
  },

  async getSkills(q?: string): Promise<Skill[]> {
    const trimmed = q?.trim() ?? "";
    if (!USE_MOCKS) {
      const suffix = trimmed ? `?q=${encodeURIComponent(trimmed)}` : "";
      return requestJson<Skill[]>(`/api/skills${suffix}`);
    }
    await wait();
    const attachCounts = (items: Skill[]): Skill[] =>
      items.map((item) => ({
        ...item,
        agent_count: store.agents.filter((ag) =>
          ag.enabled_skill_ids.includes(item.id)
        ).length,
      }));
    const list = attachCounts(structuredClone(store.skills));
    if (!trimmed) return list;
    const lower = trimmed.toLowerCase();
    return list.filter(
      (item) =>
        item.name.toLowerCase().includes(lower) ||
        item.slug.toLowerCase().includes(lower)
    );
  },

  async getSkill(id: string): Promise<Skill | null> {
    const list = await this.getSkills();
    return list.find((item) => item.id === id) ?? null;
  },

  async listSkills(): Promise<Skill[]> {
    return this.getSkills();
  },

  async createSkill(payload: SaveSkillPayload): Promise<Skill> {
    if (!USE_MOCKS) {
      return requestJson<Skill>("/api/skills", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
    await wait();
    const now = new Date().toISOString();
    const cleanName = payload.name.trim();
    const slug = payload.slug
      ? toKebabSlug(payload.slug)
      : toKebabSlug(cleanName);
    if (store.skills.some((item) => item.slug.toLowerCase() === slug)) {
      throw new Error(`Skill slug '${slug}' already exists in workspace`);
    }
    const created: Skill = {
      id: `sk_${Date.now().toString(36)}`,
      slug,
      name: cleanName,
      description: payload.description.trim(),
      instructions: payload.instructions.trim(),
      agent_count: 0,
      created_at: now,
      updated_at: now,
    };
    store.skills = [created, ...store.skills];
    return structuredClone(created);
  },

  async updateSkill(
    id: string,
    payload: Omit<SaveSkillPayload, "slug">
  ): Promise<Skill> {
    if (!USE_MOCKS) {
      return requestJson<Skill>(`/api/skills/${id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: payload.name,
          description: payload.description,
          instructions: payload.instructions,
        }),
      });
    }
    await wait();
    const index = store.skills.findIndex((item) => item.id === id);
    if (index === -1) {
      throw new Error(`Skill not found: ${id}`);
    }
    const updated: Skill = {
      ...store.skills[index],
      name: payload.name.trim(),
      description: payload.description.trim(),
      instructions: payload.instructions.trim(),
      agent_count: store.agents.filter((ag) => ag.enabled_skill_ids.includes(id))
        .length,
      updated_at: new Date().toISOString(),
    };
    store.skills[index] = updated;
    return structuredClone(updated);
  },

  async deleteSkill(id: string): Promise<void> {
    if (!USE_MOCKS) {
      await requestJson<void>(`/api/skills/${id}`, { method: "DELETE" });
      return;
    }
    await wait();
    store.skills = store.skills.filter((item) => item.id !== id);
    store.agents = store.agents.map((agent) => ({
      ...agent,
      enabled_skill_ids: agent.enabled_skill_ids.filter((sid) => sid !== id),
    }));
  },

  async toggleAgentSkill(
    agentId: string,
    skillId: string,
    enabled?: boolean
  ): Promise<AgentToggleResult> {
    if (!USE_MOCKS) {
      return requestJson<AgentToggleResult>(`/api/agents/${agentId}/skills/${skillId}`, {
        method: "PATCH",
        body: JSON.stringify({ is_enabled: enabled }),
      });
    }
    await wait(40);
    const index = store.agents.findIndex((agent) => agent.id === agentId);
    if (index === -1) {
      throw new Error(`Agent not found: ${agentId}`);
    }
    const current = store.agents[index];
    const currentlyEnabled = current.enabled_skill_ids.includes(skillId);
    const shouldEnable = enabled ?? !currentlyEnabled;
    const nextIds = shouldEnable
      ? Array.from(new Set([...current.enabled_skill_ids, skillId]))
      : current.enabled_skill_ids.filter((id) => id !== skillId);

    store.agents[index] = {
      ...current,
      enabled_skill_ids: nextIds,
      updated_at: new Date().toISOString(),
    };
    return {
      agent_id: agentId,
      skill_id: skillId,
      is_enabled: shouldEnable,
    };
  },

  async getModels(activeOnly = false): Promise<ModelConfig[]> {
    if (!USE_MOCKS) {
      const suffix = activeOnly ? "?active_only=true" : "";
      return requestJson<ModelConfig[]>(`/api/models${suffix}`);
    }
    await wait();
    const list = structuredClone(store.models);
    return activeOnly ? list.filter((m) => m.is_active) : list;
  },

  async listModels(activeOnly = false): Promise<ModelConfig[]> {
    return this.getModels(activeOnly);
  },

  async discoverBedrockModels(refresh = false): Promise<DiscoveredBedrockModel[]> {
    if (!USE_MOCKS) {
      const suffix = refresh ? "?refresh=true" : "";
      return requestJson<DiscoveredBedrockModel[]>(`/api/models/discover${suffix}`);
    }
    await wait(90);
    const registeredKeys = new Set<string>();
    for (const model of store.models) {
      registeredKeys.add(model.id.toLowerCase());
      if (model.model_id) {
        registeredKeys.add(model.model_id.toLowerCase());
      }
    }
    const mockCatalog: Omit<DiscoveredBedrockModel, "already_registered">[] = [
      {
        display_name: "Amazon Ergo 1.0",
        model_id: "global.amazon.ergo-1.0",
        provider: "Amazon",
        supports_vision: false,
        supports_temperature: false,
        routing_type: "inference_profile",
      },
      {
        display_name: "Global Amazon Nova 2 Lite",
        model_id: "global.amazon.nova-2-lite-v1:0",
        provider: "Amazon",
        supports_vision: true,
        supports_temperature: true,
        routing_type: "inference_profile",
      },
      {
        display_name: "Qwen3 Next 80B",
        model_id: "qwen.qwen3-next-80b-a3b",
        provider: "Qwen",
        supports_vision: false,
        supports_temperature: true,
        routing_type: "on_demand",
      },
    ];
    return mockCatalog.map((item) => ({
      ...item,
      already_registered:
        registeredKeys.has(item.model_id.toLowerCase()) ||
        registeredKeys.has(`bedrock/${item.model_id}`.toLowerCase()),
    }));
  },

  async createModel(payload: SaveModelPayload): Promise<ModelConfig> {
    if (!USE_MOCKS) {
      return requestJson<ModelConfig>("/api/models", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
    await wait(60);
    const cleanModelId = payload.model_id
      .trim()
      .replace(/^(bedrock|google|gemini|openai)\//i, "");
    const lowerProv = payload.provider.trim().toLowerCase();
    const routingProvider =
      lowerProv === "google" || lowerProv === "gemini"
        ? "google"
        : lowerProv === "openai"
          ? "openai"
          : "bedrock";
    const id = `${routingProvider}/${cleanModelId}`;
    if (
      store.models.some(
        (m) =>
          m.id === id || (m.model_id ?? "").toLowerCase() === cleanModelId.toLowerCase()
      )
    ) {
      throw new Error(`A model with ID '${cleanModelId}' already exists`);
    }
    const created: ModelConfig = {
      id,
      model_id: cleanModelId,
      provider: routingProvider,
      vendor: payload.provider.trim() || "Amazon",
      display_name: payload.display_name.trim(),
      supports_vision: payload.supports_vision,
      supports_temperature:
        payload.supports_temperature ?? !cleanModelId.toLowerCase().includes("ergo"),
      is_active: payload.is_active,
      status: routingProvider === "bedrock" ? "connected" : "unconfigured",
    };
    store.models = [...store.models, created];
    return structuredClone(created);
  },

  async updateModel(
    modelId: string,
    payload: Partial<SaveModelPayload>
  ): Promise<ModelConfig> {
    if (!USE_MOCKS) {
      return requestJson<ModelConfig>(`/api/models/${modelId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    }
    await wait(60);
    const index = store.models.findIndex(
      (m) => m.id === modelId || m.model_id === modelId
    );
    if (index === -1) {
      throw new Error(`Model not found: ${modelId}`);
    }
    const current = store.models[index];
    const nextModelId = (payload.model_id ?? current.model_id ?? current.id)
      .trim()
      .replace(/^(bedrock|google|gemini|openai)\//i, "");
    const updated: ModelConfig = {
      ...current,
      display_name: payload.display_name?.trim() || current.display_name,
      model_id: nextModelId,
      vendor: payload.provider?.trim() || current.vendor,
      supports_vision: payload.supports_vision ?? current.supports_vision,
      supports_temperature:
        payload.supports_temperature ?? current.supports_temperature ?? true,
      is_active: payload.is_active ?? current.is_active,
    };
    store.models[index] = updated;
    return structuredClone(updated);
  },

  async deleteModel(modelId: string): Promise<void> {
    if (!USE_MOCKS) {
      await requestJson<void>(`/api/models/${modelId}`, {
        method: "DELETE",
      });
      return;
    }
    await wait(60);
    const target = store.models.find(
      (m) => m.id === modelId || m.model_id === modelId
    );
    if (
      target &&
      store.agents.some(
        (a) => a.default_model_id === target.id || a.fallback_model_id === target.id
      )
    ) {
      throw new Error(
        "Cannot delete a model assigned to an active agent. Disable its Active toggle instead."
      );
    }
    store.models = store.models.filter(
      (m) => m.id !== modelId && m.model_id !== modelId
    );
  },

  async toggleModel(id: string, isActive?: boolean): Promise<ModelConfig> {
    if (!USE_MOCKS) {
      return requestJson<ModelConfig>(`/api/models/${id}/toggle`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: isActive }),
      });
    }
    await wait(40);
    const index = store.models.findIndex((model) => model.id === id);
    if (index === -1) {
      throw new Error(`Model not found: ${id}`);
    }
    const updated: ModelConfig = {
      ...store.models[index],
      is_active: isActive ?? !store.models[index].is_active,
    };
    store.models[index] = updated;
    return structuredClone(updated);
  },

  async getConversations(): Promise<Conversation[]> {
    if (!USE_MOCKS) return requestJson<Conversation[]>("/api/conversations");
    await wait();
    return structuredClone(
      [...store.conversations]
        .map((conv) => ({
          ...conv,
          message_count:
            store.messages.filter((m) => m.conversation_id === conv.id).length ||
            conv.message_count,
          lead_name:
            mockWidgetLeads.find(
              (lead) =>
                lead.agent_id === conv.agent_id &&
                lead.session_id === conv.session_id
            )?.name ?? conv.lead_name,
        }))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    );
  },

  async listConversations(): Promise<Conversation[]> {
    return this.getConversations();
  },

  async getConversationMessages(conversationId: string): Promise<Message[]> {
    if (!USE_MOCKS) {
      return requestJson<Message[]>(
        `/api/conversations/${conversationId}/messages`
      );
    }
    await wait();
    return structuredClone(
      store.messages
        .filter((message) => message.conversation_id === conversationId)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
    );
  },

  async listConversationMessages(conversationId: string): Promise<Message[]> {
    return this.getConversationMessages(conversationId);
  },

  async deleteConversation(conversationId: string): Promise<void> {
    if (!USE_MOCKS) {
      await requestJson<void>(
        `/api/conversations/${encodeURIComponent(conversationId)}`,
        { method: "DELETE" }
      );
      return;
    }
    await wait(60);
    store.conversations = store.conversations.filter(
      (item) => item.id !== conversationId
    );
    store.messages = store.messages.filter(
      (msg) => msg.conversation_id !== conversationId
    );
  },

  async getChannelConfig(): Promise<WebWidgetChannelConfig> {
    if (!USE_MOCKS) {
      try {
        const raw = window.localStorage.getItem(WIDGET_CONFIG_STORAGE_KEY);
        if (raw) {
          return JSON.parse(raw) as WebWidgetChannelConfig;
        }
      } catch {
        return structuredClone(store.widgetConfig);
      }
      return structuredClone(store.widgetConfig);
    }
    await wait();
    return structuredClone(store.widgetConfig);
  },

  async updateChannelConfig(
    patch: Partial<WebWidgetChannelConfig>
  ): Promise<WebWidgetChannelConfig> {
    if (!USE_MOCKS) {
      const current = await this.getChannelConfig();
      const updated: WebWidgetChannelConfig = { ...current, ...patch };
      try {
        window.localStorage.setItem(WIDGET_CONFIG_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        return updated;
      }
      return updated;
    }
    await wait(40);
    store.widgetConfig = { ...store.widgetConfig, ...patch };
    return structuredClone(store.widgetConfig);
  },

  async sendChat(payload: ChatRequest): Promise<ChatResponse> {
    if (!USE_MOCKS) {
      return requestJson<ChatResponse>("/api/chat", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
    const latency = 180 + (payload.message.length % 190);
    await wait(latency);

    const agent =
      store.agents.find((item) => item.id === payload.agent_id) ?? store.agents[0];
    const activeKnowledge = store.knowledge.filter((ks) =>
      agent?.enabled_knowledge_ids.includes(ks.id)
    );
    const activeSkills = store.skills.filter((sk) =>
      agent?.enabled_skill_ids.includes(sk.id)
    );
    const citedTitles = activeKnowledge.map((ks) => ks.title);
    const skillNames = activeSkills.map((sk) => sk.name);

    const toneLabel = agent
      ? PERSONALITY_PREFIX[agent.personality_preset]
      : "Direct technical response";
    const groundingNote = agent?.behaviors.strict_rag_grounding
      ? citedTitles.length > 0
        ? `Grounded in ${citedTitles.join(", ")}.`
        : "Strict RAG grounding is enabled, and no knowledge sources are currently active."
      : citedTitles.length > 0
        ? `Referencing ${citedTitles.join(", ")}.`
        : "Responding from base system prompt with no active knowledge sources.";
    const skillsNote =
      skillNames.length > 0
        ? ` Active skills applied: ${skillNames.join(", ")}.`
        : "";

    const reply = `[${toneLabel} | ${agent?.name ?? "Kaio Agent"}] Re: "${payload.message.trim()}". ${groundingNote}${skillsNote}`;
    const modelUsed =
      agent?.default_model_id ?? "bedrock/global.amazon.nova-2-lite-v1:0";
    const now = new Date().toISOString();

    let conv = store.conversations.find(
      (item) => item.session_id === payload.session_id
    );
    if (!conv) {
      conv = {
        id: `conv_${Date.now().toString(36)}`,
        session_id: payload.session_id,
        agent_id: agent?.id ?? payload.agent_id,
        agent_name: agent?.name ?? "Kaio Agent",
        channel: payload.is_sandbox ? "sandbox" : "web_widget",
        last_message_preview: reply,
        message_count: 2,
        lead_name: null,
        created_at: now,
        updated_at: now,
      };
      store.conversations = [conv, ...store.conversations];
    } else {
      conv.last_message_preview = reply;
      conv.message_count += 2;
      conv.updated_at = now;
    }

    const assistantNow = new Date(Date.now() + 1).toISOString();
    store.messages.push(
      {
        id: `msg_${Date.now().toString(36)}_u`,
        conversation_id: conv.id,
        role: "user",
        content: payload.message.trim(),
        created_at: now,
      },
      {
        id: `msg_${Date.now().toString(36)}_a`,
        conversation_id: conv.id,
        role: "assistant",
        content: reply,
        sources_used: citedTitles,
        model_used: modelUsed,
        latency_ms: latency,
        created_at: assistantNow,
      }
    );

    return {
      session_id: payload.session_id,
      reply,
      sources_used: citedTitles,
      model_used: modelUsed,
      latency_ms: latency,
      created_at: assistantNow,
    };
  },

  async updateAgentWidget(
    agentId: string,
    payload: AgentWidgetPayload
  ): Promise<Agent> {
    if (!USE_MOCKS) {
      return requestJson<Agent>(`/api/agents/${agentId}/widget`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    }
    await wait(80);
    const index = store.agents.findIndex((item) => item.id === agentId);
    if (index === -1) {
      throw new Error(`Agent not found: ${agentId}`);
    }
    const current = store.agents[index];
    const nextKey =
      payload.regenerate_key || !current.widget_key
        ? `pk_live_${Math.random().toString(16).slice(2, 14)}${Date.now().toString(16)}`
        : current.widget_key;
    const updated: Agent = {
      ...current,
      widget_enabled: payload.widget_enabled ?? current.widget_enabled ?? false,
      widget_key: nextKey,
      widget_title:
        payload.widget_title !== undefined
          ? payload.widget_title
          : current.widget_title,
      widget_subtitle:
        payload.widget_subtitle !== undefined
          ? payload.widget_subtitle
          : current.widget_subtitle,
      widget_accent_color:
        payload.widget_accent_color ?? current.widget_accent_color ?? "#216CFD",
      widget_welcome_message:
        payload.widget_welcome_message !== undefined
          ? payload.widget_welcome_message
          : current.widget_welcome_message,
      widget_allowed_domains:
        payload.widget_allowed_domains !== undefined
          ? payload.widget_allowed_domains
          : current.widget_allowed_domains,
      updated_at: new Date().toISOString(),
    };
    store.agents[index] = updated;
    return syncMockAgentKnowledge(structuredClone(updated));
  },

  async getAgentLeads(agentId: string): Promise<WidgetLead[]> {
    if (!USE_MOCKS) {
      return requestJson<WidgetLead[]>(`/api/agents/${agentId}/leads`);
    }
    await wait(60);
    return structuredClone(
      mockWidgetLeads.filter((lead) => lead.agent_id === agentId)
    );
  },

  async deleteAgentLead(agentId: string, leadId: string): Promise<void> {
    if (!USE_MOCKS) {
      await requestJson<void>(`/api/agents/${agentId}/leads/${leadId}`, {
        method: "DELETE",
      });
      return;
    }
    await wait(60);
    const index = mockWidgetLeads.findIndex(
      (lead) => lead.agent_id === agentId && lead.id === leadId
    );
    if (index !== -1) {
      mockWidgetLeads.splice(index, 1);
    }
  },

  async getWhatsAppChannel(): Promise<WhatsAppChannel> {
    if (!USE_MOCKS) {
      return requestJson<WhatsAppChannel>("/api/channels/whatsapp");
    }
    await wait(60);
    return structuredClone(mockWhatsAppChannel);
  },

  async updateWhatsAppChannel(
    payload: WhatsAppChannelUpdatePayload
  ): Promise<WhatsAppChannel> {
    if (!USE_MOCKS) {
      return requestJson<WhatsAppChannel>("/api/channels/whatsapp", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    }
    await wait(60);
    const nextAgentId =
      payload.agent_id !== undefined ? payload.agent_id : mockWhatsAppChannel.agent_id;
    const foundAgent = nextAgentId
      ? store.agents.find((item) => item.id === nextAgentId)
      : undefined;
    mockWhatsAppChannel = {
      ...mockWhatsAppChannel,
      agent_id: nextAgentId,
      agent_name: foundAgent?.name ?? null,
      is_enabled:
        payload.is_enabled !== undefined
          ? payload.is_enabled
          : mockWhatsAppChannel.is_enabled,
      updated_at: new Date().toISOString(),
    };
    return structuredClone(mockWhatsAppChannel);
  },

  async connectWhatsAppChannel(agentId?: string): Promise<WhatsAppChannel> {
    if (!USE_MOCKS) {
      return requestJson<WhatsAppChannel>("/api/channels/whatsapp/connect", {
        method: "POST",
        body: JSON.stringify(agentId ? { agent_id: agentId } : {}),
      });
    }
    await wait(120);
    const nextAgentId = agentId ?? mockWhatsAppChannel.agent_id;
    if (!nextAgentId) {
      throw new ApiError("Assign an AI agent before connecting WhatsApp.", 400);
    }
    const foundAgent = store.agents.find((item) => item.id === nextAgentId);
    mockWhatsAppChannel = {
      ...mockWhatsAppChannel,
      agent_id: nextAgentId,
      agent_name: foundAgent?.name ?? null,
      is_enabled: true,
      status: "SCAN_QR_CODE",
      last_error: null,
      waha_reachable: true,
      updated_at: new Date().toISOString(),
    };
    return structuredClone(mockWhatsAppChannel);
  },

  async getWhatsAppQr(): Promise<WhatsAppQrResponse> {
    if (!USE_MOCKS) {
      return requestJson<WhatsAppQrResponse>("/api/channels/whatsapp/qr");
    }
    await wait(60);
    return {
      status: mockWhatsAppChannel.status,
      mimetype: null,
      data: null,
    };
  },

  async disconnectWhatsAppChannel(): Promise<WhatsAppChannel> {
    if (!USE_MOCKS) {
      return requestJson<WhatsAppChannel>("/api/channels/whatsapp/disconnect", {
        method: "POST",
      });
    }
    await wait(80);
    mockWhatsAppChannel = {
      ...mockWhatsAppChannel,
      is_enabled: false,
      status: "STOPPED",
      phone_number: null,
      push_name: null,
      last_error: null,
      updated_at: new Date().toISOString(),
    };
    return structuredClone(mockWhatsAppChannel);
  },
};
