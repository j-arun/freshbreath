import { PROFILE_QUESTIONS, PROFILE_SECTIONS } from '../data/profileQuestions';
import {
  ActionTask,
  ChallengeItem,
  EscalationRecord,
  LocalLlmConfig,
  PreparedEscalationDraft,
  ReasoningBubble,
  SolutionPathOption,
  ThreadSummaryItem,
  ThreadSummaryRecord,
} from '../types/planner';
import {
  AnswerValue,
  AppOperatingMode,
  CustomProfileFact,
  InferredProfileState,
  PendingInferencePrompt,
  PrivacyPolicy,
  ProfileDraftState,
} from '../types/profile';
import {
  buildFullVaultStateForUpgrade,
  buildPrivateLocalPromptContext,
  buildScrubbedEscalationDraft,
  formatAnswerValue,
} from './profileContext';
import { IncomingInferredCandidate } from './inferredProfile';
import { formatProviderDisplayName } from './outboundProviders';

export interface ProfileRuntimeContext {
  mode: AppOperatingMode;
  inferredProfile?: InferredProfileState;
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function extractJsonObject<T>(rawText: string): T {
  const trimmed = rawText.trim();
  // Strip markdown code blocks if the local model included them
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error('Local LLM did not return valid JSON. Try a stronger local instruction model (e.g., llama3.2, qwen2.5, or gemma2).');
  }
}

export class LocalLlmPausedError extends Error {
  constructor(message = 'Local Private LLM thinking paused.') {
    super(message);
    this.name = 'LocalLlmPausedError';
  }
}

async function callLocalChatJson<T>(
  config: LocalLlmConfig,
  systemPrompt: string,
  userPrompt: string,
  signal?: AbortSignal,
): Promise<T> {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  if (!baseUrl) {
    throw new Error('Local Private LLM endpoint URL is empty.');
  }
  if (signal?.aborted) {
    throw new LocalLlmPausedError();
  }

  let rawContent = '';

  try {
    if (config.providerType === 'ollama') {
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          model: config.model.trim() || 'llama3.2',
          stream: false,
          format: 'json',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Local Ollama error (${res.status}): ${errText || res.statusText}`);
      }

      const data = (await res.json()) as {
        message?: { content?: string };
        response?: string;
      };
      rawContent = data.message?.content ?? data.response ?? '';
    } else {
      const endpoint = baseUrl.endsWith('/v1')
        ? `${baseUrl}/chat/completions`
        : `${baseUrl}/v1/chat/completions`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          model: config.model.trim() || 'local-model',
          temperature: 0.3,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Local endpoint error (${res.status}): ${errText || res.statusText}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawContent = data.choices?.[0]?.message?.content ?? '';
    }
  } catch (err) {
    if (
      signal?.aborted ||
      (err instanceof DOMException && err.name === 'AbortError') ||
      (err instanceof Error && err.name === 'AbortError')
    ) {
      throw new LocalLlmPausedError();
    }
    if (err instanceof TypeError) {
      throw new Error(
        `Could not reach Local Private LLM at ${baseUrl}. Make sure Ollama/LM Studio is running locally with browser CORS enabled (e.g., OLLAMA_ORIGINS="*" ollama serve). Fresh Breath never routes private profile queries to a public LLM automatically.`,
      );
    }
    throw err;
  }

  if (!rawContent.trim()) {
    throw new Error('Local Private LLM returned an empty response.');
  }

  return extractJsonObject<T>(rawContent);
}

export async function testLocalLlmConnection(
  config: LocalLlmConfig,
): Promise<{ ok: boolean; models: string[]; message: string }> {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  try {
    if (config.providerType === 'ollama') {
      const res = await fetch(`${baseUrl}/api/tags`);
      if (!res.ok) {
        return { ok: false, models: [], message: `Ollama responded with HTTP ${res.status}.` };
      }
      const data = (await res.json()) as { models?: Array<{ name: string }> };
      const models = (data.models ?? []).map((m) => m.name);
      return {
        ok: true,
        models,
        message:
          models.length > 0
            ? `Connected locally. ${models.length} model(s) detected.`
            : 'Connected to Ollama, but no models are pulled yet (run e.g. ollama pull llama3.2).',
      };
    } else {
      const endpoint = baseUrl.endsWith('/v1') ? `${baseUrl}/models` : `${baseUrl}/v1/models`;
      const res = await fetch(endpoint);
      if (!res.ok) {
        return { ok: false, models: [], message: `Endpoint responded with HTTP ${res.status}.` };
      }
      const data = (await res.json()) as { data?: Array<{ id: string }> };
      const models = (data.data ?? []).map((m) => m.id);
      return {
        ok: true,
        models,
        message: `Connected locally (${models.length} model(s) available).`,
      };
    }
  } catch {
    return {
      ok: false,
      models: [],
      message: `Cannot connect to ${baseUrl}. Start your local model server with CORS allowed (OLLAMA_ORIGINS="*" ollama serve).`,
    };
  }
}

export async function generateNextReasoningBubble(
  config: LocalLlmConfig,
  profile: ProfileDraftState,
  challenge: ChallengeItem,
  runtimeContext?: ProfileRuntimeContext,
  options?: { steerInput?: string; signal?: AbortSignal },
): Promise<ReasoningBubble> {
  const profileContext = buildPrivateLocalPromptContext(profile, runtimeContext);
  const resolvedHistory = challenge.bubbles
    .filter((b) => b.resolved)
    .map(
      (b, idx) =>
        `Bubble ${idx + 1}: Q: "${b.question}" | User Answer: "${b.answer}"${
          b.chosenWorkaround ? ` | Chosen Workaround: "${b.chosenWorkaround}"` : ''
        }`,
    )
    .join('\n');

  const escalationNotes = challenge.escalationHistory
    .map(
      (e, idx) =>
        `Escalation ${idx + 1} (${e.provider}): "${e.literalPrompt}" -> Consolidated note: "${
          e.consolidatedSummary ?? e.responseText.slice(0, 400)
        }"`,
    )
    .join('\n');

  const systemPrompt = `You are Fresh Breath's Local Private Planning Reasoning Engine.
You operate strictly inside the user's private local boundary with full access to their encrypted personal profile.
Before generating your conversational bubble question, perform an honest Local vs. External Handoff Check:

1. Keep PERSONAL / PRIVATE thinking 100% local ("canHandleLocally": true, "suggestEscalation": false):
   - Personal priorities, habits, budgets, household constraints, and general planning stay strictly local whenever no live external lookup or heavy cloud compute is needed.
   - In "capabilityReasoning", state clearly that you can think through this locally using their private context.

2. Proactively suggest handing over to Google's Gemini ("canHandleLocally": false, "suggestEscalation": true, "suggestedProvider": "gemini") whenever the thread or latest answer touches LIVE / REAL-TIME / AVAILABILITY lookups that an offline local model cannot reliably know:
   - Traffic, commute routes, or time-window travel (e.g., "reach by 9 AM", "9:12 AM to 10:00 AM from Majestic to X considering live traffic")
   - Nearby food, restaurant, or grocery item availability
   - Shopping, clothing/T-shirt sizes, store stock, or current offers in nearby stores
   - Hospitals, clinics, medical checkups, or doctor availability/timings
   - Shows, movies, concerts, live events, schedules, or local trips
   In "handoffPromptHint", ask naturally in one short sentence, e.g.: "I don't know live traffic or current availability right now — do you want me to hand this over to Gemini?"
   In "escalationItems", write 1-3 short, ZERO-PII real-time lookup queries (e.g., "Best route from Majestic to [destination] between 9:12 AM and 10:00 AM considering live traffic").

3. Proactively suggest handing over to Anthropic's Claude ("canHandleLocally": false, "suggestEscalation": true, "suggestedProvider": "claude") ONLY when the user needs heavy cloud-level computation, complex multi-variable optimization, or deep analytical lift beyond a local laptop model (with all PII stripped out).
   In "handoffPromptHint", ask naturally, e.g.: "This needs heavy multi-variable computation beyond local laptop inference — do you want me to hand this over to Claude (PII stripped)?"

4. Also ask ONE deep, practical conversational bubble question to uncover real-world dependencies, blockers, and workarounds before building the focused path.

Respond ONLY with valid JSON matching this schema:
{
  "canHandleLocally": boolean,
  "capabilityReasoning": "string — clear statement that you can plan locally OR why live Gemini lookup / heavy Claude compute is recommended",
  "suggestEscalation": boolean,
  "suggestedProvider": "gemini" | "claude",
  "suggestedProviderReason": "string — concise reason why Gemini (real-time world data) or Claude (heavy analytical compute) fits",
  "handoffPromptHint": "string — natural 1-sentence question asking the user if they want to hand over to Gemini or Claude (only when suggestEscalation is true)",
  "escalationReason": "string — optional short summary if handoff is suggested",
  "escalationItems": ["1 to 3 concise, zero-PII queries or items to hand off only when suggestEscalation is true"],
  "question": "string — sharp, conversational question grounded in their profile",
  "rationale": "string — 1-2 sentences explaining why this dependency matters",
  "options": ["3 to 4 clickable short response choices"],
  "workarounds": ["2 to 3 practical workarounds if something is blocked or difficult"],
  "clarityReady": boolean
}`;

  const activePath = challenge.proposedPaths[0];
  const pathSteeringBlock =
    activePath || options?.steerInput?.trim()
      ? `\n[FOCUSED PATH & ADDITIONAL USER REQUIREMENTS]\n${
          activePath
            ? `Current Bigger Picture / Focused Path: ${activePath.label} — ${activePath.biggerPicture || activePath.summary}\n${
                activePath.openQuestions?.length
                  ? `Open path questions: ${activePath.openQuestions.join(' | ')}\n`
                  : ''
              }`
            : ''
        }${options?.steerInput?.trim() ? `Extra User Inputs / Requirements to Dig Into: ${options.steerInput.trim()}\n` : ''}`
      : '';

  const userPrompt = `${profileContext}

[ACTIVE THREAD / GOAL]
Title: ${challenge.title}
Category: ${challenge.kind}
User's initial problem statement: ${challenge.initialContext}

[RESOLVED BUBBLE HISTORY]
${resolvedHistory || '(None yet — this is the first reasoning bubble.)'}
${pathSteeringBlock}
${escalationNotes ? `[SYNTHESIZED EXTERNAL INSIGHTS]\n${escalationNotes}\n` : ''}
[LOCAL VS. LIVE/CLOUD HANDOFF CHECK]
- Can you handle everything needed locally right now from my profile and general knowledge? If yes, set "canHandleLocally": true and "suggestEscalation": false.
- Does this thread involve live traffic/commute windows, nearby food/clothing/store availability or offers, hospitals/doctor availability, shows/events, or real-time schedules? If yes, proactively offer "suggestedProvider": "gemini" with a natural "handoffPromptHint" and concise zero-PII "escalationItems".
- Does this thread require heavy multi-variable computation or deep cloud analytical lift beyond a local laptop model? If yes, proactively offer "suggestedProvider": "claude" with a natural "handoffPromptHint" and zero-PII "escalationItems".

Return your capability assessment and next conversational reasoning bubble.`;

  const startedAt = Date.now();
  const parsed = await callLocalChatJson<{
    canHandleLocally?: boolean;
    capabilityReasoning?: string;
    question: string;
    rationale: string;
    options?: string[];
    workarounds?: string[];
    clarityReady?: boolean;
    suggestEscalation?: boolean;
    suggestedProvider?: string;
    suggestedProviderReason?: string;
    handoffPromptHint?: string;
    escalationReason?: string;
    escalationItems?: string[];
  }>(config, systemPrompt, userPrompt, options?.signal);
  const thinkingDurationSeconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));

  const escalationItems = Array.isArray(parsed.escalationItems)
    ? parsed.escalationItems.filter((item) => typeof item === 'string' && item.trim()).map((s) => s.trim())
    : [];
  const suggestEscalation = Boolean(parsed.suggestEscalation) || parsed.canHandleLocally === false;
  const canHandleLocally = parsed.canHandleLocally !== undefined ? Boolean(parsed.canHandleLocally) : !suggestEscalation;
  const suggestedProvider =
    parsed.suggestedProvider === 'gemini' || parsed.suggestedProvider === 'claude'
      ? parsed.suggestedProvider
      : undefined;

  return {
    id: `bubble-${Date.now()}`,
    question: parsed.question || 'What is the most critical dependency blocking your first step?',
    rationale: parsed.rationale || 'Clarifying your main blocker helps sequence realistic workarounds.',
    options: Array.isArray(parsed.options) ? parsed.options.slice(0, 5) : [],
    workarounds: Array.isArray(parsed.workarounds) ? parsed.workarounds.slice(0, 4) : [],
    answer: '',
    resolved: false,
    suggestEscalation,
    escalationReason: parsed.escalationReason,
    capabilityAssessment: {
      canHandleLocally,
      reasoning:
        parsed.capabilityReasoning?.trim() ||
        (suggestEscalation
          ? parsed.escalationReason?.trim() ||
            'Live external data or heavier cloud analysis could sharpen this step.'
          : 'Handled locally using your encrypted profile context. No external handoff needed right now.'),
      escalationItems: suggestEscalation ? escalationItems : [],
      suggestedProvider: suggestEscalation ? suggestedProvider : undefined,
      suggestedProviderReason: suggestEscalation
        ? parsed.suggestedProviderReason?.trim() || undefined
        : undefined,
      handoffPromptHint: suggestEscalation
        ? parsed.handoffPromptHint?.trim() || undefined
        : undefined,
    },
    thinkingDurationSeconds,
    source: 'local',
    createdAt: new Date().toISOString(),
  };
}

