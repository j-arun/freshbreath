import { PROFILE_QUESTIONS } from '../data/profileQuestions';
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
import { AnswerValue, CustomProfileFact, ProfileDraftState } from '../types/profile';
import {
  buildPrivateLocalPromptContext,
  buildScrubbedEscalationDraft,
  formatAnswerValue,
} from './profileContext';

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

async function callLocalChatJson<T>(
  config: LocalLlmConfig,
  systemPrompt: string,
  userPrompt: string,
): Promise<T> {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  if (!baseUrl) {
    throw new Error('Local Private LLM endpoint URL is empty.');
  }

  let rawContent = '';

  try {
    if (config.providerType === 'ollama') {
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
): Promise<ReasoningBubble> {
  const profileContext = buildPrivateLocalPromptContext(profile);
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
You operate strictly inside the user's private local boundary with full access to their personal profile.
Before generating your conversational bubble question, perform an honest Self-Capability & Escalation Check:
1. Evaluate whether you have the capability to analyze this problem statement completely by yourself locally using your model knowledge and the user's decrypted profile ("canHandleLocally": true/false).
2. Explain briefly why ("capabilityReasoning").
3. If you want to escalate anything ("suggestEscalation": true or "canHandleLocally": false) for live external info (current train schedules, live RTO fee rules, current rental regulations, live pricing, local services) or deeper synthesis to give a better answer, list the EXACT specific items or questions you want to get escalated ("escalationItems") so the user can review them, feed that info to you locally, or approve escalating them.
4. Also ask ONE deep, practical conversational bubble question to uncover real-world dependencies, blockers, and workarounds before proposing solution paths.

Respond ONLY with valid JSON matching this schema:
{
  "canHandleLocally": boolean,
  "capabilityReasoning": "string — honest assessment of whether you can analyze this by yourself locally or why escalation helps",
  "suggestEscalation": boolean,
  "escalationReason": "string — optional reason if external live data would help",
  "escalationItems": ["specific item or question 1 to escalate or have the user feed", "specific item or question 2"],
  "question": "string — sharp, conversational question grounded in their profile",
  "rationale": "string — 1-2 sentences explaining why this dependency matters",
  "options": ["3 to 4 clickable short response choices"],
  "workarounds": ["2 to 3 practical workarounds if something is blocked or difficult"],
  "clarityReady": boolean
}`;

  const userPrompt = `${profileContext}

[ACTIVE THREAD / GOAL]
Title: ${challenge.title}
Category: ${challenge.kind}
User's initial problem statement: ${challenge.initialContext}

[RESOLVED BUBBLE HISTORY]
${resolvedHistory || '(None yet — this is the first reasoning bubble.)'}

${escalationNotes ? `[CONSOLIDATED EXTERNAL INSIGHTS]\n${escalationNotes}\n` : ''}
[SELF-CAPABILITY & ESCALATION CHECK]
Do you have the capability to analyze this problem statement completely by yourself locally, or do you want to escalate? If you want to escalate, list the exact things you want to get escalated so I can review them, feed missing details directly to you for a better answer, or approve escalation.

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
    escalationReason?: string;
    escalationItems?: string[];
  }>(config, systemPrompt, userPrompt);
  const thinkingDurationSeconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));

  const escalationItems = Array.isArray(parsed.escalationItems)
    ? parsed.escalationItems.filter((item) => typeof item === 'string' && item.trim()).map((s) => s.trim())
    : [];
  const suggestEscalation = Boolean(parsed.suggestEscalation) || parsed.canHandleLocally === false;
  const canHandleLocally = parsed.canHandleLocally !== undefined ? Boolean(parsed.canHandleLocally) : !suggestEscalation;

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
            'External live lookup or broader synthesis could strengthen this plan.'
          : 'I can analyze this problem statement locally using your encrypted profile context.'),
      escalationItems,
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
): Promise<SolutionPathOption[]> {
  const profileContext = buildPrivateLocalPromptContext(profile);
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
    .map((e) => `External (${e.provider}): ${e.responseText.slice(0, 800)}`)
    .join('\n');

  const systemPrompt = `You are Fresh Breath's Private Local Planner.
Synthesize the user's decrypted profile, resolved bubble answers, and any consolidated insights into 2 or 3 distinct strategic solution paths (e.g., Path A: Fast-Track, Path B: Balanced Phased Shift, Path C: Low-Cost Self-Managed).
Respond ONLY with valid JSON matching:
{
  "paths": [
    {
      "id": "path-1",
      "label": "Short Path Title",
      "summary": "2-sentence overview tailored to their actual profile",
      "timeline": "e.g. 2–3 weeks",
      "effortLevel": "Low" | "Balanced" | "Intensive",
      "tradeOffs": ["2-3 clear pros and trade-offs"],
      "workarounds": ["1-2 built-in fallback workarounds"]
    }
  ]
}`;

  const userPrompt = `${profileContext}

[CHALLENGE]
${challenge.title}: ${challenge.initialContext}

[RESOLVED BUBBLES]
${resolvedHistory || 'No follow-up bubbles answered yet.'}

${escalationNotes ? `[EXTERNAL INSIGHTS]\n${escalationNotes}\n` : ''}
Propose 2 to 3 clear, contrasting solution paths.`;

  const parsed = await callLocalChatJson<{ paths: SolutionPathOption[] }>(
    config,
    systemPrompt,
    userPrompt,
  );

  return (parsed.paths ?? []).slice(0, 3).map((p, i) => ({
    id: p.id || `path-${i + 1}`,
    label: p.label || `Path ${i + 1}`,
    summary: p.summary || '',
    timeline: p.timeline || 'Flexible',
    effortLevel: p.effortLevel === 'Low' || p.effortLevel === 'Intensive' ? p.effortLevel : 'Balanced',
    tradeOffs: Array.isArray(p.tradeOffs) ? p.tradeOffs : [],
    workarounds: Array.isArray(p.workarounds) ? p.workarounds : [],
  }));
}

