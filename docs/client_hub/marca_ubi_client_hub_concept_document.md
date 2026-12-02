---
title: "Marca Ubi — Client Hub: Enterprise Client Portal, Hybrid Messaging & Delivery Governance Concept Document"
subtitle: "CTO & Co-Founder Comprehensive Architecture Blueprint: Four-Tier RBAC, End-to-End Agency & Client Workflows, Slack/Discord Hybrid Channels, Anti-Bypass DLP, WhatsApp Voice Messaging, Google Drive Modal Previews & Supabase Free-Tier Engineering"
author: "Marca Ubi Creative Engineering, Security & Systems Architecture Team"
date: "December 2, 2026"
version: "2.0.0-CONCEPT-CTO"
status: "EXECUTIVE CONCEPT DOCUMENT FOR CO-FOUNDER & CTO APPROVAL"
---

# Marca Ubi — Client Hub
## Comprehensive Concept Document & System Architecture Blueprint

**Document ID:** `CONCEPT-MARCA-CLIENT-HUB-2026-V2`  
**Module Classification:** Flagship Post-Conversion Delivery Portal & Omnichannel Workspace  
**Lifecycle Stage:** Stage 1 Concept Presentation $\rightarrow$ Co-Founder Review $\rightarrow$ Stage 2 Master PRD $\rightarrow$ Stage 3 Staged Engineering  
**Technology Profile:** Next.js 16.1.6 (App Router, React 19, Edge Proxy) + Supabase Free Tier (PostgreSQL 15+, Auth Admin SDK, Row Level Security, Private Broadcast Realtime, Private Storage) + Google Drive Embedded Previews  
**Design Language:** Marca Ubi Editorial Luxury (`#ffffff` / `#f5f5f3` / `#111111` / `#ea002a`, Circular XX, Graphik, MessinaSansMono)

---

## Executive Summary

When a prospective commercial deal closes inside Marca Ubi's Sales Funnel CRM (`public.leads` $\rightarrow$ `public.client_works`, `PRJ-1001+`), our current software stops at internal milestone tracking (`/admin/works/[id]`). From that moment onward, live execution communication spills outward into fragmented personal WhatsApp groups, scattered email threads, and unmanaged Google Drive URLs. That operational gap creates five compounding problems:

1. **Zero Organizational Memory or Auditability:** Freelancers and internal staff exchange critical creative direction and informal promises on personal WhatsApp numbers where Managers and Founders have zero visibility if scope disputes arise.
2. **Client Contact & Commercial Leakage:** Sharing client emails, phone numbers, and contract numbers informally allows external freelancers or departing staff to bypass Marca Ubi or accidentally receive commercial figures (`contract_value`) reserved strictly for leadership.
3. **Opaque Project Progress for Clients:** Clients repeatedly ask Managers for manual status updates because internal subtasks and staging deliverables live behind internal-only agency tools rather than a curated client-facing workspace.
4. **Lack of Sensitive Channel Segregation:** Financial discussions, retainer amendments, billing disputes, and manager performance escalations require strict founder/client-only confidentiality (`#financials`)—something personal WhatsApp groups or flat CRM roles cannot isolate cleanly.
5. **Infrastructure Cost Constraints (Supabase Free Tier):** Storing gigabytes of Figma exports, raw video cuts, Print-ready PDFs, and uncompressed media directly in our database backend would immediately exhaust Supabase Free Tier's `1 GB` File Storage and `5 GB` uncached egress limits.

The **Marca Ubi Client Hub** solves every one of these constraints in an integrated, opt-in workspace comprising an **external Client Portal (`/hub/[projectCode]`)**, an upgraded **Agency Governance & Moderation Desk (`/admin/works/[id]` & `/admin/hub-inbox`)**, and an **isolated Staff/Freelancer Delivery Desk (`/admin/my-desk`)**:

- **Strict Four-Tier Hierarchy:** Clear structural walls separate **Super Admin** (global control + locked `#financials` + `manager_complaint` isolation), **Manager** (assigned projects, task delegation, full channel/1:1 oversight **except** `#financials`), **Employee / Freelancer** (assigned deliverables and permitted channels only, with **zero client PII or financial data**), and **Client** (`client_primary` / `client_stakeholder` accessing `/hub` strictly when enabled by leadership).
- **Opt-In Hub Activation & Credential Lifecycle:** Not every engagement needs a client portal. Each `client_works` engagement spawns with `hub_enabled = false`. Super Admin activates the Client Hub per project, provisions dedicated Client login credentials (forced temporary-password rotation or magic link), and retains an instant one-click **Kill Switch**.
- **Slack + Discord + WhatsApp Hybrid Communication Engine:** Delivers categorized sidebar channels (`#general`, `#design`, `#development`, `#financials`, `#internal-ops`), Slack-style single-level side threads, zero-contention emoji reactions, WhatsApp-style browser voice notes with capture-time waveforms, and Google Drive cards opening inside an in-app `/preview` popup viewer.
- **Anti-Bypass Privacy & Scoped 1:1 Threads:** Clients can message a specific designer or developer 1:1 *inside* the Client Hub under transparent **`Monitored by Project Manager`** visibility, backed by a 3-layer Data Loss Prevention (DLP) engine that redacts off-platform phone/email/WhatsApp sharing attempts and alerts leadership.
- **Engineered for `$0/mo` Supabase Free Tier Compliance:** Deliverables live externally on Google Drive; private `hub-media` storage hosts compressed voice notes guarded by an **`800 MB` advisory-lock soft cap**; Realtime leverages Database-Triggered Private Broadcast instead of high-CPU `postgres_changes`; and custom SMTP bypasses Free Tier's `2 emails/hour` default limit.

---

## Table of Contents