export async function proposeSolutionPaths(
  config: LocalLlmConfig,
  profile: ProfileDraftState,
  challenge: ChallengeItem,
  runtimeContext?: ProfileRuntimeContext,
  options?: {
    extraInput?: string;
    previousPath?: SolutionPathOption;
    signal?: AbortSignal;
  },
): Promise<SolutionPathOption[]> {
  const profileContext = buildPrivateLocalPromptContext(profile, runtimeContext);
  const resolvedHistory = challenge.bubbles
    .filter((b) => b.resolved)
    .map(
      (b, idx) =>
        `Step ${idx + 1}: Q: "${b.question}" -> A: "${b.answer}"${
          b.chosenWorkaround ? ` (Workaround: ${b.chosenWorkaround})` : ''
        }`,
    )
    .join('\n');

  const escalationNotes = challenge.escalationHistory
    .map((e) => `External (${e.provider}): ${e.consolidatedSummary ?? e.responseText.slice(0, 800)}`)
    .join('\n');

  const prevPath = options?.previousPath ?? challenge.proposedPaths[0];
  const extraInput = options?.extraInput?.trim() ?? '';
  const priorRefinements = (prevPath?.refinementNotes ?? [])
    .map((note, idx) => `- Refinement #${idx + 1}: ${note.input}`)
    .join('\n');

  const systemPrompt = `You are Fresh Breath's Private Local Planner.
Synthesize the user's decrypted profile, resolved bubble answers, any external insights, and any NEW extra inputs/requirements from the user into ONE wider, clearer, well-explored focused path.

YOUR JOB WHEN WIDENING / EXPLORING THIS PATH:
1. "biggerPicture": Zoom out (go up one level) to show the cohesive bigger picture—how all requirements, constraints, and sequence fit together cleanly.
2. "summary": Concrete strategy tailored to their profile, bubbles, and any extra requirements added.
3. "openQuestions": List 1 to 3 targeted follow-up questions that could further clarify uncertainties or resolve edge cases if the user wants to dig back into bubbles.
4. "needsExternalSynthesis": Set to true ONLY if the user's extra inputs or path gaps genuinely require external synthesis—either LIVE real-world lookup (suggest "gemini") or HEAVY multi-variable cloud analytical optimization (suggest "claude"). Otherwise set to false.
5. "synthesisRecommendation": Clear 1-2 sentence explanation of what external synthesis is recommended and why (only when needsExternalSynthesis is true).

Respond ONLY with valid JSON matching:
{
  "paths": [
    {
      "id": "path-1",
      "label": "Clear Focused Path Title",
      "biggerPicture": "2-4 sentence zoomed-out view connecting all moving parts, requirements, and clarity",
      "summary": "Thorough 3-4 sentence execution strategy tailored to their profile, resolved answers, and extra inputs",
      "timeline": "e.g. 2–3 weeks",
      "effortLevel": "Low" | "Balanced" | "Intensive",
      "tradeOffs": ["3-5 clear considerations, dependencies, and widened scope points"],
      "workarounds": ["2-3 built-in fallback workarounds if a step is blocked"],
      "openQuestions": ["1 to 3 crisp follow-up questions to resolve remaining gaps if digging deeper"],
      "needsExternalSynthesis": boolean,
      "suggestedProvider": "gemini" | "claude",
      "synthesisRecommendation": "string — why external Gemini or Claude synthesis helps here (only if needsExternalSynthesis is true)"
    }
  ]
}`;

  const userPrompt = `${profileContext}

[CHALLENGE]
${challenge.title}: ${challenge.initialContext}

[RESOLVED BUBBLES]
${resolvedHistory || 'No follow-up bubbles answered yet.'}

${prevPath ? `[EXISTING FOCUSED PATH BEING WIDENED]\nTitle: ${prevPath.label}\nBigger Picture: ${prevPath.biggerPicture || prevPath.summary}\nConsiderations: ${prevPath.tradeOffs.join('; ')}\n` : ''}
${priorRefinements ? `[EARLIER EXTRA INPUTS ADDED BY USER]\n${priorRefinements}\n` : ''}
${extraInput ? `[NEW EXTRA INPUT / REQUIREMENTS JUST PROVIDED BY USER]\n${extraInput}\n` : ''}
${escalationNotes ? `[EXTERNAL INSIGHTS]\n${escalationNotes}\n` : ''}
Explore ONE wider, clearer focused solution path, zoom out to give the bigger picture, surface any follow-up questions, and honestly flag if external Gemini/Claude synthesis is needed.`;

  const parsed = await callLocalChatJson<{
    paths: Array<
      Partial<SolutionPathOption> & {
        suggestedProvider?: string;
      }
    >;
  }>(config, systemPrompt, userPrompt, options?.signal);

  const cleanStrings = (arr: unknown) =>
    Array.isArray(arr)
      ? arr.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((s) => s.trim())
      : [];

  const nextRefinements = [
    ...(prevPath?.refinementNotes ?? []),
    ...(extraInput ? [{ input: extraInput, createdAt: new Date().toISOString() }] : []),
  ];

  return (parsed.paths ?? []).slice(0, 1).map((p, i) => {
    const needsSynthesis = Boolean(p.needsExternalSynthesis);
    const provider =
      p.suggestedProvider === 'claude' || p.suggestedProvider === 'gemini'
        ? p.suggestedProvider
        : undefined;
    return {
      id: prevPath?.id || p.id || `path-${i + 1}`,
      label: p.label || 'Focused Recommended Path',
      biggerPicture: typeof p.biggerPicture === 'string' && p.biggerPicture.trim() ? p.biggerPicture.trim() : undefined,
      summary: p.summary || '',
      timeline: p.timeline || 'Flexible',
      effortLevel: p.effortLevel === 'Low' || p.effortLevel === 'Intensive' ? p.effortLevel : 'Balanced',
      tradeOffs: cleanStrings(p.tradeOffs),
      workarounds: cleanStrings(p.workarounds),
      openQuestions: cleanStrings(p.openQuestions).slice(0, 4),
      needsExternalSynthesis: needsSynthesis,
      suggestedProvider: needsSynthesis ? provider : undefined,
      synthesisRecommendation:
        needsSynthesis && typeof p.synthesisRecommendation === 'string' && p.synthesisRecommendation.trim()
          ? p.synthesisRecommendation.trim()
          : undefined,
      refinementNotes: nextRefinements.length > 0 ? nextRefinements : undefined,
    };
  });
}

