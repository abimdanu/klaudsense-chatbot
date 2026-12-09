import type {
  Agent,
  Conversation,
  KnowledgeSource,
  Message,
  ModelConfig,
  Skill,
} from "../types/kaio";

export const SEED_MODELS: ModelConfig[] = [
  {
    id: "bedrock/global.amazon.ergo-1.0",
    model_id: "global.amazon.ergo-1.0",
    provider: "bedrock",
    vendor: "Amazon",
    display_name: "Amazon Ergo 1.0",
    supports_vision: false,
    supports_temperature: false,
    is_active: true,
    status: "connected",
  },
  {
    id: "bedrock/global.amazon.nova-2-lite-v1:0",
    model_id: "global.amazon.nova-2-lite-v1:0",
    provider: "bedrock",
    vendor: "Amazon",
    display_name: "Amazon Nova 2 Lite",
    supports_vision: true,
    supports_temperature: true,
    is_active: true,
    status: "connected",
  },
  {
    id: "bedrock/anthropic.claude-haiku-4-5",
    model_id: "anthropic.claude-haiku-4-5",
    provider: "bedrock",
    vendor: "Anthropic",
    display_name: "Claude Haiku 4.5 (AWS Bedrock)",
    supports_vision: false,
    supports_temperature: true,
    is_active: true,
    status: "connected",
  },
  {
    id: "google/gemini-2.5-flash",
    model_id: "gemini-2.5-flash",
    provider: "google",
    vendor: "Google",
    display_name: "Gemini 2.5 Flash (Google)",
    supports_vision: false,
    supports_temperature: true,
    is_active: true,
    status: "connected",
  },
  {
    id: "openai/gpt-4o-mini",
    model_id: "gpt-4o-mini",
    provider: "openai",
    vendor: "OpenAI",
    display_name: "GPT-4o Mini (OpenAI)",
    supports_vision: false,
    supports_temperature: true,
    is_active: true,
    status: "unconfigured",
  },
];

export const SEED_KNOWLEDGE_SOURCES: KnowledgeSource[] = [
  {
    id: "ks_klaudsense_overview",
    title: "Klaudsense Company & Service Catalog",
    source_type: "pdf",
    content_preview:
      "PT. Klaudsense Era Solusi builds enterprise cloud systems, AI customer operations tooling, and AWS integration pipelines for Southeast Asian B2B teams.",
    chunk_count: 18,
    status: "ready",
    created_at: "2026-11-28T09:15:00Z",
  },
  {
    id: "ks_deployment_sla",
    title: "Enterprise Deployment & SLA Guide",
    source_type: "pdf",
    content_preview:
      "Standard VPC onboarding takes 2 to 4 weeks with dedicated AWS Bedrock endpoints, audit logging, and private knowledge indexing.",
    chunk_count: 24,
    status: "ready",
    created_at: "2026-11-30T14:20:00Z",
  },
  {
    id: "ks_pricing_faq",
    title: "Commercial Licensing & Pilot Terms",
    source_type: "text",
    content_preview:
      "Pilot engagements cover one production web widget, custom RAG ingestion up to 500 documents, and weekly engineering syncs.",
    chunk_count: 9,
    status: "ready",
    created_at: "2026-12-01T11:05:00Z",
  },
];

export const SEED_SKILLS: Skill[] = [
  {
    id: "sk_enterprise_discovery",
    slug: "enterprise-discovery",
    name: "Enterprise Discovery",
    description:
      "Qualifies B2B prospects by capturing team size, cloud stack, and deployment timeline before recommending a scope.",
    instructions:
      "Ask concise discovery questions one at a time: current cloud provider, monthly support volume, and target go-live window. Summarize requirements before proposing next steps.",
    agent_count: 1,
    created_at: "2026-11-27T08:30:00Z",
    updated_at: "2026-12-01T10:00:00Z",
  },
  {
    id: "sk_objection_handling",
    slug: "objection-handling",
    name: "Objection Handling",
    description:
      "Addresses security, data residency, and multi-model vendor lock-in questions using grounded Klaudsense architecture facts.",
    instructions:
      "When a visitor raises data privacy or vendor lock-in concerns, explain Kaio's model-agnostic routing and private knowledge isolation without making unverified compliance claims.",
    agent_count: 2,
    created_at: "2026-11-28T10:45:00Z",
    updated_at: "2026-12-01T16:10:00Z",
  },
  {
    id: "sk_meeting_booking",
    slug: "meeting-booking",
    name: "Meeting Booking",
    description:
      "Guides qualified visitors to schedule a technical scoping session with the Klaudsense solutions team.",
    instructions:
      "Once scope and timeline are clear, offer a 30-minute technical walkthrough and collect work email, company name, and preferred time zone.",
    agent_count: 1,
    created_at: "2026-11-29T13:00:00Z",
    updated_at: "2026-12-02T09:15:00Z",
  },
];

