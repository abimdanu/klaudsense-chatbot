# PRD — Kaio MVP (Monday Demo Scope)

## 1. Product Goal
Demonstrate a working, model-agnostic chatbot platform for Klaudsense with:
1. A Sapa-grade dark technical admin dashboard (**Kaio**).
2. Configurable **AI Agents** (Default + Fallback models including AWS Bedrock, temperature presets, adaptable personalities).
3. Plug-and-play **Knowledge Base** with instant per-agent `ON/OFF` toggles.
4. Modular **Skills** (reusable prompt playbooks) with per-agent `ON/OFF` toggles.
5. An instant **Slide-Over Test Chat Drawer** inside the Agent Detail view.
6. One live external channel (**Floating Website Chat Widget** embedded on the Klaudsense site) logging into the **Conversations** inbox.

## 2. App Shell & Navigation (6 Routes)
Left collapsible sidebar (`240px` expanded, icon-only collapsed) grouped into 3 collapsible sections:
- **INBOX**
  - `/conversations` — **Conversations**
- **PLATFORM**
  - `/channels` — **Channels**
- **AI ENGINE**
  - `/agents` — **AI Agents** (Default landing route)
  - `/knowledge` — **Knowledge**
  - `/skills` — **Skills**
  - `/models` — **Models**

Top breadcrumb bar (`48px` height): Sidebar collapse toggle + breadcrumb (`KAIO / <Section> / <Item>`) on the left; `Klaudsense Admin` workspace indicator on the right.

## 3. Feature Specifications

### 3.1 AI Agents (`/agents` & `/agents/:id`)
- **List View (`/agents`):**
  - Header: Eyebrow `CONFIGURE`, title `AI Agents`, `Refresh` button, primary `+ Add agent` button.
  - 3-column hairline KPI strip: `AI AGENTS`, `KNOWLEDGE SOURCES`, `ACTIVE SKILLS`.
  - Search input filtering by name, model ID, or description.
  - 2-column grid of Agent Cards showing monogram badge, name, monospace model ID (e.g., `BEDROCK · ANTHROPIC.CLAUDE-HAIKU-4-5`), description, updated date, active knowledge count, and active skills count.
- **Detail View (`/agents/:id`):**
  - Header: Agent name, `Test Agent` button (toggles right-side Test Chat Drawer), `Save` button.
  - 3-column metadata strip: `MODEL`, `TEMPERATURE`, `UPDATED`.
  - 5 horizontal underline tabs:
    1. **Overview:** Name, Description, Default Model dropdown, Fallback Model dropdown (optional), Temperature segmented control (`Model default`, `Precise`, `Balance`, `Creative`, `Custom` with numeric input when Custom is selected), and Behavior Toggles (*Allow agent to resolve conversations*, *Strict RAG grounding*, *Allow silent replies*).
    2. **System prompt:** Quick personality preset buttons (`Sales`, `Professional`, `Marketing`) that populate/insert tone instructions + full-height monospace/clean system prompt editor.
    3. **Knowledge:** Lists all global Knowledge Sources with per-agent `ON/OFF` toggle switches.
    4. **Skills:** Lists all global Skills with per-agent `ON/OFF` toggle switches.
    5. **MCP servers:** Clean Phase 2 placeholder state ("Connect external MCP tool servers — Coming in Phase 2").
- **Slide-Over Test Chat Drawer:**
  - Docked right panel (`~360–420px` wide, `1px` left border, no drop shadow/blur).
  - Displays active model + count of active Knowledge/Skills, `Reset` button, message thread (showing `Sources used` + latency in monospace under assistant replies), and message composer.
  - Sends requests to `POST /api/chat` with `is_sandbox: true`.

### 3.2 Knowledge (`/knowledge`)
- Global library of ingested documents/text.
- `+ Add knowledge` modal supporting: Title, plain text paste, or `.txt`/`.pdf` file upload.
- Table/list showing title, source type (`TEXT` / `PDF`), chunk count, status (`READY` / `INDEXING`), created date, and delete action.

### 3.3 Skills (`/skills`)
- Global library of reusable instruction playbooks (e.g., *Enterprise Discovery*, *Objection Handling*, *Meeting Booking*).
- `+ Add skill` / edit modal with Name, Description, and Instruction Prompt textarea.

### 3.4 Models (`/models`)
- Lists configured LLM providers and models (**AWS Bedrock** Claude/Nova, **Google Gemini**, **OpenAI**).
- Displays provider badge, monospace model ID, connection status (`Connected` / `Missing Key`), and an `Active` toggle controlling whether the model appears in Agent dropdowns.

### 3.5 Conversations (`/conversations`)
- Split-pane read-only inbox: Left pane lists sessions (Channel badge, session ID, agent name, last message preview, timestamp); Right pane displays the full chronological message transcript.

### 3.6 Channels (`/channels`)
- **Website Widget (Active):** Agent selector (which agent powers the widget) + copyable `<script>` embed snippet + status badge `Active`.
- **WhatsApp Business & Instagram DM:** Disabled cards with `Phase 2` badges.

## 4. Out of Scope (Do Not Build for MVP)
- Authentication, Login pages, User/Team/Role/Group management (RBAC).
- Visual drag-and-drop `Chatflows` builder.
- Live `MCP servers` protocol execution or external tool sandboxing.
- `Reviews`, `Customers` CRM profiles, `Tags`, or human live-agent takeover.