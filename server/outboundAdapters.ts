import { GoogleGenAI } from '@google/genai';

export type OutboundProviderId = 'gemini' | 'claude';

export interface GroundingLink {
  uri: string;
  title: string;
}

export interface AdapterProviderConfig {
  endpointUrl?: string;
  model?: string;
  useSearchGrounding?: boolean;
  apiKey?: string;
}

export interface AdapterTestResponse {
  ok: boolean;
  provider: OutboundProviderId;
  adapter: string;
  model: string;
  targetRoute: string;
  latencyMs: number;
  message: string;
  sampleOutput?: string;
  testedAt: string;
}

export interface AdapterEscalateResponse {
  provider: OutboundProviderId;
  adapter: string;
  model: string;
  targetRoute: string;
  text: string;
  groundingLinks: GroundingLink[];
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  tokensEstimated: boolean;
}

function estimateTokenCount(text: string): number {
  const len = text.trim().length;
  return len === 0 ? 0 : Math.max(1, Math.ceil(len / 4));
}

export interface OutboundProviderAdapter {
  readonly providerId: OutboundProviderId;
  readonly adapterName: string;
  testConnection(config: AdapterProviderConfig): Promise<AdapterTestResponse>;
  sendPrompt(config: AdapterProviderConfig, exactPrompt: string): Promise<AdapterEscalateResponse>;
}

export function isDisallowedExternalHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.startsWith('169.254.') ||
    lower.startsWith('10.') ||
    lower.startsWith('192.168.') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd')
  ) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)) {
    return true;
  }
  return false;
}