export const SEED_AGENTS: Agent[] = [
  {
    id: "ag_klaudsense_sales",
    name: "Klaudsense Sales Advisor",
    description:
      "Primary website advisor handling B2B service inquiries, pilot scoping, and technical consultation booking.",
    default_model_id: "bedrock/anthropic.claude-haiku-4-5",
    fallback_model_id: "google/gemini-2.5-flash",
    temperature_preset: "balance",
    temperature_value: 0.5,
    personality_preset: "sales",
    system_prompt:
      "You are the Klaudsense Sales Advisor on the official PT. Klaudsense Era Solusi website. Answer technical and commercial questions accurately using verified knowledge sources, keep replies concise, and guide qualified visitors toward a scoping call.",
    behaviors: {
      allow_resolve_conversations: true,
      strict_rag_grounding: true,
      allow_silent_replies: false,
    },
    enabled_knowledge_ids: [
      "ks_klaudsense_overview",
      "ks_deployment_sla",
      "ks_pricing_faq",
    ],
    enabled_skill_ids: [
      "sk_enterprise_discovery",
      "sk_objection_handling",
      "sk_meeting_booking",
    ],
    created_at: "2026-11-26T09:00:00Z",
    updated_at: "2026-12-02T14:30:00Z",
  },
  {
    id: "ag_solutions_desk",
    name: "Technical Solutions Desk",
    description:
      "Architecture-focused assistant for cloud integration questions, AWS Bedrock routing, and SLA documentation lookup.",
    default_model_id: "google/gemini-2.5-flash",
    fallback_model_id: "bedrock/anthropic.claude-haiku-4-5",
    temperature_preset: "precise",
    temperature_value: 0.1,
    personality_preset: "professional",
    system_prompt:
      "You are the Technical Solutions Desk for Klaudsense. Provide direct, architecture-level answers grounded strictly in ingested deployment guides. Avoid speculation when documentation does not cover an edge case.",
    behaviors: {
      allow_resolve_conversations: false,
      strict_rag_grounding: true,
      allow_silent_replies: false,
    },
    enabled_knowledge_ids: ["ks_klaudsense_overview", "ks_deployment_sla"],
    enabled_skill_ids: ["sk_objection_handling"],
    created_at: "2026-11-29T11:20:00Z",
    updated_at: "2026-12-02T17:45:00Z",
  },
];

export interface WebWidgetChannelConfig {
  assigned_agent_id: string;
  is_active: boolean;
}

export const SEED_WIDGET_CONFIG: WebWidgetChannelConfig = {
  assigned_agent_id: "ag_klaudsense_sales",
  is_active: true,
};

