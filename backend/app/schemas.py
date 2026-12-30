from datetime import datetime, timezone
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

TemperaturePreset = Literal["default", "precise", "balance", "creative", "custom"]
PersonalityPreset = Literal["sales", "professional", "marketing", "custom"]
ModelProvider = Literal["bedrock", "google", "openai"]


class ModelConfigOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    model_id: str
    provider: ModelProvider
    vendor: str = "Amazon"
    display_name: str
    supports_vision: bool = False
    supports_temperature: bool = True
    is_active: bool
    status: Literal["connected", "unconfigured"]
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ModelToggleIn(BaseModel):
    is_active: bool | None = None


class ModelCreateIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    display_name: str | None = Field(default=None, min_length=1, max_length=255)
    model_id: str = Field(min_length=1, max_length=255)
    provider: str = Field(default="Amazon", min_length=1, max_length=64)
    vendor: str | None = Field(default=None, max_length=64)
    supports_vision: bool = False
    supports_temperature: bool | None = None
    is_active: bool = True


class ModelUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    display_name: str | None = Field(default=None, min_length=1, max_length=255)
    model_id: str | None = Field(default=None, min_length=1, max_length=255)
    provider: str | None = Field(default=None, min_length=1, max_length=64)
    vendor: str | None = Field(default=None, max_length=64)
    supports_vision: bool | None = None
    supports_temperature: bool | None = None
    is_active: bool | None = None


class BedrockDiscoveredModelOut(BaseModel):
    display_name: str
    model_id: str
    provider: str
    supports_vision: bool
    supports_temperature: bool = True
    routing_type: Literal["inference_profile", "on_demand"]
    already_registered: bool = False


class KnowledgeFolderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    workspace_id: str
    parent_id: str | None = None
    name: str
    created_at: datetime
    updated_at: datetime


class KnowledgeFolderCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    parent_id: str | None = None


class KnowledgeFolderUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    parent_id: str | None = None


class KnowledgeSourceMoveIn(BaseModel):
    folder_id: str | None = None


def normalize_slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.strip().lower()).strip("-")[:128]


class KnowledgeChunkOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    chunk_index: int
    content: str
    token_count: int | None = None


class KnowledgeSourceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    folder_id: str | None = None
    title: str
    source_type: Literal["text", "pdf", "url"]
    source_url: str | None = None
    content_preview: str
    chunk_count: int
    status: Literal["ready", "indexing", "processing", "error", "failed"]
    last_synced_at: datetime | None = None
    created_at: datetime


KnowledgeSourceResponse = KnowledgeSourceOut


class KnowledgeSourceDetailOut(KnowledgeSourceOut):
    content: str = ""
    content_hash: str | None = None
    embedding_model: str | None = None
    error_message: str | None = None
    updated_at: datetime
    chunks: list[KnowledgeChunkOut] = Field(default_factory=list)


