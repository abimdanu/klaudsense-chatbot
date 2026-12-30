export type TemperaturePreset = "default" | "precise" | "balance" | "creative" | "custom";
export type PersonalityPreset = "sales" | "professional" | "marketing" | "custom";
export type ModelProvider = "bedrock" | "google" | "openai";
export type WorkspacePlanTier = "internal" | "poc" | "starter" | "pro" | "enterprise";
export type WorkspaceRole = "owner" | "admin" | "editor" | "viewer";

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  is_superadmin: boolean;
  last_login_at: string | null;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  plan_tier: WorkspacePlanTier;
}

export type EntitlementsMap = Record<string, boolean | number>;

export interface AuthSession {
  user: AuthUser;
  workspace: Workspace;
  role: WorkspaceRole;
  entitlements: EntitlementsMap;
}

export interface ModelConfig {
  id: string;
  model_id?: string;
  provider: ModelProvider;
  vendor?: string;
  display_name: string;
  supports_vision?: boolean;
  supports_temperature?: boolean;
  is_active: boolean;
  status: "connected" | "unconfigured";
  created_at?: string;
  updated_at?: string;
}

export interface DiscoveredBedrockModel {
  display_name: string;
  model_id: string;
  provider: string;
  supports_vision: boolean;
  supports_temperature?: boolean;
  routing_type: "inference_profile" | "on_demand";
  already_registered: boolean;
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
  created_at: string;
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
  created_at: string;
}

export interface KnowledgeSourceDetail extends KnowledgeSource {
  content?: string;
  content_hash?: string | null;
  embedding_model?: string | null;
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
  instructions: string;
  agent_count: number;
  created_at: string;
  updated_at: string;
}

export interface AgentBehaviorFlags {
  allow_resolve_conversations: boolean;
  strict_rag_grounding: boolean;
  allow_silent_replies: boolean;
  auto_capture_leads?: boolean;
  escalation_contact_url?: string | null;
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
  knowledge_count?: number;
  enabled_skill_ids: string[];
  knowledge_folder_rules?: Record<string, boolean>;
  knowledge_overrides?: Record<string, boolean>;
  widget_enabled?: boolean;
  widget_key?: string | null;
  widget_title?: string | null;
  widget_subtitle?: string | null;
  widget_accent_color?: string;
  widget_welcome_message?: string | null;
  widget_allowed_domains?: string | null;
  lead_count?: number;
  created_at: string;
  updated_at: string;
}

export interface AgentWidgetPayload {
  widget_enabled?: boolean;
  widget_title?: string | null;
  widget_subtitle?: string | null;
  widget_accent_color?: string;
  widget_welcome_message?: string | null;
  widget_allowed_domains?: string | null;
  regenerate_key?: boolean;
}

export interface WidgetLead {
  id: string;
  agent_id: string;
  session_id: string | null;
  name: string;
  contact_info: string;
  company?: string | null;
  notes?: string | null;
  created_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  sources_used?: (SourceCitation | string)[];
  model_used?: string;
  latency_ms?: number;
  created_at: string;
}

export interface Conversation {
  id: string;
  session_id: string;
  agent_id: string;
  agent_name: string;
  channel: "web_widget" | "sandbox" | "whatsapp";
  last_message_preview: string;
  message_count: number;
  lead_name: string | null;
  visitor_name?: string | null;
  updated_at: string;
  created_at: string;
}

export type WhatsAppChannelStatus =
  | "STOPPED"
  | "STARTING"
  | "SCAN_QR_CODE"
  | "WORKING"
  | "FAILED";

export interface WhatsAppChannel {
  id: string;
  session_name: string;
  agent_id: string | null;
  agent_name: string | null;
  is_enabled: boolean;
  status: WhatsAppChannelStatus;
  phone_number: string | null;
  push_name: string | null;
  last_error: string | null;
  waha_reachable: boolean;
  updated_at: string;
}

export interface WhatsAppChannelUpdatePayload {
  agent_id?: string | null;
  is_enabled?: boolean;
}

export interface WhatsAppQrResponse {
  status: WhatsAppChannelStatus;
  mimetype: string | null;
  data: string | null;
}

export interface ChatHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  agent_id: string;
  session_id: string;
  message: string;
  is_sandbox?: boolean;
  history?: ChatHistoryMessage[];
}

export interface ChatResponse {
  session_id: string;
  reply: string;
  sources_used: (SourceCitation | string)[];
  model_used: string;
  latency_ms: number;
  created_at: string;
}
