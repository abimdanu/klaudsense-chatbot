# Data Contract — Kaio MVP

All frontend mocks (`src/mocks/seed.ts`), TypeScript definitions (`src/types/kaio.ts`), and backend FastAPI/Pydantic endpoints MUST conform to these exact contracts.

## 1. TypeScript Interfaces (`frontend/src/types/kaio.ts`)

```typescript
export type TemperaturePreset = "default" | "precise" | "balance" | "creative" | "custom";
export type PersonalityPreset = "sales" | "professional" | "marketing" | "custom";
export type ModelProvider = "bedrock" | "google" | "openai";

export interface ModelConfig {
  id: string;                 // e.g., "bedrock/global.amazon.ergo-1.0"
  model_id?: string;          // e.g., "global.amazon.ergo-1.0"
  provider: ModelProvider;
  vendor?: string;            // e.g., "Amazon", "Google", "OpenAI"
  display_name: string;       // e.g., "Amazon Ergo 1.0"
  supports_vision?: boolean;
  supports_temperature?: boolean;
  is_active: boolean;
  status: "connected" | "unconfigured";
  created_at?: string;
  updated_at?: string;
}

export type KnowledgeStatus =
  | "ready"
  | "indexing"
  | "processing"
  | "error"
  | "failed";

export interface KnowledgeFolder {
  id: string;
  workspace_id: string;
  parent_id: string | null;
  name: string;
  created_at: string;         // ISO 8601
  updated_at: string;
}

export interface KnowledgeChunkDetail {
  id: string;
  chunk_index: number;
  content: string;
  token_count?: number | null;
}

export interface KnowledgeSource {
  id: string;
  folder_id?: string | null;
  title: string;
  source_type: "text" | "pdf" | "url";
  source_url?: string | null;
  content_preview: string;
  chunk_count: number;
  status: KnowledgeStatus;
  error_message?: string | null;
  last_synced_at?: string | null;
  created_at: string;         // ISO 8601
}

export interface KnowledgeSourceDetail extends KnowledgeSource {
  content_hash?: string | null;
  embedding_model?: string | null; // e.g., "bedrock/global.cohere.embed-v4:0"
  error_message?: string | null;
  updated_at: string;
  chunks: KnowledgeChunkDetail[];
}

export interface SourceCitation {
  source_id: string;
  source_title: string;
  chunk_index: number;
  score: number;
  snippet: string;
}

export interface AgentToggleResult {
  agent_id: string;
  source_id?: string;
  skill_id?: string;
  is_enabled: boolean;
}

export interface AgentFolderToggleResult {
  agent_id: string;
  folder_id: string;
  is_enabled: boolean | null;
}

export interface Skill {
  id: string;
  slug: string;
  name: string;
  description: string;
  instructions: string;       // Appended to system prompt when enabled for an agent
  agent_count: number;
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
  temperature_value: number | null; // precise=0.1, balance=0.5, creative=0.8, default=null
  personality_preset: PersonalityPreset;
  system_prompt: string;
  behaviors: AgentBehaviorFlags;
  enabled_knowledge_ids: string[];  // Effective KnowledgeSource IDs enabled for this agent
  knowledge_count?: number;
  enabled_skill_ids: string[];      // Skill IDs toggled ON for this agent
  knowledge_folder_rules?: Record<string, boolean>;
  knowledge_overrides?: Record<string, boolean>;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  sources_used?: (SourceCitation | string)[];
  model_used?: string;
  latency_ms?: number;
  created_at: string;         // ISO 8601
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

export interface ChatHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  agent_id: string;
  session_id: string;
  message: string;
  is_sandbox?: boolean;       // true when called from Agent Detail Test Chat Drawer
  history?: ChatHistoryMessage[];
}

export interface ChatResponse {
  session_id: string;
  reply: string;
  sources_used: (SourceCitation | string)[];
  model_used: string;
  latency_ms: number;
  created_at: string;         // ISO 8601
}
```