export async function buildTaskBlueprintForPath(
  config: LocalLlmConfig,
  profile: ProfileDraftState,
  challenge: ChallengeItem,
  chosenPath: SolutionPathOption,
  runtimeContext?: ProfileRuntimeContext,
  signal?: AbortSignal,
): Promise<ActionTask[]> {
  const profileContext = buildPrivateLocalPromptContext(profile, runtimeContext);
  const resolvedHistory = challenge.bubbles
    .filter((b) => b.resolved)
    .map((b) => `Q: ${b.question} -> A: ${b.answer}`)
    .join('\n');

  const systemPrompt = `You are Fresh Breath's Private Execution Architect.
Break the chosen solution path into concrete, sequential Daily Focus events/tasks. Crucially, for EACH AND EVERY task, provide:
- "takeCareOf": what needs to be taken care of (documents, dependencies, checks)
- "dos": clear Do's
- "donts": clear Don'ts / pitfalls to avoid
- "howToSteps": explicit step-by-step instructions grounded in their real-world profile (rent, vehicles, Aadhaar/Bank/PAN anchors, family support, schedule).
Respond ONLY with valid JSON:
{
  "tasks": [
    {
      "title": "Actionable event/task title",
      "phase": "e.g. Phase 1 · Preparation",
      "eventWhen": "e.g. Today · Morning or This Week",
      "priority": "high" | "medium" | "low",
      "estimatedTime": "e.g. 45 mins",
      "takeCareOf": ["Thing to check or prepare 1", "Thing 2"],
      "dos": ["Do 1", "Do 2"],
      "donts": ["Don't 1", "Don't 2"],
      "howToSteps": ["Step 1...", "Step 2...", "Step 3..."],
      "workaroundNote": "Practical fallback if blocked",
      "dailyFocus": boolean
    }
  ]
}`;

  const extraInputsText =
    chosenPath.refinementNotes && chosenPath.refinementNotes.length > 0
      ? `\nExtra Requirements Added:\n${chosenPath.refinementNotes.map((n) => `- ${n.input}`).join('\n')}`
      : '';

  const userPrompt = `${profileContext}

[CHALLENGE]
${challenge.title}: ${challenge.initialContext}

[RESOLVED ANSWERS]
${resolvedHistory || 'None'}

[CHOSEN PATH]
${chosenPath.label} (${chosenPath.timeline}): ${chosenPath.biggerPicture ? `${chosenPath.biggerPicture}\n` : ''}${chosenPath.summary}${extraInputsText}

Generate 5 to 9 actionable events/tasks with "takeCareOf", "dos", "donts", and clear "howToSteps" for every single task.`;

  const parsed = await callLocalChatJson<{ tasks: Array<Partial<ActionTask>> }>(
    config,
    systemPrompt,
    userPrompt,
    signal,
  );

  const cleanList = (arr: unknown) =>
    Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((s) => s.trim()) : [];

  return (parsed.tasks ?? []).map((t, idx) => ({
    id: `task-${Date.now()}-${idx}`,
    title: t.title || `Task ${idx + 1}`,
    phase: t.phase || 'Execution',
    eventWhen: typeof t.eventWhen === 'string' && t.eventWhen.trim() ? t.eventWhen.trim() : 'Upcoming Focus',
    priority: t.priority === 'high' || t.priority === 'low' ? t.priority : 'medium',
    estimatedTime: t.estimatedTime || '30 mins',
    takeCareOf: cleanList(t.takeCareOf),
    dos: cleanList(t.dos),
    donts: cleanList(t.donts),
    howToSteps: Array.isArray(t.howToSteps) && t.howToSteps.length > 0 ? t.howToSteps : ['Review task details and execute step-by-step.'],
    workaroundNote: t.workaroundNote || '',
    completed: false,
    dailyFocus: idx < 3 ? true : Boolean(t.dailyFocus),
  }));
}

export function buildFullThreadContextSummary(challenge: ChallengeItem): string {
  const parts: string[] = [
    `Goal / Challenge: ${challenge.title} (${challenge.kind})`,
    `Initial Situation: ${challenge.initialContext}`,
  ];

  const resolved = challenge.bubbles.filter((b) => b.resolved);
  if (resolved.length > 0) {
    parts.push(
      'Resolved Reasoning Bubbles:\n' +
        resolved
          .map(
            (b, i) =>
              `- Bubble ${i + 1}: Q: "${b.question}" | Answer: "${b.answer}"${
                b.chosenWorkaround ? ` | Workaround: "${b.chosenWorkaround}"` : ''
              }`,
          )
          .join('\n'),
    );
  }

  const openBubbles = challenge.bubbles.filter((b) => !b.resolved);
  if (openBubbles.length > 0) {
    parts.push(
      'Current Open Question:\n' +
        openBubbles
          .map((b) => `- "${b.question}" (Why: ${b.rationale})`)
          .join('\n'),
    );
  }

  if (challenge.proposedPaths.length > 0) {
    const selected = challenge.proposedPaths.find((p) => p.id === challenge.selectedPathId);
    parts.push(
      'Solution Paths:\n' +
        challenge.proposedPaths
          .map(
            (p) =>
              `- ${p.label} (${p.timeline}, ${p.effortLevel})${
                selected?.id === p.id ? ' [SELECTED]' : ''
              }: ${p.biggerPicture ? `${p.biggerPicture} ` : ''}${p.summary}${
                p.refinementNotes?.length
                  ? ` | Extra inputs: ${p.refinementNotes.map((n) => n.input).join('; ')}`
                  : ''
              }`,
          )
          .join('\n'),
    );
  }

  if (challenge.tasks.length > 0) {
    parts.push(
      'Current Tasks:\n' +
        challenge.tasks
          .slice(0, 10)
          .map((t) => `- [${t.completed ? 'x' : ' '}] ${t.title}`)
          .join('\n'),
    );
  }

  if (challenge.escalationHistory.length > 0) {
    parts.push(
      'Prior External Escalations:\n' +
        challenge.escalationHistory
          .map(
            (e, idx) =>
              `- Escalation ${idx + 1} (${e.provider}): ${e.consolidatedSummary ?? e.literalPrompt.slice(0, 200)}`,
          )
          .join('\n'),
    );
  }

  return parts.join('\n\n');
}

export async function draftSanitizedEscalationLocally(
  config: LocalLlmConfig,
  profile: ProfileDraftState,
  challenge: ChallengeItem,
  specificQuestion: string,
  options: { includeLiveLocations?: boolean } = {},
): Promise<{
  whyEscalate: string;
  sanitizedPrompt: string;
  redactedFields: string[];
}> {
  const { includeLiveLocations = true } = options;
  const profileContext = buildPrivateLocalPromptContext(profile);
  const fullThreadContext = buildFullThreadContextSummary(challenge);

  const locationRule = includeLiveLocations
    ? '- KEEP public city, town, state, and route/place names (e.g., Varanasi, Kumudipundi, Chennai) so the outbound provider has real-world geographic context.'
    : '- Generalize city/town names into broad regional descriptions without naming exact cities.';

  const systemPrompt = `You are Fresh Breath's Privacy Wall & Escalation Architect running inside the user's Local Private LLM.
Your job is to inspect the active thread and the user's private profile, explain concisely WHY handing off to an external provider (Google's Gemini for real-time data/availability or Anthropic's Claude for heavy analytical compute) helps right now, and draft a FOCUSED, MINIMAL, ZERO-PII outbound prompt.

CRITICAL MINIMALISM & ZERO-PII RULES:
- Do NOT dump the user's private profile, backstory, or personal reasons for the trip/purchase/appointment.
- Distill ONLY the clean external question needed:
  - For commute/traffic: ask strictly for best routes/modes between origin and destination in the exact time window considering current live traffic.
  - For shopping/food/clothing/offers/medical/shows: ask strictly about live availability, offers, store options, doctor/clinic availability, or show timings at those public locations.
  - For heavy cloud compute (Claude): state only anonymized variables, constraints, and the analytical problem to optimize.
- STRICTLY REMOVE or GENERALIZE: Names, aliases, exact salary, exact rent/deposit figures, sibling/family counts, employer names, health notes, exact street home addresses, and personal document numbers.
${locationRule}
Respond ONLY with valid JSON:
{
  "whyEscalate": "1-2 short sentences explaining what real-time lookup or heavy computation this handoff will fetch",
  "sanitizedPrompt": "The clean, concise, zero-PII outbound query ready to review and send",
  "redactedFields": ["List of personal/sensitive items stripped or kept private locally"]
}`;

  const userPrompt = `${profileContext}

[ENTIRE ACTIVE THREAD CONTEXT]
${fullThreadContext}

[USER STEERING / SPECIFIC QUERY TO HAND OFF]
${specificQuestion.trim() || 'Extract ONLY the specific real-time lookup (traffic/commute, food/clothing/store availability, doctor/hospital availability, or shows/events) or heavy anonymized analytical problem, keeping zero PII.'}

Explain briefly why to hand off and draft the cleanest, minimal zero-PII outbound prompt.`;

  const parsed = await callLocalChatJson<{
    whyEscalate?: string;
    sanitizedPrompt: string;
    redactedFields?: string[];
  }>(config, systemPrompt, userPrompt);

  return {
    whyEscalate:
      parsed.whyEscalate?.trim() ||
      'Use an outbound provider across the relevant locations and current real-world constraints in this thread to get concrete, up-to-date options.',
    sanitizedPrompt: parsed.sanitizedPrompt || specificQuestion,
    redactedFields: Array.isArray(parsed.redactedFields) ? parsed.redactedFields : [],
  };
}