function validateExternalUrl(rawUrl: string, providerLabel: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid ${providerLabel} endpoint URL.`);
  }
  if (
    (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
    isDisallowedExternalHost(parsed.hostname)
  ) {
    throw new Error(`${providerLabel} endpoint must be a valid public HTTP/HTTPS URL.`);
  }
  return parsed;
}

function extractGeminiGroundingLinks(interaction: {
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string }>;
    }>;
  }>;
}): GroundingLink[] {
  const seen = new Set<string>();
  const links: GroundingLink[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url && !seen.has(ann.url)) {
              seen.add(ann.url);
              links.push({
                uri: ann.url,
                title: ann.title?.trim() || ann.url,
              });
            }
          }
        }
      }
    }
  }
  return links;
}

function isGeminiQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /\b429\b|RESOURCE_EXHAUSTED|quota|rate[_\s-]*limit|exceeded/i.test(msg);
}

function formatGeminiError(err: unknown, model: string, usedSearch: boolean): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown Gemini API error.');
  const compact = raw.replace(/\s+/g, ' ').trim().slice(0, 320);

  if (/\b429\b|RESOURCE_EXHAUSTED|quota|rate[_\s-]*limit|exceeded/i.test(raw)) {
    return (
      `Gemini quota/rate limit reached (HTTP 429) on model "${model}"` +
      `${usedSearch ? ' with Google Search grounding enabled' : ''}. ` +
      `This can happen even on the first call of the day if the key is on a free/limited tier, ` +
      `if the model has a strict quota, or if a single prompt is very large. ` +
      `Try switching Model Name to "gemini-3.5-flash-lite" or "gemini-helium", turning off Google Search grounding in Settings, ` +
      `or checking that GEMINI_API_KEY in Settings > Secrets (or your OS environment) is tied to a billing-enabled key. ` +
      `Upstream detail: ${compact}`
    );
  }
  if (/\b403\b|PERMISSION_DENIED|\b400\b.*API_KEY_INVALID|invalid api key/i.test(raw)) {
    return (
      `Gemini API key was rejected (invalid or missing permission). ` +
      `Please verify GEMINI_API_KEY in Settings > Secrets (or your local .env / OS environment variables). ` +
      `Upstream detail: ${compact}`
    );
  }
  if (/\b404\b|NOT_FOUND/i.test(raw)) {
    return (
      `Gemini model "${model}" was not found for this API key/endpoint. ` +
      `Try "gemini-helium", "gemini-3.5-flash-lite", or "gemini-4-hydrogen" in Settings. ` +
      `Upstream detail: ${compact}`
    );
  }
  return compact;
}

function logOutboundError(
  tag: string,
  context: Record<string, unknown>,
  err: unknown,
): void {
  const errObj = err && typeof err === 'object' ? (err as Record<string, unknown>) : null;
  console.error(`\n[${new Date().toISOString()}] [${tag}] FAILED`);
  console.error('  Context:', JSON.stringify(context));
  if (err instanceof Error) {
    console.error(`  Name: ${err.name}`);
    console.error(`  Message: ${err.message}`);
    if (errObj?.status !== undefined) console.error(`  Status: ${String(errObj.status)}`);
    if (errObj?.code !== undefined) console.error(`  Code: ${String(errObj.code)}`);
    if (errObj?.errorDetails !== undefined) {
      try {
        console.error('  Details:', JSON.stringify(errObj.errorDetails, null, 2));
      } catch {
        console.error('  Details:', String(errObj.errorDetails));
      }
    }
    if (err.stack) console.error(`  Stack:\n${err.stack}`);
  } else {
    console.error('  Raw Error:', err);
  }
  console.error('');
}

export class GeminiInteractionsAdapter implements OutboundProviderAdapter {
  readonly providerId = 'gemini' as const;
  readonly adapterName = 'gemini-proxy-interactions';

  private resolveApiKey(): string {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        'GEMINI_API_KEY is not configured in the server environment. Add it in Settings > Secrets to enable the Google Gemini adapter.',
      );
    }
    return apiKey;
  }

  private resolveModel(rawModel?: string): string {
    const candidate = rawModel?.trim() || 'gemini-4-hydrogen';
    // Accept both current models (gemini-4-hydrogen, gemini-3.5-flash-lite) and upcoming future model IDs
    return /^[a-z0-9._:/-]+$/i.test(candidate) ? candidate : 'gemini-4-hydrogen';
  }

  private resolveProxyMode(endpointUrl?: string): {
    mode: 'direct' | 'gemini-base-proxy' | 'openai-chat-proxy';
    targetRoute: string;
    parsedUrl?: URL;
  } {
    const customBase = endpointUrl?.trim() || '';
    if (!customBase) {
      return { mode: 'direct', targetRoute: 'Native @google/genai Server SDK' };
    }
    const parsed = validateExternalUrl(customBase, "Google's Gemini");
    if (parsed.pathname.replace(/\/+$/, '').endsWith('/chat/completions')) {
      return {
        mode: 'openai-chat-proxy',
        targetRoute: parsed.toString(),
        parsedUrl: parsed,
      };
    }
    return {
      mode: 'gemini-base-proxy',
      targetRoute: parsed.toString().replace(/\/+$/, ''),
      parsedUrl: parsed,
    };
  }

  private createClient(parsedProxyUrl?: URL): GoogleGenAI {
    const apiKey = this.resolveApiKey();
    if (parsedProxyUrl) {
      return new GoogleGenAI({
        apiKey,
        httpOptions: {
          baseUrl: parsedProxyUrl.toString().replace(/\/+$/, ''),
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }

  private async callOpenAiProxy(
    proxyUrl: URL,
    model: string,
    prompt: string,
    maxTokens?: number,
  ): Promise<{
    text: string;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  }> {
    const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const upstream = await fetch(proxyUrl.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        ...(maxTokens ? { max_tokens: maxTokens } : {}),
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      throw new Error(
        `Gemini proxy returned HTTP ${upstream.status}${errText ? `: ${errText.slice(0, 200)}` : ''}`,
      );
    }

    const json = (await upstream.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      output_text?: string;
      text?: string;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };
    const text = (
      json.choices?.[0]?.message?.content ??
      json.output_text ??
      json.text ??
      ''
    ).trim();
    return {
      text,
      inputTokens:
        typeof json.usage?.prompt_tokens === 'number' ? json.usage.prompt_tokens : undefined,
      outputTokens:
        typeof json.usage?.completion_tokens === 'number' ? json.usage.completion_tokens : undefined,
      totalTokens:
        typeof json.usage?.total_tokens === 'number' ? json.usage.total_tokens : undefined,
    };
  }

  async testConnection(config: AdapterProviderConfig): Promise<AdapterTestResponse> {
    const started = Date.now();
    const model = this.resolveModel(config.model);
    let targetRoute = 'Native @google/genai Server SDK';

    const apiKeyLen = process.env.GEMINI_API_KEY?.trim().length ?? 0;
    try {
      const routeInfo = this.resolveProxyMode(config.endpointUrl);
      targetRoute = routeInfo.targetRoute;
      console.log(
        `[${new Date().toISOString()}] [Outbound:gemini] testConnection start | model=${model} | route=${targetRoute} | apiKeySet=${apiKeyLen > 0} | apiKeyLen=${apiKeyLen}`,
      );
      const diagnosticPrompt =
        `Respond in 2 concise plain-text lines confirming connectivity:\nStatus: Connected (${model})\nSummary: Real-time reasoning adapter verified.`;

      let sample = '';
      if (routeInfo.mode === 'openai-chat-proxy' && routeInfo.parsedUrl) {
        const proxyRes = await this.callOpenAiProxy(routeInfo.parsedUrl, model, diagnosticPrompt, 96);
        sample = proxyRes.text;
      } else {
        const ai = this.createClient(routeInfo.parsedUrl);
        const interaction = await ai.interactions.create({
          model,
          input: diagnosticPrompt,
          store: false,
        });
        sample = (interaction.output_text ?? '').trim();
      }

      const latencyMs = Date.now() - started;
      console.log(
        `[${new Date().toISOString()}] [Outbound:gemini] testConnection OK | model=${model} | latencyMs=${latencyMs}`,
      );
      return {
        ok: true,
        provider: this.providerId,
        adapter: this.adapterName,
        model,
        targetRoute,
        latencyMs,
        message: `Google's Gemini adapter verified (${model}) in ${latencyMs}ms.`,
        sampleOutput: sample || `Status: Connected (${model})\nSummary: Real-time reasoning adapter verified.`,
        testedAt: new Date().toISOString(),
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      logOutboundError(
        'Outbound:gemini:testConnection',
        { model, targetRoute, latencyMs, apiKeySet: apiKeyLen > 0, apiKeyLen },
        err,
      );
      return {
        ok: false,
        provider: this.providerId,
        adapter: this.adapterName,
        model,
        targetRoute,
        latencyMs,
        message: formatGeminiError(err, model, false),
        testedAt: new Date().toISOString(),
      };
    }
  }

  async sendPrompt(
    config: AdapterProviderConfig,
    exactPrompt: string,
  ): Promise<AdapterEscalateResponse> {
    const started = Date.now();
    const model = this.resolveModel(config.model);
    const routeInfo = this.resolveProxyMode(config.endpointUrl);
    const useSearch = config.useSearchGrounding !== false;

    if (routeInfo.mode === 'openai-chat-proxy' && routeInfo.parsedUrl) {
      const proxyRes = await this.callOpenAiProxy(routeInfo.parsedUrl, model, exactPrompt);
      const latencyMs = Date.now() - started;
      const hasUsage =
        typeof proxyRes.inputTokens === 'number' && typeof proxyRes.outputTokens === 'number';
      const inputTokens = hasUsage ? proxyRes.inputTokens! : estimateTokenCount(exactPrompt);
      const outputTokens = hasUsage ? proxyRes.outputTokens! : estimateTokenCount(proxyRes.text);
      const totalTokens =
        typeof proxyRes.totalTokens === 'number'
          ? proxyRes.totalTokens
          : inputTokens + outputTokens;

      return {
        provider: this.providerId,
        adapter: this.adapterName,
        model,
        targetRoute: routeInfo.targetRoute,
        text: proxyRes.text,
        groundingLinks: [],
        latencyMs,
        inputTokens,
        outputTokens,
        totalTokens,
        tokensEstimated: !hasUsage,
      };
    }

    const apiKeyLen = process.env.GEMINI_API_KEY?.trim().length ?? 0;
    console.log(
      `[${new Date().toISOString()}] [Outbound:gemini] sendPrompt start | model=${model} | grounding=${useSearch} | route=${routeInfo.targetRoute} | apiKeySet=${apiKeyLen > 0} | apiKeyLen=${apiKeyLen} | promptChars=${exactPrompt.length}`,
    );

    const ai = this.createClient(routeInfo.parsedUrl);
    let interaction;
    let effectiveUsedSearch = useSearch;
    try {
      interaction = await ai.interactions.create({
        model,
        input: exactPrompt,
        ...(useSearch ? { tools: [{ type: 'google_search' as const }] } : {}),
        store: false,
      });
    } catch (err) {
      logOutboundError(
        'Outbound:gemini:sendPrompt',
        {
          model,
          useSearchGrounding: useSearch,
          targetRoute: routeInfo.targetRoute,
          apiKeySet: apiKeyLen > 0,
          apiKeyLen,
          promptChars: exactPrompt.length,
        },
        err,
      );
      if (useSearch && isGeminiQuotaError(err)) {
        // Retry once without Google Search grounding when grounding quota is exhausted (common on free/limited keys).
        effectiveUsedSearch = false;
        console.warn(
          `[${new Date().toISOString()}] [Outbound:gemini] Retrying once WITHOUT google_search grounding after 429 quota error...`,
        );
        try {
          interaction = await ai.interactions.create({
            model,
            input: exactPrompt,
            store: false,
          });
        } catch (retryErr) {
          logOutboundError(
            'Outbound:gemini:sendPrompt:retryNoGrounding',
            {
              model,
              useSearchGrounding: false,
              targetRoute: routeInfo.targetRoute,
              apiKeySet: apiKeyLen > 0,
              apiKeyLen,
              promptChars: exactPrompt.length,
            },
            retryErr,
          );
          throw new Error(formatGeminiError(retryErr, model, false));
        }
      } else {
        throw new Error(formatGeminiError(err, model, effectiveUsedSearch));
      }
    }
    const latencyMs = Date.now() - started;
    console.log(
      `[${new Date().toISOString()}] [Outbound:gemini] sendPrompt OK | model=${model} | grounding=${effectiveUsedSearch} | latencyMs=${latencyMs}`,
    );

    const text = (interaction.output_text ?? '').trim();
    const groundingLinks = extractGeminiGroundingLinks(
      interaction as Parameters<typeof extractGeminiGroundingLinks>[0],
    );

    const rawUsage = (
      interaction as {
        usage?: {
          total_input_tokens?: number;
          total_output_tokens?: number;
          total_tokens?: number;
        };
      }
    ).usage;
    const hasUsage =
      typeof rawUsage?.total_input_tokens === 'number' &&
      typeof rawUsage?.total_output_tokens === 'number';
    const inputTokens = hasUsage ? rawUsage!.total_input_tokens! : estimateTokenCount(exactPrompt);
    const outputTokens = hasUsage ? rawUsage!.total_output_tokens! : estimateTokenCount(text);
    const totalTokens =
      typeof rawUsage?.total_tokens === 'number'
        ? rawUsage.total_tokens
        : inputTokens + outputTokens;

    return {
      provider: this.providerId,
      adapter: this.adapterName,
      model,
      targetRoute: routeInfo.targetRoute,
      text,
      groundingLinks,
      latencyMs,
      inputTokens,
      outputTokens,
      totalTokens,
      tokensEstimated: !hasUsage,
    };
  }
}

