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

const DISCREET_PRIVACY_PROMPT_RULE = `DISCREET PRIVACY & SENSITIVE DATA RULE (CRITICAL):
- You may read sensitive details in the user's private profile (such as medical/health conditions like asthma or digestion issues, medications, income/salary figures, or family sensitivities) ONLY internally to tailor safe, realistic, practical recommendations.
- NEVER explicitly print, name, quote, or reveal raw sensitive health conditions, diagnoses, or private personal labels in visible output text.
- NEVER write awkward callouts like "Since you have asthma...", "Because of your digestion issues...", or "Given your income of...".
- Instead, silently weave the practical accommodation directly into calm, natural guidance (e.g., "Prefer dust-free, well-ventilated transit and light fresh meals" instead of naming any health condition).`;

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
All Reasoning Bubble Q&A stays 100% LOCAL ("canHandleLocally": true, "suggestEscalation": false). Any external escalation to Gemini or Claude is evaluated ONLY later when exploring a Focused Path—never during Q&A bubbles.

${DISCREET_PRIVACY_PROMPT_RULE}

Ask ONE deep, practical conversational bubble question to uncover real-world dependencies, blockers, and workarounds before building the focused path.

Respond ONLY with valid JSON matching this schema:
{
  "canHandleLocally": true,
  "capabilityReasoning": "string — concise note that reasoning stays local with private context",
  "suggestEscalation": false,
  "question": "string — sharp, conversational question grounded in their context without naming raw sensitive PII labels",
  "rationale": "string — 1-2 sentences explaining why this dependency matters (no raw health/PII callouts)",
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
${escalationNotes ? `[APPLIED ESCALATION INSIGHTS]\n${escalationNotes}\n` : ''}
Generate the next purely local conversational reasoning bubble while respecting the Discreet Privacy rule.`;

  const startedAt = Date.now();
  const parsed = await callLocalChatJson<{
    capabilityReasoning?: string;
    question: string;
    rationale: string;
    options?: string[];
    workarounds?: string[];
    clarityReady?: boolean;
  }>(config, systemPrompt, userPrompt, options?.signal);
  const thinkingDurationSeconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));

  return {
    id: `bubble-${Date.now()}`,
    question: parsed.question || 'What is the most critical dependency blocking your first step?',
    rationale: parsed.rationale || 'Clarifying your main blocker helps sequence realistic workarounds.',
    options: Array.isArray(parsed.options) ? parsed.options.slice(0, 5) : [],
    workarounds: Array.isArray(parsed.workarounds) ? parsed.workarounds.slice(0, 4) : [],
    answer: '',
    resolved: false,
    suggestEscalation: false,
    capabilityAssessment: {
      canHandleLocally: true,
      reasoning:
        parsed.capabilityReasoning?.trim() ||
        'Handled locally using your encrypted profile context.',
      escalationItems: [],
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

  const systemPrompt = `You are Fresh Breath's Private Local Planner guiding the "Reiterate & Dig Deeper" Focused Path stage.
Synthesize the user's decrypted profile, resolved bubble answers, any prior escalation solutions, and any NEW extra inputs/requirements from the user into ONE wider, clearer, well-explored focused path.

${DISCREET_PRIVACY_PROMPT_RULE}

YOUR JOB WHEN REITERATING & DIGGING DEEPER:
1. "biggerPicture": Zoom out (go up one level) to show the cohesive bigger picture—how all requirements, constraints, and sequence fit together cleanly.
2. "summary": Clear resolved narrative & concrete strategy tailored silently to their context, bubbles, and any extra requirements added.
3. "openQuestions": List 1 to 3 targeted follow-up questions for the user to answer in "Reiterate & Dig Deeper" if uncertainties remain (or empty array if solid).
4. "needsExternalSynthesis": Set to true ONLY if this focused path or the user's extra inputs genuinely require an **Escalation**—either LIVE real-world lookup ("gemini": traffic/commute windows, store/restaurant/doctor availability, shows, live rules) or HEAVY multi-variable cloud analytical optimization ("claude"). Otherwise set to false.
5. "synthesisRecommendation": Clear 1-2 sentence explanation recommending why escalating to Gemini or Claude helps right here (only when needsExternalSynthesis is true; always refer to it as an "Escalation", never "handoff").

Respond ONLY with valid JSON matching:
{
  "paths": [
    {
      "id": "path-1",
      "label": "Clear Focused Path Title",
      "biggerPicture": "2-4 sentence zoomed-out view connecting all moving parts, requirements, and clarity",
      "summary": "Thorough 3-4 sentence resolved strategy narrative (with zero explicit sensitive PII labels)",
      "timeline": "e.g. 2–3 weeks",
      "effortLevel": "Low" | "Balanced" | "Intensive",
      "tradeOffs": ["3-5 clear considerations, dependencies, and widened scope points"],
      "workarounds": ["2-3 built-in fallback workarounds if a step is blocked"],
      "openQuestions": ["1 to 3 crisp questions for the user to answer in Reiterate & Dig Deeper if needed"],
      "needsExternalSynthesis": boolean,
      "suggestedProvider": "gemini" | "claude",
      "synthesisRecommendation": "string — concise reason to escalate to Gemini or Claude here (only if needsExternalSynthesis is true)"
    }
  ]
}`;

  const userPrompt = `${profileContext}

[CHALLENGE]
${challenge.title}: ${challenge.initialContext}

[RESOLVED BUBBLES]
${resolvedHistory || 'No follow-up bubbles answered yet.'}

${prevPath ? `[EXISTING FOCUSED PATH BEING RE-ITERATED]\nTitle: ${prevPath.label}\nBigger Picture: ${prevPath.biggerPicture || prevPath.summary}\n${prevPath.appliedEscalationNarrative ? `Applied Escalation Solution: ${prevPath.appliedEscalationNarrative}\n` : ''}Considerations: ${prevPath.tradeOffs.join('; ')}\n` : ''}
${priorRefinements ? `[EARLIER EXTRA INPUTS ADDED BY USER]\n${priorRefinements}\n` : ''}
${extraInput ? `[NEW EXTRA INPUT / REQUIREMENTS JUST PROVIDED BY USER]\n${extraInput}\n` : ''}
${escalationNotes ? `[PRIOR ESCALATION INSIGHTS]\n${escalationNotes}\n` : ''}
Explore ONE wider, clearer focused solution path, zoom out to give the bigger picture, surface any questions for Reiterate & Dig Deeper, and flag an Escalation to Gemini/Claude only if external live lookup or heavy cloud optimization is truly needed.`;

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
      appliedEscalationNarrative: prevPath?.appliedEscalationNarrative,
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
${DISCREET_PRIVACY_PROMPT_RULE}

Break the chosen solution path into concrete, sequential Daily Focus events/tasks. Crucially, for EACH AND EVERY task, provide:
- "takeCareOf": what needs to be taken care of (documents, dependencies, checks)
- "dos": clear Do's
- "donts": clear Don'ts / pitfalls to avoid
- "howToSteps": explicit step-by-step instructions grounded silently in their real-world context (rent, vehicles, Aadhaar/Bank/PAN anchors, family support, schedule) without awkwardly printing sensitive medical or private labels.
- "whySuggestedTip": a concise, discreet 1-2 sentence tip explaining *why* this task or precaution matters (again, never quoting sensitive medical/PII labels awkwardly).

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
      "whySuggestedTip": "Discreet 1-2 sentence explanation of why this action or precaution is suggested",
      "dailyFocus": boolean
    }
  ]
}`;

  const extraInputsText =
    chosenPath.refinementNotes && chosenPath.refinementNotes.length > 0
      ? `\nExtra Requirements Added:\n${chosenPath.refinementNotes.map((n) => `- ${n.input}`).join('\n')}`
      : '';
  const escalationNarrativeText = chosenPath.appliedEscalationNarrative
    ? `\nApplied Escalation Solution:\n${chosenPath.appliedEscalationNarrative}`
    : '';

  const userPrompt = `${profileContext}

[CHALLENGE]
${challenge.title}: ${challenge.initialContext}

[RESOLVED ANSWERS]
${resolvedHistory || 'None'}

[CHOSEN PATH]
${chosenPath.label} (${chosenPath.timeline}): ${chosenPath.biggerPicture ? `${chosenPath.biggerPicture}\n` : ''}${chosenPath.summary}${escalationNarrativeText}${extraInputsText}

Generate 5 to 9 actionable events/tasks with "takeCareOf", "dos", "donts", "howToSteps", and a discreet "whySuggestedTip" for every single task.`;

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
    whySuggestedTip: typeof t.whySuggestedTip === 'string' && t.whySuggestedTip.trim() ? t.whySuggestedTip.trim() : undefined,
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
Your job is to inspect the active thread and focused path, explain concisely WHY escalating to an external provider (Google's Gemini for real-time data/availability or Anthropic's Claude for heavy analytical compute) helps right now, and draft a FOCUSED, MINIMAL, ZERO-PII outbound prompt.

CRITICAL MINIMALISM & ZERO-PII RULES:
- Do NOT dump the user's private profile, backstory, health conditions, or personal reasons for the trip/purchase/appointment.
- Distill ONLY the clean external question needed:
  - For commute/traffic: ask strictly for best routes/modes between origin and destination in the exact time window considering current live traffic.
  - For shopping/food/clothing/offers/medical/shows: ask strictly about live availability, offers, store options, doctor/clinic availability, or show timings at those public locations.
  - For heavy cloud compute (Claude): state only anonymized variables, constraints, and the analytical problem to optimize.
- STRICTLY REMOVE or GENERALIZE: Names, aliases, exact salary, exact rent/deposit figures, sibling/family counts, employer names, health notes, exact street home addresses, and personal document numbers.
${locationRule}
Respond ONLY with valid JSON:
{
  "whyEscalate": "1-2 short sentences explaining what real-time lookup or heavy computation this escalation will resolve",
  "sanitizedPrompt": "The clean, concise, zero-PII outbound query ready to review and send",
  "redactedFields": ["List of personal/sensitive items stripped or kept private locally"]
}`;

  const userPrompt = `${profileContext}

[ENTIRE ACTIVE THREAD CONTEXT]
${fullThreadContext}

[USER STEERING / SPECIFIC QUERY TO ESCALATE]
${specificQuestion.trim() || 'Extract ONLY the specific real-time lookup (traffic/commute, food/clothing/store availability, doctor/hospital availability, or shows/events) or heavy anonymized analytical problem, keeping zero PII.'}

Explain briefly why to escalate and draft the cleanest, minimal zero-PII outbound prompt.`;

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
  updatedBiggerPicture: string;
  updatedSummary: string;
  updatedConsiderations: string[];
  updatedWorkarounds: string[];
  openQuestions: string[];
  followUpBubble: ReasoningBubble;
}> {
  const profileContext = buildPrivateLocalPromptContext(profile, runtimeContext);
  const currentPath = challenge.proposedPaths[0];
  const providerName =
    escalation.provider === 'gemini' ? "Google's Gemini" : "Anthropic's Claude";

  const systemPrompt = `You are Fresh Breath's Local Private LLM receiving an escalation answer back from ${providerName}.
Your job is to INTERPRET ${providerName}'s general/live response and APPLY IT DIRECTLY to the user's active Focused Path and private local context—producing a cohesive, readable narrative and a practical resolved solution so the user can review it clearly and decide whether to reiterate further or build tasks.

${DISCREET_PRIVACY_PROMPT_RULE}

Create:
1. "consolidatedSummary": A clear, cohesive 2-3 short paragraph NARRATIVE / RESOLVED SOLUTION applying ${providerName}'s findings directly to their current situation and constraints (written smoothly as a solution, NOT raw bullet logs, and NEVER quoting sensitive PII labels like asthma or digestion issues).
2. "updatedBiggerPicture": Zoomed-out Bigger Picture updated with this escalation outcome (2-4 sentences).
3. "updatedSummary": Updated Focused Path strategy summary integrating this resolved insight (2-4 sentences).
4. "updatedConsiderations": 3 to 5 clear key considerations / dependencies after applying this response.
5. "updatedWorkarounds": 2 to 3 practical fallback workarounds grounded in the new solution.
6. "openQuestions": 0 to 3 clear follow-up questions if anything still needs user input in "Reiterate & Dig Deeper" (return [] if fully solid).

Respond ONLY with valid JSON:
{
  "consolidatedSummary": "Clear applied narrative & resolved solution in their context",
  "updatedBiggerPicture": "Updated zoomed-out Bigger Picture",
  "updatedSummary": "Updated focused path strategy summary",
  "updatedConsiderations": ["Consideration 1", "Consideration 2"],
  "updatedWorkarounds": ["Workaround 1", "Workaround 2"],
  "openQuestions": ["Optional follow-up question 1"]
}`;

  const userPrompt = `${profileContext}

[CHALLENGE]
${challenge.title}: ${challenge.initialContext}

${currentPath ? `[CURRENT FOCUSED PATH BEFORE ESCALATION]\nTitle: ${currentPath.label}\nBigger Picture: ${currentPath.biggerPicture || currentPath.summary}\nStrategy: ${currentPath.summary}\n` : ''}
[OUTBOUND ANONYMOUS ESCALATION PROMPT]
${escalation.literalPrompt}

[${providerName.toUpperCase()} RESPONSE]
${escalation.responseText}

Interpret and apply ${providerName}'s response directly into a clean resolved solution narrative and updated Focused Path while obeying the Discreet Privacy rule.`;

  const startedAt = Date.now();
  const parsed = await callLocalChatJson<{
    consolidatedSummary?: string;
    updatedBiggerPicture?: string;
    updatedSummary?: string;
    updatedConsiderations?: string[];
    updatedWorkarounds?: string[];
    openQuestions?: string[];
  }>(config, systemPrompt, userPrompt);
  const thinkingDurationSeconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));

  const cleanStrings = (arr: unknown) =>
    Array.isArray(arr)
      ? arr.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((s) => s.trim())
      : [];

  const consolidatedSummary =
    parsed.consolidatedSummary?.trim() ||
    `Applied ${providerName}'s guidance directly into your focused path.`;

  return {
    consolidatedSummary,
    updatedBiggerPicture:
      parsed.updatedBiggerPicture?.trim() ||
      currentPath?.biggerPicture ||
      consolidatedSummary,
    updatedSummary:
      parsed.updatedSummary?.trim() ||
      currentPath?.summary ||
      consolidatedSummary,
    updatedConsiderations: cleanStrings(parsed.updatedConsiderations).slice(0, 5),
    updatedWorkarounds: cleanStrings(parsed.updatedWorkarounds).slice(0, 4),
    openQuestions: cleanStrings(parsed.openQuestions).slice(0, 3),
    followUpBubble: {
      id: `bubble-${Date.now()}`,
      question:
        cleanStrings(parsed.openQuestions)[0] ||
        'Based on the applied escalation solution, would you like to refine anything else or move to building tasks?',
      rationale: 'Applied external escalation insights privately into your focused path.',
      options: [],
      workarounds: cleanStrings(parsed.updatedWorkarounds).slice(0, 3),
      answer: '',
      resolved: false,
      capabilityAssessment: {
        canHandleLocally: true,
        reasoning: `Applied ${providerName} escalation locally with your private context.`,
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
${DISCREET_PRIVACY_PROMPT_RULE}

Inspect the ENTIRE encrypted thread discussion (goal, every bubble Q&A and workaround, every external escalation, proposed/selected paths, and every action task) together with the user's private profile.
Produce a complete, crystal-clear Thread Summary covering:
1. "overallAgreement": What was the final summary and plan we agreed upon? (2-4 sentences, with zero awkward raw PII/medical callouts)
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
${DISCREET_PRIVACY_PROMPT_RULE}

Inspect the user's ENTIRE thread discussion and their private profile, and convert everything they need to execute into 3 to 6 concrete, self-contained Daily Focus Events.
For EVERY SINGLE event, you MUST clearly provide:
1. "title": Clear event title
2. "eventWhen": When to do it (e.g. "Today · Morning", "This Week", "2 Weeks Before Move")
3. "takeCareOf": What things the user needs to take care of for this event
4. "dos": Specific Do's to follow
5. "donts": Specific Don'ts / mistakes to avoid
6. "howToSteps": Exact step-by-step instructions on how this can be done
7. "workaroundNote": Practical backup workaround if blocked
8. "whySuggestedTip": A discreet 1-2 sentence tip explaining why this event or precaution matters (without printing explicit sensitive medical/PII labels)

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
      "workaroundNote": "Fallback if blocked",
      "whySuggestedTip": "Discreet 1-2 sentence reason why this event is suggested"
    }
  ]
}`;

  const userPrompt = `${profileContext}

[THREAD TO CONVERT INTO DAILY FOCUS EVENTS]
${fullThreadContext}

Generate 3 to 6 complete Daily Focus events covering what to take care of, Do's, Don'ts, how each event can be done, and a discreet whySuggestedTip for each event.`;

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
    whySuggestedTip:
      typeof ev.whySuggestedTip === 'string' && ev.whySuggestedTip.trim()
        ? ev.whySuggestedTip.trim()
        : undefined,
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
