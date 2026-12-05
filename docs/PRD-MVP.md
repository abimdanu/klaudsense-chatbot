# PRD — Kaio MVP (Monday Demo Scope)

## 1. Product Goal
Demonstrate a working, model-agnostic chatbot platform for Klaudsense with:
1. A high-contrast midnight-obsidian technical admin dashboard (**Kaio**).
2. Configurable **AI Agents** (Default + Fallback models led by AWS Bedrock `bedrock/global.amazon.nova-2-lite-v1:0` in Jakarta `ap-southeast-3`, temperature presets, adaptable personalities).
3. Plug-and-play **Knowledge Base** with hierarchical nested folders (`pgvector` `1536`-dim Cohere Embed v4 embeddings) and folder/document per-agent `ON/OFF` toggles.
4. Modular **Skills** (reusable prompt playbooks with slugs) with per-agent `ON/OFF` toggles.
5. An instant **Slide-Over Test Chat Drawer** inside the Agent Detail view rendering assistant Markdown and persisted timestamps.
6. One live external channel (**Floating Website Chat Widget** embedded on the Klaudsense site) logging into the **Conversations** inbox.

## 2. App Shell & Navigation (6 Routes)
Left collapsible sidebar (`208px` expanded / `w-52`, `64px` / `w-16` icon rail with hover-peek expansion) grouped into 3 collapsible sections:
- **INBOX**
  - `/conversations` — **Conversations**
- **PLATFORM**
  - `/channels` — **Channels**
- **AI ENGINE**
  - `/agents` — **AI Agents** (Default landing route)
  - `/knowledge` — **Knowledge** (plus `/knowledge/:sourceId` detail view)
  - `/skills` — **Skills** (plus `/skills/:skillId` detail view)
  - `/models` — **Models**

Top breadcrumb bar (`48px` height): Sidebar collapse toggle (`<Tooltip>` on `Collapse sidebar` only) + breadcrumb (`KAIO / <Section> / <Item>`) on the left; neutral dark `Klaudsense Admin` workspace indicator with emerald status dot on the right.

## 3. Feature Specifications

### 3.1 AI Agents (`/agents` & `/agents/:id`)
- **List View (`/agents`):**
  - Header: Eyebrow `CONFIGURE`, title `AI Agents`, `Refresh` button, primary gradient `+ Add agent` button.
  - 3-column hairline KPI strip: `AI AGENTS`, `KNOWLEDGE SOURCES`, `ACTIVE SKILLS`.
  - Search input filtering by name or model ID.
  - 2-column grid of Agent Cards showing monogram badge, name, borderless monospace model subtitle (`BEDROCK · GLOBAL.AMAZON.NOVA-2-LITE-V1:0`), borderless `● GROUNDED` indicator when strict RAG is active, description, and `UPDATED · <date>`, `KNOWLEDGE · <n>`, `SKILLS · <n>` footer stats.
- **Detail View (`/agents/:id`):**
  - Header: Inline click-to-edit agent name (committed via `PATCH /api/agents/:id`), `Test Agent` button (toggles right-side Test Chat Drawer), gradient `Save` button.
  - 3-column metadata strip: `MODEL`, `TEMPERATURE`, `UPDATED` (and borderless `·`-separated metadata in the sticky compact header).
  - 5 horizontal underline tabs:
    1. **Overview:** Name, Description, Default Model dropdown, Fallback Model dropdown (optional), Temperature segmented control (`Model default`, `Precise`, `Balance`, `Creative`, `Custom` with numeric input), and Behavior Toggles (*Allow agent to resolve conversations*, *Strict RAG grounding*, *Allow silent replies*).
    2. **System prompt:** Quick personality preset buttons (`Sales`, `Professional`, `Marketing`) + full-height monospace system prompt editor.
    3. **Knowledge:** Hierarchical folder + document tree with per-agent `ON/OFF` toggle switches and folder rule overrides.
    4. **Skills:** Global Skills with per-agent `ON/OFF` toggle switches.
    5. **MCP servers:** Clean Phase 2 placeholder state ("Connect external MCP tool servers — Coming in Phase 2").
  - **Danger Zone / Delete:** Uses unified `DeleteConfirmModal`.
- **Slide-Over Test Chat Drawer:**
  - Docked right panel showing active model + Knowledge/Skills count, `Reset` button, Markdown-rendered assistant messages (`react-markdown` + `remark-gfm`), `Sources used`, single-line latency + `created_at` local timestamp (with full date-time hover `<Tooltip>`), and message composer.
  - Sends requests to `POST /api/chat` with `is_sandbox: true`.

### 3.2 Knowledge (`/knowledge` & `/knowledge/:sourceId`)
- Global hierarchical library of folders and ingested `.txt`/`.md`/`.pdf` or pasted-text documents backed by PostgreSQL `pgvector` (`vector(1536)` via `bedrock/global.cohere.embed-v4:0`).
- 3-column KPI strip (`FOLDERS`, `SOURCES`, `TOTAL CHUNKS`), `New folder` and gradient `+ Add knowledge` actions, recursive expandable `FolderTreePicker` for Move Document / Move Folder flows, and `DeleteConfirmModal` for folder and document deletions.
- Document rows render borderless inline metadata (`TEXT · 1 chunk · 05 Dec 2026`) aligned cleanly before Move/Delete icon buttons (with `0ms` `<Tooltip>`).
- `/knowledge/:sourceId` detail view shows document metadata, full text preview, chunk inspection (`Chunks` tab), and delete action.

### 3.3 Skills (`/skills` & `/skills/:skillId`)
- Global library of reusable instruction playbooks with unique slug (`toKebabSlug`), description, instructions, linked agent count, and updated date.
- Create modal (`+ Add skill`), detail editor (`/skills/:skillId`) with linked-agents management tab, and `DeleteConfirmModal` on deletes.

### 3.4 Models (`/models`)
- Lists configured LLM providers and models (`Amazon Nova 2 Lite` on AWS Bedrock `ap-southeast-3`, `Gemini 2.5 Flash`, `GPT-4o Mini`).
- Displays borderless provider text, monospace model ID, dot + connection status (`Connected` / `Unconfigured`), and an `Active` toggle controlling Agent dropdown availability.

### 3.5 Conversations (`/conversations`)
- Split-pane read-only inbox: Left pane lists sessions (borderless channel status, session ID, agent name, last message preview, timestamp); Right pane displays chronological Markdown-rendered transcripts with cited sources, model ID, latency, and `created_at` timestamps.

### 3.6 Channels (`/channels`)
- **Website Widget (Active):** Agent selector + copyable `<script>` embed snippet + borderless `● ACTIVE` status.
- **WhatsApp Business & Instagram DM:** Disabled cards with borderless `PHASE 2` labels.

## 4. Out of Scope (Do Not Build for MVP)
- Authentication, Login pages, User/Team/Role/Group management (RBAC).
- Visual drag-and-drop `Chatflows` builder.
- Live `MCP servers` protocol execution or external tool sandboxing.
- `Reviews`, `Customers` CRM profiles, `Tags`, or human live-agent takeover.