export class AnthropicClaudeAdapter implements OutboundProviderAdapter {
  readonly providerId = 'claude' as const;
  readonly adapterName = 'anthropic-claude-fable-proxy';

  private resolveKey(config: AdapterProviderConfig, endpointUrl: URL): string | undefined {
    const key = config.apiKey?.trim() || process.env.ANTHROPIC_API_KEY?.trim() || '';
    if (!key && endpointUrl.hostname.toLowerCase() === 'api.anthropic.com') {
      throw new Error(
        'Anthropic Claude API key is required for direct api.anthropic.com calls. Enter a session key in Settings or set ANTHROPIC_API_KEY on the server (or route through your proxy URL).',
      );
    }
    return key || undefined;
  }

  private resolveEndpoint(config: AdapterProviderConfig): URL {
    const raw = config.endpointUrl?.trim() || 'https://api.anthropic.com/v1/messages';
    return validateExternalUrl(raw, "Anthropic's Claude");
  }

  private resolveModel(config: AdapterProviderConfig): string {
    const raw = config.model?.trim();
    if (!raw || raw.toLowerCase() === 'fabable') return 'fable';
    return raw;
  }

  private async invokeUpstream(
    url: URL,
    apiKey: string | undefined,
    model: string,
    prompt: string,
    maxTokens: number,
  ): Promise<{
    ok: boolean;
    status: number;
    text: string;
    errorText?: string;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  }> {
    const isOpenAiProxy = url.pathname.replace(/\/+$/, '').endsWith('/chat/completions');
    const isDirectAnthropic = url.hostname.toLowerCase() === 'api.anthropic.com';

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (!isOpenAiProxy) {
      headers['anthropic-version'] = '2023-06-01';
    }
    if (apiKey) {
      if (isDirectAnthropic) {
        headers['x-api-key'] = apiKey;
      } else if (isOpenAiProxy) {
        headers.Authorization = `Bearer ${apiKey}`;
        headers['x-api-key'] = apiKey;
      } else {
        headers['x-api-key'] = apiKey;
        headers.Authorization = `Bearer ${apiKey}`;
      }
    }

    const upstream = await fetch(url.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      return {
        ok: false,
        status: upstream.status,
        text: '',
        errorText: errText.slice(0, 220),
      };
    }

    const json = (await upstream.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      choices?: Array<{ message?: { content?: string } }>;
      text?: string;
      response?: string;
      usage?: {
        input_tokens?: number;
        output_tokens?: number;
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };

    const anthropicText = (json.content ?? [])
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n')
      .trim();

    const text =
      anthropicText ||
      (json.choices?.[0]?.message?.content ?? json.text ?? json.response ?? '').trim();

    const inputTokens =
      typeof json.usage?.input_tokens === 'number'
        ? json.usage.input_tokens
        : typeof json.usage?.prompt_tokens === 'number'
          ? json.usage.prompt_tokens
          : undefined;
    const outputTokens =
      typeof json.usage?.output_tokens === 'number'
        ? json.usage.output_tokens
        : typeof json.usage?.completion_tokens === 'number'
          ? json.usage.completion_tokens
          : undefined;
    const totalTokens =
      typeof json.usage?.total_tokens === 'number'
        ? json.usage.total_tokens
        : typeof inputTokens === 'number' && typeof outputTokens === 'number'
          ? inputTokens + outputTokens
          : undefined;

    return {
      ok: true,
      status: upstream.status,
      text,
      inputTokens,
      outputTokens,
      totalTokens,
    };
  }

  async testConnection(config: AdapterProviderConfig): Promise<AdapterTestResponse> {
    const started = Date.now();
    const model = this.resolveModel(config);
    let targetRoute = config.endpointUrl?.trim() || 'https://api.anthropic.com/v1/messages';

    try {
      const url = this.resolveEndpoint(config);
      targetRoute = url.toString();
      const apiKey = this.resolveKey(config, url);

      const diagnosticPrompt =
        `Respond in 2 concise plain-text lines confirming connectivity:\nStatus: Connected (${model})\nSummary: Anthropic Claude Fable analytical adapter verified.`;

      const res = await this.invokeUpstream(url, apiKey, model, diagnosticPrompt, 96);
      const latencyMs = Date.now() - started;

      if (!res.ok) {
        logOutboundError(
          'Outbound:claude:testConnection',
          { model, targetRoute, status: res.status, latencyMs },
          new Error(`HTTP ${res.status}: ${res.errorText || 'No error body'}`),
        );
        return {
          ok: false,
          provider: this.providerId,
          adapter: this.adapterName,
          model,
          targetRoute,
          latencyMs,
          message: `Anthropic Claude endpoint returned HTTP ${res.status}${res.errorText ? `: ${res.errorText}` : ''}`,
          testedAt: new Date().toISOString(),
        };
      }

      return {
        ok: true,
        provider: this.providerId,
        adapter: this.adapterName,
        model,
        targetRoute,
        latencyMs,
        message: `Anthropic's Claude (${model}) adapter verified in ${latencyMs}ms.`,
        sampleOutput:
          res.text ||
          `Status: Connected (${model})\nSummary: Anthropic Claude Fable analytical adapter verified.`,
        testedAt: new Date().toISOString(),
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      logOutboundError('Outbound:claude:testConnection', { model, targetRoute, latencyMs }, err);
      return {
        ok: false,
        provider: this.providerId,
        adapter: this.adapterName,
        model,
        targetRoute,
        latencyMs,
        message: err instanceof Error ? err.message : "Anthropic's Claude adapter test failed.",
        testedAt: new Date().toISOString(),
      };
    }
  }

  async sendPrompt(
    config: AdapterProviderConfig,
    exactPrompt: string,
  ): Promise<AdapterEscalateResponse> {
    const started = Date.now();
    const url = this.resolveEndpoint(config);
    const apiKey = this.resolveKey(config, url);
    const model = this.resolveModel(config);

    console.log(
      `[${new Date().toISOString()}] [Outbound:claude] sendPrompt start | model=${model} | route=${url.toString()} | apiKeySet=${Boolean(apiKey)} | promptChars=${exactPrompt.length}`,
    );

    const res = await this.invokeUpstream(url, apiKey, model, exactPrompt, 4096);
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      const err = new Error(
        `Anthropic's Claude returned HTTP ${res.status}${res.errorText ? `: ${res.errorText}` : ''}`,
      );
      logOutboundError(
        'Outbound:claude:sendPrompt',
        { model, targetRoute: url.toString(), status: res.status, latencyMs, promptChars: exactPrompt.length },
        err,
      );
      throw err;
    }
    console.log(
      `[${new Date().toISOString()}] [Outbound:claude] sendPrompt OK | model=${model} | latencyMs=${latencyMs}`,
    );

    const hasUsage = typeof res.inputTokens === 'number' && typeof res.outputTokens === 'number';
    const inputTokens = hasUsage ? res.inputTokens! : estimateTokenCount(exactPrompt);
    const outputTokens = hasUsage ? res.outputTokens! : estimateTokenCount(res.text);
    const totalTokens =
      typeof res.totalTokens === 'number' ? res.totalTokens : inputTokens + outputTokens;

    return {
      provider: this.providerId,
      adapter: this.adapterName,
      model,
      targetRoute: url.toString(),
      text: res.text,
      groundingLinks: [],
      latencyMs,
      inputTokens,
      outputTokens,
      totalTokens,
      tokensEstimated: !hasUsage,
    };
  }
}

const ADAPTER_REGISTRY: Record<OutboundProviderId, OutboundProviderAdapter> = {
  gemini: new GeminiInteractionsAdapter(),
  claude: new AnthropicClaudeAdapter(),
};

export function resolveOutboundAdapter(rawProvider: unknown): OutboundProviderAdapter {
  if (rawProvider === 'gemini') return ADAPTER_REGISTRY.gemini;
  if (rawProvider === 'claude' || rawProvider === 'fable' || rawProvider === 'public-llama') {
    return ADAPTER_REGISTRY.claude;
  }
  throw new Error("Unsupported outbound provider. Choose Google's Gemini or Anthropic's Claude.");
}
