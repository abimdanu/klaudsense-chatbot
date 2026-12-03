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
  ChatRequest,
  ChatResponse,
  Conversation,
  KnowledgeSource,
  Message,
  ModelConfig,
  PersonalityPreset,
  Skill,
} from "../types/kaio";

const USE_MOCKS = import.meta.env.VITE_USE_MOCKS === "true";
const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:8000";

interface MockStore {
  agents: Agent[];
  knowledge: KnowledgeSource[];
  skills: Skill[];
  models: ModelConfig[];
  conversations: Conversation[];
  messages: Message[];
  widgetConfig: WebWidgetChannelConfig;
}

const store: MockStore = {
  agents: structuredClone(SEED_AGENTS),
  knowledge: structuredClone(SEED_KNOWLEDGE_SOURCES),
  skills: structuredClone(SEED_SKILLS),
  models: structuredClone(SEED_MODELS),
  conversations: structuredClone(SEED_CONVERSATIONS),
  messages: structuredClone(SEED_MESSAGES),
  widgetConfig: structuredClone(SEED_WIDGET_CONFIG),
};

function wait(ms = 60): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: { "Content-Type": "application/json", ...init?.headers },
    ...init,
  });
  if (!response.ok) {
    throw new Error(`API error ${response.status}: ${response.statusText}`);
  }
  return (await response.json()) as T;
}

export type CreateAgentPayload = Partial<
  Omit<Agent, "id" | "created_at" | "updated_at">
>;

export interface CreateKnowledgePayload {
  title: string;
  source_type: "text" | "pdf";
  content: string;
}

export interface SaveSkillPayload {
  name: string;
  description: string;
  instructions: string;
}

const PERSONALITY_PREFIX: Record<PersonalityPreset, string> = {
  sales: "Consultative sales response",
  professional: "Direct technical response",
  marketing: "Clear product-positioning response",
  custom: "Custom-prompt response",
};

