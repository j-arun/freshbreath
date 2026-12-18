# Fresh Breath

**Fresh Breath** is a privacy-first personal conversational planner and encrypted knowledge vault (`AES-256-GCM`). It runs a **Local Private LLM** (Ollama or LM Studio) as your first point of contact on your own hardware, protects sensitive profile views and outbound actions with a **6-digit Authenticator (TOTP)** gate, lets you escalate reviewed **zero-PII** queries to **Google's Gemini** or **Anthropic's Claude**, and optionally syncs sanitized **Daily Focus** to-do items with **Google Tasks**.

---

## Key Capabilities

- **Client-Side `AES-256-GCM` Vault:** All profile data, threads, reasoning bubbles, tasks, and custom settings are encrypted in the browser before saving to `data/vaults/<username>.fbvault.json`.
- **Local Private LLM First:** Conversational reasoning bubbles, focused solution paths, task blueprints, and profile maintenance run locally against Ollama (`http://localhost:11434`) or LM Studio (`http://localhost:1234`).
- **Two-Mode Profile Memory:** Explicit **Standard Profile** (*Copy 1*) plus an optional, strictly manual **Inferred Profile** (*Copy 2*, unlocked only in **Security Sensitive Mode** with a 6-digit OTP).
- **Zero-PII Outbound Escalation:** Man-in-the-Middle prompt editor, live privacy leak scanner + auto-scrub, wire payload inspection, and 6-digit OTP gate before calling Gemini or Claude.
- **Google Sync (Google Tasks):** Optional, zero-cost bidirectional sync between **Daily Focus** and **Google Tasks**, using memory-only OAuth tokens, automatic PII sanitization on outbound titles, and a mandatory review & confirmation dialog before modifying Google Tasks.

---

## Quick Start (Local Development & Self-Hosting)

### 1. Install & Run

```bash
npm install
npm run dev
```

- By default (`server.ts`), Fresh Breath runs on **`http://localhost:8001`** (`PORT` defaults to `8001`; override with `PORT=3000 npm run dev` if needed).
- Create `.env` from `.env.example` if you use outbound Gemini or Claude escalations:
  ```env
  GEMINI_API_KEY=your_gemini_key_optional
  ANTHROPIC_API_KEY=your_claude_key_optional
  ```
- Start your local LLM (14B instruction model recommended, e.g., `qwen2.5:14b` or Llama 14B) with CORS enabled:
  ```bash
  OLLAMA_ORIGINS="*" ollama serve
  ```

### 2. Build & Production Start

```bash
npm run build
npm start
```

---

## Complete Setup Guide for Google Sync (Google Tasks)

Google Sync lets you sync **Daily Focus** to-dos with **Google Tasks** directly from your browser at **zero cost**. Because Google enforces strict origin matching and Chrome account/test-user matching, follow every step below carefully—especially the **exact port (`8001`)** and **Chrome profile login** rules.

### Critical Requirements Before You Start

1. **No Application-Side Setup Required:**
   - You do **not** need to modify any Fresh Breath code, environment variables, or server files for Google Sync. Everything is configured inside your **Google Cloud Console**, plus pasting the generated Client ID in **Settings → Google Sync**.
2. **Log Your Browser (Chrome) Into the Configured Google Account:**
   - Whenever you launch Chrome (or any browser) to use Fresh Breath, make sure the active **browser profile / Google session** is logged into the **exact same Google account** you configured in Google Cloud Console under **Audience → Test users**.
   - Opening Fresh Breath in a Chrome profile signed into a different Gmail account triggers **"Access blocked: Authorization Error"**.
3. **Add the Exact Localhost & Port (`http://localhost:8001`) to Your Client:**
   - Fresh Breath runs on **`http://localhost:8001`** by default (`server.ts`).
   - In Google OAuth, **`http://localhost` (port 80) and `http://localhost:8001` are treated as different origins**. If you only add `http://localhost` without `:8001`, Google throws **`Error 400: origin_mismatch`**.
   - Always add **`http://localhost:8001`** (and no trailing slash `/`) under **Authorized JavaScript origins**.

---

### Step 1 — Configure Google Cloud Auth Platform (Zero Cost)

Use your own Google Cloud account (free tier / no billing required for Google Tasks OAuth):

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create your project (for example, `kube-guru`).
2. Open **Google Auth Platform → Overview** (click **Get started** if not configured yet) and complete the 4-step **Project configuration**:
   - **App Information:** Enter an App name (e.g., `Fresh Breath`) and select your Gmail as **User support email**.
   - **Audience:** Choose **External** (for personal Gmail accounts).
   - **Contact Information:** Enter your Gmail address.
   - **Finish:** Accept the policy and click **Create**.
3. Enable the **Google Tasks API**:
   - Go to **APIs & Services → Library** (`https://console.cloud.google.com/apis/library/tasks.googleapis.com`), search for **Google Tasks API**, and click **Enable**.