export async function prepareEscalationDraftLocally(
  config: LocalLlmConfig,
  profile: ProfileDraftState,
  challenge: ChallengeItem,
  steerNote: string,
  cacheKey: string,
  options: { includeLiveLocations?: boolean } = {},
): Promise<PreparedEscalationDraft> {
  const { includeLiveLocations = true } = options;
  const startedAt = Date.now();
  const threadSummary = buildFullThreadContextSummary(challenge);

  try {
    const drafted = await draftSanitizedEscalationLocally(
      config,
      profile,
      challenge,
      steerNote,
      { includeLiveLocations },
    );
    return {
      cacheKey,
      whyEscalate: drafted.whyEscalate,
      sanitizedPrompt: drafted.sanitizedPrompt,
      redactedFields: drafted.redactedFields,
      includeLiveLocations,
      notice: null,
      durationSeconds: Math.max(1, Math.round((Date.now() - startedAt) / 1000)),
    };
  } catch (err) {
    const fallback = buildScrubbedEscalationDraft(profile, {
      includeLiveLocations,
      threadSummary,
    });
    const steerPrefix = steerNote.trim() ? `Question / Focus:\n${steerNote.trim()}\n\n` : '';
    return {
      cacheKey,
      whyEscalate: includeLiveLocations
        ? "Synthesized the full thread context while keeping public city/location names so the selected outbound provider (Google's Gemini or Anthropic's Claude) can provide accurate route, rule, and analytical guidance."
        : 'Synthesized the full thread context with city names generalized into broad regional tiers.',
      sanitizedPrompt: `${steerPrefix}${fallback.promptText}`,
      redactedFields: fallback.redactions.map((r) => `${r.field}: ${r.action}`),
      includeLiveLocations,
      notice: `${err instanceof Error ? err.message : 'Local Private LLM is offline.'} Built the PII-scrubbed prompt from your full thread locally so you can review, edit, approve, and unlock with your 6-digit Authenticator code before anything goes outbound.`,
      durationSeconds: Math.max(1, Math.round((Date.now() - startedAt) / 1000)),
    };
  }
}

export async function consolidateSuperiorResponseLocally(
  config: LocalLlmConfig,
  profile: ProfileDraftState,
  challenge: ChallengeItem,
  escalation: EscalationRecord,
  runtimeContext?: ProfileRuntimeContext,
): Promise<{
  consolidatedSummary: string;
  followUpBubble: ReasoningBubble;
}> {
  const profileContext = buildPrivateLocalPromptContext(profile, runtimeContext);

  const providerName =
    escalation.provider === 'gemini' ? "Google's Gemini" : "Anthropic's Claude";

  const systemPrompt = `You are Fresh Breath's Local Private LLM receiving an answer back from ${providerName}.
Your job is to synthesize ${providerName}'s general/live response PRIVATELY with the user's encrypted local profile (budget, vehicles, family context, schedule, preferences) and active Fresh Breath thread so it feels tailored directly to their context—without dumping raw log formatting.
Create:
1. A clear, context-tailored synthesis ("consolidatedSummary") written in their personal context
2. One actionable follow-up reasoning bubble ("followUpBubble") so they can go deeper right away.
Respond ONLY with valid JSON:
{
  "consolidatedSummary": "2-4 sentences synthesizing the external answer directly into the user's personal profile and active thread context",
  "question": "Follow-up bubble question building on this newly synthesized insight",
  "rationale": "Why this next decision matters now",
  "options": ["3-4 clickable choices"],
  "workarounds": ["2 practical workarounds"],
  "clarityReady": boolean
}`;

  const userPrompt = `${profileContext}

[CHALLENGE]
${challenge.title}: ${challenge.initialContext}

[OUTBOUND ANONYMOUS PROMPT SENT]
${escalation.literalPrompt}

[${providerName.toUpperCase()} RESPONSE]
${escalation.responseText}

Synthesize privately in the user's Fresh Breath context and return the next reasoning bubble.`;

  const startedAt = Date.now();
  const parsed = await callLocalChatJson<{
    consolidatedSummary: string;
    question: string;
    rationale: string;
    options?: string[];
    workarounds?: string[];
    clarityReady?: boolean;
  }>(config, systemPrompt, userPrompt);
  const thinkingDurationSeconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));

  return {
    consolidatedSummary:
      parsed.consolidatedSummary ||
      `Synthesized ${providerName}'s guidance into your private local thread context.`,
    followUpBubble: {
      id: `bubble-${Date.now()}`,
      question: parsed.question || 'Based on this synthesized view, how would you like to proceed?',
      rationale: parsed.rationale || 'Combining external insights privately with your personal context.',
      options: Array.isArray(parsed.options) ? parsed.options : [],
      workarounds: Array.isArray(parsed.workarounds) ? parsed.workarounds : [],
      answer: '',
      resolved: false,
      capabilityAssessment: {
        canHandleLocally: true,
        reasoning: `Synthesized ${providerName} insights locally with your private context.`,
        escalationItems: [],
      },
      thinkingDurationSeconds,
      source: 'consolidated',
      createdAt: new Date().toISOString(),
    },
  };
}

export interface CustomFactUpdateItem {
  id: string;
  section: string;
  label: string;
  previousValue: string;
  value: string;
  privacyPolicy: PrivacyPolicy;
}

export interface ParsedProfileUpgrade {
  summary: string;
  matchedSections: string[];
  maintenanceNote: string;
  answerUpdates: Record<string, AnswerValue>;
  updatedCustomFacts: CustomFactUpdateItem[];
  newCustomFacts: CustomProfileFact[];
  notice?: string | null;
}

const MULTI_TOPIC_TEXT_FIELDS = new Set([
  'eating_habits',
  'sleeping_quality',
  'health_climate_notes',
  'places_lived',
  'financial_commitments',
]);

function splitClauses(value: string): string[] {
  return value
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function mergeVaultTextField(
  existingRaw: string,
  incomingClause: string,
  aspectPattern?: RegExp,
): string {
  const cleanIncoming = incomingClause.trim().replace(/[.;]+$/, '').trim();
  if (!cleanIncoming) return existingRaw.trim();
  const cleanExisting = existingRaw.trim();
  if (!cleanExisting) return cleanIncoming;

  const existingClauses = splitClauses(cleanExisting);
  const incomingLower = cleanIncoming.toLowerCase();

  // If the exact clause is already captured, keep cleanly
  if (existingClauses.some((c) => c.toLowerCase() === incomingLower)) {
    return cleanExisting;
  }

  if (aspectPattern) {
    let replaced = false;
    const updated = existingClauses.map((clause) => {
      if (!replaced && aspectPattern.test(clause.toLowerCase())) {
        replaced = true;
        return cleanIncoming;
      }
      return clause;
    });
    if (replaced) {
      return updated.join('; ');
    }
  }

  return `${existingClauses.join('; ')}; ${cleanIncoming}`;
}

function reconcileLlmAnswerMaintenance(
  questionId: string,
  currentVal: AnswerValue | undefined,
  llmNextVal: AnswerValue,
): AnswerValue {
  if (!MULTI_TOPIC_TEXT_FIELDS.has(questionId)) return llmNextVal;
  if (typeof llmNextVal !== 'string') return llmNextVal;

  const prevStr = formatAnswerValue(currentVal);
  if (!prevStr) return llmNextVal.trim();

  const nextStr = llmNextVal.trim();
  if (!nextStr) return prevStr;

  const prevClauses = splitClauses(prevStr);
  const nextLower = nextStr.toLowerCase();

  // Preserve unrelated prior clauses if a smaller local model accidentally omitted them
  const preservedUnrelated = prevClauses.filter((clause) => {
    const clauseWords = clause
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);
    if (clauseWords.length === 0) return false;
    const overlapCount = clauseWords.filter((w) => nextLower.includes(w)).length;
    return overlapCount === 0;
  });

  if (preservedUnrelated.length === 0) {
    return nextStr;
  }

  return `${preservedUnrelated.join('; ')}; ${nextStr}`;
}

