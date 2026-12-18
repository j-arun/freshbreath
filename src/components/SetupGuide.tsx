import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Brain,
  CheckCircle2,
  Compass,
  Cpu,
  Eye,
  GitBranch,
  History,
  KeyRound,
  Layers,
  Lock,
  MessageSquare,
  Rocket,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';

export interface SetupGuideProps {
  onNavigateToView?: (view: 'challenges' | 'daily' | 'escalations' | 'settings') => void;
  compact?: boolean;
}

interface GuideSectionMeta {
  id: string;
  number: string;
  title: string;
  shortLabel: string;
}

const GUIDE_SECTIONS: GuideSectionMeta[] = [
  { id: 'what-is', number: '01', title: 'What is Fresh Breath?', shortLabel: 'What is Fresh Breath' },
  { id: 'how-it-works', number: '02', title: 'How It Works', shortLabel: 'How It Works' },
  { id: 'resolve-ideas', number: '03', title: 'How It Resolves Your Ideas', shortLabel: 'Resolving Ideas' },
  { id: 'escalation', number: '04', title: 'Escalation Process (Gemini & Claude)', shortLabel: 'Escalation & Providers' },
  { id: 'standard-profile', number: '05', title: 'What is Standard Profile?', shortLabel: 'Standard Profile' },
  { id: 'inferred-profile', number: '06', title: 'What is Inferred Profile?', shortLabel: 'Inferred Profile' },
  { id: 'maintenance', number: '07', title: 'How Profiles Are Maintained', shortLabel: 'Profile Maintenance' },
  { id: 'how-to-use', number: '08', title: 'How to Use This in the Application', shortLabel: 'Using the App' },
  { id: 'configure', number: '09', title: 'How to Configure It Into the Application', shortLabel: 'Configuration' },
  { id: 'onboarding', number: '10', title: 'How to Onboard a User', shortLabel: 'User Onboarding' },
  { id: 'google-sync', number: '11', title: 'Google Sync (Google Tasks) Setup', shortLabel: 'Google Sync Setup' },
];