export const SEED_CONVERSATIONS: Conversation[] = [
  {
    id: "conv_web_01",
    session_id: "sess_9f21c8a4",
    agent_id: "ag_klaudsense_sales",
    agent_name: "Klaudsense Sales Advisor",
    channel: "web_widget",
    last_message_preview:
      "I have noted your work email and Jakarta time zone. A solutions architect will send a 30-minute scoping invite shortly.",
    updated_at: "2026-12-03T09:24:00Z",
    created_at: "2026-12-03T09:00:00Z",
  },
  {
    id: "conv_web_02",
    session_id: "sess_4b80d1e2",
    agent_id: "ag_solutions_desk",
    agent_name: "Technical Solutions Desk",
    channel: "web_widget",
    last_message_preview:
      "Yes. Primary calls route through Bedrock with automatic fallback to Gemini 2.5 Flash when throttling occurs.",
    updated_at: "2026-12-03T08:45:00Z",
    created_at: "2026-12-03T08:40:00Z",
  },
  {
    id: "conv_sbx_01",
    session_id: "sandbox_7c19e3f0",
    agent_id: "ag_klaudsense_sales",
    agent_name: "Klaudsense Sales Advisor",
    channel: "sandbox",
    last_message_preview:
      "Pilot engagements cover one production web widget, custom RAG ingestion up to 500 documents, and weekly engineering syncs.",
    updated_at: "2026-12-03T07:55:00Z",
    created_at: "2026-12-03T07:52:00Z",
  },
  {
    id: "conv_web_03",
    session_id: "sess_2a77f910",
    agent_id: "ag_klaudsense_sales",
    agent_name: "Klaudsense Sales Advisor",
    channel: "web_widget",
    last_message_preview:
      "You can embed the widget via a single deferred script tag with your assigned agent ID.",
    updated_at: "2026-12-02T17:32:00Z",
    created_at: "2026-12-02T17:28:00Z",
  },
  {
    id: "conv_web_04",
    session_id: "sess_8d33b419",
    agent_id: "ag_solutions_desk",
    agent_name: "Technical Solutions Desk",
    channel: "web_widget",
    last_message_preview:
      "Strict RAG grounding restricts replies to enabled Knowledge sources and suppresses unverified claims.",
    updated_at: "2026-12-02T16:18:00Z",
    created_at: "2026-12-02T16:15:00Z",
  },
  {
    id: "conv_sbx_02",
    session_id: "sandbox_5e41a2c8",
    agent_id: "ag_solutions_desk",
    agent_name: "Technical Solutions Desk",
    channel: "sandbox",
    last_message_preview:
      "Temperature is pinned to Precise (0.1) for deterministic architecture answers.",
    updated_at: "2026-12-02T15:10:00Z",
    created_at: "2026-12-02T15:07:00Z",
  },
  {
    id: "conv_web_05",
    session_id: "sess_6c92e0b1",
    agent_id: "ag_klaudsense_sales",
    agent_name: "Klaudsense Sales Advisor",
    channel: "web_widget",
    last_message_preview:
      "AWS Bedrock runs inside your regional VPC boundary with private knowledge indexing.",
    updated_at: "2026-12-02T13:44:00Z",
    created_at: "2026-12-02T13:40:00Z",
  },
  {
    id: "conv_web_06",
    session_id: "sess_1f54c7d3",
    agent_id: "ag_klaudsense_sales",
    agent_name: "Klaudsense Sales Advisor",
    channel: "web_widget",
    last_message_preview:
      "We can scope multi-team workspaces and WhatsApp routing during Phase 2.",
    updated_at: "2026-12-02T11:20:00Z",
    created_at: "2026-12-02T11:16:00Z",
  },
  {
    id: "conv_sbx_03",
    session_id: "sandbox_9a04d55e",
    agent_id: "ag_klaudsense_sales",
    agent_name: "Klaudsense Sales Advisor",
    channel: "sandbox",
    last_message_preview:
      "Objection Handling and Enterprise Discovery skills are both active in this test turn.",
    updated_at: "2026-12-01T18:05:00Z",
    created_at: "2026-12-01T18:02:00Z",
  },
  {
    id: "conv_web_07",
    session_id: "sess_3e18b6a7",
    agent_id: "ag_solutions_desk",
    agent_name: "Technical Solutions Desk",
    channel: "web_widget",
    last_message_preview:
      "Both PDF and plain-text sources are chunked and immediately toggleable per agent.",
    updated_at: "2026-12-01T15:30:00Z",
    created_at: "2026-12-01T15:26:00Z",
  },
  {
    id: "conv_web_08",
    session_id: "sess_7b65a9c2",
    agent_id: "ag_klaudsense_sales",
    agent_name: "Klaudsense Sales Advisor",
    channel: "web_widget",
    last_message_preview:
      "Typical pilot onboarding wraps in 2 to 4 weeks depending on VPC security review.",
    updated_at: "2026-12-01T10:14:00Z",
    created_at: "2026-12-01T10:10:00Z",
  },
  {
    id: "conv_sbx_04",
    session_id: "sandbox_2d88f104",
    agent_id: "ag_solutions_desk",
    agent_name: "Technical Solutions Desk",
    channel: "sandbox",
    last_message_preview:
      "Fallback model routing switches cleanly without dropping conversation state.",
    updated_at: "2026-11-30T16:50:00Z",
    created_at: "2026-11-30T16:47:00Z",
  },
];

