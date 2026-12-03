export type TemperaturePreset = "default" | "precise" | "balance" | "creative" | "custom";
export type PersonalityPreset = "sales" | "professional" | "marketing" | "custom";
export type ModelProvider = "bedrock" | "google" | "openai";

export interface ModelConfig {
  id: string;
  provider: ModelProvider;
  display_name: string;
  is_active: boolean;
  status: "connected" | "unconfigured";
}

export interface KnowledgeSource {
  id: string;
  title: string;
  source_type: "text" | "pdf";
  content_preview: string;
  chunk_count: number;
  status: "ready" | "indexing" | "error";
  created_at: string;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  instructions: string;
  created_at: string;
  updated_at: string;
}

export interface AgentBehaviorFlags {
  allow_resolve_conversations: boolean;
  strict_rag_grounding: boolean;
  allow_silent_replies: boolean;
}

export interface Agent {
  id: string;
  name: string;
  description: string;
  default_model_id: string;
  fallback_model_id: string | null;
  temperature_preset: TemperaturePreset;
  temperature_value: number | null;
  personality_preset: PersonalityPreset;
  system_prompt: string;
  behaviors: AgentBehaviorFlags;
  enabled_knowledge_ids: string[];
  enabled_skill_ids: string[];
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  sources_used?: string[];
  model_used?: string;
  latency_ms?: number;
  created_at: string;
}

export interface Conversation {
  id: string;
  session_id: string;
  agent_id: string;
  agent_name: string;
  channel: "web_widget" | "sandbox";
  last_message_preview: string;
  updated_at: string;
  created_at: string;
}

export interface ChatRequest {
  agent_id: string;
  session_id: string;
  message: string;
  is_sandbox?: boolean;
}

export interface ChatResponse {
  session_id: string;
  reply: string;
  sources_used: string[];
  model_used: string;
  latency_ms: number;
}