class KnowledgeUpdateIn(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    content: str | None = None


class KnowledgeCreateJson(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    content: str = Field(min_length=1)
    source_type: Literal["text", "pdf"] = "text"
    folder_id: str | None = None


class KnowledgeUrlCreateIn(BaseModel):
    url: str = Field(min_length=1, max_length=2048)
    title: str | None = Field(default=None, max_length=255)
    folder_id: str | None = None
    crawl_subpages: bool = False
    max_pages: int = Field(default=10, ge=1, le=15)


class SkillOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    slug: str
    name: str
    description: str
    instructions: str
    agent_count: int = 0
    created_at: datetime
    updated_at: datetime


class SkillCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    slug: str | None = Field(default=None, max_length=128)
    description: str = ""
    instructions: str = Field(min_length=1)

    @field_validator("slug")
    @classmethod
    def validate_slug(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = normalize_slug(value)
        if not cleaned:
            raise ValueError("slug must be non-empty lowercase kebab-case [a-z0-9-]+")
        return cleaned


class SkillUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    instructions: str | None = Field(default=None, min_length=1)


SkillCreateIn = SkillCreate
SkillUpdateIn = SkillUpdate


class AgentBehaviorFlags(BaseModel):
    allow_resolve_conversations: bool = False
    strict_rag_grounding: bool = True
    allow_silent_replies: bool = False
    auto_capture_leads: bool = False
    escalation_contact_url: str | None = Field(default=None, max_length=500)

    @field_validator("escalation_contact_url", mode="before")
    @classmethod
    def normalize_escalation_contact_url(cls, value: object) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("escalation_contact_url must be a string")
        cleaned = value.strip()
        if not cleaned:
            return None
        if len(cleaned) > 500:
            raise ValueError("escalation_contact_url must be at most 500 characters")
        return cleaned


class AgentOut(BaseModel):
    id: str
    name: str
    description: str
    default_model_id: str
    fallback_model_id: str | None
    temperature_preset: TemperaturePreset
    temperature_value: float | None
    personality_preset: PersonalityPreset
    system_prompt: str
    behaviors: AgentBehaviorFlags
    enabled_knowledge_ids: list[str]
    knowledge_count: int = 0
    enabled_skill_ids: list[str]
    knowledge_folder_rules: dict[str, bool] = Field(default_factory=dict)
    knowledge_overrides: dict[str, bool] = Field(default_factory=dict)
    widget_enabled: bool = False
    widget_key: str | None = None
    widget_title: str | None = None
    widget_subtitle: str | None = None
    widget_accent_color: str = "#216CFD"
    widget_welcome_message: str | None = None
    widget_allowed_domains: str | None = None
    lead_count: int = 0
    created_at: datetime
    updated_at: datetime


class AgentCreate(BaseModel):
    name: str | None = None
    description: str | None = None
    default_model_id: str | None = "bedrock/global.amazon.nova-2-lite-v1:0"
    fallback_model_id: str | None = None
    temperature_preset: TemperaturePreset = "balance"
    temperature_value: float | None = None
    personality_preset: PersonalityPreset = "professional"
    system_prompt: str | None = None
    behaviors: AgentBehaviorFlags = Field(default_factory=AgentBehaviorFlags)
    enabled_knowledge_ids: list[str] = Field(default_factory=list)
    enabled_skill_ids: list[str] = Field(default_factory=list)


class AgentUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = None
    default_model_id: str | None = None
    fallback_model_id: str | None = None
    temperature_preset: TemperaturePreset | None = None
    temperature_value: float | None = None
    personality_preset: PersonalityPreset | None = None
    system_prompt: str | None = None
    behaviors: AgentBehaviorFlags | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Agent name cannot be empty")
        return cleaned


class AgentLinkToggleIn(BaseModel):
    is_enabled: bool | None = None


class AgentKnowledgeToggleOut(BaseModel):
    agent_id: str
    source_id: str
    is_enabled: bool


class AgentKnowledgeFolderToggleOut(BaseModel):
    agent_id: str
    folder_id: str
    is_enabled: bool | None


class AgentSkillToggleOut(BaseModel):
    agent_id: str
    skill_id: str
    is_enabled: bool


class SourceCitation(BaseModel):
    source_id: str
    source_title: str
    chunk_index: int
    score: float
    snippet: str


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    conversation_id: str
    role: Literal["user", "assistant"]
    content: str
    sources_used: list[SourceCitation | str] = Field(default_factory=list)
    model_used: str | None = None
    latency_ms: int | None = None
    created_at: datetime


class ConversationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    session_id: str
    agent_id: str
    agent_name: str
    channel: Literal["web_widget", "sandbox", "whatsapp"]
    last_message_preview: str
    message_count: int = 0
    lead_name: str | None = None
    visitor_name: str | None = None
    updated_at: datetime
    created_at: datetime


class ChatHistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1)


class ChatRequest(BaseModel):
    agent_id: str
    session_id: str
    message: str = Field(min_length=1)
    is_sandbox: bool = False
    history: list[ChatHistoryMessage] = Field(default_factory=list)


class ChatResponse(BaseModel):
    session_id: str
    reply: str
    sources_used: list[SourceCitation]
    model_used: str
    latency_ms: int
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class HealthOut(BaseModel):
    status: Literal["ok"]
    database: Literal["connected"]
    pgvector: Literal["enabled"]


class AgentWidgetUpdateIn(BaseModel):
    widget_enabled: bool | None = None
    widget_title: str | None = Field(default=None, max_length=100)
    widget_subtitle: str | None = Field(default=None, max_length=160)
    widget_accent_color: str | None = Field(default=None, max_length=20)
    widget_welcome_message: str | None = None
    widget_allowed_domains: str | None = None
    regenerate_key: bool = False


class WidgetConfigOut(BaseModel):
    enabled: bool
    title: str
    subtitle: str
    accent_color: str
    welcome_message: str


class WidgetChatRequest(BaseModel):
    key: str = Field(min_length=1, max_length=64)
    session_id: str | None = Field(default=None, max_length=128)
    message: str = Field(min_length=1)


class WidgetChatResponse(BaseModel):
    reply: str
    session_id: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class WidgetLeadCreateIn(BaseModel):
    key: str = Field(min_length=1, max_length=64)
    session_id: str | None = Field(default=None, max_length=128)
    name: str = Field(min_length=1, max_length=120)
    contact_info: str = Field(min_length=1, max_length=160)
    company: str | None = Field(default=None, max_length=160)
    notes: str | None = None


class WidgetLeadCreateOut(BaseModel):
    status: Literal["ok"] = "ok"
    id: str


class WidgetLeadOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    agent_id: str
    session_id: str | None = None
    name: str
    contact_info: str
    company: str | None = None
    notes: str | None = None
    created_at: datetime


WorkspacePlanTier = Literal["internal", "poc", "starter", "pro", "enterprise"]
WorkspaceRole = Literal["owner", "admin", "editor", "viewer"]


class AuthUserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    email: str
    full_name: str
    is_active: bool
    is_superadmin: bool
    created_at: datetime
    last_login_at: datetime | None = None


class WorkspaceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    slug: str
    plan_tier: WorkspacePlanTier
    entitlement_overrides: dict[str, bool | int] = Field(default_factory=dict)
    created_at: datetime
    updated_at: datetime


class AuthLoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=1024)


class AuthSessionOut(BaseModel):
    user: AuthUserOut
    workspace: WorkspaceOut
    role: WorkspaceRole
    entitlements: dict[str, bool | int]


class WorkspaceMembershipItemOut(BaseModel):
    workspace: WorkspaceOut
    role: WorkspaceRole


class WorkspaceSwitchIn(BaseModel):
    workspace_id: str = Field(min_length=1, max_length=64)


WhatsAppChannelStatus = Literal["STOPPED", "STARTING", "SCAN_QR_CODE", "WORKING", "FAILED"]


class WhatsAppChannelOut(BaseModel):
    id: str
    session_name: str
    agent_id: str | None = None
    agent_name: str | None = None
    is_enabled: bool
    status: WhatsAppChannelStatus
    phone_number: str | None = None
    push_name: str | None = None
    last_error: str | None = None
    waha_reachable: bool = True
    updated_at: datetime


class WhatsAppChannelUpdateIn(BaseModel):
    agent_id: str | None = None
    is_enabled: bool | None = None


class WhatsAppQrOut(BaseModel):
    status: WhatsAppChannelStatus
    mimetype: str | None = None
    data: str | None = None