4. Add Your Gmail Accounts Under **Audience → Test users**:
   - Open **Google Auth Platform → Audience** (`https://console.cloud.google.com/auth/audience`).
   - Under **Test users**, click **Add users** and add **every Gmail account** you will sign into on your laptop Chrome profile and mobile browser.
   - Keep **Publishing status** in **Testing** (no Google app verification needed for personal/test users, completely free).

---

### Step 2 — Create a Web OAuth Client & Add Port `8001`

1. Open **Google Auth Platform → Clients** (`https://console.cloud.google.com/auth/clients`) and click **Create client**.
2. Set **Application type** to **Web application** and give it a name (e.g., `Fresh Breath Local`).
3. Under **Authorized JavaScript origins**, click **Add URI** and add the exact origin(s) you use—**with no trailing slash**:
   - `http://localhost:8001` *(default Fresh Breath server port)*
   - `http://127.0.0.1:8001` *(if you ever open via `127.0.0.1`)*
   - `http://localhost` *(only if you also serve Fresh Breath on port 80)*
   - `http://localhost:3000` *(if you override `PORT=3000`)*
   - Any LAN/mobile IP URL you open from your phone (e.g., `http://192.168.1.50:8001` — note that Google requires `http://localhost` or HTTPS for non-localhost origins on some setups; check the exact `Origin:` readout inside Fresh Breath).
   - **Important:** Do **not** put `http://localhost:8001/` with a trailing slash.
4. Click **Create**, then copy the **Client ID** ending in `.apps.googleusercontent.com`. *(You do not need the Client Secret—Fresh Breath uses client-side browser OAuth only.)*

---

### Step 3 — Connect Fresh Breath to Your OAuth Client

1. Launch **Chrome** using the **Chrome profile logged into your configured Google account** (from Step 1.4).
2. Open Fresh Breath at **`http://localhost:8001`** and unlock your vault.
3. Go to **Settings → Google Sync (Google Tasks)**:
   - Under **Own Google Account / Self-Hosted Setup**, paste your `.apps.googleusercontent.com` Client ID and click **Save Client ID** (stored encrypted inside your `.fbvault.json`).
   - Verify the **Active OAuth Client** and **Origin** readout right under the button shows **`Custom (...)`** and **`http://localhost:8001`**.
   - Click **Sign in with Google**, choose the matching Google account, and grant **Google Tasks** access.
   - Select your target **Google Tasks List** (for example, `My Tasks`) and make sure **Daily Focus Prompt** is toggled **ON**.

---

### Step 4 — Sync Daily Focus With Google Tasks

1. Open **Daily Focus**. When Google Sync is enabled, the sync bar appears at the top (`Do you want to sync with Google Tasks?`).
2. Add quick to-dos directly or generate Daily Focus events from your Threads.
3. Click **Sync with Google Tasks**.
4. Review the **Sync Confirmation Modal** before any changes occur:
   - Outbound titles are automatically sanitized (emails, phone numbers, PAN/12-digit IDs, and currency amounts masked) and can be edited or unchecked individually.
   - Private **How-To Steps**, **Do's / Don'ts**, **Take Care Of** checklists, and vault answers **never** leave Fresh Breath.
   - Inbound tasks from Google Tasks can be checked/unchecked before importing into your encrypted Fresh Breath vault.
5. Click **Confirm & Sync** to apply.

---

### Troubleshooting Google Sync

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| **`Error 400: origin_mismatch`** | Missing exact port (`:8001`) or trailing slash in Authorized JavaScript origins, or using the default AI Studio Client ID on `localhost`. | Paste your own `.apps.googleusercontent.com` Client ID in **Settings → Google Sync**, confirm **Active OAuth Client** reads `Custom (...)`, and verify **`http://localhost:8001`** (no trailing `/`) is saved in **Google Auth Platform → Clients**. |
| **Access blocked / Authorization Error / `403 access_denied`** | Your active Chrome browser profile is signed into a different Google account that is not listed under **Test users**, or still using the default developer Client ID. | Launch Chrome logged into the exact Google account you added in **Google Auth Platform → Audience → Test users**, and double-check your custom Client ID is saved in Settings. |
| **`Google Identity Services script could not load`** | Browser tracker/ad blocker, Brave Shields, DNS blocker, or offline state blocked `https://accounts.google.com/gsi/client`. | Allow `accounts.google.com` in your browser/ad-blocker for `localhost:8001` and retry. |
| **`Session locked on reload`** | By design, OAuth access tokens stay strictly in browser memory (never saved to `localStorage`/`sessionStorage`) and clear on page reload or vault lock. | Click **Sign in with Google** to re-authorize the current session in memory. |

---

For deeper architecture details on Reasoning Bubbles, Escalations (Gemini & Claude), Standard vs. Inferred Profiles, and TOTP verification, see [`SETUP_GUIDE.md`](./SETUP_GUIDE.md) or open the **Guide** tab inside Fresh Breath.