export const api = {
  async listAgents(): Promise<Agent[]> {
    if (!USE_MOCKS) return requestJson<Agent[]>("/api/agents");
    await wait();
    return structuredClone(store.agents);
  },

  async getAgent(id: string): Promise<Agent | null> {
    if (!USE_MOCKS) return requestJson<Agent>(`/api/agents/${id}`);
    await wait();
    const found = store.agents.find((agent) => agent.id === id);
    return found ? structuredClone(found) : null;
  },

  async createAgent(payload: CreateAgentPayload = {}): Promise<Agent> {
    if (!USE_MOCKS) {
      return requestJson<Agent>("/api/agents", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
    await wait();
    const now = new Date().toISOString();
    const firstActiveModel =
      store.models.find((m) => m.is_active)?.id ??
      store.models[0]?.id ??
      "bedrock/anthropic.claude-haiku-4-5";
    const draftNumber = store.agents.length + 1;

    const created: Agent = {
      id: `ag_${Date.now().toString(36)}`,
      name: payload.name?.trim() || `Untitled Agent ${draftNumber}`,
      description:
        payload.description?.trim() ||
        "Draft agent configuration. Set purpose, model routing, and knowledge grounding.",
      default_model_id: payload.default_model_id ?? firstActiveModel,
      fallback_model_id: payload.fallback_model_id ?? null,
      temperature_preset: payload.temperature_preset ?? "balance",
      temperature_value:
        payload.temperature_value !== undefined ? payload.temperature_value : 0.5,
      personality_preset: payload.personality_preset ?? "professional",
      system_prompt:
        payload.system_prompt ??
        "You are a helpful technical assistant configured in Kaio. Answer clearly using verified workspace knowledge.",
      behaviors: payload.behaviors ?? {
        allow_resolve_conversations: false,
        strict_rag_grounding: true,
        allow_silent_replies: false,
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
    if (!USE_MOCKS) {
      return requestJson<Agent>(`/api/agents/${id}`, {
        method: "PUT",
        body: JSON.stringify(patch),
      });
    }
    await wait();
    const index = store.agents.findIndex((agent) => agent.id === id);
    if (index === -1) {
      throw new Error(`Agent not found: ${id}`);
    }
    const updated: Agent = {
      ...store.agents[index],
      ...patch,
      id,
      updated_at: new Date().toISOString(),
    };
    store.agents[index] = updated;
    return structuredClone(updated);
  },

  async getKnowledge(): Promise<KnowledgeSource[]> {
    if (!USE_MOCKS) return requestJson<KnowledgeSource[]>("/api/knowledge");
    await wait();
    return structuredClone(store.knowledge);
  },

  async listKnowledgeSources(): Promise<KnowledgeSource[]> {
    return this.getKnowledge();
  },

  async createKnowledge(payload: CreateKnowledgePayload): Promise<KnowledgeSource> {
    if (!USE_MOCKS) {
      return requestJson<KnowledgeSource>("/api/knowledge", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
    await wait(120);
    const cleaned = payload.content.trim();
    const preview =
      cleaned.length > 180 ? `${cleaned.slice(0, 177)}...` : cleaned;
    const chunkCount = Math.max(1, Math.ceil(cleaned.length / 450));

    const created: KnowledgeSource = {
      id: `ks_${Date.now().toString(36)}`,
      title: payload.title.trim(),
      source_type: payload.source_type,
      content_preview: preview || "Uploaded document indexed for retrieval.",
      chunk_count: chunkCount,
      status: "ready",
      created_at: new Date().toISOString(),
    };
    store.knowledge = [created, ...store.knowledge];
    return structuredClone(created);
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
  ): Promise<Agent> {
    if (!USE_MOCKS) {
      return requestJson<Agent>(`/api/agents/${agentId}/knowledge/${knowledgeId}`, {
        method: "PUT",
        body: JSON.stringify({ enabled }),
      });
    }
    await wait(40);
    const index = store.agents.findIndex((agent) => agent.id === agentId);
    if (index === -1) {
      throw new Error(`Agent not found: ${agentId}`);
    }
    const current = store.agents[index];
    const currentlyEnabled = current.enabled_knowledge_ids.includes(knowledgeId);
    const shouldEnable = enabled ?? !currentlyEnabled;
    const nextIds = shouldEnable
      ? Array.from(new Set([...current.enabled_knowledge_ids, knowledgeId]))
      : current.enabled_knowledge_ids.filter((id) => id !== knowledgeId);

    const updated: Agent = {
      ...current,
      enabled_knowledge_ids: nextIds,
      updated_at: new Date().toISOString(),
    };
    store.agents[index] = updated;
    return structuredClone(updated);
  },

  async getSkills(): Promise<Skill[]> {
    if (!USE_MOCKS) return requestJson<Skill[]>("/api/skills");
    await wait();
    return structuredClone(store.skills);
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
    const created: Skill = {
      id: `sk_${Date.now().toString(36)}`,
      name: payload.name.trim(),
      description: payload.description.trim(),
      instructions: payload.instructions.trim(),
      created_at: now,
      updated_at: now,
    };
    store.skills = [created, ...store.skills];
    return structuredClone(created);
  },

  async updateSkill(id: string, payload: SaveSkillPayload): Promise<Skill> {
    if (!USE_MOCKS) {
      return requestJson<Skill>(`/api/skills/${id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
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
  ): Promise<Agent> {
    if (!USE_MOCKS) {
      return requestJson<Agent>(`/api/agents/${agentId}/skills/${skillId}`, {
        method: "PUT",
        body: JSON.stringify({ enabled }),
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

    const updated: Agent = {
      ...current,
      enabled_skill_ids: nextIds,
      updated_at: new Date().toISOString(),
    };
    store.agents[index] = updated;
    return structuredClone(updated);
  },

  async getModels(): Promise<ModelConfig[]> {
    if (!USE_MOCKS) return requestJson<ModelConfig[]>("/api/models");
    await wait();
    return structuredClone(store.models);
  },

  async listModels(): Promise<ModelConfig[]> {
    return this.getModels();
  },

  async toggleModel(id: string, isActive?: boolean): Promise<ModelConfig> {
    if (!USE_MOCKS) {
      return requestJson<ModelConfig>(`/api/models/${encodeURIComponent(id)}`, {
        method: "PUT",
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
      [...store.conversations].sort((a, b) =>
        b.updated_at.localeCompare(a.updated_at)
      )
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

  async getChannelConfig(): Promise<WebWidgetChannelConfig> {
    if (!USE_MOCKS) {
      return requestJson<WebWidgetChannelConfig>("/api/channels/web-widget");
    }
    await wait();
    return structuredClone(store.widgetConfig);
  },

  async updateChannelConfig(
    patch: Partial<WebWidgetChannelConfig>
  ): Promise<WebWidgetChannelConfig> {
    if (!USE_MOCKS) {
      return requestJson<WebWidgetChannelConfig>("/api/channels/web-widget", {
        method: "PUT",
        body: JSON.stringify(patch),
      });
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
      agent?.default_model_id ?? "bedrock/anthropic.claude-haiku-4-5";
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
        created_at: now,
        updated_at: now,
      };
      store.conversations = [conv, ...store.conversations];
    } else {
      conv.last_message_preview = reply;
      conv.updated_at = now;
    }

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
        created_at: new Date(Date.now() + 1).toISOString(),
      }
    );

    return {
      session_id: payload.session_id,
      reply,
      sources_used: citedTitles,
      model_used: modelUsed,
      latency_ms: latency,
    };
  },
};