export const SEED_MESSAGES: Message[] = [
  {
    id: "msg_01",
    conversation_id: "conv_web_01",
    role: "user",
    content: "Hi, we are evaluating Kaio for our customer engineering portal. How long does VPC deployment usually take?",
    created_at: "2026-12-03T09:00:00Z",
  },
  {
    id: "msg_02",
    conversation_id: "conv_web_01",
    role: "assistant",
    content:
      "Standard VPC onboarding takes 2 to 4 weeks with dedicated AWS Bedrock endpoints, audit logging, and private knowledge indexing.",
    sources_used: ["Enterprise Deployment & SLA Guide"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 412,
    created_at: "2026-12-03T09:01:00Z",
  },
  {
    id: "msg_03",
    conversation_id: "conv_web_01",
    role: "user",
    content: "Which cloud providers and LLM models can we route between?",
    created_at: "2026-12-03T09:03:00Z",
  },
  {
    id: "msg_04",
    conversation_id: "conv_web_01",
    role: "assistant",
    content:
      "Kaio supports AWS Bedrock (including Claude Haiku 4.5), Google Gemini 2.5 Flash, and OpenAI GPT-4o Mini. Each agent can define a primary model and an automatic fallback model.",
    sources_used: ["Klaudsense Company & Service Catalog"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 365,
    created_at: "2026-12-03T09:04:00Z",
  },
  {
    id: "msg_05",
    conversation_id: "conv_web_01",
    role: "user",
    content: "If we enable strict RAG grounding, how does the agent avoid answering outside our docs?",
    created_at: "2026-12-03T09:06:00Z",
  },
  {
    id: "msg_06",
    conversation_id: "conv_web_01",
    role: "assistant",
    content:
      "When strict RAG grounding is toggled on, responses are constrained to the Knowledge sources enabled for that specific agent and list the cited source titles on each turn.",
    sources_used: ["Enterprise Deployment & SLA Guide"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 388,
    created_at: "2026-12-03T09:07:00Z",
  },
  {
    id: "msg_07",
    conversation_id: "conv_web_01",
    role: "user",
    content: "Can different teams use different subsets of our uploaded PDFs?",
    created_at: "2026-12-03T09:09:00Z",
  },
  {
    id: "msg_08",
    conversation_id: "conv_web_01",
    role: "assistant",
    content:
      "Yes. Knowledge sources live in a global workspace library, and each agent has independent ON/OFF switches for every document and modular skill playbook.",
    sources_used: ["Klaudsense Company & Service Catalog"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 342,
    created_at: "2026-12-03T09:10:00Z",
  },
  {
    id: "msg_09",
    conversation_id: "conv_web_01",
    role: "user",
    content: "What is included in an initial pilot engagement?",
    created_at: "2026-12-03T09:12:00Z",
  },
  {
    id: "msg_10",
    conversation_id: "conv_web_01",
    role: "assistant",
    content:
      "Pilot engagements cover one production web widget, custom RAG ingestion up to 500 documents, and weekly engineering syncs with our solutions team.",
    sources_used: ["Commercial Licensing & Pilot Terms"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 298,
    created_at: "2026-12-03T09:13:00Z",
  },
  {
    id: "msg_11",
    conversation_id: "conv_web_01",
    role: "user",
    content: "We already run workloads on AWS ap-southeast-1. Does Bedrock stay in-region?",
    created_at: "2026-12-03T09:15:00Z",
  },
  {
    id: "msg_12",
    conversation_id: "conv_web_01",
    role: "assistant",
    content:
      "Yes. Dedicated AWS Bedrock endpoints can be provisioned inside your regional VPC architecture with private knowledge indexing and audit logging.",
    sources_used: ["Enterprise Deployment & SLA Guide"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 405,
    created_at: "2026-12-03T09:16:00Z",
  },
  {
    id: "msg_13",
    conversation_id: "conv_web_01",
    role: "user",
    content: "How do we embed the widget onto our marketing site once an agent is configured?",
    created_at: "2026-12-03T09:18:00Z",
  },
  {
    id: "msg_14",
    conversation_id: "conv_web_01",
    role: "assistant",
    content:
      "In the Channels console, select which agent powers the Website Widget and paste the generated deferred script tag into your site HTML.",
    sources_used: ["Commercial Licensing & Pilot Terms"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 274,
    created_at: "2026-12-03T09:19:00Z",
  },
  {
    id: "msg_15",
    conversation_id: "conv_web_01",
    role: "user",
    content: "Great, let's book a scoping call. Email is infra-lead@nusantaratech.co.id, Jakarta time zone (WIB).",
    created_at: "2026-12-03T09:22:00Z",
  },
  {
    id: "msg_16",
    conversation_id: "conv_web_01",
    role: "assistant",
    content:
      "I have noted your work email and Jakarta time zone. A solutions architect will send a 30-minute scoping invite shortly.",
    sources_used: ["Commercial Licensing & Pilot Terms"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 256,
    created_at: "2026-12-03T09:24:00Z",
  },
  {
    id: "msg_17",
    conversation_id: "conv_web_02",
    role: "user",
    content:
      "Can we route fallback inference to Gemini if our primary Bedrock region throttles?",
    created_at: "2026-12-03T08:40:00Z",
  },
  {
    id: "msg_18",
    conversation_id: "conv_web_02",
    role: "assistant",
    content:
      "Yes. Primary calls route through Bedrock with automatic fallback to Gemini 2.5 Flash when throttling occurs.",
    sources_used: [
      "Klaudsense Company & Service Catalog",
      "Enterprise Deployment & SLA Guide",
    ],
    model_used: "google/gemini-2.5-flash",
    latency_ms: 318,
    created_at: "2026-12-03T08:45:00Z",
  },
  {
    id: "msg_19",
    conversation_id: "conv_sbx_01",
    role: "user",
    content: "What is included in a Klaudsense pilot engagement?",
    created_at: "2026-12-03T07:52:00Z",
  },
  {
    id: "msg_20",
    conversation_id: "conv_sbx_01",
    role: "assistant",
    content:
      "Pilot engagements cover one production web widget, custom RAG ingestion up to 500 documents, and weekly engineering syncs.",
    sources_used: ["Commercial Licensing & Pilot Terms"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 285,
    created_at: "2026-12-03T07:55:00Z",
  },
  {
    id: "msg_21",
    conversation_id: "conv_web_03",
    role: "user",
    content: "How is the floating chat widget installed on our existing React app?",
    created_at: "2026-12-02T17:28:00Z",
  },
  {
    id: "msg_22",
    conversation_id: "conv_web_03",
    role: "assistant",
    content:
      "You can embed the widget via a single deferred script tag with your assigned agent ID.",
    sources_used: ["Klaudsense Company & Service Catalog"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 244,
    created_at: "2026-12-02T17:32:00Z",
  },
  {
    id: "msg_23",
    conversation_id: "conv_web_04",
    role: "user",
    content: "How does strict RAG grounding behave when a question is out of scope?",
    created_at: "2026-12-02T16:15:00Z",
  },
  {
    id: "msg_24",
    conversation_id: "conv_web_04",
    role: "assistant",
    content:
      "Strict RAG grounding restricts replies to enabled Knowledge sources and suppresses unverified claims.",
    sources_used: ["Enterprise Deployment & SLA Guide"],
    model_used: "google/gemini-2.5-flash",
    latency_ms: 291,
    created_at: "2026-12-02T16:18:00Z",
  },
  {
    id: "msg_25",
    conversation_id: "conv_sbx_02",
    role: "user",
    content: "Verify temperature configuration for technical lookup.",
    created_at: "2026-12-02T15:07:00Z",
  },
  {
    id: "msg_26",
    conversation_id: "conv_sbx_02",
    role: "assistant",
    content:
      "Temperature is pinned to Precise (0.1) for deterministic architecture answers.",
    sources_used: ["Enterprise Deployment & SLA Guide"],
    model_used: "google/gemini-2.5-flash",
    latency_ms: 212,
    created_at: "2026-12-02T15:10:00Z",
  },
  {
    id: "msg_27",
    conversation_id: "conv_web_05",
    role: "user",
    content: "Where do indexed knowledge chunks reside for enterprise deployments?",
    created_at: "2026-12-02T13:40:00Z",
  },
  {
    id: "msg_28",
    conversation_id: "conv_web_05",
    role: "assistant",
    content:
      "AWS Bedrock runs inside your regional VPC boundary with private knowledge indexing.",
    sources_used: ["Enterprise Deployment & SLA Guide"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 334,
    created_at: "2026-12-02T13:44:00Z",
  },
  {
    id: "msg_29",
    conversation_id: "conv_web_06",
    role: "user",
    content: "Do you support WhatsApp Business integration right now?",
    created_at: "2026-12-02T11:16:00Z",
  },
  {
    id: "msg_30",
    conversation_id: "conv_web_06",
    role: "assistant",
    content:
      "We can scope multi-team workspaces and WhatsApp routing during Phase 2.",
    sources_used: ["Commercial Licensing & Pilot Terms"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 263,
    created_at: "2026-12-02T11:20:00Z",
  },
  {
    id: "msg_31",
    conversation_id: "conv_sbx_03",
    role: "user",
    content: "Test active skills combination for B2B objection handling.",
    created_at: "2026-12-01T18:02:00Z",
  },
  {
    id: "msg_32",
    conversation_id: "conv_sbx_03",
    role: "assistant",
    content:
      "Objection Handling and Enterprise Discovery skills are both active in this test turn.",
    sources_used: ["Klaudsense Company & Service Catalog"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 230,
    created_at: "2026-12-01T18:05:00Z",
  },
  {
    id: "msg_33",
    conversation_id: "conv_web_07",
    role: "user",
    content: "What file types can our operations team upload to the Knowledge library?",
    created_at: "2026-12-01T15:26:00Z",
  },
  {
    id: "msg_34",
    conversation_id: "conv_web_07",
    role: "assistant",
    content:
      "Both PDF and plain-text sources are chunked and immediately toggleable per agent.",
    sources_used: ["Klaudsense Company & Service Catalog"],
    model_used: "google/gemini-2.5-flash",
    latency_ms: 251,
    created_at: "2026-12-01T15:30:00Z",
  },
  {
    id: "msg_35",
    conversation_id: "conv_web_08",
    role: "user",
    content: "How fast can we launch a pilot for our sales website?",
    created_at: "2026-12-01T10:10:00Z",
  },
  {
    id: "msg_36",
    conversation_id: "conv_web_08",
    role: "assistant",
    content:
      "Typical pilot onboarding wraps in 2 to 4 weeks depending on VPC security review.",
    sources_used: ["Enterprise Deployment & SLA Guide"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 279,
    created_at: "2026-12-01T10:14:00Z",
  },
  {
    id: "msg_37",
    conversation_id: "conv_sbx_04",
    role: "user",
    content: "Simulate primary model timeout fallback.",
    created_at: "2026-11-30T16:47:00Z",
  },
  {
    id: "msg_38",
    conversation_id: "conv_sbx_04",
    role: "assistant",
    content:
      "Fallback model routing switches cleanly without dropping conversation state.",
    sources_used: ["Enterprise Deployment & SLA Guide"],
    model_used: "bedrock/anthropic.claude-haiku-4-5",
    latency_ms: 310,
    created_at: "2026-11-30T16:50:00Z",
  },
];
