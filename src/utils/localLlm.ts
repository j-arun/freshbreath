import { PROFILE_QUESTIONS } from '../data/profileQuestions';
import {
  ActionTask,
  ChallengeItem,
  EscalationRecord,
  LocalLlmConfig,
  ReasoningBubble,
  SolutionPathOption,
} from '../types/planner';
import { AnswerValue, CustomProfileFact, ProfileDraftState } from '../types/profile';
import { buildPrivateLocalPromptContext, formatAnswerValue } from './profileContext';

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
Your job is to ask ONE deep, practical conversational bubble question at a time to uncover real-world dependencies, blockers, and workarounds before proposing solution paths.
If the user needs live external information (current train schedules, live RTO fee rules, current rental regulations, live pricing) or deeper outside synthesis, set suggestEscalation: true and explain what safe question can be escalated to Superior Thought Process.
Respond ONLY with valid JSON matching this schema:
{
  "question": "string — sharp, conversational question grounded in their profile",
  "rationale": "string — 1-2 sentences explaining why this dependency matters",
  "options": ["3 to 4 clickable short response choices"],
  "workarounds": ["2 to 3 practical workarounds if something is blocked or difficult"],
  "clarityReady": boolean,
  "suggestEscalation": boolean,
  "escalationReason": "string — optional reason if external live data would help"
}`;

  const userPrompt = `${profileContext}

[ACTIVE CHALLENGE / GOAL]
Title: ${challenge.title}
Category: ${challenge.kind}
User's initial context: ${challenge.initialContext}

[RESOLVED BUBBLE HISTORY]
${resolvedHistory || '(None yet — this is the first reasoning bubble.)'}

${escalationNotes ? `[CONSOLIDATED EXTERNAL INSIGHTS]\n${escalationNotes}\n` : ''}
Generate the next conversational reasoning bubble.`;

  const parsed = await callLocalChatJson<{
    question: string;
    rationale: string;
    options?: string[];
    workarounds?: string[];
    clarityReady?: boolean;
    suggestEscalation?: boolean;
    escalationReason?: string;
  }>(config, systemPrompt, userPrompt);

  return {
    id: `bubble-${Date.now()}`,
    question: parsed.question || 'What is the most critical dependency blocking your first step?',
    rationale: parsed.rationale || 'Clarifying your main blocker helps sequence realistic workarounds.',
    options: Array.isArray(parsed.options) ? parsed.options.slice(0, 5) : [],
    workarounds: Array.isArray(parsed.workarounds) ? parsed.workarounds.slice(0, 4) : [],
    answer: '',
    resolved: false,
    suggestEscalation: Boolean(parsed.suggestEscalation),
    escalationReason: parsed.escalationReason,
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
Break the chosen solution path into concrete, sequential tasks. Crucially, for EACH AND EVERY task, provide explicit "howToSteps" explaining exactly how the user can complete that task given their real-world profile (rent, vehicles, Aadhaar/Bank/PAN anchors, family support, schedule).
Respond ONLY with valid JSON:
{
  "tasks": [
    {
      "title": "Actionable task title",
      "phase": "e.g. Phase 1 · Preparation",
      "priority": "high" | "medium" | "low",
      "estimatedTime": "e.g. 45 mins",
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

Generate 5 to 9 actionable tasks with clear "howToSteps" for every single task.`;

  const parsed = await callLocalChatJson<{ tasks: Array<Partial<ActionTask>> }>(
    config,
    systemPrompt,
    userPrompt,
  );

  return (parsed.tasks ?? []).map((t, idx) => ({
    id: `task-${Date.now()}-${idx}`,
    title: t.title || `Task ${idx + 1}`,
    phase: t.phase || 'Execution',
    priority: t.priority === 'high' || t.priority === 'low' ? t.priority : 'medium',
    estimatedTime: t.estimatedTime || '30 mins',
    howToSteps: Array.isArray(t.howToSteps) && t.howToSteps.length > 0 ? t.howToSteps : ['Review task details and execute step-by-step.'],
    workaroundNote: t.workaroundNote || '',
    completed: false,
    dailyFocus: idx < 3 ? true : Boolean(t.dailyFocus),
  }));
}

export async function draftSanitizedEscalationLocally(
  config: LocalLlmConfig,
  profile: ProfileDraftState,
  challenge: ChallengeItem,
  specificQuestion: string,
): Promise<{ sanitizedPrompt: string; redactedFields: string[] }> {
  const profileContext = buildPrivateLocalPromptContext(profile);
  const resolvedHistory = challenge.bubbles
    .filter((b) => b.resolved)
    .map((b) => `Q: ${b.question} | A: ${b.answer}`)
    .join('\n');

  const systemPrompt = `You are Fresh Breath's Privacy Wall & Prompt Sanitizer running inside the user's Local Private LLM.
Your mission is to prepare an outbound prompt for a public Superior Thought Process (like Gemini or Fable) WITHOUT leaking ANY PII or sensitive personal details.
STRICTLY REMOVE or GENERALIZE:
- Names, aliases, exact salary, exact rent/deposit figures, sibling/family counts, employer names, health notes, exact residential history.
- Generalize specific localities only to safe regional descriptions unless the user's question specifically asks about a public city route/regulation.
Respond ONLY with valid JSON:
{
  "sanitizedPrompt": "The clean, complete, anonymous prompt ready for user inspection before submission",
  "redactedFields": ["List of personal/sensitive items stripped or generalized"]
}`;

  const userPrompt = `${profileContext}

[CHALLENGE]
${challenge.title}: ${challenge.initialContext}

[RESOLVED CONTEXT]
${resolvedHistory || 'None'}

[WHAT THE USER WANTS TO ASK SUPERIOR THOUGHT PROCESS]
${specificQuestion || 'Find practical live/current logistics options, regulatory rules, and 2-way or 3-way recommendations for this situation.'}

Draft the cleanest, zero-PII outbound prompt.`;

  const parsed = await callLocalChatJson<{
    sanitizedPrompt: string;
    redactedFields?: string[];
  }>(config, systemPrompt, userPrompt);

  return {
    sanitizedPrompt: parsed.sanitizedPrompt || specificQuestion,
    redactedFields: Array.isArray(parsed.redactedFields) ? parsed.redactedFields : [],
  };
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

  const parsed = await callLocalChatJson<{
    consolidatedSummary: string;
    question: string;
    rationale: string;
    options?: string[];
    workarounds?: string[];
    clarityReady?: boolean;
  }>(config, systemPrompt, userPrompt);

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
