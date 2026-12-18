# Fresh Breath — Complete Help, Architecture & Setup Guide

> **Fresh Breath** is a privacy-first personal conversational planner and encrypted knowledge vault. It pairs a **Local Private LLM** running on your own hardware with a strict, user-approved **Zero-PII Outbound Escalation Gateway** powered by **Google's Gemini** and **Anthropic's Claude (Fable)**.

---

## Table of Contents

1. [What is Fresh Breath?](#1-what-is-fresh-breath)
2. [How It Works](#2-how-it-works)
3. [How It Resolves Your Ideas](#3-how-it-resolves-your-ideas)
4. [Escalation Process & Outbound Providers (Gemini & Claude)](#4-escalation-process--outbound-providers-gemini--claude)
   - [Why Escalation Exists](#why-escalation-exists)
   - [The Two Outbound Providers: Where They Are Used & Their Purpose](#the-two-outbound-providers-where-they-are-used--their-purpose)
   - [The 4-Stage Man-in-the-Middle Escalation Flow](#the-4-stage-man-in-the-middle-escalation-flow)
   - [Once Escalated: How It Is Synthesized & Inferred](#once-escalated-how-it-is-synthesized--inferred)
5. [What is Standard Profile?](#5-what-is-standard-profile)
6. [What is Inferred Profile?](#6-what-is-inferred-profile)
7. [How Profiles Are Maintained](#7-how-profiles-are-maintained)
8. [How to Use This in the Application](#8-how-to-use-this-in-the-application)
9. [How to Configure It Into the Application](#9-how-to-configure-it-into-the-application)
10. [How to Onboard a New User Into the Application](#10-how-to-onboard-a-new-user-into-the-application)
11. [Google Sync (Google Tasks) Setup & Troubleshooting](#11-google-sync-google-tasks-setup--troubleshooting)

---

## 1. What is Fresh Breath?

**Fresh Breath** is a personal planning workspace designed so your most sensitive life context—salary, rent, household assets, family responsibilities, identity document anchors, health notes, eating habits, and sleep routines—never silently leaks to public cloud AI services.

Instead of sending your personal biography to a remote chatbot every time you ask a question, Fresh Breath establishes a **two-tier intelligence boundary**:

- **Tier 1 — Private Local Boundary (First Point of Contact):** Your browser communicates directly with a **Local Private LLM** (such as Ollama or LM Studio). The local model sees your decrypted profile and guides your thinking privately on your own machine.
- **Tier 2 — Zero-PII Outbound Escalation Gateway:** When a problem genuinely requires live real-world information (traffic, store stock, doctor timings, transit rules) or heavy cloud computation, Fresh Breath scrubs personal details locally and pauses at a **Man-in-the-Middle + 6-Digit Authenticator OTP Gate** before sending strictly your reviewed prompt to **Google's Gemini** or **Anthropic's Claude (Fable)**.

---

## 2. How It Works

Fresh Breath combines client-side cryptography, local inference, and strict server-verified gating:

1. **Client-Side `AES-256-GCM` Encrypted Vault (`<username>.fbvault.json`)**
   - All profile answers, custom facts, inferred insights, threads, reasoning bubbles, tasks, and configuration are encrypted inside your browser using the Web Crypto API (`AES-256-GCM`) before being persisted to disk.
   - Your account generates **two high-entropy 6-word passphrases** (*Primary* and *Backup*). Either passphrase unlocks your master key in memory; the server never receives your plaintext vault.
2. **Direct Browser-to-Local-LLM Reasoning**
   - All conversational bubbles, path synthesis, task generation, profile maintenance diffs, and pattern inference run directly against your local LLM endpoint (e.g., `http://localhost:11434` for Ollama).
3. **Authenticator (RFC 6238 TOTP) Action Protection**
   - High-sensitivity actions—viewing/exporting profiles, upgrading your Standard Profile, unlocking **Security Sensitive Mode**, authorizing outbound cloud escalations, inspecting the **Escalations** audit trail, unlocking protected threads, or permanently deleting your vault—require a live **6-digit Authenticator OTP**.
4. **Two Operating Modes**
   - **Normal Mode (Default):** Uses only your explicit **Standard Profile** for local reasoning.
   - **Security Sensitive Mode (Shield Toggle + OTP):** Unlocks and includes your **Inferred Profile** alongside your Standard Profile during local planning.
5. **Encrypted Pending-Inference Queue (`<username>.pending.enc.json`)**
   - Prompts and decisions you make during planning are queued in AES-GCM encrypted form—never processed silently in the background—until you manually trigger **Infer the profile**.

---

## 3. How It Resolves Your Ideas

Whenever you bring an idea, relocation, purchase, health routine, or multi-step challenge into **Threads**, Fresh Breath turns vague complexity into execution through a 3-stage local pipeline:

```text
[Your Idea / Goal]
       │
       ▼
1. Conversational Reasoning Bubbles (Local Private LLM)
   ├─ Uncovers hidden dependencies, timelines & constraints from your profile
   ├─ Offers clickable quick options + practical fallback workarounds
   └─ Performs an automatic Local vs. Live/Cloud Handoff Check
       │
       ▼
2. Focused Solution Path Exploration (Local Private LLM)
   ├─ Synthesizes resolved bubbles + any consolidated external insights
   └─ Produces ONE clear, realistic path (timeline, effort, trade-offs, workarounds)
       │
       ▼
3. Actionable Task Blueprint & Daily Focus Events
   ├─ Breaks the path into concrete tasks/events
   ├─ Every task includes: Take Care Of · Do's · Don'ts · How-To Steps · Workaround
   └─ Surfaces priority items in Daily Focus & exports to Markdown (.md)
```

### Stage-by-Stage Breakdown
- **Reasoning Bubbles:** Instead of dumping a generic 10-point list, the Local Private LLM asks one sharp dependency question at a time (with clickable options and built-in workarounds) tailored to your actual rent notice, vehicles, family support, and schedule.
- **Focused Solution Path:** Once key blockers are resolved, Fresh Breath explores **one focused, well-researched path** rather than splitting your attention across competing generic options.
- **Daily Focus Events & Blueprint:** Converts the path (or entire thread) into scheduled tasks with **Take Care Of** checklists, explicit **Do's / Don'ts**, step-by-step **How-To Steps**, and fallback **Workaround Notes**.

---

## 4. Escalation Process & Outbound Providers (Gemini & Claude)

### Why Escalation Exists
A Local Private LLM on your laptop is ideal for private reasoning, but it is **offline** and **compute-bounded**:
- It does not know **live traffic**, **today's store availability/offers**, **hospital/doctor schedules**, or **current transit rules**.
- It may struggle with **deep multi-variable analytical optimization** across large constraint sets.

Fresh Breath solves this without sacrificing privacy through an explicit **Secondary Outbound Escalation Process**.

---

### The Two Outbound Providers: Where They Are Used & Their Purpose

Fresh Breath supports two categorized secondary outbound providers, both configurable in **Settings → Secondary Outbound Providers** and selectable inside the **Escalation Gate Modal**:

| Provider | Model / Adapter | Where It Is Used | Primary Purpose |
| :--- | :--- | :--- | :--- |
| **Google's Gemini** | `gemini-4-hydrogen`, `gemini-3.5-flash-lite` (or newer Gemini IDs) via `@google/genai` server adapter (or custom proxy) with **Google Search Grounding** | • Proactively suggested inside **Reasoning Bubbles** (*"Hand over to Gemini"*) when live world data is detected<br>• Selectable in **Escalation Gate Modal**<br>• Tested & configured in **Settings** | **Real-Time Experience & Live Solutions:** Live traffic & commute windows, nearby food/grocery/clothing availability & offers, hospital/doctor timings, movie/show/event schedules, and up-to-date public rules with clickable grounding source citations. |
| **Anthropic's Claude (Fable)** | `fable` (or custom proxy model ID) via Anthropic `/v1/messages` or cyber proxy adapter | • Proactively suggested inside **Reasoning Bubbles** (*"Hand over to Claude"*) when heavy multi-variable compute is detected<br>• Selectable in **Escalation Gate Modal**<br>• Tested & configured in **Settings** | **Analytical Super-Thinker:** Heavy cloud-level computation, complex multi-variable optimization, deep comparative trade-offs, and intricate analytical problem-solving beyond local laptop model capacity (with all PII stripped). |

---

### The 4-Stage Man-in-the-Middle Escalation Flow

Nothing ever leaves your Local Private LLM automatically. Every escalation passes through four transparent stages:

```text
[1. Local Prompt Draft]
    Local LLM distills a minimal, zero-PII query from the thread.
    Runs Local Privacy Leak Scanner + optional public city toggle.
          │
          ▼
[2. Man-in-the-Middle Review + 6-Digit Authenticator OTP (You)]
    • Inspect / Auto-Scrub any flagged private values
    • Edit the exact outbound prompt text verbatim
    • Inspect the exact JSON wire payload
    • Choose Provider (Google's Gemini or Anthropic's Claude)
    • Check MITM approval box + enter 6-digit Authenticator OTP
          │
          ▼
[3. Outbound Provider Output]
    Server verifies OTP & MITM approval, transmits ONLY exactPrompt
    (zero hidden profile additions), returns answer + grounding sources
    + latency/token telemetry, and logs it to Escalations Audit.
          │
          ▼
[4. Private Local Consolidation & Inference]
    External answer returns INSIDE your local boundary.
    Local LLM merges it with your private profile -> personalized summary
    + next Reasoning Bubble + queued for optional Manual Profile Inference.
```

---

### The Man-in-the-Middle (MITM) Checkpoint & Zero-PII Guarantee

Fresh Breath intentionally puts **you** in the **Man-in-the-Middle** seat between your Local Private LLM and external providers (Google's Gemini and Anthropic's Claude). **No prompt can ever leave your device silently or automatically.** Four overlapping privacy defenses ensure **zero PII** is sent outbound:

1. **Per-Field Privacy Policies & Local Stripping:**
   - Every `private_only` Standard Profile field (name/alias, salary, rent & deposit, employer history, financial commitments, family/sibling details, Aadhaar/Bank/PAN anchors, health/climate/diet/sleep notes, residential history, and `private_only` custom facts) is stripped before a draft is even shown.
   - Your **Inferred Profile (Copy 2)** is **never** added to outbound drafts.
   - `generalize_on_escalate` location fields are generalized to broad regional tiers unless you explicitly check **"Keep public city/location names in the outbound prompt"** for live local lookups.
2. **Real-Time Local Privacy Leak Scanner & Auto-Scrub:**
   - While you review or edit the prompt inside the Escalation Gate, Fresh Breath continuously scans the draft text in your browser against your `private_only` profile values (including numeric salary/rent figures), your Inferred Profile values, and sensitive identifier patterns (**email addresses**, **PAN IDs**, and **10–12 digit phone/Aadhaar numbers**).
   - If anything sensitive appears—even if you typed it manually—a red **Privacy Alert** flags each match and lets you redact it in one click with **Auto-Scrub Detected Info**.
3. **Verbatim Editing & Exact Wire Payload Inspection (MITM Review):**
   - The **Exact Outbound Prompt** editor is 100% literal. You can rewrite, shorten, or delete any line, and click **Inspect Exact Wire Payload** to inspect the exact JSON object transmitted over HTTPS.
4. **Two-Lock Server Enforcement (`mitmApproved` + 6-Digit Authenticator OTP):**
   - The server gateway refuses any escalation request unless **both** the Man-in-the-Middle approval checkbox is checked **and** a valid live **6-digit TOTP Authenticator code** is verified.
   - The server performs a **strict literal pass-through** of `exactPrompt` only—zero hidden system prompts, zero hidden profile attachments.

---

### Once Escalated: How It Is Synthesized & Inferred

1. **Private Local Consolidation (Synthesis):**
   - After Gemini or Claude replies inside the Escalation Gate, clicking **Consolidate Privately with Local LLM** sends the external response—alongside your decrypted Standard Profile (and Inferred Profile if Security Sensitive Mode is active)—to your **Local Private LLM**.
   - Your Local LLM **synthesizes** the generic/live external answer into your real-world context (for example, matching a live train schedule or route against your sleep window, two-wheeler logistics, and budget comfort) without exposing those private facts outward.
   - It produces:
     - A **`consolidatedSummary`** attached to the thread's escalation record.
     - A **follow-up Reasoning Bubble** (`source: 'consolidated'`) so you can immediately act on the synthesized insight.
2. **How It Gets Inferred (Manual-Only Profile Learning):**
   - Thread prompts, reasoning bubble answers, chosen paths, and escalated contexts are written into your **AES-GCM encrypted pending queue** (`*.pending.enc.json`).
   - Fresh Breath **never** runs background silent profiling. Only when you click the **Infer the profile** (Sparkles) button in the top bar does your Local Private LLM read your pending queue, compare it against your Standard Profile and existing Inferred Profile, and extract **durable, reusable patterns** into your **Inferred Profile** while saving that week's encrypted snapshot.

---

## 5. What is Standard Profile?

Your **Standard Profile** (*"Copy 1"*) is your explicit, intentional personal baseline established during **One-Time Profile Setup**.

- **20 Structured Questions across 5 Sections:**
  1. **Identity & Locations** (`preferred_name`, `current_city`, `base_location`, `places_lived`)
  2. **Work & Finances** (`employment_status`, `earlier_workplace`, `salary_drawn`, `monthly_rent`, `financial_commitments`, `budget_comfort`)
  3. **Assets, Vehicles & KYC** (`household_items`, `two_wheeler`, `document_anchors` for Aadhaar / Bank / PAN)
  4. **Family & Household** (`family_size`, `living_with_whom`, `brothers_count_context`, `sisters_count_context`)
  5. **Health, Habits & Climate** (`health_climate_notes`, `eating_habits`, `sleeping_quality`)
- **Custom Profile Facts:** Unlimited extra facts, each tagged with a privacy policy:
  - `private_only` — Stripped completely before outbound escalation.
  - `generalize_on_escalate` — Generalized to regional tier/category on escalation.
  - `abstract_safe` — Safe to summarize as an anonymous preference.
- **Immutability Rule:** Standard Profile is **never modified** by silent background learning or by Inferred Profile runs—only by your deliberate, OTP-verified upgrades.

---

## 6. What is Inferred Profile?

Your **Inferred Profile** (*"Copy 2"*) is an optional, learned behavioral and pattern memory maintained separately from your Standard Profile.

- **What It Stores:** Durable patterns, schedule tendencies, decision preferences, wellness habits, and recurring constraints inferred from your threads and optional manual upgrades (each entry records `section`, `label`, `value`, `confidence`, `weekKey`, and `sourceSummary`).
- **Strictly Manual Trigger:** Only updated when pending items exist and you explicitly click **Infer the profile** in the top bar.
- **Security Sensitive Mode Protection:** Inferred Profile is **excluded** from normal local reasoning by default. Toggle **Security Sensitive Mode** (Shield icon + 6-digit Authenticator OTP) whenever you want local reasoning to incorporate your Inferred Profile.
- **5 Rolling Weekly Encrypted Snapshots:** Every week you run inference, Fresh Breath saves an encrypted weekly snapshot (retaining up to **5 weekly snapshots**, roughly 1 month) so you can safely roll back one-time or temporary noise.

---

## 7. How Profiles Are Maintained

### Maintaining Standard Profile
1. Open **Settings → Upgrade Standard Profile** (or use the Profile Update modal).
2. Verify with your **6-digit Authenticator OTP**.
3. Describe what changed in plain natural language—even abruptly (e.g., *"I'm a poor water intaker"*, *"My rent increased to ₹20,000"*, or *"I eat vegetarian food"*).
4. Your Local Private LLM reads your entire existing vault first, finds **every matching section**, and prepares a **non-destructive merge diff** so existing unrelated facts are preserved.
5. Optionally check **"Also queue this manual upgrade for Inferred Profile"**, then click **Apply & Re-Encrypt Vault**.
6. Export portable `.fbprofile.json` backups (with or without Inferred Profile) or full encrypted `.fbvault.json` containers anytime from **Settings**.

### Maintaining Inferred Profile
1. Click **Infer the profile** (Sparkles icon) in the top bar whenever queued prompts are ready.
2. Inspect learned items in **Settings → Open Profiles & Snapshots** (requires 6-digit Authenticator OTP) → **Inferred Profile**.
3. Maintain cleanly using three built-in controls:
   - **Delete Individual Fact:** Remove any single inferred entry with the trash icon.
   - **Ignore Last Week / Ignore Last Month:** Discard inferred items learned in the last 7 or 30 days while leaving your Standard Profile completely untouched.
   - **Use This Snapshot:** Revert your Inferred Profile to any of the up to **5 encrypted weekly snapshots**.

---

## 8. How to Use This in the Application

- **Threads:** Create new planning threads, answer Local Private LLM Reasoning Bubbles (or choose workarounds), click **Hand over to Gemini / Claude** when live or heavy compute is needed, explore the Focused Solution Path, and generate Action Tasks.
- **Daily Focus:** View prioritized tasks and scheduled focus events across all active threads, expand any card to inspect **Take Care Of**, **Do's**, **Don'ts**, **How-To Steps**, and **Workaround Notes**, check items off, add quick custom tasks, or sync sanitized titles with **Google Tasks** via the confirmation modal.
- **Escalations:** OTP-protected audit log of every approved Zero-PII outbound handoff—including provider, model, timestamps, latency, token usage, grounding links, exact literal prompt sent, and full response.
- **Top Bar Controls:**
  - **Sparkles (`Infer the profile`):** Enabled when encrypted pending prompts are waiting to be analyzed into your Inferred Profile.
  - **Shield (`Security Sensitive Mode`):** Unlocks Inferred Profile context for local reasoning (requires 6-digit OTP; click again to return to Normal Mode).
  - **Log Out (`Lock Vault & Log Out`):** Flushes pending encrypted queue, clears any in-memory Google OAuth token, and locks your session out of memory.
- **Settings:** Pair/re-pair your Authenticator app, inspect/export Standard & Inferred Profiles, configure **Google Sync (Google Tasks)**, delete your encrypted vault permanently, and configure/test your Local LLM & Outbound Adapters.

---

## 9. How to Configure It Into the Application

### A. Configure Your Local Private LLM (Basic Requirement: Private Llama 14B Recommended)

> **Essential Prerequisite — Private 14B Model:** Fresh Breath relies on a **private local 14B-class Llama model** (recommended baseline) as its core Local Private LLM. Smaller models often struggle with structured JSON reasoning bubbles, multi-section Standard Profile maintenance diffs, and strict zero-PII escalation drafting—running a **private 14B Llama** model (or equivalent 14B instruction model) is the foundational requirement for reliable local planning.

1. **Option 1 — Ollama (Default):**
   - Install Ollama and pull a **private Llama 14B** model (or equivalent 14B instruction model, e.g., `ollama pull qwen2.5:14b` or your private 14B Llama build):
     ```bash
     ollama pull llama3.2   # or your recommended private 14B Llama model (e.g., qwen2.5:14b / llama 14b)
     ```
   - Start Ollama with browser CORS enabled so the web app can call it directly from your browser:
     ```bash
     OLLAMA_ORIGINS="*" ollama serve
     ```
   - In **Settings → Private Local LLM & Outbound Endpoint Settings**, choose **Ollama (`localhost:11434`)**, enter `http://localhost:11434` and your **14B model name**, then click **Test Local Connection**.
2. **Option 2 — LM Studio / OpenAI-Compatible Local Server:**
   - Load your **private Llama 14B** (or equivalent 14B) GGUF/quantized model and enable local server + CORS in LM Studio.
   - Choose **LM Studio / OpenAI-Compatible Local**, enter its base URL (e.g., `http://localhost:1234`), select your 14B model, and click **Test Local Connection**.
3. Click **Save Settings to Encrypted Vault**.

### B. Configure Secondary Outbound Providers (Optional Cloud Escalation)
1. **Google's Gemini (Real-Time Intelligence & Grounding):**
   - Set `GEMINI_API_KEY` in your server environment / Secrets (`.env` locally or Settings > Secrets in deployment).
   - In **Settings → Secondary Outbound Providers → Google's Gemini**, choose a model (`gemini-4-hydrogen`, `gemini-3.5-flash-lite`, etc.), toggle **Enable live Google Search grounding**, optionally set a custom proxy URL (leave blank for native `@google/genai` server SDK), and click **Test Google's Gemini Adapter**.
2. **Anthropic's Claude — Fable (Analytical Super-Thinker):**
   - Set `ANTHROPIC_API_KEY` in your server environment, **or** enter a memory-only session key in **Settings** / the **Escalation Gate**, **or** point the URL to your cyber proxy endpoint.
   - In **Settings → Secondary Outbound Providers → Anthropic's Claude**, confirm the endpoint URL (default `https://api.anthropic.com/v1/messages`) and model (`fable`), then click **Test Anthropic's Claude Adapter**.
3. Save settings to encrypt them into your vault.

### C. Pair Your Authenticator App (TOTP)
- During **One-Time Profile Setup** or in **Settings → Authenticator App**, click **Pair Authenticator**, scan the QR code (or copy the manual Base32 secret) into Google Authenticator, Authy, 1Password, or Microsoft Authenticator, and confirm with a 6-digit code.
- Ensure automatic date/time (UTC) sync is enabled on both your computer/server and authenticator device.

---

## 10. How to Onboard a New User Into the Application

Follow this step-by-step checklist when onboarding yourself or a new user:

1. **Create Your Encrypted Vault (`First-Time Setup`):**
   - Enter a username (`3–32` characters: letters, numbers, `_`, or `-`) and a setup password (minimum 6 characters).
   - Click **Generate My Two Passphrases**.
   - **Important:** Copy and store both the **Primary Passphrase** and **Backup Passphrase** in a password manager or safe note—they are shown once and are required to decrypt your vault on future logins.
   - Confirm you saved them and click **Create Encrypted Vault & Continue**.
2. **Complete One-Time Profile Setup:**
   - Fill out whichever questions feel helpful across the **5 Profile Sections** (or click **Load Varanasi Sample** to explore with realistic data, or **Import Profile Backup** to restore a `.fbprofile.json` file).
   - Add any **Custom Profile Facts** with appropriate privacy policies (`Private only`, `Mask on escalate`, or `Abstract safe`).
   - Optionally pair your **Authenticator App** right on the setup screen.
   - Click **Save & Encrypt Profile**.
3. **Verify Private Llama 14B Local AI & Outbound Adapters:**
   - Open **Settings**, ensure your **private Llama 14B** model is running locally (`OLLAMA_ORIGINS="*" ollama serve`), click **Test Local Connection**, optionally test **Google's Gemini** and **Anthropic's Claude** adapters, and click **Save Settings to Encrypted Vault**.
4. **Launch Your First Thread:**
   - Go to **Threads → New Thread**, enter an idea or challenge, and resolve the first Reasoning Bubble.
   - When ready, generate your **Focused Solution Path** and **Daily Focus Events**—and use **Hand over to Gemini / Claude** whenever you need live world data or heavy cloud computation behind the 6-digit OTP gate.
5. **Optional — Enable Google Sync (Google Tasks):**
   - Launch Chrome logged into the exact Google account you configured as a Test User, open `http://localhost:8001`, configure your Web OAuth Client ID with `http://localhost:8001` in **Authorized JavaScript origins**, and connect in **Settings → Google Sync** (see [Section 11](#11-google-sync-google-tasks-setup--troubleshooting)).

---

## 11. Google Sync (Google Tasks) Setup & Troubleshooting

Fresh Breath supports optional, **zero-cost** synchronization between your **Daily Focus** checklist and **Google Tasks**.

### Two Mandatory Prerequisites (Avoid 99% of Sync Errors)

1. **Launch Chrome Logged Into Your Configured Google Account:**
   - Always launch your Chrome browser profile signed into the **same Google account** you configured in your Google Cloud project and added under **Google Auth Platform → Audience → Test users**.
   - If Chrome is signed into a different Google account (or an account missing from **Test users**), Google blocks sign-in with **Access blocked: Authorization Error**.
2. **Authorize Port `8001` (`http://localhost:8001`) in Your OAuth Client:**
   - Fresh Breath's Node/Express server listens on **`http://localhost:8001`** by default (`PORT = Number(process.env.PORT) || 8001` in `server.ts`).
   - Google OAuth treats **`http://localhost`** (port 80) and **`http://localhost:8001`** as separate origins. Adding only `http://localhost` without `:8001` causes **`Error 400: origin_mismatch`**.
   - Always add the exact origin shown in Fresh Breath (`http://localhost:8001`, with **no trailing slash**).

### Step-by-Step Google Cloud & In-App Setup

1. **Configure Google Auth Platform (Free / No Billing Needed):**
   - Open your Google Cloud project (e.g., `kube-guru`) → **Google Auth Platform → Overview** → click **Get started** and finish the 4-step **Project configuration**:
     1. **App Information:** App name (e.g., `Fresh Breath`) and your Gmail as **User support email**.
     2. **Audience:** **External**.
     3. **Contact Information:** Your Gmail address.
     4. **Finish:** Create.
2. **Enable Google Tasks API:**
   - Visit **APIs & Services → Library** → enable **Google Tasks API** (`tasks.googleapis.com`).
3. **Register Test Users:**
   - Go to **Google Auth Platform → Audience → Test users** and add every Gmail account you sign into on laptop Chrome and mobile browsers.
4. **Create Web Application OAuth Client:**
   - Go to **Google Auth Platform → Clients → Create client → Web application**.
   - Under **Authorized JavaScript origins**, add (no trailing `/`):
     - `http://localhost:8001` *(default Fresh Breath server port)*
     - `http://127.0.0.1:8001` *(optional loopback alias)*
     - `http://localhost:3000` *(if overriding `PORT=3000`)*
     - `http://localhost` *(only if running behind port 80)*
   - Copy the generated Client ID ending in `.apps.googleusercontent.com`.
5. **Save & Sign In Inside Fresh Breath:**
   - Open `http://localhost:8001` in the Chrome profile signed into your configured Google account.
   - Open **Settings → Google Sync (Google Tasks) → Own Google Account / Self-Hosted Setup**.
   - Paste your `.apps.googleusercontent.com` Client ID and click **Save Client ID** (stored encrypted inside your vault).
   - Confirm the readout right under **Sign in with Google** displays **`Active OAuth Client: Custom (...)`** and **`Origin: http://localhost:8001`**, then click **Sign in with Google**, choose your account, and pick your target **Google Tasks List**.

### Privacy & Sync Safeguards

- **Memory-Only OAuth Tokens:** Access tokens stay strictly in JavaScript memory (never written to `localStorage`, `sessionStorage`, or `.fbvault.json`) and are cleared automatically when locking/logging out or reloading.
- **Title Sanitization + Mandatory Review Modal:** Outbound task titles automatically mask emails, PAN/Aadhaar/12-digit IDs, phone numbers, and currency amounts, and always pause in **Review & Confirm Google Tasks Sync** so you can edit or uncheck items before anything is sent.
- **Private Vault Isolation:** How-To Steps, Take Care Of checklists, Do's/Don'ts, and your Standard/Inferred Profiles never leave Fresh Breath; imported Google Tasks are saved encrypted inside your `.fbvault.json`.

### Common Sync Errors & Fixes

- **`Error 400: origin_mismatch`:** Verify **`http://localhost:8001`** (with `:8001` and no trailing `/`) is listed under **Authorized JavaScript origins** for the active Client ID shown in **Settings → Google Sync**, and make sure you saved your custom Client ID instead of the default AI Studio Client ID.
- **Access blocked / `403 access_denied`:** Confirm your active Chrome browser profile is signed into a Gmail address listed in **Google Auth Platform → Audience → Test users** for that project.
- **Google Identity Services script blocked:** Disable ad/tracker blockers or Brave Shields for `accounts.google.com` on `localhost:8001`.