1. [Strategic Objectives, Core Philosophy & Scope Boundaries](#1-strategic-objectives-core-philosophy--scope-boundaries)
2. [Current Codebase Audit & Existing Module Upgrades Required](#2-current-codebase-audit--existing-module-upgrades-required)
3. [Four-Tier Role Hierarchy & Concrete Operational Workflows](#3-four-tier-role-hierarchy--concrete-operational-workflows)
4. [High-Level System Architecture & Network Topology](#4-high-level-system-architecture--network-topology)
5. [End-to-End Lifecycles: Onboarding, Provisioning & Task Progress Sync](#5-end-to-end-lifecycles-onboarding-provisioning--task-progress-sync)
6. [Slack/Discord Hybrid Channels, ACL Engine, Threads & Reactions](#6-slackdiscord-hybrid-channels-acl-engine-threads--reactions)
7. [PII Isolation, Monitored 1:1 Threads & Anti-Bypass DLP Pipeline](#7-pii-isolation-monitored-11-threads--anti-bypass-dlp-pipeline)
8. [WhatsApp-Style Voice Messaging & Google Drive Embedded Previewer](#8-whatsapp-style-voice-messaging--google-drive-embedded-previewer)
9. [Query, Complaint & Escalation SLA Desk (`ESC-1001+`)](#9-query-complaint--escalation-sla-desk-esc-1001)
10. [Relational PostgreSQL Schema, Views & Security Predicates](#10-relational-postgresql-schema-views--security-predicates)
11. [Two-Sided Editorial Luxury UI/UX & Multi-Screen Wireframes](#11-two-sided-editorial-luxury-uiux--multi-screen-wireframes)
12. [Supabase Free-Tier Quantitative Math, Scaling Budgets & Kill Switch](#12-supabase-free-tier-quantitative-math-scaling-budgets--kill-switch)
13. [Exhaustive Edge-Case & Failure-Mode Playbook (32 Scenarios)](#13-exhaustive-edge-case--failure-mode-playbook-32-scenarios)
14. [Phased Delivery Roadmap & Co-Founder Decisions Before PRD Lock](#14-phased-delivery-roadmap--co-founder-decisions-before-prd-lock)

---

## 1. Strategic Objectives, Core Philosophy & Scope Boundaries

### 1.1 Why We Are Building Client Hub Now
Agency creative and software delivery fails silently in the handoff between "Deal Won" and "Final Delivery." When Marca Ubi brings external freelancers or domain specialists onto an account alongside full-time employees, relying on personal phones or email chains exposes the company to operational blindness and commercial disintermediation. Our design philosophy rests on five non-negotiable architectural principles:

1. **Relationship & Commercial Sovereignty:** Marca Ubi owns the client relationship. Freelancers and execution staff collaborate intimately with clients *only through Marca Ubi's authenticated namespace*. Personal emails, phone numbers, WhatsApp handles, and contract values (`contract_value`) remain physically stripped at the database query layer.
2. **Accountable Transparency Without Micromanagement:** Clients see real-time milestone checklists, deliverable links, and active progress percentages (`0–100%`) derived deterministically from approved engineering/design tasks—eliminating status-chasing calls while keeping internal sprint debugging (`hub_task_internal_notes` and `#internal-ops`) strictly private to agency personnel.
3. **Surgical Confidentiality (`#financials` & `manager_complaint` Exclusion):** Even trusted Project Managers must not view executive retainer negotiations, confidential discounts, or client complaints filed *about the Manager themselves*. Access locks live in PostgreSQL Row Level Security (RLS) and Realtime channel authentication—never merely CSS or React conditional hiding.
4. **Zero-Waste Storage via Google Drive Delegation:** Large design assets, brand decks, and code zips remain in Marca Ubi / contributor Google Drive folders (`drive.google.com` / `docs.google.com`), surfaced inside Client Hub as rich preview cards that open inside a seamless popup modal without duplicating binaries onto Supabase Free Tier storage.
5. **Opt-In Modular Activation:** Existing CRM deals that convert into internal-only tracking retain `hub_enabled = false`. No client account, password, or `/hub` workspace is provisioned unless Super Admin explicitly activates the Hub for that project.

### 1.2 Explicit Non-Goals for Client Hub V1
- **No Modification to Commercial Lead Acquisition (`/admin/leads`, `/admin/deals`, `/admin/ingestion`):** Sales Funnel triage, lead scoring, and pipeline attribution stay untouched.
- **No Raw Binary Asset Hosting for Deliverables:** Audio messages (`<= 120s`, compressed Opus/AAC) and essential inline image/PDF references (when unavoidable, strictly guarded) are the only objects permitted inside Supabase Storage; multi-MB/GB deliverables remain on Google Drive.
- **No Custom WebRTC Video/Voice Calling Server:** Live synchronous calls continue via scheduled Google Meet links shared cleanly inside channels; asynchronous communication uses crisp WhatsApp-style voice notes and threaded discussions.

---

## 2. Current Codebase Audit & Existing Module Upgrades Required

Before engineering begins, our systems team audited Marca Ubi's live repository (`marca_ubi_web_hosting`), identifying both reusable production primitives and **exact module upgrades + six security prerequisites** that must ship alongside Client Hub.

### 2.1 Existing Production Primitives We Extend Directly
- **`public.client_works` (`20261019000002`, `20261201000001`):** Generates sequential `PRJ-1001+` codes (`project_code_seq`), tracks `delivery_stage` (`kickoff`, `strategy`, `design_ui_ux`, `development`, `review_qa`, `delivered`), `health_status` (`on_track`, `at_risk`, `blocked`, `completed`), three leadership slots (`account_lead_id`, `creative_lead_id`, `tech_lead_id`), and starter JSONB `milestones`.
- **`public.work_activities` (`20261201000001`):** Provides the project-level chronological audit log (`created`, `stage_changed`, `health_changed`, `milestone_updated`, `directors_assigned`, etc.).
- **`public.profiles` & `public.crm_team_directory` (`20261015000001`, `20261123000001`):** Manages internal users, Supabase Auth `app_metadata`, `must_change_password` enforcement, and `team_audit_logs`.
- **`/admin/works/[id]` (`WorkDetailWorkspaceClient.tsx`):** Full-page 7/5 project detail workspace ready to absorb Client Hub provisioning, squad assignment, relational task breakdown, and moderation tabs.

### 2.2 Required Upgrades to Existing CRM & Security Infrastructure (Phase 0 Prerequisites)

| Existing Component / File | Current State & Risk Identified | Mandatory Upgrade for Client Hub Compatibility |
|---|---|---|
| **`public.client_works` Table & RLS (`20261201000001`)** | Stores `contract_value`, `lead_id`, and internal `notes` in the same table as `project_code` & `delivery_stage`. PostgreSQL RLS filters *rows*, not *columns*, allowing browser PostgREST queries to leak financials if opened to non-CRM users. | Revoke direct `SELECT` on `client_works` for `client`, `employee`, and `freelancer` roles. Create trigger-synced stripped table **`public.hub_projects_safe`** containing only client-safe progress & schedule columns. |
| **Edge Proxy Guard (`src/proxy.ts`)** | Matcher currently covers only `['/admin', '/admin/:path*']`. Missing `rawRole` defaults to `'viewer'` (which grants 4 CRM tabs), `/admin` root lacks mapping in `ROUTE_TAB_MAP`, and empty `allowed_tabs = []` falls back to `ROLE_DEFAULT_TABS`. | Expand matcher to `['/admin', '/admin/:path*', '/hub', '/hub/:path*']`. Fail-closed whenever `allowed_tabs` is empty `[]`, map `/admin` explicitly to `command_center`, and enforce strict **`account_domain` Partition Firewall** (`client_hub` redirected away from `/admin`; `internal_crm` routed appropriately). |
| **Action Write Guards (`works.ts`, `leads.ts`, UI)** | Multiple server actions gate mutations with negative checks (`role !== 'viewer'`). Adding `employee`, `freelancer`, or `client` roles into `profiles.role` would accidentally confer sales write privileges. | Refactor every negative `!== 'viewer'` predicate into explicit positive role allowlists (`assertCrmWriteRole`) and separate delivery contributors cleanly from sales closers. |
| **CRM Reference RLS (`agency_settings`, `lead_sources`)** | `agency_settings_select_policy` lets *any* active `profiles` user read agency settings (`notification_email`, SLA rules); `lead_sources` uses `USING (true)`. | Restrict reference and settings policies strictly using `public.is_active_crm_staff()`, blocking contractors and external clients completely. |
| **Tasks & Milestones Split (`/admin/tasks` vs `milestones`)** | `/admin/tasks` displays *sales lead follow-up reminders* (`leads.next_follow_up`), while `client_works.milestones` is an unqueryable monolithic JSONB array (40-item cap). | Keep `/admin/tasks` strictly for commercial follow-ups; build relational **`public.work_tasks`** + isolated **`public.hub_task_internal_notes`** under `client_works`, surfaced in `/admin/works/[id]` and `/admin/my-desk`. |
| **Security Headers (`next.config.ts`)** | Global header sends `Permissions-Policy: camera=(), microphone=(), geolocation=()`, lacks `frame-src` (defaulting to `'self'` and blocking Google Drive embeds), and omits `https://*.supabase.co` from `media-src`. | Keep strict defaults elsewhere while applying route-scoped headers on `/hub/:path*` and `/admin/works/:path*`: `Permissions-Policy: microphone=(self)`, `media-src 'self' blob: data: https://*.supabase.co`, and `frame-src 'self' https://drive.google.com https://docs.google.com`. |
| **Existing UI Upgrade Scope (`/admin/team` & `/admin/works`)** | `team` only allows onboarding internal sales roles; `client_works` only has 3 scalar lead slots (`account_lead_id`, `creative_lead_id`, `tech_lead_id`). | Upgrade `/admin/team` to distinguish Internal Sales Staff vs Delivery Employees/Freelancers (`employee` / `freelancer`), and add relational `public.work_members` + **Client Hub Provisioning Drawer** inside `/admin/works/[id]`. |

---

## 3. Four-Tier Role Hierarchy & Concrete Operational Workflows

Client Hub enforces a strict four-tier access hierarchy where authority flows downward inside Marca Ubi (`Super Admin` $\rightarrow$ `Manager` $\rightarrow$ `Employee / Freelancer`), while the external `Client` sits behind an isolated portal perimeter (`/hub`) governed exclusively by opt-in `hub_enabled` switches and Postgres RLS rules.

```mermaid
flowchart TB
    SA["SUPER ADMIN (God-Mode Agency Leadership)"]
    MG["MANAGER (Assigned Project Director)"]
    EM["EMPLOYEE / FREELANCER (Scoped Contributor)"]
    CL["EXTERNAL CLIENT (/hub Only — Opt-In)"]

    SA -->|"Assigns Specific Projects & Revokes Access"| MG
    SA -->|"Controls #financials & Handles manager_complaint"| CL
    MG -->|"Enrolls Under Project, Assigns Tasks & Monitors"| EM
    EM <-->|"Scoped Channel & Monitored 1:1 Chat (Zero PII)"| CL
    MG -.->|"Audit Oversight of All Client <-> Staff Chats (#financials EXCLUDED)"| EM
```

### 3.1 Tier 1 — Super Admin (`admin`): Complete Control & Confidential Oversight
**Identity & Scope:** Agency founder, CTO, or executive director (`account_domain = 'internal_crm'`, `role = 'admin'`). Holds unrestricted visibility across every project—including engagements where `hub_enabled = false`, private `#internal-ops` channels, locked `#financials` threads, DLP forensic logs, and `manager_complaint` escalation tickets.

**Step-by-Step Operational Workflow:**
1. **Project Review & Hub Opt-In:** When a high-value lead converts in the Sales Funnel CRM, `client_works` (`PRJ-XXXX`) auto-spawns with `hub_enabled = false`. Super Admin navigates to `/admin/works/[id]`, assigns a primary **Manager (`account_lead_id`)**, and toggles **`Enable Client Hub Workspace`** ON if the engagement qualifies for live client collaboration.
2. **Client Credential Provisioning:** Inside the Hub Governance Drawer, Super Admin enters the client stakeholder details (`Name`, `Login Email`, `Seat Type: client_primary | client_stakeholder`, `Grant #financials Access`), chooses **Issue Temporary Password** (20-char CSPRNG password copied cleanly once) or **Send Magic Link Invite**, and triggers provisioning. The client's `profiles` row is created strictly with `role = 'client'`, `account_domain = 'client_hub'`, and `allowed_tabs = '{}'`.
3. **Confidential Channel Locking (`#financials`):** The bootstrap transaction creates `#general`, `#design`, `#development`, `#internal-ops`, and **`#financials` (`channel_type = 'super_admin_client_only'`)**. Super Admin discusses milestone billing, scope addenda, or payment clearances directly with `client_primary` inside `#financials` knowing Managers and Employees cannot see or subscribe to it.
4. **Hiding Channels, Escalation Resolution & Emergency Kill Switch:** If a sensitive situation arises, Super Admin can reclassify channels, review `manager_complaint` escalations (hidden from Managers), monitor DLP violation alerts, or click **Suspend / Revoke Hub Access** to evict any client or contractor within milliseconds.

### 3.2 Tier 2 — Manager (`manager` / Project-Assigned `sales_manager`): Delivery Execution & Chat Oversight
**Identity & Scope:** Project Director or Account Manager explicitly assigned to specific `client_works` projects via `public.work_members (member_role = 'manager')`. Unlike global sales managers in the commercial CRM, Hub permissions follow **strict per-project assignment** and **explicitly block `#financials`**.

**Step-by-Step Operational Workflow:**
1. **Receiving Project & Enrolling Execution Squad:** Upon assignment to `PRJ-1042`, the Manager opens `/admin/works/[id]` and enrolls internal Employees (UI/UX Designer, Frontend Dev, QA) or external Freelancers under `work_members`. For each contributor, the Manager configures: (a) **Discipline Scope** (`#design`, `#development`), (b) **Masked Display Alias** (`Priya N. · Brand Designer`), (c) optional **Contract Expiration Date (`expires_at`)**, and (d) whether they are permitted **1:1 Monitored Direct Messaging** with the client.
2. **Structuring Milestones & Relational Tasks (`work_tasks`):** Under each client milestone, the Manager breaks deliverables into granular tasks (`todo`, `in_progress`, `in_review`, `client_approval`, `done`), attaches due dates, assigns specific contributors, flags which tasks are `is_client_visible = true` vs internal prep (`false`), and records confidential internal notes inside `hub_task_internal_notes`.
3. **Channel Creation & Moderation:** Managers create client-facing channels (`#design`, `#development`, `#qa-signoff`) and agency-only sprint rooms (`#internal-ops`). In `/admin/hub-inbox`, Managers maintain real-time oversight over **every Client $\leftrightarrow$ Freelancer conversation**, including `direct_monitored` 1:1 threads.
4. **Escalation & DLP Response:** When an employee or client triggers a DLP redaction alert (e.g., attempted phone sharing) or files a `delivery_delay` / `quality_concern` ticket, the Manager receives an SLA countdown alert (`tabular-nums`), responds or joins a 1:1 thread transparently as Manager (`Intervene as PM`), and coordinates remediation—without ever seeing `#financials` or complaints filed against the Manager.

### 3.3 Tier 3 — Employee & External Freelancer (`employee` / `freelancer`): Scoped Execution & PII-Free Collaboration
**Identity & Scope:** Internal delivery specialists or external contract freelancers enrolled onto projects under a Manager. Auth redirects keep them strictly inside an isolated delivery desk (`/admin/my-desk` and allowed project threads)—**zero CRM tabs (`/admin/leads`, `/admin/deals`, `/admin/analytics`, `/admin/settings`), zero client emails/phones, zero `contract_value`, and zero `#financials`**.

**Step-by-Step Operational Workflow:**
1. **Clean Login into `/admin/my-desk`:** Freelancer logs in and lands directly on `My Assigned Deliverables` (reading stripped project context via `hub_projects_safe`). Unassigned projects and commercial budgets are completely invisible at both UI and database layers.
2. **Executing Tasks & Uploading to Google Drive:** Designer/Developer picks up an assigned task (`Status: In Progress`), prepares the Figma prototype, brand book PDF, or staging zip, uploads the deliverable to the designated Google Drive workspace folder, copies the canonical Drive link, and attaches it cleanly to the task + posts in `#design` or `#development`.
3. **Updating Progress & Collaborating in Hub:** Marking the task `in_review` or `client_approval` notifies the Manager and updates overall project telemetry. Inside `#design` or a Manager-enabled 1:1 monitored thread, the freelancer answers client feedback via Markdown replies, threads, or a quick 45-second WhatsApp-style voice explanation—operating under their masked agency alias (`Arjun K. · Web Engineer`) without exposing personal phone numbers.
4. **Offboarding Cleanliness:** When the contract finishes (`expires_at` passes or Manager clicks `Complete / Revoke`), access ceases immediately at the next database check, while historical deliverables and chat attribution stay intact (`sender_display_snapshot`).

### 3.4 Tier 4 — Client (`client_primary` & `client_stakeholder`): External Transparency & Feedback Portal (`/hub`)
**Identity & Scope:** External client decision-makers (`client_primary`) or department stakeholders (`client_stakeholder`). Account operates exclusively inside `account_domain = 'client_hub'` with zero CRM tab access; any attempt to visit `/admin/*` triggers an immediate Edge redirect back to `/hub`.

**Step-by-Step Operational Workflow:**
1. **First Login & Forced Security Handshake:** Client visits `/hub/login` using the ID + temporary password issued by Super Admin, immediately rotates their password on `/hub/reset-password` (clearing `must_change_password`), and lands directly on `/hub/[projectCode]`.
2. **Checking Live Delivery Progress (`Milestones & Progress`):** Client inspects the 6-stage horizontal roadmap (`Kickoff` $\rightarrow$ `Strategy` $\rightarrow$ `Design & UI/UX` $\rightarrow$ `Development` $\rightarrow$ `Review & QA` $\rightarrow$ `Delivered`), real-time completion percentage (`68%`, `tabular-nums`), and curated deliverable subtasks.
3. **Collaborating Across Channels, Voice Notes & Google Drive Popups:**
   - Participates in `#general` (kickoff/weekly recaps), `#design` (approving brand proofs), `#development` (reviewing staging builds), and private **`#financials`** (billing/contracts directly with Super Admin — `client_primary` only by default).
   - Listens to designer voice notes with speed toggles (`1x / 1.5x / 2x`), replies in clean Slack-style side threads, reacts with curated emojis (`👍`, `✅`, `❤️`, `🔥`), or messages the assigned designer 1:1 inside a transparently badged **`Monitored by Project Manager`** thread.
   - Clicks **`Preview`** on any shared Google Drive asset card to inspect PDFs, Slides, Docs, or folders inside an in-app modal popup (with one-click `Open in Google Drive ↗` fallback).
4. **Approving Work or Escalating Issues:** Clicks **`Approve Deliverable`** (`#ea002a`) or **`Request Revision`** on completed milestones, or opens the **Escalation Desk (`ESC-XXXX`)** to log formal delays, quality concerns, or confidential `manager_complaint` / `billing_dispute` tickets routed straight to Super Admin.

### 3.5 Granular Four-Tier Capability & RLS Enforcement Matrix

| Feature / Resource Boundary | Super Admin (`admin`) | Manager *(Assigned)* | Employee / Freelancer *(Assigned)* | Client Primary *(`client_primary`)* | Client Guest *(`client_stakeholder`)* |
|---|:---:|:---:|:---:|:---:|:---:|
| Activate / Deactivate Client Hub (`hub_enabled`) | **ALLOW** | Request Only | **RLS DENY** | **RLS DENY** | **RLS DENY** |
| Issue / Reset / Kill Client Credentials | **ALLOW** | **RLS DENY** | **RLS DENY** | Self Password Reset | Self Password Reset |
| Assign Managers to Projects | **ALLOW** | **RLS DENY** | **RLS DENY** | **RLS DENY** | **RLS DENY** |
| Assign & Configure Employees / Freelancers | **ALLOW** | **ALLOW** *(own projects)* | **RLS DENY** | **RLS DENY** | **RLS DENY** |
| View Client Email, Phone & `contract_value` | **ALLOW** | Per CRM Perm | **RLS DENY** *(Table Stripped)* | Own Profile Only | Own Profile Only |
| Create / Read / Reply **`#financials`** | **ALLOW** | **RLS DENY** | **RLS DENY** | **ALLOW** | Optional *(Default DENY)* |
| Read / Write **`#general` / `#design` / `#dev`** | **ALLOW** | **ALLOW** | Permitted Channels | **ALLOW** | **ALLOW** |
| Read / Write **`#internal-ops` (`team_internal`)** | **ALLOW** | **ALLOW** | If Enrolled | **RLS DENY** | **RLS DENY** |
| Access Client $\leftrightarrow$ Staff 1:1 Monitored DMs | **ALLOW** *(Audit)* | **ALLOW** *(Audit + Intervene)* | Own Thread Only | Own Thread Only | Own Thread Only |
| Manage `work_tasks` & Internal Ops Notes | **ALLOW** | **ALLOW** | Own Task Status Only | Approve / Revise Only | Read-Only Curated |
| File Escalation Ticket (`ESC-XXXX`) | View & Resolve | Triage Standard Tickets | **RLS DENY** | **ALLOW** | **ALLOW** *(if permitted)* |
| View **`manager_complaint` / `billing_dispute`** | **ALLOW** | **RLS DENY** | **RLS DENY** | Raising Client Only | Raising Client Only |

---

## 4. High-Level System Architecture & Network Topology

Client Hub introduces an isolated application route group (`/hub/*`) alongside upgraded internal agency routes (`/admin/works/[id]`, `/admin/hub-inbox`, `/admin/my-desk`), fortified across four defense-in-depth layers: Edge Proxy domain firewall, Next.js 16 Zod-validated Server Actions, PostgreSQL 15+ single-pass `initPlan` RLS policies, and Private-Channel Realtime Broadcast.

```mermaid
flowchart TB
    subgraph Browsers["1. Client & Staff Browser Tier (Next.js 16 + React 19)"]
        CH["External Client Portal (/hub/[projectCode])"]
        AD["Agency Command Desk (/admin/works/[id] & /hub-inbox)"]
        ED["Staff & Freelancer Desk (/admin/my-desk)"]
    end

    subgraph Edge["2. Edge & Next.js 16 Application Tier"]
        MW["Edge Proxy (src/proxy.ts) · Account Domain Firewall & CSP"]
        SA["Server Actions · Zod Validation, DLP Classifier & Client Nonce"]
        API["API Handlers · Signed Media URLs & Google Drive Canonical Parser"]
    end

    subgraph Supabase["3. Supabase Free Tier & External Services"]
        PG["PostgreSQL 15+ (500 MB Nano) · RLS, Tasks, DLP, 800 MB Quota Lock"]
        RT["Realtime Private Broadcast (200 Conns / 2M Msg) · realtime.messages RLS"]
        ST["Private Storage Bucket: hub-media (1 GB Cap, HTTP 206 Range)"]
        GD["Google Drive /preview & /embed Viewer (0 Supabase Bytes)"]
        SMTP["Custom SMTP Relay (Resend / SES) · Bypasses 2/hr Limit"]
    end

    CH --> MW
    AD --> MW
    ED --> MW
    MW --> SA
    SA --> PG
    API --> ST
    API --> GD
    PG --> RT
    SA --> SMTP
```

### Architectural Layer Responsibilities
1. **Zero-Trust Edge Proxy (`src/proxy.ts`):** Inspects verified Supabase session `app_metadata` (`account_domain`, `role`, `allowed_tabs`, `must_change_password`) before any Server Component executes. Clients hitting `/admin*` immediately redirect (`307`) to `/hub`; internal employees/freelancers lacking CRM tabs redirect to `/admin/my-desk`.
2. **Isolated Query Projections (`hub_projects_safe` & `hub_participant_directory`):** Browser clients and Server Components for non-CRM roles never query `public.client_works` or `public.profiles` directly. Instead they read pre-stripped relational projections excluding `contract_value`, `lead_id`, `notes`, `email`, and `phone`.
3. **Database-Triggered Private Broadcast:** Rather than subscribing every browser tab to `postgres_changes` (which runs expensive logical replication + RLS re-evaluation per listener on Supabase Free Tier's `0.5 GB` RAM Nano instance), users authorize once upon joining a private channel (`realtime.messages` RLS), while PostgreSQL `AFTER INSERT/UPDATE` triggers push lightweight JSON payloads via `realtime.broadcast_changes`.
4. **Route-Scoped Headers (`next.config.ts`):** Public pages and sales tabs retain strict lockdown (`microphone=()`, `frame-src 'none'`); only `/hub/:path*` and `/admin/works/:path*` permit `Permissions-Policy: microphone=(self)`, `media-src https://*.supabase.co`, and `frame-src https://drive.google.com https://docs.google.com`.

---

## 5. End-to-End Lifecycles: Onboarding, Provisioning & Task Progress Sync

### 5.1 Client Onboarding, Hub Activation & Channel RBAC Resolution Flow

```mermaid
flowchart LR
    A["CRM Deal Converted -> client_works (PRJ-XXXX)"] --> B["Default State: hub_enabled = false"]
    B --> C["PM Enrolls Squad & Masked Aliases"]
    C --> D["Super Admin Toggles hub_enabled = true"]
    D --> E["Issues Client Seat + Forced Temp Password"]
    E --> F["Bootstraps Channels & #financials Lock"]
    F --> G{"Evaluates RLS + Realtime Policy"}
    G --> H["Super Admin: Full Access + #financials"]
    G --> I["Manager: All Delivery + 1:1 DMs (#financials Blocked)"]
    G --> J["Employee/Freelancer: Permitted Tasks & Channels (No PII)"]
    G --> K["Client: /hub Progress + Channels + Drive + Escalations"]
```

### 5.2 Granular Task Breakdown (`work_tasks`) & Deterministic Progress Formula
A recurring agency weakness is having milestone titles sit stale inside a coarse JSONB blob (`client_works.milestones`) while actual designer/developer work happens off-system. Client Hub replaces ad-hoc manual `%` guesses with deterministic calculation:

1. **Two-Layer Milestone & Subtask Structure:** Each milestone (`M1 Kickoff`, `M2 Strategy`, `M3 UI/UX`, `M4 Engineering`, `M5 QA & Launch`) retains a numeric **`weight_percent`** (defaulting evenly across client-visible milestones so weights sum to `100`). Beneath each milestone, Managers create unlimited relational **`work_tasks`** rows.
2. **Client-Visible Curation vs Internal Sprint Chatter:** Each task carries an explicit boolean **`is_client_visible`** and an optional curated label **`client_summary`**. Internal prep steps (`Set up staging env vars`, `Fix layout regression`) stay `is_client_visible = false`, and internal QA remarks live strictly in **`hub_task_internal_notes`**—mathematically invisible to Clients.
3. **Deterministic Mathematical Calculation (`sync_client_work_progress()`):**
   - If a milestone has `0` client-visible subtasks: completion contributes `1.0` when marked `completed`, `0.5` when `in_review`, or `0.0` otherwise.
   - If a milestone has `K > 0` client-visible subtasks: completion ratio = `(tasks where status IN ('completed', 'client_approved')) / K`.
   - Total `client_works.client_progress_percent` = `ROUND(SUM(milestone_weight_percent * milestone_ratio))`.
   - A PostgreSQL trigger fires cleanly on every `work_tasks` or `milestones` write so **`/admin/works/[id]` and `/hub/[projectCode]` always display the identical `tabular-nums` percentage**.
4. **Client Deliverable Sign-Off Loop:** When a deliverable reaches `client_approval`, the Client clicks either **`Approve Deliverable`** (atomically marks milestone/task approved, stamps `work_activities`, notifies Manager & unlocks next phase) or **`Request Revision`** (captures structured revision feedback and posts a quoted milestone card straight into `#design` or `#development`).

---

## 6. Slack/Discord Hybrid Channels, ACL Engine, Threads & Reactions

```mermaid
flowchart TD
    S["Member Joins Channel or Subscribes WS"] --> A{"Active Profile & Expiry Check"}
    A -->|"Suspended / Expired"| X["DENY (0 Rows + CHANNEL_ERROR)"]
    A -->|"Active"| B{"Is Super Admin?"}
    B -->|"YES"| Y["ALLOW (Audit Logged on Private Channels)"]
    B -->|"NO"| C{"Channel Type Evaluation"}
    C -->|"super_admin_client_only (#financials)"| D{"client_primary or Explicit Financial Grant?"}
    D -->|"Manager / Staff / Unenrolled Guest"| X
    D -->|"Authorized Client"| Y
    C -->|"team_internal (#internal-ops)"| E{"Is Internal Manager or Enrolled Staff?"}
    E -->|"Client Role"| X
    E -->|"Authorized Staff"| Y
    C -->|"public_project / direct_monitored"| F{"Member Override Table (allow / deny)"}
    F -->|"Explicit DENY"| X
    F -->|"Manager Audit on DM or Active Member"| Y
```

### 6.1 Four Channel Visibility Modes (`hub_channels.channel_type`)
1. **`public_project` (`#general`, `#design`, `#development`, `#qa`):** Open to Client seats (`client_primary` & `client_stakeholder`), Project Manager, Super Admin, and specifically enrolled Employees/Freelancers (via `hub_channel_members` or matching `discipline_tag`, keeping `#design` clean from backend contractors unless invited).
2. **`team_internal` (`#internal-ops`, `#dev-handoff`):** Agency-only collaboration rooms for Super Admin, Manager, and assigned staff. Clients are unconditionally excluded at Postgres RLS (`0` rows).
3. **`super_admin_client_only` (`#financials`, `#executive-retainer`):** Exclusively restricted to **Super Admin + `client_primary`** (plus stakeholders explicitly flagged `can_access_financials = true` by Super Admin). **Managers, Employees, and Freelancers receive `0` rows across `hub_channels`, `hub_messages`, `hub_voice_notes`, `storage.objects`, and `realtime.messages`.** A `BEFORE INSERT OR UPDATE` trigger throws SQLSTATE `42501` if a non-Super Admin attempts to create or reclassify any channel as `super_admin_client_only` or slug `financials`.
4. **`direct_monitored` (`dm:<memberA>:<memberB>`):** Enables the Client to talk directly with a specific Designer or Developer when Manager enables `work_members.can_direct_message_client = true`. **Project Manager and Super Admin hold mandatory read/audit visibility via RLS**, while unrelated employees remain blocked.

### 6.2 Slack-Style Single-Level Threads, Quoted Replies & Zero-Lock Reactions
- **Threads (`parent_message_id`):** Replies link directly to a root channel message (`BEFORE INSERT` prevents nested sub-threads-within-threads, keeping UX clean like Slack). An `AFTER INSERT / UPDATE(deleted_at)` trigger atomically updates `reply_count`, `last_reply_at`, and `reply_participant_ids` (top 5 distinct user IDs for thread avatar stacks) on the parent message so channel feed scrolling needs zero `COUNT(*)` subqueries.
- **Quoted Replies (`quoted_message_id`):** Lets any user reply in the main stream referencing an earlier message with a 2-line preview card (`2px solid #ea002a` left rule) and click-to-jump highlight.
- **Zero-Contention Reactions (`hub_message_reactions`):** Reactions (`👍`, `✅`, `❤️`, `🔥`, `👀`, `🙌`) live in a narrow `(message_id, user_id, emoji)` primary-key table and aggregate via `LEFT JOIN LATERAL (... jsonb_agg(...))` at read time—avoiding row-lock contention and MVCC dead-tuple bloat on `hub_messages` during rapid team reactions.

---

## 7. PII Isolation, Monitored 1:1 Threads & Anti-Bypass DLP Pipeline

```mermaid
flowchart LR
    U1["Layer 1: UX Regex Nudge"] --> U2["Layer 2: Server & DB Normalize"]
    U2 --> U3["Layer 3: Auto-Redact & dlp_flagged"]
    U3 --> U4["Forensics: hub_dlp_incidents & PM Alert"]
```

Preventing off-platform poaching and unauthorized WhatsApp side-chats requires both **structural PII removal** and **real-time content enforcement**:

1. **Stripped Directory Projection (`public.hub_participant_directory`):** External clients and employees/freelancers never read `public.profiles` or `public.crm_team_directory`. They call a dedicated `SECURITY DEFINER` directory function restricted to co-members of a shared `work_id`, returning only **`(user_id, public_display_alias, avatar_url, hub_badge_role)`** (e.g., `"Priya N. · Brand Designer"`). Emails, phone numbers, and internal agency titles never cross the wire. Notifications route through a unified masked relay (`notifications@hub.marcaubi.com`).
2. **Three-Layer Anti-Bypass DLP Classifier:**
   - **Layer 1 (Client Pre-Flight UX Warning):** Before submit, browser regex detects phone numbers, emails, or external links (`wa.me/`, `t.me/`, `calendly.com/`, `linkedin.com/in/`) and gently reminds senders to keep project discussions inside Client Hub.
   - **Layer 2 (Server & Postgres Normalization):** Prior to commit, Server Actions + a Postgres `BEFORE INSERT` trigger strip invisible zero-width Unicode chars (`\u200B-\u200D\uFEFF`), spaced phone digits (`9 8 7 6 5...`), word-spelled digits, and obfuscated emails (`name [at] gmail dot com`).
   - **Layer 3 (Deterministic Redaction & Forensic Audit):** When triggered on Employee/Freelancer messages or `direct_monitored` threads, matched contact details in `hub_messages.body` are replaced with **`[Contact info redacted — keep project communication inside Marca Ubi Hub]`**, `dlp_flagged` locks the message from user editing/deletion, the raw forensic excerpt writes to **`hub_dlp_incidents`** (readable strictly by Super Admin and assigned Project Manager), and an immediate red alert badge lights up `/admin/hub-inbox`. *(Open Executive Decision #2 covers whether Client-sent contact handles are hard-redacted or soft-delivered with a Manager alert.)*
   - **Brand Copy Asset Whitelist:** Official company emails intended for website footers (`support@clientbrand.com`) belong in structured `Brand Assets` task fields or can be whitelisted by a Manager without breaking DLP rules.
3. **Transparent `Monitored by Project Manager` 1:1 Threads:** Every 1:1 thread between Client and Staff locks a non-dismissible badge at the top of the drawer: **`Monitored by Project Manager · Quality & Audit Protected`**, guaranteeing legal and operational transparency for both parties while giving the Manager a read-only audit stream and explicit **`Intervene as PM`** button.

---

## 8. WhatsApp-Style Voice Messaging & Google Drive Embedded Previewer

```mermaid
sequenceDiagram
    actor U as "Sender (/hub or /admin)"
    participant UI as "Recorder & Composer"
    participant API as "Next.js Actions / API"
    participant DB as "Postgres + 800MB Lock + DLP"
    participant ST as "Private Bucket (hub-media)"
    participant RT as "Realtime Private Broadcast"
    actor R as "Recipients"
    participant GD as "Google Drive /preview"

    U->>UI: "Record Voice (MediaRecorder + 64 Peaks)"
    UI->>API: "Request Quota Reservation + Signed PUT"
    API->>DB: "reserve_hub_media_slot() [800MB Soft Cap]"
    UI->>ST: "Direct PUT Compressed Audio (AAC / Opus)"
    U->>API: "sendHubMessageAction(nonce, peaks, driveUrl)"
    API->>DB: "Verify hub_enabled, DLP Scan & Commit Message"
    DB->>RT: "realtime.broadcast_changes('channel:' || id)"
    RT-->>R: "Render Voice Waveform / Drive Card Instantly"
    R->>ST: "<audio preload='metadata'> -> HTTP 206 Range Stream"
    R->>GD: "Open Modal -> https://drive.google.com/.../preview"
```

### 8.1 WhatsApp-Style Voice Messaging Engineering
- **Cross-Browser Codec Probing & Duration Repair:**
  - *Universal iOS Compatibility First (Recommended):* Probe **`audio/mp4;codecs=mp4a.40.2` $\rightarrow$ `audio/mp4`** (`48 kbps`, `~360 KB/min`) first, falling back to **`audio/webm;codecs=opus` $\rightarrow$ `audio/ogg;codecs=opus`** (`24 kbps`, `~180 KB/min`) for Firefox and older Chrome. This guarantees native playback on Safari `14.1+` / older client iPhones (`iOS < 18.4`) and Chrome `126+` **without expensive server-side FFmpeg transcoding**. *(Alternative: `webm/opus` first cuts storage by ~50% if all client devices are modern Chrome or Safari `18.4+`.)*
  - **Chromium WebM `Infinity` Bug Fix:** Because Chrome omits Matroska duration headers on WebM streams (`<audio>.duration === Infinity`), track elapsed active recording milliseconds via `performance.now()`, patch headers cleanly via **`fix-webm-duration`** before upload, and store authoritative `duration_ms INT` in PostgreSQL.
- **Capture-Time Waveforms (Zero `decodeAudioData` Crashes):**
  - Never call `AudioContext.decodeAudioData()` on playback (downloads entire files upfront and throws `EncodingError` on WebM/Opus in Safari).
  - Instead, unlock `AudioContext` inside the record tap gesture (`resume()`), fork `MediaStreamSource -> AnalyserNode` (never connected to speaker output), sample live amplitude peaks at `~25 Hz`, and downsample into **64 `smallint` bars (`0..100`)** (~`150 bytes`/message).
  - Buffer `1s` chunks in IndexedDB (`visibilitychange` + `track.onended` safety hooks) so backgrounded iOS calls or accidental tab closes recover a playable **"Unsent Voice Draft"** rather than losing the message.
- **HTTP `206` Streaming & Controls:** Signed URLs (`300s`–`3600s` TTL, cached per client session rather than re-minted inside React render loops) pass directly to `<audio preload="metadata">`, leveraging native Supabase `206 Partial Content` range requests with `1x / 1.5x / 2x` speed toggles and keyboard scrubbing.

### 8.2 Google Drive Embedded Rich Preview & Popup Modal
- **Canonical URL Mapping (Preserving `?resourcekey=...`):**
  - `drive.google.com/file/d/{ID}/view` or `/open?id={ID}` $\rightarrow$ `https://drive.google.com/file/d/{ID}/preview[?resourcekey=...]`
  - `docs.google.com/document/d/{ID}/edit` $\rightarrow$ `https://docs.google.com/document/d/{ID}/preview`
  - `docs.google.com/spreadsheets/d/{ID}/edit` $\rightarrow$ `https://docs.google.com/spreadsheets/d/{ID}/preview`
  - `docs.google.com/presentation/d/{ID}/edit` $\rightarrow$ `https://docs.google.com/presentation/d/{ID}/embed`
  - `drive.google.com/drive/folders/{ID}` $\rightarrow$ `https://drive.google.com/embeddedfolderview?id={ID}#list`
- **Security & Cross-Origin UX Fixes:**
  1. Never load `/view` or `/edit` inside iframes (Google enforces `X-Frame-Options: SAMEORIGIN`); validate Google origins strictly with Zod + regex before persistence and update `next.config.ts` CSP `frame-src`.
  2. **Do NOT add restrictive `sandbox` attributes** onto Drive preview iframes—omitting Google script/partitioned storage access breaks authenticated viewer loading.
  3. **Zero-Dead-End Restricted Link Fallback:** Because Same-Origin Policy hides HTTP `403` inside iframes (`onload` still fires on Google's Sign-In page) and Safari/Firefox block 3rd-party cookies by default: (a) server link probing detects redirects to `accounts.google.com` so cards display `Drive Link · Permission Sign-In Required` instead of scraping `"Google Drive: Sign-in"` as the title; and (b) every popup modal mounts a persistent header bar with **`Open in Google Drive ↗`**, **`Copy Link`**, and **`Discuss in Thread`**.

---

## 9. Query, Complaint & Escalation SLA Desk (`ESC-1001+`)

```mermaid
stateDiagram-v2
    [*] --> Submitted : "Client files Ticket (Delivery / Quality / Billing / Manager Complaint)"
    Submitted --> Acknowledged : "Claimed Within SLA Clock"
    Acknowledged --> In_Remediation : "Action Plan Assigned to Milestone"
    In_Remediation --> Pending_Verification : "Fix + Drive Artifact Posted"
    Pending_Verification --> Reopened : "Client Rejects Fix -> Escalated"
    Reopened --> In_Remediation : "SLA Escalated to Leadership"
    Pending_Verification --> Resolved : "Client Confirms Resolution"
    In_Remediation --> Super_Admin_Locked : "manager_complaint / billing_dispute"
    Super_Admin_Locked --> Resolved : "Super Admin Closes Audit (Managers Excluded)"
    Resolved --> [*]
```

Clients can flag a specific message or click **`Raise Escalation / Ticket`** at the bottom of the Left Rail (`hub_escalations`, `ESC-1001+` sequence):
- **Standard Categories (`delivery_delay`, `quality_concern`, `access_issue`):** Route immediately to the assigned Project Manager with real-time SLA countdown badges in `/admin/hub-inbox` and Super Admin visibility.
- **Protected Governance Categories (`manager_complaint`, `billing_dispute`):** Automatically enforce `target_scope = 'super_admin_only'` via Postgres trigger. **Assigned Project Managers receive `0` RLS rows and zero notifications**, guaranteeing a client can report communication failures or billing grievances directly to Marca Ubi leadership without interception. Raw SQL `DELETE` is permanently revoked across `hub_escalations`.

---

## 10. Relational PostgreSQL Schema, Views & Security Predicates

```mermaid
erDiagram
    CLIENT_WORKS ||--|| HUB_PROJECTS_SAFE : "syncs_stripped_projection"
    CLIENT_WORKS ||--o{ WORK_MEMBERS : "scopes_team_and_clients"
    PROFILES ||--o{ WORK_MEMBERS : "authenticates_membership"
    CLIENT_WORKS ||--o{ WORK_TASKS : "breaks_down_milestones"
    WORK_TASKS ||--o{ HUB_TASK_INTERNAL_NOTES : "isolates_ops_chatter"
    CLIENT_WORKS ||--o{ HUB_CHANNELS : "owns_channels"
    HUB_CHANNELS ||--o{ HUB_CHANNEL_MEMBERS : "acl_overrides"
    HUB_CHANNELS ||--o{ HUB_MESSAGES : "stores_feed"
    HUB_MESSAGES ||--o{ HUB_MESSAGES : "threads_and_quotes"
    HUB_MESSAGES ||--o{ HUB_MESSAGE_REACTIONS : "emoji_reactions"
    HUB_MESSAGES ||--o| HUB_VOICE_NOTES : "opus_aac_audio"
    HUB_MESSAGES ||--o{ HUB_DRIVE_LINKS : "drive_embeds"
    HUB_MESSAGES ||--o{ HUB_DLP_INCIDENTS : "pii_forensics"
    CLIENT_WORKS ||--o{ HUB_ESCALATIONS : "sla_tickets"
```

### 10.1 Core Schema Summary & Key Predicates

| Table / View | Primary Purpose | Key Columns & Security Invariant |
|---|---|---|
| **`hub_projects_safe`** | Trigger-synced read projection for Clients & Contractors | `work_id (PK)`, `project_code`, `client_display_name`, `delivery_stage`, `health_status`, `client_progress_percent`, `hub_enabled`, `target_delivery_date`. **Zero `contract_value`, `lead_id`, or internal `notes`.** |
| **`work_members`** | Many-to-many project enrollment & lifecycle expiry | `work_id`, `user_id`, `member_role` (`manager \| employee \| freelancer \| client_primary \| client_stakeholder`), `public_display_alias`, `can_access_financials`, `can_direct_message_client`, `status`, `expires_at`, `revoked_at`. |
| **`work_tasks`** | Relational delivery subtasks synced to `client_progress_percent` | `id`, `work_id`, `milestone_id`, `assignee_id`, `title`, `status`, `is_client_visible`, `client_summary`, `deliverable_drive_url`, `sort_order`, `due_date`. |
| **`hub_task_internal_notes`** | Private team QA / debugging remarks | `id`, `task_id`, `author_id`, `internal_note`. **RLS denies `role = 'client'` unconditionally.** |
| **`hub_channels` & `hub_channel_members`** | Discord/Slack channel taxonomy & per-user ACL overrides | `channel_type` (`public_project \| team_internal \| super_admin_client_only \| direct_monitored`), `discipline_tag`, `access_mode` (`allow \| deny`). Trigger blocks non-Super-Admin `#financials` creation (`42501`). |
| **`hub_messages` & `hub_message_revisions`** | Immutable message stream, single-level threads & DLP ledger | `parent_message_id`, `quoted_message_id`, `client_nonce (UNIQUE)`, `reply_count`, `reply_participant_ids[]`, `dlp_flagged`, `deleted_at`. **SQL `DELETE` revoked.** |
| **`hub_voice_notes` & `hub_storage_usage`** | Voice blobs metadata & `800 MB` quota lock | `storage_path`, `mime_type`, `byte_size`, `duration_ms`, `waveform_peaks SMALLINT[64]`, advisory lock `reserve_hub_media_slot()`. |
| **`hub_drive_links`** | Normalized Google Drive card metadata | `drive_file_id`, `canonical_url`, `resource_type`, `preview_embed_url`, `is_restricted_hint`. |
| **`hub_escalations` & `hub_dlp_incidents`** | Escalation SLA tracking & anti-bypass forensics | `escalation_code (ESC-XXXX)`, `target_scope` (`manager_and_admin \| super_admin_only`), `sla_due_at`, `raw_excerpt` (Manager/Admin read only). |

All RLS checks invoke cached **`STABLE SECURITY DEFINER`** functions pinned with `SET search_path = public, auth, pg_temp` wrapped in `(SELECT auth.uid())` (`initPlan` optimization) and indexed directly on `(work_id, user_id)` and `(channel_id, user_id)`.

---

## 11. Two-Sided Editorial Luxury UI/UX & Multi-Screen Wireframes

All internal and external views reject generic dark-mode Discord templates and generic `#2563eb` SaaS blues, adhering strictly to Marca Ubi's **Editorial Luxury** system (`#f5f5f3` paper canvas, `#ffffff` clean surface, `#111111` ink, `#ea002a` Marca Ubi red reserved exclusively for primary actions/active accents/live recording, Circular XX headings, Graphik body, crisp `1px solid #e7e7e4` hairlines, `tabular-nums` alignment, and `>= 44px` mobile/icon touch targets).

### 11.1 External Client Portal (`/hub/[projectCode]`) — 3-Pane Editorial Layout & Drive Modal
- **Left Rail (`280px` desktop):** Brand wordmark + `CLIENT HUB` badge + Multi-project switcher (`PRJ-1042`); **Progress Summary Card** displaying Circular XX `68%`, `On Track` semantic pill, deliverable count (`8 of 12`), and crisp progress track; **Categorized Channels** (`#general`, `#design`, `#development`, and lock-badged **`#financials`** rendered only for authorized seats); **Direct Threads** showing masked aliases (`Priya N. · Lead Designer`) badged `Monitored by PM`; and sticky `44px` **`Raise Escalation / Ticket`** button.
- **Center Stage (`1fr`):** Sticky channel header switching cleanly between **`Feed`** (pinned deliverables bar, Markdown messages, quoted replies, WhatsApp-style 64-bar waveform voice player with `1x/1.5x/2x` speeds, Google Drive rich cards opening an **in-app Popup Viewer**, reaction pills, and hold-or-click Voice Recorder composer with live anti-PII banner), **`Milestones & Progress`** (6-stage pipeline stepper + task checklist + **`Approve Deliverable`** / **`Request Revision`**), and **`Pinned Assets`**.
- **Right Context Drawer (`380px`, conditional):** Toggles cleanly between **Slack-style Side Thread Replies**, **Channel Members & Privacy Notice**, and **Escalation Ticket SLA Status**.

### 11.2 Internal Agency Upgrades (`/admin/works/[id]`, `/admin/hub-inbox`, `/admin/my-desk`)
- **`/admin/works/[id]`:** Preserves the 7/5 layout while adding a semantic Hub Status Pill, `Manage Client Hub` button opening a focus-trapped **480px Provisioning & Kill-Switch Drawer**, `Open Hub Mirror` preview parity mode, Execution Squad Roster under `Project Leadership`, collapsible relational `work_tasks` under milestones, and sub-tabs for **`Hub Inbox & Moderation`** (`Redact PII`, `Intervene as PM`, `Convert to Escalation`) and **`Escalations & Access Audit`**.
- **`/admin/my-desk`:** Clean, distraction-free delivery table for Employees and Freelancers showing strictly assigned `PRJ-XXXX` tasks, Drive link attachments, and permitted channel drawer access—zero CRM revenue or contact leaks.

| Breakpoint | Left Rail | Center Stage | Right Context Drawer / Modals |
|---|---|---|---|
| **Desktop (`>= 1280px`)** | Fixed `280px` (`#f5f5f3`) | Fluid `1fr` (`min 520px`, `#ffffff`) | Conditional docked `380px` (`1px solid #e7e7e4` left) |
| **Tablet (`768px–1279px`)** | Fixed `248px` (drawer toggle `< 1024px`) | Fluid `1fr` | Focus-trapped overlay drawer (`380px`, `Esc` closes) |
| **Mobile (`320px–767px`)** | Full-screen list view (`Projects & Channels`) | Sticky `56px` bar (`< Channels`, Title, Drawer Icons) | Full-screen accessible modal sheet (`44px` touch targets) |

---

## 12. Supabase Free-Tier Quantitative Math, Scaling Budgets & Kill Switch

Operating strictly on **Supabase Free Tier** requires quantitative capacity planning around verified limits so organic agency growth never causes unexpected outages:

### 12.1 Verified Free-Tier Ceilings & Projected Usage Across Active Clients

| Meter / Quota | Free Tier Hard Limit | Per-Project Usage Estimate | 15 Active Hub Projects (~60 Users) | Engineering Guardrail Keeping Headroom Safe |
|---|---|---|---|---|
| **Database Size** | **500 MB** (`Nano` 0.5 GB RAM) | ~`1.5 MB` / 1,000 msgs + tasks | **~35–60 MB** (`< 12%` of cap) | Store only `150-byte` `smallint[64]` peaks in DB (zero audio blobs); index covering columns cleanly. |
| **File Storage (`hub-media`)** | **1 GB** (`50 MB` single file cap) | ~`35 MB` / project (~100 voice mins AAC or ~195 mins Opus) | **~525 MB** (`52%` of cap) | Deliverables stay on Google Drive; **`reserve_hub_media_slot()` locks uploads at `800 MB`** (`650 MB` Admin alert). |
| **Monthly Egress** | **5 GB Uncached + 5 GB Cached** | ~`120 MB/mo` audio + feeds | **~1.8 GB/mo** (`36%` of cap) | Cache signed audio URLs per browser session; use HTTP `206` `<audio preload="metadata">`; cursor pagination `LIMIT 50`. |
| **Realtime Connections & Messages** | **200 conns** / **2,000,000 msgs/mo** | Max `2` WS topics per active tab | **~40–65 concurrent sockets** | Single WS per client (`active channel` + `unread summary`); **`realtime.broadcast_changes`** avoids WAL RLS multiplication. |
| **Auth MAUs & Emails** | **50,000 MAUs** / **2 emails/hr default** | ~4–6 external logins/project | **~60–100 MAUs** | Configure **Custom SMTP (Resend / SES)** natively on Free Tier on Day 1 to bypass the 2/hr email cap. |
| **Continuity & Pause Risk** | **Auto-pause after 7 idle days**; 0 auto backups | Holiday lull risk | Protected 24/7 | Run automated 48-hour lightweight `SELECT 1` keepalive ping + weekly external `pg_dump` backup. |

```mermaid
flowchart LR
    T["Revoke / Kill-Switch Trigger"] --> A["Set hub_enabled=false OR work_members.revoked"]
    A --> B["Global Auth SignOut + Purge Signed URLs"]
    B --> C["Realtime Broadcast Eviction -> /hub/revoked"]
    C --> D["Postgres RLS & realtime.messages Reject 100%"]
```

---

## 13. Exhaustive Edge-Case & Failure-Mode Playbook (32 Scenarios)

Each edge case defines **what triggers it** and **exact system behavior** across UI, Server Actions, Auth, Storage, and PostgreSQL RLS:

### 13.1 Access Control, Sessions & Kill-Switch Edge Cases
1. **Hub Toggled OFF Mid-Session (`hub_enabled = false`) While Client Has Open Tabs:** `toggleClientHubAction` flips `hub_enabled = false`, pushes `access_revoked` over Realtime forcing client draft cleanup & redirect to `/hub/unavailable`, revokes global refresh tokens via `auth.admin.signOut` if the client holds zero other active Hub projects, and immediately returns `0` rows across all Postgres RLS and `realtime.messages` checks.
2. **Freelancer Contract Expires (`expires_at <= now()`) Mid-Conversation:** Dynamic RLS check `(wm.expires_at IS NULL OR wm.expires_at > now())` cuts off reads/writes at the exact expiration timestamp, evicts the active WebSocket, stops signed URL renewal, and preserves historical chat messages cleanly via `sender_display_snapshot`.
3. **Client Company Has Multiple Projects (`PRJ-1001` Hub ON, `PRJ-1002` Hub OFF / Archived):** Access evaluates strictly per `work_id`. The client sees `PRJ-1001` cleanly in their switcher while `PRJ-1002` is completely excluded from queries and returns `404` on manual URL navigation.
4. **Multi-Seat Client Stakeholders (CEO vs Marketing Coordinator):** `client_primary` receives `#financials` automatically; additional team seats provisioned as `client_stakeholder` join `#general`, `#design`, and `#development` while `#financials` stays locked unless explicitly granted by Super Admin.
5. **Project Auto-Spawned Without Client Hub Needed (`hub_enabled = false`):** Converted CRM deals generate `client_works` silently with zero external client auth seats or emails dispatched; internal teams operate inside `/admin/works/[id]` and `#internal-ops` unhindered.
6. **Manager or Admin Role Downgraded Mid-Session:** `updateTeamUserRole` updates `profiles.role` and Auth `app_metadata.role`, issues global sign-out (`signOut(uid, 'global')`) forcing immediate re-auth, while `trg_protect_sole_admin` still prevents demoting the last active Super Admin.
7. **Unactivated Temporary Onboarding Password Expired or Shared Insecurely:** Forced `must_change_password = true` blocks all `/hub/*` workspaces behind `/hub/reset-password`; unredeemed temp passwords expire cleanly after `72 hours`; IP + email progressive rate limiting (`auth-rate-limit.ts`) blocks brute force attempts.
8. **Browser Local Draft / Signed URL Retained on Shared Device After Offboarding:** Short `300s` media URL expiry plus sign-out/revocation hooks purge `localStorage` and IndexedDB voice/message drafts immediately on disconnect.

### 13.2 RBAC, Privacy Segregation & Privilege Escalation Edge Cases
9. **Manager Guesses `#financials` UUID or Probes Realtime Broadcast Directly:** `can_read_hub_channel()` unconditionally returns `false` for `manager`, `employee`, and `freelancer`. Both Postgres `SELECT` and `realtime.messages` WebSocket `JOIN` fail with `0 rows` / `CHANNEL_ERROR`.
10. **Manager Attempts PostgREST `INSERT` of `super_admin_client_only` Channel:** `hub_channels` `BEFORE INSERT/UPDATE` trigger checks `public.is_super_admin()` whenever `channel_type = 'super_admin_client_only'` or `slug = 'financials'`, rejecting with SQLSTATE `42501`.
11. **Freelancer Queries `client_works.contract_value` or `leads` Directly via Browser JS Client:** `client_works_select_policy`, `leads`, `agency_settings`, and `profiles` exclude external clients and non-CRM contractors, serving Hub workspaces exclusively from stripped `hub_projects_safe` (zero `contract_value`, zero emails/phones).
12. **Client or Contractor Navigates Directly to `/admin`, `/admin/leads`, or `/api/sales-funnel/*`:** Updated `src/proxy.ts` intercepts `account_domain = 'client_hub'` / delivery-only roles at the edge (`307` redirect to `/hub` or `/admin/my-desk`), backed by positive role allowlists inside every Server Action.
13. **Channel Reclassified From `public_project` to `super_admin_client_only` Mid-Project:** Restricted strictly to Super Admin via `reclassifyChannelAction`, logged in `hub_audit_logs`, triggering immediate Realtime `channel_reclassified` eviction for excluded members and unread badge recalculation.
14. **Client Tries to DM an Employee Assigned to a Different Agency Project:** `createMonitoredDirectThreadAction` enforces matching active `work_members` on `p_work_id` + `can_direct_message_client = true`, rejecting cross-tenant attempts with `403`.
15. **Internal QA / `at_risk` Notes Accidentally Mixed Into Client View:** Internal ops discussions live solely inside `hub_task_internal_notes` (zero Client RLS access) and `#internal-ops` (`team_internal`), ensuring clients view only curated `client_summary` updates.

### 13.3 Anti-Bypass DLP & Monitored Thread Edge Cases
16. **Obfuscated Phone / Email / WhatsApp Handle Pasted in Chat (`9 8 7...`, `name [at] gmail dot com`, Zero-Width Unicode):** Server + Postgres DLP normalizer strips zero-width chars, spaces, and word-digits, redacts matched contact text in `hub_messages.body`, locks message from editing/deletion, writes raw forensics to `hub_dlp_incidents`, and fires instant PM/Admin alerts.
17. **Contact Phone Number Hidden in Uploaded Filename (`call_me_98765.pdf`) or Disguised `.html`/`.svg` Payload:** Upload API generates deterministic UUID filenames (`{uuid}.{ext}`), runs DLP scan on original filename, inspects actual binary magic bytes (`ftyp`, `1A 45 DF A3`, `%PDF-`), sets `X-Content-Type-Options: nosniff`, and rejects all SVG/HTML/JS scripts.
18. **Designer & Client Misunderstand Visibility Inside 1:1 Direct Threads:** Every `direct_monitored` thread renders a non-dismissible privacy pill (`Monitored by Project Manager · Quality & Audit Protected`); Manager interventions post cleanly as explicit `system_event` notices.
19. **Legitimate Brand Footer Email (`support@clientbrand.com`) Needed for Web Build:** Structured task metadata fields (`deliverables/brand-assets`) and Manager DLP whitelist allow official business copy assets without tripping chat contact-sharing locks.

### 13.4 Voice Recording, Codecs & Storage Quota Edge Cases
20. **iOS Safari (`< 18.4`) Rejects `audio/webm` OR Safari Crashes Calling `decodeAudioData()`:** Codec probe selects `audio/mp4` natively across iOS Safari & Chrome `126+` (`audio/webm;codecs=opus` fallback), while capture-time `AnalyserNode` sampling writes `64` `smallint` peaks directly to Postgres—eliminating `decodeAudioData()` entirely.
21. **Chromium `MediaRecorder` Produces `Infinity` Duration on WebM Streams:** Track active milliseconds via `performance.now()`, repair Matroska duration headers client-side via `fix-webm-duration` prior to PUT, and persist authoritative `duration_ms INT` in PostgreSQL.
22. **Phone Locks, Incoming Call Interrupts, or Tab Closes Mid-Recording:** `1s` `MediaRecorder.ondataavailable` chunks flush continuously into local IndexedDB (`visibilitychange` & `track.onended` finalize gracefully), surfacing a recoverable **"Unsent Voice Draft"** rather than silent loss.
23. **Voice Note Exceeds Max Duration (`120s`) or Max Binary Size (`2.5 MB`):** UI displays a `10s` countdown warning at `110s`, auto-finalizes at `120s`, and rejects oversized blobs before upload slot reservation.
24. **Concurrent Voice Uploads Push Storage Toward `1 GB` Free-Tier Ceiling:** Advisory-locked `reserve_hub_media_slot()` tracks cumulative active bytes: at `650 MB`, alerts Super Admin & sweeps >10-min uncommitted reservations; at `>= 800 MB`, returns `HTTP 413` locking binary uploads cleanly while keeping text chat, Drive links, tasks, and escalations 100% live.

### 13.5 Google Drive Embeds, Concurrency, Escalations & Ops Edge Cases
25. **Client Opens Google Drive Card With Restricted Permissions (`403`) or Third-Party Cookies Blocked (Safari/Firefox):** Modal renders zero restrictive `sandbox` attributes, server unfurler suppresses generic `"Google Drive: Sign-in"` titles, and modal mounts a permanent **`Open in Google Drive ↗`** fallback bar above the iframe.
26. **Staff Shares Varied Drive URLs (`/edit`, `/open?id=`, `/folders/`, Legacy `?resourcekey=...`):** Normalizer translates Docs/Sheets/Slides/Files/Folders cleanly into `/preview`, `/embed`, or `/embeddedfolderview#list` while strictly preserving `resourcekey` and rejecting non-Google / `javascript:` schemes.
27. **TOCTOU Race: Message Submitted at Exact Millisecond Hub Is Disabled or Seat Revoked:** `BEFORE INSERT` Postgres trigger takes a `FOR SHARE` row lock on `client_works` + `work_members` and re-evaluates `can_read_hub_channel()`, returning deterministic `403`.
28. **Unstable Mobile 4G Causes Double-Tap Duplicate Message Creation:** Client submits an idempotent UUID `client_nonce` guarded by `UNIQUE (channel_id, sender_id, client_nonce) ON CONFLICT DO NOTHING`, returning the original saved message.
29. **Participant Attempts Tampering / Deleting Incriminating Promises After Dispute:** Raw SQL `DELETE` on `hub_messages` is revoked; edits (inside `15-min` grace window, disallowed on `dlp_flagged` rows) snapshot previous text into immutable `hub_message_revisions`.
30. **Client Files Formal Escalation Targeting the Assigned Project Manager (`manager_complaint`):** Trigger automatically pins `target_scope = 'super_admin_only'`, hiding the ticket from Managers in Postgres RLS and alerting Super Admin directly.
31. **High Agency Concurrency Threatens Free Tier `200` Realtime Sockets & `2M/mo` Message Cap:** Client maintains max `1` WebSocket per tab (`<= 2` active topics: focused channel + workspace unread counter), uses `realtime.broadcast_changes`, and disables high-frequency keystroke presence.
32. **Extended Agency Holiday Risks Supabase 7-Day Inactivity Auto-Pause:** Lightweight automated cron fires `SELECT 1` every `48 hours` to prevent database sleep, paired with weekly encrypted external `pg_dump` backups compensating for Free Tier's `0` automatic backups.

---

## 14. Phased Delivery Roadmap & Co-Founder Decisions Before PRD Lock

### 14.1 Six-Phase Post-PRD Engineering Roadmap

| Phase | Core Focus | Key Technical Deliverables | Exit / CTO Sign-Off Gate |
|---|---|---|---|
| **Phase 0** | Security Baseline Remediation | Harden `src/proxy.ts` (empty tabs, `/admin` root, domain firewall), refactor `!== 'viewer'` guards, scope `agency_settings`, add `next.config.ts` route CSP & `microphone=(self)` | Zero partition bypasses across automated unit security tests |
| **Phase 1** | Core Database Schema & RLS Engine | Migrations for `hub_projects_safe`, `work_members`, `work_tasks`, `hub_task_internal_notes`, `hub_channels`, `hub_messages`, `hub_audit_logs`, `sync_client_work_progress`, `#financials` locks | Automated `pgTAP` / Supabase RLS matrix (`100%` `#financials` & PII denial verified) |
| **Phase 2** | Internal `/admin/works/[id]` & `/admin/my-desk` | Provisioning Drawer, Temp Passwords & Kill Switch, Squad Roster + Aliases, Relational `work_tasks` editor, Isolated Freelancer My Desk | Four-tier internal separation & mirrored preview verified |
| **Phase 3** | `/hub` Client Portal & Hybrid Chat Core | Editorial Luxury 3-pane workspace, Channel Sidebar, Slack Side Threads, Quoted Replies, Emoji Reactions (`LATERAL`), Private Broadcast Realtime | Live latency `< 250ms`; zero unauthorized WS topic joins |
| **Phase 4** | Voice Notes, Drive Modal & Anti-Bypass DLP | Cross-browser `MediaRecorder` (`fix-webm-duration`, 64-bar peaks, `800 MB` soft lock), Drive `/preview` Modal Viewer + fallback, 3-Layer DLP | Safari/Chrome/Firefox voice roundtrip & Drive `403` UX QA passed |
| **Phase 5** | Escalation SLA Desk & Production Audit | `hub_escalations` (`ESC-XXXX`) + `manager_complaint` shielding, `/admin/hub-inbox` moderation console, 48h keepalive cron, Playwright E2E | Complete Senior CTO 4-Block Delivery Gate Sign-Off |

### 14.2 Four Executive Decisions for Co-Founder & CTO Confirmation
Before authoring the formal Master Engineering PRD (`PRD-MARCA-CLIENT-HUB`), please align on these four product-policy choices:

1. **Voice Codec Priority (`Option A` vs `Option B`):** Prioritize **`audio/mp4` (`48 kbps`, `~360 KB/min`)** first for seamless zero-transcode playback on older client iPhones (`iOS < 18.4`), OR **`audio/webm;codecs=opus` (`24 kbps`, `~180 KB/min`)** for double Free-Tier storage capacity? *(Recommended: `audio/mp4` first for client-facing mobile reliability.)*
2. **DLP Handling When a Client Pastes Contact Info to Staff:** Hard-redact immediately in chat (strictest anti-bypass), OR deliver transparently while flashing a red Manager/Super Admin alert? *(Recommended: Hard-redact Employee/Freelancer contact shares immediately; Flag + Alert Manager on Client-initiated shares with an Admin toggle per project.)*
3. **Custom SMTP Sender Domain:** Confirm sender identity (e.g., `notifications@hub.marcaubi.com` via Resend or AWS SES free tier) so client onboarding & escalations bypass Supabase Free Tier's `2 emails/hour` built-in limit from Day 1.
4. **Supabase Pro (`$25/mo`) Upgrade Trigger:** Confirm automated business threshold to move from Free Tier (`$0/mo`) to Pro (`8 GB` DB, `100 GB` Storage, `250 GB` Egress, daily automated backups, zero 7-day auto-pause) once active Hub clients cross **`10–15` concurrent projects** or storage reaches **`650 MB`**.

---

*Prepared for Executive Concept Discussion — Marca Ubi Co-Founder & CTO Architecture Review (`CONCEPT-MARCA-CLIENT-HUB-2026-V2`)*