export const SetupGuideContent: React.FC<SetupGuideProps> = ({
  onNavigateToView,
  compact = false,
}) => {
  const [activeSectionId, setActiveSectionId] = useState<string>('what-is');

  const scrollToSection = (id: string) => {
    setActiveSectionId(id);
    const el = document.getElementById(`guide-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className={`grid grid-cols-1 ${compact ? 'lg:grid-cols-12' : 'xl:grid-cols-12'} gap-6 items-start`}>
      {/* Sticky Table of Contents */}
      <aside className={`${compact ? 'lg:col-span-4 lg:sticky lg:top-2' : 'xl:col-span-3 xl:sticky xl:top-20'} flex flex-col gap-3`}>
        <div className="glass-panel rounded-2xl p-4 flex flex-col gap-2">
          <div className="flex items-center gap-2 px-1 pb-1 border-b border-white/60">
            <BookOpen className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
            <div>
              <div className="text-xs font-bold text-slate-900">Fresh Breath Setup Guide</div>
              <div className="text-[11px] text-slate-500">Architecture, Profiles &amp; Escalation</div>
            </div>
          </div>

          <nav aria-label="Setup guide sections" className="flex flex-col gap-1">
            {GUIDE_SECTIONS.map((sec) => {
              const isActive = activeSectionId === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => scrollToSection(sec.id)}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors flex items-center gap-2 cursor-pointer ${
                    isActive
                      ? 'bg-teal-50/90 text-teal-950 font-semibold border border-teal-200/80'
                      : 'text-slate-700 hover:bg-white/60'
                  }`}
                >
                  <span className="font-mono text-[11px] text-teal-800/80 shrink-0">{sec.number}</span>
                  <span className="truncate">{sec.shortLabel}</span>
                </button>
              );
            })}
          </nav>

          {onNavigateToView && (
            <div className="pt-2 mt-1 border-t border-white/60 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => onNavigateToView('settings')}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Open Settings &amp; Adapters</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateToView('challenges')}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 glass-subpanel hover:bg-white/80 rounded-lg transition-colors cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Back to Threads</span>
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main Guide Content */}
      <div className={`${compact ? 'lg:col-span-8' : 'xl:col-span-9'} flex flex-col gap-5`}>
        {/* Hero Card */}
        <div className="glass-panel rounded-2xl p-6 flex flex-col gap-3">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-teal-800">
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Help, Architecture &amp; Setup Reference</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight text-balance">
            Fresh Breath Complete Guide
          </h1>
          <p className="text-sm text-slate-700 leading-relaxed max-w-3xl">
            <span className="font-semibold text-slate-900">Fresh Breath</span> is a privacy-first personal conversational planner and encrypted knowledge vault. It keeps your personal life context on your own machine with a Local Private LLM while letting you escalate strictly reviewed, zero-PII queries to <span className="font-semibold text-slate-900">Google&apos;s Gemini</span> and <span className="font-semibold text-slate-900">Anthropic&apos;s Claude (Fable)</span> whenever live world data or heavy cloud computation is needed.
          </p>
        </div>

        {/* 01. What is Fresh Breath */}
        <section id="guide-what-is" className="glass-panel rounded-2xl p-6 flex flex-col gap-4 scroll-mt-24">
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-xs font-bold text-teal-800 bg-teal-50/90 border border-teal-200/80 px-2 py-0.5 rounded-md">
              01
            </span>
            <h2 className="text-lg font-bold text-slate-900">What is Fresh Breath?</h2>
          </div>
          <p className="text-sm text-slate-700 leading-relaxed">
            Most AI planners require uploading your private life—income, rent obligations, family structure, medical sensitivities, dietary habits, and identity documents—to external cloud servers. Fresh Breath reverses that model using a <span className="font-semibold text-slate-900">two-tier privacy boundary</span>:
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-1.5 border border-teal-200/70">
              <div className="flex items-center gap-2 text-xs font-bold text-teal-900">
                <Cpu className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Tier 1 · Local Private LLM (First Point of Contact)</span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Your browser speaks directly to a local model on your machine (Ollama or LM Studio). It sees your decrypted personal profile inside local memory to ask smart clarifying questions, craft realistic plans, and synthesize solutions—without sending personal facts off your device.
              </p>
            </div>
            <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-1.5 border border-amber-200/80">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                <Shield className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Tier 2 · Zero-PII Outbound Escalation Gateway</span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                When you need live traffic, store availability, doctor schedules, or deep cloud optimization, Fresh Breath strips personal details locally and pauses at a Man-in-the-Middle + 6-digit Authenticator OTP gate before calling Gemini or Claude.
              </p>
            </div>
          </div>
        </section>

        {/* 02. How It Works */}
        <section id="guide-how-it-works" className="glass-panel rounded-2xl p-6 flex flex-col gap-4 scroll-mt-24">
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-xs font-bold text-teal-800 bg-teal-50/90 border border-teal-200/80 px-2 py-0.5 rounded-md">
              02
            </span>
            <h2 className="text-lg font-bold text-slate-900">How It Works</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Lock className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
                <span>AES-256-GCM Client-Side Vault</span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Your profile, threads, reasoning bubbles, tasks, and endpoint preferences are encrypted in the browser with <code className="font-mono text-[11px] bg-white/75 px-1 rounded">AES-256-GCM</code> before saving to <code className="font-mono text-[11px] bg-white/75 px-1 rounded">&lt;username&gt;.fbvault.json</code>. Two generated 6-word passphrases (Primary &amp; Backup) unlock your master key into memory.
              </p>
            </div>

            <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Smartphone className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
                <span>6-Digit Authenticator (TOTP) Gate</span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Sensitive actions—viewing/exporting profiles, upgrading Standard Profile, unlocking Security Sensitive Mode, sending outbound escalations, reading Escalations Audit, unlocking protected threads, or deleting your vault—require a live 6-digit RFC 6238 Authenticator OTP.
              </p>
            </div>

            <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <ShieldCheck className="w-4 h-4 text-amber-800 shrink-0" aria-hidden="true" />
                <span>Normal Mode vs. Security Sensitive Mode</span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Sessions always start in <span className="font-semibold">Normal Mode</span> (using only your Standard Profile). Clicking the Shield icon in the top bar and entering a 6-digit OTP activates <span className="font-semibold">Security Sensitive Mode</span>, adding your Inferred Profile into local reasoning.
              </p>
            </div>

            <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Sparkles className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
                <span>Encrypted Pending Queue (No Silent Learning)</span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Prompts and choices made during planning are queued in <code className="font-mono text-[11px] bg-white/75 px-1 rounded">&lt;username&gt;.pending.enc.json</code> as AES-GCM ciphertext. Nothing is learned automatically in the background—you decide when to run <span className="font-semibold">Infer the profile</span>.
              </p>
            </div>
          </div>
        </section>

        {/* 03. How It Resolves Your Ideas */}
        <section id="guide-resolve-ideas" className="glass-panel rounded-2xl p-6 flex flex-col gap-4 scroll-mt-24">
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-xs font-bold text-teal-800 bg-teal-50/90 border border-teal-200/80 px-2 py-0.5 rounded-md">
              03
            </span>
            <h2 className="text-lg font-bold text-slate-900">How It Resolves Your Ideas</h2>
          </div>
          <p className="text-sm text-slate-700 leading-relaxed">
            When you create a new Thread for an idea, goal, relocation, purchase, or daily problem, Fresh Breath resolves it through three structured stages inside your private local boundary:
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono font-bold text-teal-800">STAGE 1</span>
                <MessageSquare className="w-4 h-4 text-teal-800" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">Conversational Reasoning Bubbles</h3>
              <p className="text-xs text-slate-700 leading-relaxed">
                Your Local Private LLM asks one sharp question at a time grounded in your profile, offers clickable quick options plus practical fallback workarounds, and automatically checks whether live world data or cloud compute is needed.
              </p>
            </div>

            <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono font-bold text-teal-800">STAGE 2</span>
                <GitBranch className="w-4 h-4 text-teal-800" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">Focused Solution Path</h3>
              <p className="text-xs text-slate-700 leading-relaxed">
                Instead of splitting attention across competing generic options, Fresh Breath synthesizes your resolved bubbles and any consolidated external insights into <span className="font-semibold">one well-explored focused path</span> with timeline, effort level, trade-offs, and fallback workarounds.
              </p>
            </div>

            <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono font-bold text-teal-800">STAGE 3</span>
                <CheckCircle2 className="w-4 h-4 text-teal-800" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">Task Blueprint &amp; Daily Focus</h3>
              <p className="text-xs text-slate-700 leading-relaxed">
                Converts your chosen path (or full thread) into concrete Daily Focus events/tasks. Every task spells out <span className="font-semibold">Take Care Of</span> checks, <span className="font-semibold">Do&apos;s</span>, <span className="font-semibold">Don&apos;ts</span>, step-by-step <span className="font-semibold">How-To Steps</span>, and a <span className="font-semibold">Workaround Note</span>—plus Markdown export.
              </p>
            </div>
          </div>
        </section>

        {/* 04. Escalation Process & Two Providers (Gemini & Claude) — directly after Resolving Ideas */}
        <section id="guide-escalation" className="glass-panel rounded-2xl p-6 flex flex-col gap-5 scroll-mt-24 border border-amber-200/70">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-xs font-bold text-amber-900 bg-amber-50/90 border border-amber-200/80 px-2 py-0.5 rounded-md">
                04
              </span>
              <h2 className="text-lg font-bold text-slate-900">
                Escalation Process &amp; Secondary Providers (Gemini &amp; Claude)
              </h2>
            </div>
            <span className="text-[11px] font-mono font-semibold text-amber-900 bg-amber-50/80 border border-amber-200/80 px-2.5 py-1 rounded-md">
              Zero-PII · MITM + 6-Digit OTP Gated
            </span>
          </div>

          <p className="text-sm text-slate-700 leading-relaxed">
            Your Local Private LLM runs offline on your machine—so it cannot see live world availability or perform massive multi-variable cloud optimizations on its own. The <span className="font-semibold text-slate-900">Escalation Process</span> bridges that gap without exposing your identity or private profile.
          </p>

          {/* Two Providers Comparison */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-teal-200/80 bg-teal-50/55 p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Zap className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                  <span>Google&apos;s Gemini</span>
                </span>
                <span className="text-[10px] font-semibold text-teal-900 bg-white/80 border border-teal-200/80 px-2 py-0.5 rounded">
                  Real-Time &amp; Grounding
                </span>
              </div>
              <div className="text-[11px] font-mono text-teal-900">
                Models: gemini-4-hydrogen · gemini-3.5-flash-lite · @google/genai + Google Search Grounding
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                <span className="font-semibold text-slate-900">Purpose &amp; Where Used:</span> Automatically suggested by Reasoning Bubbles (<em>&ldquo;Hand over to Gemini&rdquo;</em>), selectable in the Escalation Gate, and configured in Settings. Used whenever your thread needs <span className="font-semibold">real-time experience &amp; live solutions</span>: live traffic/commute windows, nearby food or store item stock &amp; offers, clinic/doctor availability, shows/events, and live schedules with clickable web source citations.
              </p>
            </div>

            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/55 p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Brain className="w-4 h-4 text-indigo-700 shrink-0" aria-hidden="true" />
                  <span>Anthropic&apos;s Claude (Fable)</span>
                </span>
                <span className="text-[10px] font-semibold text-indigo-900 bg-white/80 border border-indigo-200/80 px-2 py-0.5 rounded">
                  Analytical Super-Thinker
                </span>
              </div>
              <div className="text-[11px] font-mono text-indigo-900">
                Model: fable (or custom proxy model) · /v1/messages or Cyber Proxy Adapter
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                <span className="font-semibold text-slate-900">Purpose &amp; Where Used:</span> Proactively suggested by Reasoning Bubbles (<em>&ldquo;Hand over to Claude&rdquo;</em>), selectable in the Escalation Gate, and configured in Settings. Used for <span className="font-semibold">heavy analytical computation</span>, multi-variable optimization, and complex trade-off reasoning beyond local laptop model limits (with all PII stripped).
              </p>
            </div>
          </div>

          {/* 4-Stage Escalation Flow */}
          <div className="flex flex-col gap-2.5">
            <h3 className="text-sm font-bold text-slate-900">
              4-Stage Man-in-the-Middle Escalation Flow
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-1.5">
                <div className="text-[11px] font-mono font-bold text-teal-800">1. Local Prompt Draft</div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Local LLM distills a concise, zero-PII query from the thread. Runs a live <span className="font-semibold">Local Privacy Leak Scanner</span> with one-click <span className="font-semibold">Auto-Scrub</span> and a toggle to keep or generalize public city names.
                </p>
              </div>
              <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-1.5">
                <div className="text-[11px] font-mono font-bold text-amber-900">2. MITM + 6-Digit OTP</div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  You edit the exact prompt verbatim, inspect the raw JSON wire payload, pick Gemini or Claude, check the Man-in-the-Middle approval box, and enter a 6-digit Authenticator OTP.
                </p>
              </div>
              <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-1.5">
                <div className="text-[11px] font-mono font-bold text-teal-800">3. Provider Output</div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  The server verifies your OTP + approval and sends <span className="font-semibold">only</span> <code className="font-mono text-[11px]">exactPrompt</code> (zero hidden additions). Results, grounding links, and token/latency telemetry return and log to <span className="font-semibold">Escalations</span>.
                </p>
              </div>
              <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-1.5">
                <div className="text-[11px] font-mono font-bold text-teal-800">4. Synthesis &amp; Inference</div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Output returns inside your local boundary for private synthesis with your profile and optional durable pattern inference.
                </p>
              </div>
            </div>
          </div>

          {/* Man-in-the-Middle (MITM) & Zero-PII Guarantee */}
          <div className="rounded-xl border border-amber-300/80 bg-amber-50/65 p-4 flex flex-col gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
              <Eye className="w-4 h-4 text-amber-800 shrink-0" aria-hidden="true" />
              <span>Man-in-the-Middle (MITM) Checkpoint &amp; How Fresh Breath Guarantees Zero PII Outbound</span>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              In Fresh Breath, <span className="font-semibold text-slate-900">you act as the mandatory Man-in-the-Middle</span> between your Local Private LLM and external providers. No prompt ever auto-sends—four layered safeguards prevent PII from leaving your device:
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-700 leading-relaxed">
              <div className="bg-white/80 rounded-lg p-3 border border-white">
                <div className="font-bold text-slate-900 mb-1">1. Pre-Draft Stripping &amp; Policy Wall</div>
                <p>
                  All <code className="font-mono text-[11px]">private_only</code> fields (name, salary, rent, employer, family counts, health/diet/sleep notes, KYC anchors) and your entire <span className="font-semibold">Inferred Profile</span> are excluded before drafting. Cities generalize to regional tiers unless you keep public city names for live search.
                </p>
              </div>
              <div className="bg-white/80 rounded-lg p-3 border border-white">
                <div className="font-bold text-slate-900 mb-1">2. Live Local Privacy Leak Scanner + Auto-Scrub</div>
                <p>
                  As you edit the draft, the browser scans every word against your private profile values (including numeric salary/rent amounts), Inferred Profile items, emails, PAN IDs, and 10–12 digit phone/Aadhaar numbers—flagging leaks with one-click <span className="font-semibold">Auto-Scrub Detected Info</span>.
                </p>
              </div>
              <div className="bg-white/80 rounded-lg p-3 border border-white">
                <div className="font-bold text-slate-900 mb-1">3. Verbatim Editing &amp; Wire Payload Inspection</div>
                <p>
                  Edit any line inside the <span className="font-semibold">Exact Outbound Prompt</span> box and click <span className="font-semibold">Inspect Exact Wire Payload</span> to verify the exact JSON transmitted.
                </p>
              </div>
              <div className="bg-white/80 rounded-lg p-3 border border-white">
                <div className="font-bold text-slate-900 mb-1">4. Two-Lock Server Gate (MITM + 6-Digit OTP)</div>
                <p>
                  The server rejects any call without both your <span className="font-semibold">MITM Approval</span> checkbox and a live <span className="font-semibold">6-digit Authenticator OTP</span>, forwarding strictly <code className="font-mono text-[11px]">exactPrompt</code> with zero hidden profile additions.
                </p>
              </div>
            </div>
          </div>

          {/* Once Escalated: Synthesis & Inference */}
          <div className="rounded-xl border border-teal-200/80 bg-teal-50/60 p-4 flex flex-col gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-teal-950">
              <ArrowRight className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
              <span>Once Escalated: How the Response Is Synthesized &amp; How It Gets Inferred</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs text-slate-700 leading-relaxed">
              <div className="bg-white/75 rounded-lg p-3 border border-white">
                <div className="font-bold text-slate-900 mb-1">A. Private Local Synthesis (Consolidation)</div>
                <p>
                  Clicking <span className="font-semibold">Consolidate Privately with Local LLM</span> passes the generic/live answer from Gemini or Claude back into your <span className="font-semibold">Local Private LLM</span> alongside your decrypted Standard Profile (and Inferred Profile if Security Sensitive Mode is active). The local model tailors the insight to your real budget, vehicles, family support, and schedule—producing a <span className="font-semibold">Consolidated Summary</span> plus a new follow-up Reasoning Bubble inside the thread.
                </p>
              </div>
              <div className="bg-white/75 rounded-lg p-3 border border-white">
                <div className="font-bold text-slate-900 mb-1">B. How Durable Patterns Are Inferred</div>
                <p>
                  Resolved bubbles, selected paths, and thread decisions are recorded into your AES-GCM encrypted pending queue. Fresh Breath never mines them silently. When you click <span className="font-semibold">Infer the profile</span> (Sparkles icon in the top bar), your Local LLM evaluates the pending queue against your Standard Profile and existing Inferred Profile to extract durable habits, constraints, and preferences into your <span className="font-semibold">Inferred Profile</span>—and saves that week&apos;s encrypted snapshot.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 05 & 06. Standard Profile vs Inferred Profile */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <section id="guide-standard-profile" className="glass-panel rounded-2xl p-6 flex flex-col gap-3 scroll-mt-24">
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-xs font-bold text-teal-800 bg-teal-50/90 border border-teal-200/80 px-2 py-0.5 rounded-md">
                05
              </span>
              <h2 className="text-lg font-bold text-slate-900">What is Standard Profile?</h2>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              Your <span className="font-semibold text-slate-900">Standard Profile</span> (also called <span className="font-mono text-[11px]">Copy 1</span>) is your explicit, intentional baseline captured during One-Time Profile Setup.
            </p>
            <ul className="text-xs text-slate-700 space-y-1.5 list-disc list-inside leading-relaxed">
              <li>
                <span className="font-semibold text-slate-900">5 Sections · 20 Questions:</span> Identity &amp; Locations, Work &amp; Finances, Assets/Vehicles &amp; KYC anchors, Family &amp; Household, and Health, Habits &amp; Climate (including eating &amp; sleeping routines).
              </li>
              <li>
                <span className="font-semibold text-slate-900">Custom Facts &amp; Privacy Policies:</span> Tag each custom fact as <code className="font-mono text-[11px]">private_only</code>, <code className="font-mono text-[11px]">generalize_on_escalate</code>, or <code className="font-mono text-[11px]">abstract_safe</code>.
              </li>
              <li>
                <span className="font-semibold text-slate-900">No Silent Overwrites:</span> Only changes when you intentionally upgrade it with your 6-digit Authenticator OTP.
              </li>
            </ul>
          </section>

          <section id="guide-inferred-profile" className="glass-panel rounded-2xl p-6 flex flex-col gap-3 scroll-mt-24">
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-xs font-bold text-teal-800 bg-teal-50/90 border border-teal-200/80 px-2 py-0.5 rounded-md">
                06
              </span>
              <h2 className="text-lg font-bold text-slate-900">What is Inferred Profile?</h2>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              Your <span className="font-semibold text-slate-900">Inferred Profile</span> (also called <span className="font-mono text-[11px]">Copy 2</span>) stores durable behavioral patterns and preferences learned strictly on demand from your threads.
            </p>
            <ul className="text-xs text-slate-700 space-y-1.5 list-disc list-inside leading-relaxed">
              <li>
                <span className="font-semibold text-slate-900">On-Demand Only:</span> Updated solely when you click the <span className="font-semibold">Infer the profile</span> (Sparkles) button in the top bar while pending items exist.
              </li>
              <li>
                <span className="font-semibold text-slate-900">Security Sensitive Mode Gating:</span> Inactive in Normal Mode; included in local reasoning only when you unlock Security Sensitive Mode with your 6-digit OTP.
              </li>
              <li>
                <span className="font-semibold text-slate-900">5 Weekly Encrypted Snapshots:</span> Keeps up to 5 rolling ISO-week snapshots (~1 month) so temporary or one-off activity can be undone cleanly.
              </li>
            </ul>
          </section>
        </div>

        {/* 07. How Profiles Are Maintained */}
        <section id="guide-maintenance" className="glass-panel rounded-2xl p-6 flex flex-col gap-4 scroll-mt-24">
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-xs font-bold text-teal-800 bg-teal-50/90 border border-teal-200/80 px-2 py-0.5 rounded-md">
              07
            </span>
            <h2 className="text-lg font-bold text-slate-900">How Profiles Are Maintained</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <UserCheck className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
                <span>Maintaining Standard Profile</span>
              </div>
              <ol className="text-xs text-slate-700 space-y-1.5 list-decimal list-inside leading-relaxed">
                <li>
                  Open <span className="font-semibold">Settings → Upgrade Standard Profile</span> and verify your 6-digit Authenticator OTP.
                </li>
                <li>
                  Share updates naturally (e.g., <em>&ldquo;I&apos;m a poor water intaker&rdquo;</em> or <em>&ldquo;My rent increased to ₹20,000&rdquo;</em>).
                </li>
                <li>
                  Your Local LLM reads your full vault first, matches every affected section, and builds a non-destructive merge diff preserving unrelated facts.
                </li>
                <li>
                  Optionally check <em>&ldquo;Also queue this manual upgrade for Inferred Profile&rdquo;</em>, then click <span className="font-semibold">Apply &amp; Re-Encrypt Vault</span>.
                </li>
                <li>
                  Export portable <code className="font-mono text-[11px]">.fbprofile.json</code> backups or full <code className="font-mono text-[11px]">.fbvault.json</code> backups anytime.
                </li>
              </ol>
            </div>

            <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <History className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
                <span>Maintaining Inferred Profile</span>
              </div>
              <ol className="text-xs text-slate-700 space-y-1.5 list-decimal list-inside leading-relaxed">
                <li>
                  Click <span className="font-semibold">Infer the profile</span> (Sparkles icon) in the top bar whenever queued prompts are ready.
                </li>
                <li>
                  Inspect learned facts under <span className="font-semibold">Settings → Open Profiles &amp; Snapshots</span> (6-digit OTP gated).
                </li>
                <li>
                  Delete any single inferred item individually with its trash button.
                </li>
                <li>
                  Use <span className="font-semibold">Ignore Last Week</span> (7 days) or <span className="font-semibold">Ignore Last Month</span> (30 days) to discard recent temporary noise—Standard Profile stays untouched.
                </li>
                <li>
                  Click <span className="font-semibold">Use This Snapshot</span> on any of the up to 5 encrypted weekly snapshots to roll back cleanly.
                </li>
              </ol>
            </div>
          </div>
        </section>

        {/* 08. How to Use This in the Application */}
        <section id="guide-how-to-use" className="glass-panel rounded-2xl p-6 flex flex-col gap-4 scroll-mt-24">
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-xs font-bold text-teal-800 bg-teal-50/90 border border-teal-200/80 px-2 py-0.5 rounded-md">
              08
            </span>
            <h2 className="text-lg font-bold text-slate-900">How to Use This in the Application</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-1">
              <div className="text-xs font-bold text-slate-900">Threads</div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Start planning threads, answer Reasoning Bubbles, trigger <span className="font-semibold">Hand over to Gemini / Claude</span> when needed, explore the Focused Solution Path, and generate tasks.
              </p>
            </div>
            <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-1">
              <div className="text-xs font-bold text-slate-900">Daily Focus</div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Track prioritized events across threads, inspect Take Care Of, Do&apos;s, Don&apos;ts, How-To Steps, and Workarounds, add custom tasks, or sync sanitized titles with Google Tasks.
              </p>
            </div>
            <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-1">
              <div className="text-xs font-bold text-slate-900">Escalations</div>
              <p className="text-xs text-slate-700 leading-relaxed">
                OTP-protected audit trail of every approved Zero-PII cloud call—showing provider, model, latency, token counts, grounding links, and exact prompts/responses.
              </p>
            </div>
            <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-1">
              <div className="text-xs font-bold text-slate-900">Top Bar · Infer the Profile</div>
              <p className="text-xs text-slate-700 leading-relaxed">
                The Sparkles icon lights up whenever encrypted pending prompts are ready to be analyzed into your Inferred Profile.
              </p>
            </div>
            <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-1">
              <div className="text-xs font-bold text-slate-900">Top Bar · Sensitive Mode</div>
              <p className="text-xs text-slate-700 leading-relaxed">
                The Shield icon toggles between Normal Mode (Standard Profile only) and Security Sensitive Mode (Standard + Inferred Profile, OTP verified).
              </p>
            </div>
            <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-1">
              <div className="text-xs font-bold text-slate-900">Settings</div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Pair Authenticator, inspect/export profiles, configure Google Sync (Google Tasks), test Local LLM &amp; Outbound Adapters, or permanently delete your vault.
              </p>
            </div>
          </div>
        </section>

        {/* 09. How to Configure It Into the Application */}
        <section id="guide-configure" className="glass-panel rounded-2xl p-6 flex flex-col gap-4 scroll-mt-24">
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-xs font-bold text-teal-800 bg-teal-50/90 border border-teal-200/80 px-2 py-0.5 rounded-md">
              09
            </span>
            <h2 className="text-lg font-bold text-slate-900">How to Configure It Into the Application</h2>
          </div>

          <div className="flex flex-col gap-3.5">
            <div className="rounded-xl border border-teal-200/80 bg-teal-50/60 p-4 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <Terminal className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
                  <span>1. Local Private LLM (Basic Requirement: Private Llama 14B Recommended)</span>
                </div>
                <span className="text-[10px] font-mono font-semibold text-teal-900 bg-white/85 border border-teal-200/80 px-2 py-0.5 rounded">
                  Recommended · 14B Private Model
                </span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                <span className="font-semibold text-slate-900">Basic Prerequisite:</span> Fresh Breath requires a <span className="font-semibold text-slate-900">private local 14B Llama model</span> (or equivalent 14B instruction model, such as <code className="font-mono text-[11px] bg-white/80 px-1 rounded">qwen2.5:14b</code> / your 14B Llama build) as the recommended baseline so JSON reasoning bubbles, multi-section Standard Profile diffs, and zero-PII escalation drafts run reliably. Start Ollama with browser CORS enabled:
              </p>
              <pre className="rounded-xl glass-code text-slate-100 px-3.5 py-2.5 text-xs font-mono overflow-x-auto">
                OLLAMA_ORIGINS=&quot;*&quot; ollama serve
              </pre>
              <p className="text-xs text-slate-700 leading-relaxed">
                In <span className="font-semibold">Settings</span>, select <span className="font-semibold">Ollama (localhost:11434)</span> or <span className="font-semibold">LM Studio / OpenAI-Compatible Local</span>, enter the endpoint URL and your <span className="font-semibold">14B model name</span>, click <span className="font-semibold">Test Local Connection</span>, and save.
              </p>
            </div>

            <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Layers className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
                <span>2. Secondary Outbound Providers (Gemini &amp; Claude)</span>
              </div>
              <ul className="text-xs text-slate-700 space-y-1.5 list-disc list-inside leading-relaxed">
                <li>
                  <span className="font-semibold text-slate-900">Google&apos;s Gemini:</span> Set <code className="font-mono text-[11px] bg-white/75 px-1 rounded">GEMINI_API_KEY</code> in server environment / Secrets. Leave Proxy URL blank for the native <code className="font-mono text-[11px]">@google/genai</code> SDK (or enter a custom proxy URL), pick <code className="font-mono text-[11px]">gemini-4-hydrogen</code> or <code className="font-mono text-[11px]">gemini-3.5-flash-lite</code>, keep Google Search Grounding enabled, and click <span className="font-semibold">Test Google&apos;s Gemini Adapter</span>.
                </li>
                <li>
                  <span className="font-semibold text-slate-900">Anthropic&apos;s Claude (Fable):</span> Set <code className="font-mono text-[11px] bg-white/75 px-1 rounded">ANTHROPIC_API_KEY</code> on the server, or provide a memory-only session token / cyber proxy URL in Settings or the Escalation Gate. Verify with <span className="font-semibold">Test Anthropic&apos;s Claude Adapter</span>.
                </li>
              </ul>
            </div>

            <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Eye className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
                <span>3. Authenticator App Pairing &amp; Clock Sync</span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Pair during One-Time Setup or under <span className="font-semibold">Settings → Authenticator App</span> using Google Authenticator, Authy, 1Password, or Microsoft Authenticator. Make sure automatic UTC date/time sync is enabled on both your computer and phone.
              </p>
            </div>
          </div>
        </section>

        {/* 10. How to Onboard a User */}
        <section id="guide-onboarding" className="glass-panel rounded-2xl p-6 flex flex-col gap-4 scroll-mt-24">
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-xs font-bold text-teal-800 bg-teal-50/90 border border-teal-200/80 px-2 py-0.5 rounded-md">
              10
            </span>
            <h2 className="text-lg font-bold text-slate-900">How to Onboard a User Into the Application</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="rounded-xl glass-subpanel p-4 flex gap-3">
              <KeyRound className="w-4 h-4 text-teal-800 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-xs font-bold text-slate-900">Step 1 · Create Encrypted Vault &amp; Save Passphrases</div>
                <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                  On <span className="font-semibold">First-Time Setup</span>, choose a username (3–32 chars) and setup password (min 6 chars). Copy and safely store both generated 6-word passphrases (shown once) before creating the vault.
                </p>
              </div>
            </div>

            <div className="rounded-xl glass-subpanel p-4 flex gap-3">
              <Compass className="w-4 h-4 text-teal-800 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-xs font-bold text-slate-900">Step 2 · Complete One-Time Standard Profile Setup</div>
                <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                  Answer relevant questions across the 5 sections (or click <span className="font-semibold">Load Varanasi Sample</span> / <span className="font-semibold">Import Profile Backup</span> for a <code className="font-mono text-[11px]">.fbprofile.json</code> file), add Custom Facts, pair Authenticator, and click <span className="font-semibold">Save &amp; Encrypt Profile</span>.
                </p>
              </div>
            </div>

            <div className="rounded-xl glass-subpanel p-4 flex gap-3">
              <Settings className="w-4 h-4 text-teal-800 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-xs font-bold text-slate-900">Step 3 · Verify Private Llama 14B &amp; Cloud Adapters</div>
                <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                  Open <span className="font-semibold">Settings</span>, confirm your <span className="font-semibold">private Llama 14B</span> local model is connected in Ollama / LM Studio, test Gemini and/or Claude adapters if needed, and save settings to your encrypted vault.
                </p>
              </div>
            </div>

            <div className="rounded-xl glass-subpanel p-4 flex gap-3">
              <Rocket className="w-4 h-4 text-teal-800 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-xs font-bold text-slate-900">Step 4 · Start Your First Thread &amp; Daily Focus</div>
                <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                  Create a Thread in <span className="font-semibold">Threads</span>, walk through Reasoning Bubbles, escalate zero-PII queries only when live/cloud lift helps, and turn the focused path into <span className="font-semibold">Daily Focus</span> steps.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 11. Google Sync (Google Tasks) Setup */}
        <section id="guide-google-sync" className="glass-panel rounded-2xl p-6 flex flex-col gap-4 scroll-mt-24">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-xs font-bold text-teal-800 bg-teal-50/90 border border-teal-200/80 px-2 py-0.5 rounded-md">
                11
              </span>
              <h2 className="text-lg font-bold text-slate-900">
                Google Sync (Google Tasks) Setup &amp; Chrome Rules
              </h2>
            </div>
            <span className="text-[11px] font-mono font-semibold text-teal-900 bg-teal-50/80 border border-teal-200/80 px-2.5 py-1 rounded-md">
              Zero Cost · Port 8001 Default
            </span>
          </div>

          <p className="text-xs text-slate-700 leading-relaxed">
            Google Sync connects your <span className="font-semibold text-slate-900">Daily Focus</span> checklist with <span className="font-semibold text-slate-900">Google Tasks</span> directly from your browser at zero cost. <span className="font-semibold text-slate-900">Nothing needs to be configured on the Fresh Breath app or server side</span>—all setup happens in Google Cloud Console, then you paste your Client ID into <span className="font-semibold">Settings → Google Sync</span>.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/65 p-4 flex flex-col gap-1.5">
              <div className="text-xs font-bold text-amber-950">
                1. Browser Must Be Logged Into the Configured Account
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Whenever you launch Chrome (or any browser) on laptop or mobile, make sure your browser session is signed into the <span className="font-semibold text-slate-900">exact Gmail account</span> configured in Google Cloud Console under <span className="font-semibold">Audience → Test users</span>.
              </p>
            </div>

            <div className="rounded-xl border border-amber-200/80 bg-amber-50/65 p-4 flex flex-col gap-1.5">
              <div className="text-xs font-bold text-amber-950">
                2. Add Exact Localhost &amp; Port (<code className="font-mono">http://localhost:8001</code>)
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Fresh Breath runs on <code className="font-mono text-[11px] bg-white/85 px-1 rounded">http://localhost:8001</code> by default. Google OAuth treats <code className="font-mono text-[11px] bg-white/85 px-1 rounded">http://localhost</code> and <code className="font-mono text-[11px] bg-white/85 px-1 rounded">http://localhost:8001</code> as different origins—missing <code className="font-mono text-[11px]">:8001</code> triggers <span className="font-semibold">Error 400: origin_mismatch</span>. Never add a trailing <code className="font-mono">/</code>.
              </p>
            </div>
          </div>

          <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-2">
            <div className="text-xs font-bold text-slate-900">
              What to Do in Google Cloud Console &amp; Settings
            </div>
            <ol className="text-xs text-slate-700 space-y-1.5 list-decimal list-inside leading-relaxed">
              <li>
                In Google Cloud Console, open <span className="font-semibold">Google Auth Platform → Overview</span> and complete Project configuration (<span className="font-semibold">App name</span>, <span className="font-semibold">User support email</span>, <span className="font-semibold">Audience: External</span>, <span className="font-semibold">Contact email</span>).
              </li>
              <li>
                Enable the <span className="font-semibold">Google Tasks API</span> (<code className="font-mono text-[11px]">tasks.googleapis.com</code>) in <span className="font-semibold">APIs &amp; Services → Library</span>.
              </li>
              <li>
                Open <span className="font-semibold">Audience → Test users</span> and add every Gmail address you will sign in with on laptop and mobile.
              </li>
              <li>
                Open <span className="font-semibold">Clients → Create client → Web application</span> and add <code className="font-mono text-[11px] bg-white/85 px-1 rounded">http://localhost:8001</code> (plus any other exact port/origin you use, with no trailing slash) under <span className="font-semibold">Authorized JavaScript origins</span>.
              </li>
              <li>
                Paste the generated <code className="font-mono text-[11px]">.apps.googleusercontent.com</code> Client ID into <span className="font-semibold">Settings → Google Sync</span>, save it, make sure your browser is logged into your configured Google account, and click <span className="font-semibold">Sign in with Google</span>.
              </li>
            </ol>
          </div>
        </section>
      </div>
    </div>
  );
};

interface SetupGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export const SetupGuideModal: React.FC<SetupGuideModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 glass-overlay flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-guide-modal-title"
    >
      <div className="w-full max-w-5xl glass-modal rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-6 py-4 bg-white/60 border-b border-white/75 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-teal-800 shrink-0" aria-hidden="true" />
            <div>
              <h2 id="setup-guide-modal-title" className="text-base font-bold text-slate-900">
                Fresh Breath · Help &amp; Setup Guide
              </h2>
              <p className="text-xs text-slate-600">
                Architecture, Idea Resolution, Gemini &amp; Claude Escalation, Standard vs. Inferred Profiles, Configuration &amp; Onboarding
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Setup Guide"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto">
          <SetupGuideContent compact />
        </div>
      </div>
    </div>
  );
};
