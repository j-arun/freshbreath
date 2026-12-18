import { GoogleGenAI } from '@google/genai';

export type OutboundProviderId = 'gemini' | 'claude' | 'fable';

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
  latencyMs: number;
  message: string;
  sampleOutput?: string;
}

export interface AdapterEscalateResponse {
  provider: OutboundProviderId;
  adapter: string;
  text: string;
  groundingLinks: GroundingLink[];
}

export interface OutboundProviderAdapter {
  readonly providerId: OutboundProviderId;
  readonly adapterName: string;
  testConnection(config: AdapterProviderConfig): Promise<AdapterTestResponse>;
  sendPrompt(config: AdapterProviderConfig, exactPrompt: string): Promise<AdapterEscalateResponse>;
}

const ALLOWED_GEMINI_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-4-carbon',
]);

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

export class GeminiInteractionsAdapter implements OutboundProviderAdapter {
  readonly providerId = 'gemini' as const;
  readonly adapterName = 'gemini-interactions';

  private createClient(endpointUrl?: string): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        'GEMINI_API_KEY is not configured in the server environment. Add it in Settings > Secrets to enable the Gemini adapter.',
      );
    }

    const customBase = endpointUrl?.trim();
    if (customBase) {
      const parsed = validateExternalUrl(customBase, 'Gemini');
      return new GoogleGenAI({
        apiKey,
        httpOptions: {
          baseUrl: parsed.toString().replace(/\/+$/, ''),
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });
    }

    return new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }

  private resolveModel(rawModel?: string): string {
    const candidate = rawModel?.trim() || 'gemini-4-hydrogen';
    return ALLOWED_GEMINI_MODELS.has(candidate) || /^[a-z0-9.-]+$/i.test(candidate)
      ? candidate
      : 'gemini-4-hydrogen';
  }

  async testConnection(config: AdapterProviderConfig): Promise<AdapterTestResponse> {
    const started = Date.now();
    const model = this.resolveModel(config.model);
    try {
      const ai = this.createClient(config.endpointUrl);
      const interaction = await ai.interactions.create({
        model,
        input: 'Respond with exactly: GEMINI_ADAPTER_OK',
        store: false,
      });
      const latencyMs = Date.now() - started;
      const sample = (interaction.output_text ?? '').trim();
      return {
        ok: true,
        provider: this.providerId,
        adapter: this.adapterName,
        model,
        latencyMs,
        message: `Gemini adapter verified (${model}) in ${latencyMs}ms.`,
        sampleOutput: sample.slice(0, 120),
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const msg = err instanceof Error ? err.message : 'Gemini adapter test failed.';
      return {
        ok: false,
        provider: this.providerId,
        adapter: this.adapterName,
        model,
        latencyMs,
        message: msg,
      };
    }
  }

  async sendPrompt(
    config: AdapterProviderConfig,
    exactPrompt: string,
  ): Promise<AdapterEscalateResponse> {
    const ai = this.createClient(config.endpointUrl);
    const model = this.resolveModel(config.model);
    const useSearch = config.useSearchGrounding !== false;

    const interaction = await ai.interactions.create({
      model,
      input: exactPrompt,
      ...(useSearch ? { tools: [{ type: 'google_search' as const }] } : {}),
      store: false,
    });

    const text = (interaction.output_text ?? '').trim();
    const groundingLinks = extractGeminiGroundingLinks(
      interaction as Parameters<typeof extractGeminiGroundingLinks>[0],
    );

    return {
      provider: this.providerId,
      adapter: this.adapterName,
      text,
      groundingLinks,
    };
  }
}

export class AnthropicClaudeAdapter implements OutboundProviderAdapter {
  readonly providerId = 'claude' as const;
  readonly adapterName = 'anthropic-messages';

  private resolveKey(config: AdapterProviderConfig): string {
    const key = config.apiKey?.trim() || process.env.ANTHROPIC_API_KEY?.trim() || '';
    if (!key) {
      throw new Error(
        'Anthropic Claude API key is required. Enter a session key in Settings/Modal or set ANTHROPIC_API_KEY on the server.',
      );
    }
    return key;
  }

  private resolveEndpoint(config: AdapterProviderConfig): URL {
    const raw = config.endpointUrl?.trim() || 'https://api.anthropic.com/v1/messages';
    return validateExternalUrl(raw, 'Anthropic Claude');
  }

  private resolveModel(config: AdapterProviderConfig): string {
    return config.model?.trim() || 'claude-sonnet-4-20250514';
  }