function extractRequestClauses(text: string): string[] {
  const normalized = text
    .replace(/\band also\b/gi, ';')
    .replace(/\balso\b/gi, ';')
    .replace(/[\n;]+/g, ';')
    .replace(/\.\s+(?=[A-Za-z])/g, ';');
  const rawParts = normalized
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean);
  return rawParts.length > 0 ? rawParts : [text.trim()];
}

function inferAutoCategorizedProfileUpgrade(
  currentProfile: ProfileDraftState,
  upgradeRequestText: string,
  notice: string | null = null,
): ParsedProfileUpgrade {
  const clauses = extractRequestClauses(upgradeRequestText);
  const answerUpdates: Record<string, AnswerValue> = {};
  const workingCustom = currentProfile.customFacts.map((f) => ({ ...f }));
  const updatedFactMap = new Map<string, CustomFactUpdateItem>();
  const newCustomFacts: CustomProfileFact[] = [];
  const matchedSections = new Set<string>();
  const maintenanceActions: string[] = [];

  const sectionTitleById = new Map(PROFILE_SECTIONS.map((s) => [s.id, s.title]));
  const questionById = new Map(PROFILE_QUESTIONS.map((q) => [q.id, q]));

  const getWorkingAnswer = (qId: string): string => {
    if (answerUpdates[qId] !== undefined) {
      return formatAnswerValue(answerUpdates[qId]);
    }
    return formatAnswerValue(currentProfile.answers[qId]);
  };

  const applyFieldMerge = (
    qId: string,
    formattedClause: string,
    aspectPattern: RegExp | undefined,
    actionDesc: string,
  ) => {
    const prev = getWorkingAnswer(qId);
    const merged = mergeVaultTextField(prev, formattedClause, aspectPattern);
    if (merged !== prev) {
      answerUpdates[qId] = merged;
      const q = questionById.get(qId);
      const secTitle = q ? sectionTitleById.get(q.section) : undefined;
      if (secTitle) matchedSections.add(secTitle);
      maintenanceActions.push(actionDesc);
    }
  };

  const upsertMatchingCustomFact = (
    matchPattern: RegExp,
    targetSection: string,
    targetLabel: string,
    newValue: string,
    aspectPattern: RegExp | undefined,
    createIfMissing: boolean,
  ) => {
    matchedSections.add(targetSection);
    const existingIdx = workingCustom.findIndex(
      (f) =>
        matchPattern.test(`${f.section ?? ''} ${f.label} ${f.value}`.toLowerCase()) ||
        ((f.section ?? '').trim().toLowerCase() === targetSection.toLowerCase() &&
          f.label.trim().toLowerCase() === targetLabel.toLowerCase()),
    );

    if (existingIdx !== -1) {
      const target = workingCustom[existingIdx];
      const originalSnapshot = currentProfile.customFacts.find((f) => f.id === target.id);
      const mergedVal = mergeVaultTextField(target.value, newValue, aspectPattern);
      workingCustom[existingIdx] = { ...target, value: mergedVal };
      updatedFactMap.set(target.id, {
        id: target.id,
        section: target.section || targetSection,
        label: target.label,
        previousValue: originalSnapshot?.value ?? target.value,
        value: mergedVal,
        privacyPolicy: target.privacyPolicy,
      });
      maintenanceActions.push(`Updated existing "${target.label}" under ${target.section || targetSection}`);
      return;
    }

    if (createIfMissing) {
      const pendingNewIdx = newCustomFacts.findIndex(
        (f) =>
          (f.section || '').toLowerCase() === targetSection.toLowerCase() &&
          f.label.toLowerCase() === targetLabel.toLowerCase(),
      );
      if (pendingNewIdx !== -1) {
        newCustomFacts[pendingNewIdx] = {
          ...newCustomFacts[pendingNewIdx],
          value: mergeVaultTextField(newCustomFacts[pendingNewIdx].value, newValue, aspectPattern),
        };
      } else {
        newCustomFacts.push({
          id: `custom-${Date.now()}-${newCustomFacts.length}`,
          section: targetSection,
          label: targetLabel,
          value: newValue,
          privacyPolicy: 'private_only',
        });
        maintenanceActions.push(`Added "${targetLabel}" under ${targetSection}`);
      }
    }
  };

  for (const rawClause of clauses) {
    const clause = rawClause.trim();
    if (!clause) continue;
    const lower = clause.toLowerCase();
    let handled = false;

    // 1. Water / Hydration intake -> matches Eating Habits AND Health & Climate (+ any hydration custom facts)
    if (
      /\b(water|hydration|hydrate|dehydrated|fluid|fluids|liters|litres|glasses)\b/.test(lower) ||
      (/\bintaker\b/.test(lower) && /\bwater\b/.test(lower))
    ) {
      const waterPattern = /\b(water|hydration|hydrate|dehydrated|fluid|liters|litres)\b/i;
      const isPoor = /\b(poor|low|less|little|rarely|forget|hardly|bad|weak|insufficient)\b/.test(lower);
      const isGood = /\b(good|great|high|strong|plenty|well|enough|3l|4l|2l)\b/.test(lower);
      const normalizedEatingNote = isPoor
        ? `Low daily water intake (${clause})`
        : isGood
          ? `Good daily water intake (${clause})`
          : clause;
      const normalizedHealthNote = isPoor
        ? 'Hydration habit: low water intake (needs daily hydration reminders during travel/heat)'
        : isGood
          ? 'Hydration habit: consistent daily water intake'
          : `Hydration note: ${clause}`;

      applyFieldMerge(
        'eating_habits',
        normalizedEatingNote,
        waterPattern,
        'Merged hydration detail into Eating Habits (Q19)',
      );
      applyFieldMerge(
        'health_climate_notes',
        normalizedHealthNote,
        waterPattern,
        'Updated Health & Climate notes (Q18) with hydration context',
      );
      upsertMatchingCustomFact(
        waterPattern,
        'Health, Habits & Climate',
        'Hydration Habit',
        normalizedEatingNote,
        waterPattern,
        false,
      );
      handled = true;
    }

    // 2. Protein / Macronutrients / Nutrition -> matches Eating Habits AND Fitness & Daily Routine
    if (
      /\b(protein|macros|macronutrient|carbs|carbohydrate|fiber|fibre|vitamin|vitamins|iron|calcium|omega|creatine|supplement|nutrition)\b/.test(
        lower,
      )
    ) {
      const proteinPattern = /\b(protein|macros|macronutrient|nutrition|supplement)\b/i;
      const isGood = /\b(good|very good|high|strong|plenty|rich|adequate|sufficient|great)\b/.test(lower);
      const isLow = /\b(poor|low|deficient|lacking|little|insufficient|weak)\b/.test(lower);
      const normalizedProteinNote = isGood
        ? `Strong daily protein intake (${clause})`
        : isLow
          ? `Low daily protein intake (${clause})`
          : clause;

      applyFieldMerge(
        'eating_habits',
        normalizedProteinNote,
        proteinPattern,
        'Merged protein/nutrition detail into Eating Habits (Q19)',
      );
      upsertMatchingCustomFact(
        /\b(protein|nutrition|macro|fitness|workout|diet)\b/i,
        'Fitness & Daily Routine',
        'Nutrition & Protein Intake',
        normalizedProteinNote,
        proteinPattern,
        true,
      );
      handled = true;
    }

    // 3. General Eating Habits / Diet / Meals
    if (
      /\b(vegetarian|vegan|non-veg|non veg|eggetarian|pescatarian|diet|eat|eating|food|meal|meals|breakfast|lunch|dinner|fasting|gluten|lactose|caffeine|tea|coffee|sugar|spicy|oily)\b/.test(
        lower,
      )
    ) {
      const dietPattern = /\b(vegetarian|vegan|non-veg|non veg|eggetarian|pescatarian|home-cooked|diet)\b/i;
      applyFieldMerge(
        'eating_habits',
        clause,
        dietPattern,
        'Updated dietary preference in Eating Habits (Q19) while preserving existing habits',
      );
      handled = true;
    }

    // 4. Sleeping Quality / Rest
    if (
      /\b(sleep|sleeping|bedtime|wake up|waking|insomnia|nap|naps|snoring|snore|night owl|early bird|rest|mattress|pillow|hours of sleep)\b/.test(
        lower,
      )
    ) {
      const sleepPattern = /\b(sleep|bedtime|wake|insomnia|hours)\b/i;
      applyFieldMerge(
        'sleeping_quality',
        clause,
        sleepPattern,
        'Updated Sleeping Quality (Q20) while preserving existing rest context',
      );
      upsertMatchingCustomFact(
        /\b(sleep|rest|bedtime|insomnia)\b/i,
        'Health, Habits & Climate',
        'Sleep Routine',
        clause,
        sleepPattern,
        false,
      );
      handled = true;
    }

    // 5. Health & Climate Sensitivities
    if (
      /\b(dust|humid|humidity|heat|cold|allergy|allergies|asthma|migraine|back pain|knee|health|medical|bp|blood pressure|diabetes|thyroid|sinus)\b/.test(
        lower,
      )
    ) {
      applyFieldMerge(
        'health_climate_notes',
        clause,
        undefined,
        'Updated Health & Climate notes (Q18)',
      );
      handled = true;
    }

    // 6. Fitness & Daily Routine
    if (
      /\b(gym|workout|exercise|run|running|walk|walking|yoga|meditation|fitness|sport|swim|steps|cardio|strength)\b/.test(
        lower,
      )
    ) {
      upsertMatchingCustomFact(
        /\b(gym|workout|exercise|yoga|fitness|routine)\b/i,
        'Fitness & Daily Routine',
        'Exercise & Daily Routine',
        clause,
        /\b(gym|workout|exercise|yoga|run|walk|cardio)\b/i,
        true,
      );
      handled = true;
    }

    if (handled) continue;

    // 7. Match against any existing Custom Facts by section/label/value keywords
    const clauseKeywords = lower.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
    const matchedFact = workingCustom.find((fact) => {
      const hay = `${fact.section ?? ''} ${fact.label} ${fact.value}`.toLowerCase();
      return clauseKeywords.some((kw) => hay.includes(kw));
    });

    if (matchedFact) {
      upsertMatchingCustomFact(
        new RegExp(matchedFact.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
        matchedFact.section || 'Lifestyle & Personal Preferences',
        matchedFact.label,
        clause,
        undefined,
        false,
      );
      continue;
    }

    // 8. Auto-categorize into an appropriate custom section
    let section = 'Lifestyle & Personal Preferences';
    let label = 'Personal Preference';
    if (/\b(hobby|hobbies|music|reading|books|gaming|travel|photography|garden|cook|cooking)\b/.test(lower)) {
      section = 'Hobbies & Interests';
      label = 'Personal Interest';
    } else if (/\b(pet|dog|cat|bird|fish)\b/.test(lower)) {
      section = 'Household & Pets';
      label = 'Pet / Care Detail';
    } else if (/\b(language|languages|speak|tamil|hindi|english|telugu|kannada|malayalam)\b/.test(lower)) {
      section = 'Languages & Communication';
      label = 'Spoken Languages';
    }

    upsertMatchingCustomFact(
      new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
      section,
      label,
      clause,
      undefined,
      true,
    );
  }

  const updatedCustomFacts = Array.from(updatedFactMap.values());
  const sectionList = Array.from(matchedSections);

  return {
    summary:
      sectionList.length > 0
        ? `Matched against ${sectionList.join(', ')} and maintained your existing encrypted vault facts.`
        : 'Categorized and maintained this update in your encrypted vault.',
    matchedSections: sectionList,
    maintenanceNote:
      maintenanceActions.length > 0
        ? maintenanceActions.join(' · ')
        : 'Merged cleanly with existing profile entries without overwriting unrelated facts.',
    answerUpdates,
    updatedCustomFacts,
    newCustomFacts,
    notice,
  };
}

export async function parseProfileUpgradeWithLocalLlm(
  config: LocalLlmConfig,
  currentProfile: ProfileDraftState,
  upgradeRequestText: string,
): Promise<ParsedProfileUpgrade> {
  const fullVaultState = buildFullVaultStateForUpgrade(currentProfile);
  const sectionTitleById = new Map(PROFILE_SECTIONS.map((s) => [s.id, s.title]));
  const questionById = new Map(PROFILE_QUESTIONS.map((q) => [q.id, q]));

  const systemPrompt = `You are Fresh Breath's Local Private Vault Custodian & Profile Maintainer.
You have full visibility into the user's encrypted personal profile vault below (all 5 core sections, all 20 structured fields with their CURRENT values, and all existing custom facts).
The user will abruptly share new information, habits, preferences, or life updates in natural language (for example: "I'm a poor water intaker", "I'm a very good protein intaker", "Actually I sleep 7 hours now", "I eat vegetarian food").

YOUR JOB:
1. READ THE EXISTING VAULT STATE FIRST. Understand what is already written in every section and custom fact.
2. FIND EVERY PLACE IT MATCHES ("where and all it matches"):
   - Determine ALL matching sections and question IDs (for example: water/hydration intake matches "eating_habits" AND "health_climate_notes" under Health, Habits & Climate, plus any hydration/nutrition custom facts; protein intake matches "eating_habits" AND any Fitness/Nutrition custom facts; sleep details match "sleeping_quality"; etc.).
3. MAINTAIN & MERGE — NEVER DESTROY UNRELATED FACTS:
   - When updating a text field that ALREADY contains value(s) (e.g., eating_habits = "Vegetarian food, home-cooked meals"), PRESERVE existing unrelated facts and cleanly merge or update the specific matching aspect (e.g., return "Vegetarian food, home-cooked meals; Low daily water intake").
   - Only replace a previous clause inside a field or custom fact if the new statement specifically corrects or updates that same topic.
4. NEVER ASK PERMISSION OR SAY A SECTION IS NOT COVERED:
   - If the user mentions something that also warrants an existing custom fact update, include its exact "factId" in "updatedCustomFacts".
   - If it introduces a new distinct facet outside existing fields/custom facts, add it to "newCustomFacts" with an accurate human-readable "section" (e.g. "Fitness & Daily Routine", "Eating Habits", "Sleeping Quality", "Hobbies & Interests", etc.).
5. For "multi-select" fields, return the complete updated array of strings. For "group-select" ("document_anchors"), return an object with keys "aadhaar", "bank", and/or "pan".

Respond ONLY with valid JSON matching this schema:
{
  "summary": "1 concise sentence explaining what was matched and updated in the vault",
  "matchedSections": ["Section Name 1", "Section Name 2"],
  "maintenanceNote": "Brief explanation of how existing facts were preserved and merged",
  "answerUpdates": {
    "<question_id>": "maintained & merged string OR string[] OR { aadhaar, bank, pan }"
  },
  "updatedCustomFacts": [
    {
      "factId": "existing factId from EXISTING CUSTOM VAULT FACTS",
      "value": "maintained & updated value"
    }
  ],
  "newCustomFacts": [
    {
      "section": "Section name",
      "label": "Short label",
      "value": "Detail",
      "privacyPolicy": "private_only" | "generalize_on_escalate" | "abstract_safe"
    }
  ]
}`;

  const userPrompt = `[CURRENT STATE OF ENCRYPTED PROFILE VAULT]
${fullVaultState}

[ABRUPT / NATURAL LANGUAGE PROFILE UPDATE FROM USER]
"${upgradeRequestText}"

Inspect the entire vault above, identify every matching section, question ID, and existing custom fact, and return the maintained updates.`;

  let parsed: {
    summary?: string;
    matchedSections?: string[];
    maintenanceNote?: string;
    answerUpdates?: Record<string, AnswerValue>;
    updatedCustomFacts?: Array<{
      factId: string;
      value: string;
    }>;
    newCustomFacts?: Array<{
      section?: string;
      label: string;
      value: string;
      privacyPolicy?: PrivacyPolicy;
    }>;
  };

  try {
    parsed = await callLocalChatJson(config, systemPrompt, userPrompt);
  } catch (err) {
    const reason =
      err instanceof Error ? err.message : 'Local Private LLM unavailable.';
    return inferAutoCategorizedProfileUpgrade(
      currentProfile,
      upgradeRequestText,
      `${reason} Used Fresh Breath's local vault matcher directly in-browser to inspect your current profile, match all relevant sections, and preserve existing facts.`,
    );
  }

  const cleanUpdates: Record<string, AnswerValue> = {};
  const matchedSectionsSet = new Set<string>(
    Array.isArray(parsed.matchedSections)
      ? parsed.matchedSections.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map((s) => s.trim())
      : [],
  );

  if (parsed.answerUpdates && typeof parsed.answerUpdates === 'object') {
    for (const [k, v] of Object.entries(parsed.answerUpdates)) {
      const q = questionById.get(k);
      if (q && v !== undefined && v !== null) {
        cleanUpdates[k] = reconcileLlmAnswerMaintenance(k, currentProfile.answers[k], v);
        const secTitle = sectionTitleById.get(q.section);
        if (secTitle) matchedSectionsSet.add(secTitle);
      }
    }
  }

  const existingById = new Map(currentProfile.customFacts.map((f) => [f.id, f]));
  const updatedCustomFacts: CustomFactUpdateItem[] = [];
  for (const upd of parsed.updatedCustomFacts ?? []) {
    if (!upd || typeof upd.factId !== 'string' || typeof upd.value !== 'string') continue;
    const orig = existingById.get(upd.factId);
    if (!orig || !upd.value.trim()) continue;
    const secName = orig.section?.trim() || 'Additional Personal Facts';
    matchedSectionsSet.add(secName);
    updatedCustomFacts.push({
      id: orig.id,
      section: secName,
      label: orig.label,
      previousValue: orig.value,
      value: upd.value.trim(),
      privacyPolicy: orig.privacyPolicy,
    });
  }

  const cleanCustom: CustomProfileFact[] = [];
  for (const [idx, f] of (parsed.newCustomFacts ?? []).entries()) {
    if (!f || typeof f.label !== 'string' || typeof f.value !== 'string' || !f.label.trim() || !f.value.trim()) {
      continue;
    }
    const secName =
      typeof f.section === 'string' && f.section.trim()
        ? f.section.trim()
        : 'Lifestyle & Personal Preferences';
    const labelTrim = f.label.trim();
    const valTrim = f.value.trim();

    // If the LLM put an existing custom fact into newCustomFacts by label/section, convert it to an in-place maintained update
    const matchingExisting = currentProfile.customFacts.find(
      (ex) =>
        (ex.section?.trim() || '').toLowerCase() === secName.toLowerCase() &&
        ex.label.trim().toLowerCase() === labelTrim.toLowerCase(),
    );
    if (matchingExisting) {
      if (!updatedCustomFacts.some((u) => u.id === matchingExisting.id)) {
        matchedSectionsSet.add(secName);
        updatedCustomFacts.push({
          id: matchingExisting.id,
          section: secName,
          label: matchingExisting.label,
          previousValue: matchingExisting.value,
          value: mergeVaultTextField(matchingExisting.value, valTrim),
          privacyPolicy: matchingExisting.privacyPolicy,
        });
      }
      continue;
    }

    matchedSectionsSet.add(secName);
    cleanCustom.push({
      id: `custom-${Date.now()}-${idx}`,
      section: secName,
      label: labelTrim,
      value: valTrim,
      privacyPolicy: f.privacyPolicy ?? 'private_only',
    });
  }

  // Enrich with any missed vault cross-matches from our deterministic rules if the LLM only updated part of what matches
  const fallbackCheck = inferAutoCategorizedProfileUpgrade(currentProfile, upgradeRequestText, null);
  for (const [qId, fallbackVal] of Object.entries(fallbackCheck.answerUpdates)) {
    if (cleanUpdates[qId] === undefined) {
      cleanUpdates[qId] = fallbackVal;
      const q = questionById.get(qId);
      const secTitle = q ? sectionTitleById.get(q.section) : undefined;
      if (secTitle) matchedSectionsSet.add(secTitle);
    }
  }
  for (const fbFactUpd of fallbackCheck.updatedCustomFacts) {
    if (!updatedCustomFacts.some((u) => u.id === fbFactUpd.id)) {
      updatedCustomFacts.push(fbFactUpd);
      matchedSectionsSet.add(fbFactUpd.section);
    }
  }

  if (
    Object.keys(cleanUpdates).length === 0 &&
    updatedCustomFacts.length === 0 &&
    cleanCustom.length === 0
  ) {
    return fallbackCheck;
  }

  return {
    summary: parsed.summary || 'Matched and maintained your encrypted profile vault.',
    matchedSections: Array.from(matchedSectionsSet),
    maintenanceNote:
      parsed.maintenanceNote?.trim() ||
      'Inspected your existing vault state, preserved unrelated entries, and updated every matching field.',
    answerUpdates: cleanUpdates,
    updatedCustomFacts,
    newCustomFacts: cleanCustom,
    notice: null,
  };
}

export function buildStructuredThreadSummary(challenge: ChallengeItem): ThreadSummaryRecord {
  const items: ThreadSummaryItem[] = [];

  items.push({
    topic: 'Thread Goal & Starting Context',
    discussed: challenge.initialContext,
    agreedOutcome: `Goal: ${challenge.title} (${challenge.kind === 'daily' ? 'Daily Thread' : 'Project Thread'}).`,
  });

  challenge.bubbles.forEach((b, idx) => {
    items.push({
      topic: `Discussion Bubble ${String(idx + 1).padStart(2, '0')}`,
      discussed: b.question,
      agreedOutcome: b.resolved
        ? `${b.answer}${b.chosenWorkaround ? ` · Workaround: ${b.chosenWorkaround}` : ''}`
        : 'Pending answer / open question.',
    });
  });

  challenge.escalationHistory.forEach((esc, idx) => {
    const providerLabel = formatProviderDisplayName(esc.provider);
    items.push({
      topic: `External Lookup #${idx + 1} (${providerLabel})`,
      discussed: esc.literalPrompt.slice(0, 260),
      agreedOutcome: esc.consolidatedSummary ?? esc.responseText.slice(0, 320),
    });
  });

  const selectedPath = challenge.proposedPaths.find((p) => p.id === challenge.selectedPathId);
  if (selectedPath) {
    items.push({
      topic: `Agreed Solution Path: ${selectedPath.label}`,
      discussed: `${selectedPath.summary} (${selectedPath.timeline}, ${selectedPath.effortLevel} effort)`,
      agreedOutcome:
        selectedPath.tradeOffs.length > 0
          ? `Key considerations: ${selectedPath.tradeOffs.join('; ')}`
          : 'Selected as the active execution path.',
    });
  } else if (challenge.proposedPaths.length > 0) {
    items.push({
      topic: 'Proposed Solution Paths',
      discussed: challenge.proposedPaths.map((p) => `${p.label} (${p.timeline})`).join(' | '),
      agreedOutcome: 'Paths proposed; awaiting final path selection.',
    });
  }

  challenge.tasks.forEach((t, idx) => {
    items.push({
      topic: `Action Item ${String(idx + 1).padStart(2, '0')}: ${t.title}`,
      discussed: `${t.phase} · ${t.estimatedTime} · ${t.howToSteps.join(' -> ')}`,
      agreedOutcome: t.completed
        ? 'Completed.'
        : t.workaroundNote
          ? `Pending · Fallback: ${t.workaroundNote}`
          : 'Pending execution.',
    });
  });

  const overallAgreement = selectedPath
    ? `Agreed on "${selectedPath.label}" (${selectedPath.timeline}) for "${challenge.title}" with ${challenge.tasks.length} action item(s) (${challenge.tasks.filter((t) => t.completed).length} completed) across ${challenge.bubbles.filter((b) => b.resolved).length} resolved discussion bubble(s).`
    : `Discussed "${challenge.title}" across ${challenge.bubbles.filter((b) => b.resolved).length} resolved bubble(s) and ${challenge.escalationHistory.length} external escalation(s).`;

  return {
    overallAgreement,
    items,
    generatedBy: 'structured',
    updatedAt: new Date().toISOString(),
  };
}

export async function generateThreadSummaryLocally(
  config: LocalLlmConfig,
  profile: ProfileDraftState,
  challenge: ChallengeItem,
  runtimeContext?: ProfileRuntimeContext,
  signal?: AbortSignal,
): Promise<ThreadSummaryRecord> {
  const profileContext = buildPrivateLocalPromptContext(profile, runtimeContext);
  const fullThreadContext = buildFullThreadContextSummary(challenge);

  const systemPrompt = `You are Fresh Breath's Local Private Thread Summarizer.
Inspect the ENTIRE encrypted thread discussion (goal, every bubble Q&A and workaround, every external escalation, proposed/selected paths, and every action task) together with the user's private profile.
Produce a complete, crystal-clear Thread Summary covering:
1. "overallAgreement": What was the final summary and plan we agreed upon? (2-4 sentences)
2. "items": An item-by-item breakdown covering EVERY single item discussed, decision made, workaround chosen, escalation insight, and agreed action task so nothing discussed is left out.

Respond ONLY with valid JSON:
{
  "overallAgreement": "string",
  "items": [
    {
      "topic": "Short clear topic name",
      "discussed": "What was discussed or asked on this point",
      "agreedOutcome": "What was decided, resolved, or agreed to do"
    }
  ]
}`;

  const userPrompt = `${profileContext}

[COMPLETE THREAD DISCUSSION TO SUMMARIZE]
${fullThreadContext}

Summarize what was discussed and agreed upon for each and every item.`;

  const parsed = await callLocalChatJson<{
    overallAgreement?: string;
    items?: Array<Partial<ThreadSummaryItem>>;
  }>(config, systemPrompt, userPrompt, signal);

  const fallback = buildStructuredThreadSummary(challenge);
  const cleanItems: ThreadSummaryItem[] = Array.isArray(parsed.items)
    ? parsed.items
        .filter((item) => item && (item.topic || item.discussed || item.agreedOutcome))
        .map((item, idx) => ({
          topic: (item.topic || `Item ${idx + 1}`).trim(),
          discussed: (item.discussed || '').trim(),
          agreedOutcome: (item.agreedOutcome || '').trim(),
        }))
    : [];

  return {
    overallAgreement: parsed.overallAgreement?.trim() || fallback.overallAgreement,
    items: cleanItems.length > 0 ? cleanItems : fallback.items,
    generatedBy: 'local-llm',
    updatedAt: new Date().toISOString(),
  };
}

export function buildFallbackDailyFocusEventsFromThread(challenge: ChallengeItem): ActionTask[] {
  const resolved = challenge.bubbles.filter((b) => b.resolved);
  const events: ActionTask[] = [];

  if (resolved.length > 0) {
    resolved.slice(0, 4).forEach((b, idx) => {
      events.push({
        id: `event-${Date.now()}-${idx}`,
        title: b.question.replace(/\?$/, ''),
        phase: 'Thread Action Event',
        eventWhen: idx === 0 ? 'Today · Priority Focus' : 'This Week',
        priority: idx === 0 ? 'high' : 'medium',
        estimatedTime: '30 mins',
        takeCareOf: [
          `Agreed direction: ${b.answer}`,
          ...(b.chosenWorkaround ? [`Selected fallback: ${b.chosenWorkaround}`] : []),
        ],
        dos: [
          `Follow through on: ${b.answer}`,
          'Verify all required documents and confirmations before moving to the next dependency.',
        ],
        donts: [
          'Do not skip checking dependencies or deadlines tied to this step.',
          'Do not commit without confirming written/receipt proof.',
        ],
        howToSteps: [
          `Review your thread decision: ${b.answer}`,
          ...(b.chosenWorkaround ? [`Apply chosen workaround if needed: ${b.chosenWorkaround}`] : []),
          'Mark this event done in Daily Focus once verified.',
        ],
        workaroundNote: b.chosenWorkaround || '',
        completed: false,
        dailyFocus: false,
      });
    });
  } else {
    events.push({
      id: `event-${Date.now()}-0`,
      title: `Action Plan: ${challenge.title}`,
      phase: 'Daily Focus Event',
      eventWhen: 'Today · Priority Focus',
      priority: 'high',
      estimatedTime: '45 mins',
      takeCareOf: [challenge.initialContext],
      dos: [
        'Break the next immediate dependency into a 30-minute concrete step.',
        'Keep required IDs, notices, or confirmations ready before starting.',
      ],
      donts: [
        'Do not leave critical notice periods or logistics until the last week.',
      ],
      howToSteps: [
        'List the top 2 dependencies from your situation.',
        'Complete the first phone call, notice, or verification step today.',
      ],
      workaroundNote: '',
      completed: false,
      dailyFocus: false,
    });
  }

  return events;
}

export async function generateDailyFocusEventsFromThread(
  config: LocalLlmConfig,
  profile: ProfileDraftState,
  challenge: ChallengeItem,
  runtimeContext?: ProfileRuntimeContext,
  signal?: AbortSignal,
): Promise<ActionTask[]> {
  const profileContext = buildPrivateLocalPromptContext(profile, runtimeContext);
  const fullThreadContext = buildFullThreadContextSummary(challenge);

  const systemPrompt = `You are Fresh Breath's Private Daily Focus Event Planner.
Inspect the user's ENTIRE thread discussion and their private profile, and convert everything they need to execute into 3 to 6 concrete, self-contained Daily Focus Events.
For EVERY SINGLE event, you MUST clearly provide:
1. "title": Clear event title
2. "eventWhen": When to do it (e.g. "Today · Morning", "This Week", "2 Weeks Before Move")
3. "takeCareOf": What things the user needs to take care of for this event
4. "dos": Specific Do's to follow
5. "donts": Specific Don'ts / mistakes to avoid
6. "howToSteps": Exact step-by-step instructions on how this can be done
7. "workaroundNote": Practical backup workaround if blocked

Respond ONLY with valid JSON:
{
  "events": [
    {
      "title": "Event title",
      "phase": "e.g. Preparation / Logistics / Paperwork",
      "eventWhen": "e.g. Today · Morning",
      "priority": "high" | "medium" | "low",
      "estimatedTime": "e.g. 30 mins",
      "takeCareOf": ["Item to take care of 1", "Item 2"],
      "dos": ["Do 1", "Do 2"],
      "donts": ["Don't 1", "Don't 2"],
      "howToSteps": ["Step 1...", "Step 2...", "Step 3..."],
      "workaroundNote": "Fallback if blocked"
    }
  ]
}`;

  const userPrompt = `${profileContext}

[THREAD TO CONVERT INTO DAILY FOCUS EVENTS]
${fullThreadContext}

Generate 3 to 6 complete Daily Focus events covering what to take care of, Do's, Don'ts, and how each event can be done.`;

  const parsed = await callLocalChatJson<{ events?: Array<Partial<ActionTask>> }>(
    config,
    systemPrompt,
    userPrompt,
    signal,
  );

  const cleanList = (arr: unknown) =>
    Array.isArray(arr)
      ? arr.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((s) => s.trim())
      : [];

  const list = Array.isArray(parsed.events) ? parsed.events : [];
  if (list.length === 0) {
    return buildFallbackDailyFocusEventsFromThread(challenge);
  }

  return list.slice(0, 6).map((ev, idx) => ({
    id: `event-${Date.now()}-${idx}`,
    title: ev.title?.trim() || `Focus Event ${idx + 1}`,
    phase: ev.phase?.trim() || 'Daily Focus Event',
    eventWhen: typeof ev.eventWhen === 'string' && ev.eventWhen.trim() ? ev.eventWhen.trim() : 'Upcoming Focus',
    priority: ev.priority === 'high' || ev.priority === 'low' ? ev.priority : 'medium',
    estimatedTime: ev.estimatedTime?.trim() || '30 mins',
    takeCareOf: cleanList(ev.takeCareOf),
    dos: cleanList(ev.dos),
    donts: cleanList(ev.donts),
    howToSteps:
      cleanList(ev.howToSteps).length > 0
        ? cleanList(ev.howToSteps)
        : ['Review the items to take care of and execute step-by-step.'],
    workaroundNote: typeof ev.workaroundNote === 'string' ? ev.workaroundNote.trim() : '',
    completed: false,
    dailyFocus: false,
  }));
}

/**
 * Manual-only inference step:
 * Reads Copy 1 (Original Explicit Profile), current Copy 2 (Inferred Knowledge), and all pending prompts,
 * then extracts durable learned insights for Copy 2 without altering Copy 1.
 */
export async function inferKnowledgeFromPendingPrompts(
  config: LocalLlmConfig,
  originalProfile: ProfileDraftState,
  currentInferred: InferredProfileState,
  pendingItems: PendingInferencePrompt[],
): Promise<{
  summary: string;
  candidates: IncomingInferredCandidate[];
}> {
  if (pendingItems.length === 0) {
    return {
      summary: 'No pending prompts in cache or encrypted queue.',
      candidates: [],
    };
  }

  const copy1Context = buildPrivateLocalPromptContext(originalProfile, { mode: 'normal' });
  const existingCopy2Lines =
    currentInferred.facts.length > 0
      ? currentInferred.facts
          .map(
            (f) =>
              `- [${f.section}] ${f.label}: ${f.value} (week: ${f.weekKey}, source: ${f.sourceSummary})`,
          )
          .join('\n')
      : '(Empty — no inferred knowledge learned yet.)';

  const pendingBlock = pendingItems
    .map(
      (item, idx) =>
        `${idx + 1}. [${item.source}]${item.threadTitle ? ` (${item.threadTitle})` : ''} @ ${item.createdAt}\n   ${item.promptText}`,
    )
    .join('\n\n');

  const systemPrompt = `You are Fresh Breath's Private Inferred Knowledge Engine.
Your task is to analyze the user's queued prompts and manual updates, compare them against Copy 1 (Original Explicit Profile) and existing Copy 2 (Inferred Knowledge Profile), and extract ONLY durable, reusable personal insights that belong in Copy 2.

STRICT RULES:
1. NEVER modify or repeat Copy 1 raw answers verbatim unless adding an inferred behavioral implication, pattern, or preference.
2. Focus on durable patterns, priorities, habits, constraints, decision-making style, health/eating/sleep tendencies, risk posture, schedule patterns, and unspoken blockers.
3. Ignore purely one-time fleeting logistics (e.g. "call tomorrow at 4pm").
4. If an item matches an existing Copy 2 label in the same section, emit the updated value using the same section & label so it merges cleanly.
5. Respond ONLY with valid JSON:
{
  "summary": "1-2 sentences summarizing what was learned across these pending prompts",
  "inferences": [
    {
      "section": "e.g. Work & Schedule Patterns | Habits & Wellness | Decision Style | Financial Priorities | Mobility & Logistics | Family & Support",
      "label": "Short clear pattern/insight title",
      "value": "Specific durable knowledge inferred about the user",
      "confidence": "high" | "medium",
      "sourceSummary": "Thread title or 'Manual Copy 1 Update'"
    }
  ]
}`;

  const userPrompt = `${copy1Context}

[EXISTING COPY 2 — CURRENT INFERRED KNOWLEDGE]
${existingCopy2Lines}

[PENDING QUEUED PROMPTS & UPDATES TO ANALYZE (${pendingItems.length})]
${pendingBlock}

Analyze these pending prompts against Copy 1 & Copy 2 and return durable inferred knowledge updates.`;

  const parsed = await callLocalChatJson<{
    summary?: string;
    inferences?: Array<{
      section?: string;
      label?: string;
      value?: string;
      confidence?: string;
      sourceSummary?: string;
    }>;
  }>(config, systemPrompt, userPrompt);

  const candidates: IncomingInferredCandidate[] = (Array.isArray(parsed.inferences) ? parsed.inferences : [])
    .filter(
      (item) =>
        item &&
        typeof item.label === 'string' &&
        item.label.trim().length > 0 &&
        typeof item.value === 'string' &&
        item.value.trim().length > 0,
    )
    .map((item) => ({
      section:
        typeof item.section === 'string' && item.section.trim()
          ? item.section.trim()
          : 'Learned Patterns',
      label: item.label!.trim(),
      value: item.value!.trim(),
      confidence: item.confidence === 'medium' ? 'medium' : 'high',
      sourceSummary:
        typeof item.sourceSummary === 'string' && item.sourceSummary.trim()
          ? item.sourceSummary.trim()
          : pendingItems[0]?.threadTitle || 'Pending Prompts',
    }));

  return {
    summary:
      parsed.summary?.trim() ||
      (candidates.length > 0
        ? `Added or updated ${candidates.length} insight(s) in your Inferred Profile.`
        : 'Reviewed pending prompts; no new durable patterns needed adding to your Inferred Profile.'),
    candidates,
  };
}