export async function buildTaskBlueprintForPath(
  config: LocalLlmConfig,
  profile: ProfileDraftState,
  challenge: ChallengeItem,
  chosenPath: SolutionPathOption,
): Promise<ActionTask[]> {
  const profileContext = buildPrivateLocalPromptContext(profile);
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

  const userPrompt = `${profileContext}

[CHALLENGE]
${challenge.title}: ${challenge.initialContext}

[RESOLVED ANSWERS]
${resolvedHistory || 'None'}

[CHOSEN PATH]
${chosenPath.label} (${chosenPath.timeline}): ${chosenPath.summary}

Generate 5 to 9 actionable events/tasks with "takeCareOf", "dos", "donts", and clear "howToSteps" for every single task.`;

  const parsed = await callLocalChatJson<{ tasks: Array<Partial<ActionTask>> }>(
    config,
    systemPrompt,
    userPrompt,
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
              }: ${p.summary}`,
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
    ? '- KEEP public city, town, state, and route/place names (e.g., Varanasi, Kumudipundi, Chennai) because Gemini/Fable will use live Web Search against those locations to return accurate real-world options.'
    : '- Generalize city/town names into broad regional descriptions without naming exact cities.';

  const systemPrompt = `You are Fresh Breath's Privacy Wall & Escalation Architect running inside the user's Local Private LLM.
Your job is to inspect the ENTIRE thread context and the user's private profile, explain clearly WHY escalating to Gemini (with live Google Search) or Fable is useful right now, and draft a complete, ready-to-post outbound prompt that contains ZERO sensitive PII.
STRICTLY REMOVE or GENERALIZE:
- Names, aliases, exact salary, exact rent/deposit figures, sibling/family counts, employer names, health notes, exact street addresses, and personal document numbers.
${locationRule}
Respond ONLY with valid JSON:
{
  "whyEscalate": "1-2 sentences explaining what live search/external info or broader synthesis this escalation will fetch based on the entire thread",
  "sanitizedPrompt": "The clean, complete, anonymous outbound prompt ready to send to Gemini or Fable (grounded in the full thread and live locations if allowed)",
  "redactedFields": ["List of personal/sensitive items stripped or generalized"]
}`;

  const userPrompt = `${profileContext}

[ENTIRE ACTIVE THREAD CONTEXT]
${fullThreadContext}

[USER STEERING / QUESTION FOR ESCALATION]
${specificQuestion.trim() || 'Synthesize the entire thread above and ask for live, current location-specific rules, logistics, routes, options, and actionable output.'}

Explain why to escalate and draft the cleanest zero-PII outbound prompt.`;

  const parsed = await callLocalChatJson<{
    whyEscalate?: string;
    sanitizedPrompt: string;
    redactedFields?: string[];
  }>(config, systemPrompt, userPrompt);

  return {
    whyEscalate:
      parsed.whyEscalate?.trim() ||
      'Use live web search across the relevant locations and current real-world constraints in this thread to get concrete, up-to-date options.',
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
        ? 'Synthesized the full thread context while keeping public city/location names so Gemini or Fable can run live web search for current routes, rules, and local options.'
        : 'Synthesized the full thread context with city names generalized into broad regional tiers.',
      sanitizedPrompt: `${steerPrefix}${fallback.promptText}`,
      redactedFields: fallback.redactions.map((r) => `${r.field}: ${r.action}`),
      includeLiveLocations,
      notice: `${err instanceof Error ? err.message : 'Local Private LLM is offline.'} Built the PII-scrubbed prompt from your full thread locally so you can review, edit, and approve it in the Man-in-the-Middle gate below.`,
      durationSeconds: Math.max(1, Math.round((Date.now() - startedAt) / 1000)),
    };
  }
}

export async function consolidateSuperiorResponseLocally(
  config: LocalLlmConfig,
  profile: ProfileDraftState,
  challenge: ChallengeItem,
  escalation: EscalationRecord,
): Promise<{
  consolidatedSummary: string;
  followUpBubble: ReasoningBubble;
}> {
  const profileContext = buildPrivateLocalPromptContext(profile);

  const systemPrompt = `You are Fresh Breath's Local Private LLM receiving an answer back from the external Superior Thought Process (${escalation.provider}).
Merge the external general insights PRIVATELY with the user's encrypted local profile (budget, vehicles, family support, Aadhaar/Bank/PAN anchors, household items) to create:
1. A concise personalized synthesis ("consolidatedSummary")
2. One actionable follow-up reasoning bubble ("followUpBubble") asking how they want to proceed or refine paths.
Respond ONLY with valid JSON:
{
  "consolidatedSummary": "2-3 sentences adapting the external answer to the user's actual local profile",
  "question": "Follow-up bubble question based on the combined insights",
  "rationale": "Why this decision point matters now",
  "options": ["3-4 clickable choices"],
  "workarounds": ["2 practical workarounds"],
  "clarityReady": boolean
}`;

  const userPrompt = `${profileContext}

[CHALLENGE]
${challenge.title}: ${challenge.initialContext}

[OUTBOUND ANONYMOUS PROMPT SENT]
${escalation.literalPrompt}

[SUPERIOR THOUGHT PROCESS RESPONSE]
${escalation.responseText}

Consolidate privately with the user's profile and return the next bubble.`;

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
    consolidatedSummary: parsed.consolidatedSummary || 'Merged external guidance with your private profile constraints.',
    followUpBubble: {
      id: `bubble-${Date.now()}`,
      question: parsed.question || 'Based on this consolidated view, which direction fits your constraints best?',
      rationale: parsed.rationale || 'Combining external facts with your local household and financial profile.',
      options: Array.isArray(parsed.options) ? parsed.options : [],
      workarounds: Array.isArray(parsed.workarounds) ? parsed.workarounds : [],
      answer: '',
      resolved: false,
      capabilityAssessment: {
        canHandleLocally: true,
        reasoning: 'External Superior Thought insights have been consolidated locally with your private profile.',
        escalationItems: [],
      },
      thinkingDurationSeconds,
      source: 'consolidated',
      createdAt: new Date().toISOString(),
    },
  };
}