  async testConnection(config: AdapterProviderConfig): Promise<AdapterTestResponse> {
    const started = Date.now();
    const model = this.resolveModel(config);
    try {
      const url = this.resolveEndpoint(config);
      const apiKey = this.resolveKey(config);

      const upstream = await fetch(url.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 24,
          messages: [{ role: 'user', content: 'Respond with exactly: CLAUDE_ADAPTER_OK' }],
        }),
      });

      const latencyMs = Date.now() - started;
      if (!upstream.ok) {
        const errText = await upstream.text().catch(() => '');
        return {
          ok: false,
          provider: this.providerId,
          adapter: this.adapterName,
          model,
          latencyMs,
          message: `Anthropic Claude endpoint returned HTTP ${upstream.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`,
        };
      }

      const json = (await upstream.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      const sample = (json.content ?? [])
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join(' ')
        .trim();

      return {
        ok: true,
        provider: this.providerId,
        adapter: this.adapterName,
        model,
        latencyMs,
        message: `Anthropic Claude adapter verified (${model}) in ${latencyMs}ms.`,
        sampleOutput: sample.slice(0, 120),
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      return {
        ok: false,
        provider: this.providerId,
        adapter: this.adapterName,
        model,
        latencyMs,
        message: err instanceof Error ? err.message : 'Anthropic Claude adapter test failed.',
      };
    }
  }

  async sendPrompt(
    config: AdapterProviderConfig,
    exactPrompt: string,
  ): Promise<AdapterEscalateResponse> {
    const url = this.resolveEndpoint(config);
    const apiKey = this.resolveKey(config);
    const model = this.resolveModel(config);

    const upstream = await fetch(url.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        messages: [{ role: 'user', content: exactPrompt }],
      }),
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      throw new Error(
        `Anthropic Claude returned HTTP ${upstream.status}${errText ? `: ${errText.slice(0, 200)}` : ''}`,
      );
    }

    const json = (await upstream.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const text = (json.content ?? [])
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n')
      .trim();

    return {
      provider: this.providerId,
      adapter: this.adapterName,
      text,
      groundingLinks: [],
    };
  }
}

export class FableAnalyticalAdapter implements OutboundProviderAdapter {
  readonly providerId = 'fable' as const;
  readonly adapterName = 'openai-compatible-fable';

  private resolveEndpoint(config: AdapterProviderConfig): URL {
    const raw = config.endpointUrl?.trim() || '';
    if (!raw) {
      throw new Error(
        'Fable endpoint URL is not configured yet. Set your Fable OpenAI-compatible URL in Settings first.',
      );
    }
    return validateExternalUrl(raw, 'Fable');
  }

  private resolveModel(config: AdapterProviderConfig): string {
    return config.model?.trim() || 'llama-3.3-70b-instruct';
  }

  private buildHeaders(config: AdapterProviderConfig): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const apiKey = config.apiKey?.trim() || process.env.FABLE_API_KEY?.trim() || '';
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    return headers;
  }

  async testConnection(config: AdapterProviderConfig): Promise<AdapterTestResponse> {
    const started = Date.now();
    const model = this.resolveModel(config);
    try {
      const url = this.resolveEndpoint(config);
      const headers = this.buildHeaders(config);

      const upstream = await fetch(url.toString(), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          max_tokens: 24,
          messages: [{ role: 'user', content: 'Respond with exactly: FABLE_ADAPTER_OK' }],
        }),
      });

      const latencyMs = Date.now() - started;
      if (!upstream.ok) {
        const errText = await upstream.text().catch(() => '');
        return {
          ok: false,
          provider: this.providerId,
          adapter: this.adapterName,
          model,
          latencyMs,
          message: `Fable endpoint returned HTTP ${upstream.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`,
        };
      }

      const json = (await upstream.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        text?: string;
        response?: string;
      };
      const sample = (json.choices?.[0]?.message?.content ?? json.text ?? json.response ?? '').trim();

      return {
        ok: true,
        provider: this.providerId,
        adapter: this.adapterName,
        model,
        latencyMs,
        message: `Fable Analytical Super-Thinker adapter verified (${model}) in ${latencyMs}ms.`,
        sampleOutput: sample.slice(0, 120),
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      return {
        ok: false,
        provider: this.providerId,
        adapter: this.adapterName,
        model,
        latencyMs,
        message: err instanceof Error ? err.message : 'Fable adapter test failed.',
      };
    }
  }

  async sendPrompt(
    config: AdapterProviderConfig,
    exactPrompt: string,
  ): Promise<AdapterEscalateResponse> {
    const url = this.resolveEndpoint(config);
    const headers = this.buildHeaders(config);
    const model = this.resolveModel(config);

    const upstream = await fetch(url.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: exactPrompt }],
      }),
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      throw new Error(
        `Fable endpoint returned HTTP ${upstream.status}${errText ? `: ${errText.slice(0, 200)}` : ''}`,
      );
    }

    const json = (await upstream.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      text?: string;
      response?: string;
    };
    const text = (json.choices?.[0]?.message?.content ?? json.text ?? json.response ?? '').trim();

    return {
      provider: this.providerId,
      adapter: this.adapterName,
      text,
      groundingLinks: [],
    };
  }
}

const ADAPTER_REGISTRY: Record<OutboundProviderId, OutboundProviderAdapter> = {
  gemini: new GeminiInteractionsAdapter(),
  claude: new AnthropicClaudeAdapter(),
  fable: new FableAnalyticalAdapter(),
};

export function resolveOutboundAdapter(rawProvider: unknown): OutboundProviderAdapter {
  if (rawProvider === 'gemini') return ADAPTER_REGISTRY.gemini;
  if (rawProvider === 'claude') return ADAPTER_REGISTRY.claude;
  if (rawProvider === 'fable' || rawProvider === 'public-llama') return ADAPTER_REGISTRY.fable;
  throw new Error('Unsupported outbound provider. Choose Gemini, Anthropic Claude, or Fable.');
}