export interface ParsedProfileUpgrade {
  summary: string;
  answerUpdates: Record<string, AnswerValue>;
  newCustomFacts: CustomProfileFact[];
}

export async function parseProfileUpgradeWithLocalLlm(
  config: LocalLlmConfig,
  currentProfile: ProfileDraftState,
  upgradeRequestText: string,
): Promise<ParsedProfileUpgrade> {
  const schemaSummary = PROFILE_QUESTIONS.map((q) => {
    const currentVal = formatAnswerValue(currentProfile.answers[q.id]);
    const opts = q.options ? ` | options: ${JSON.stringify(q.options)}` : '';
    const sub = q.subFields
      ? ` | subFields object keys: ${q.subFields.map((s) => `${s.id} (${s.options.join(' / ')})`).join('; ')}`
      : '';
    return `- id="${q.id}" | type="${q.inputType}" | prompt="${q.prompt}" | current="${currentVal || '(empty)'}"${opts}${sub}`;
  }).join('\n');

  const systemPrompt = `You are Fresh Breath's Local Private Profile Manager.
The user wants to upgrade or update their encrypted personal profile using natural language.
Match their request against the profile question IDs below. Only include fields that the user actually asked to change.
For "multi-select" fields, return the complete updated array of strings.
For "group-select" ("document_anchors"), return an object with keys "aadhaar", "bank", and/or "pan".
If the user mentions a new personal fact that does not fit any existing question ID, put it in "newCustomFacts".
Respond ONLY with valid JSON:
{
  "summary": "Clear 1-sentence summary of what will be updated",
  "answerUpdates": {
    "<question_id>": "updated string OR string[] OR { aadhaar, bank, pan }"
  },
  "newCustomFacts": [
    {
      "label": "Short label",
      "value": "Detail",
      "privacyPolicy": "private_only" | "generalize_on_escalate" | "abstract_safe"
    }
  ]
}`;

  const userPrompt = `[PROFILE SCHEMA & CURRENT VALUES]
${schemaSummary}

[USER'S PROFILE UPGRADE REQUEST]
"${upgradeRequestText}"`;

  const parsed = await callLocalChatJson<{
    summary?: string;
    answerUpdates?: Record<string, AnswerValue>;
    newCustomFacts?: Array<{
      label: string;
      value: string;
      privacyPolicy?: 'private_only' | 'generalize_on_escalate' | 'abstract_safe';
    }>;
  }>(config, systemPrompt, userPrompt);

  const validIds = new Set(PROFILE_QUESTIONS.map((q) => q.id));
  const cleanUpdates: Record<string, AnswerValue> = {};
  if (parsed.answerUpdates && typeof parsed.answerUpdates === 'object') {
    for (const [k, v] of Object.entries(parsed.answerUpdates)) {
      if (validIds.has(k) && v !== undefined && v !== null) {
        cleanUpdates[k] = v;
      }
    }
  }

  const cleanCustom: CustomProfileFact[] = (parsed.newCustomFacts ?? [])
    .filter((f) => f && typeof f.label === 'string' && typeof f.value === 'string' && f.label.trim() && f.value.trim())
    .map((f, idx) => ({
      id: `custom-${Date.now()}-${idx}`,
      label: f.label.trim(),
      value: f.value.trim(),
      privacyPolicy: f.privacyPolicy ?? 'private_only',
    }));

  return {
    summary: parsed.summary || 'Parsed profile changes from your update.',
    answerUpdates: cleanUpdates,
    newCustomFacts: cleanCustom,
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
    items.push({
      topic: `External Lookup #${idx + 1} (${esc.provider === 'gemini' ? 'Gemini' : 'Fable'})`,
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
): Promise<ThreadSummaryRecord> {
  const profileContext = buildPrivateLocalPromptContext(profile);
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
  }>(config, systemPrompt, userPrompt);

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
): Promise<ActionTask[]> {
  const profileContext = buildPrivateLocalPromptContext(profile);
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
