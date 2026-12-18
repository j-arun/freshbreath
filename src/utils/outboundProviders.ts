import {
  EncryptedVaultPayload,
  OutboundProviderId,
  OutboundProvidersConfig,
} from '../types/planner';

export interface OutboundProviderMeta {
  id: OutboundProviderId;
  name: string;
  category: string;
  badge: string;
  suggestion: string;
  adapterLabel: string;
  defaultEndpointUrl: string;
  endpointPlaceholder: string;
  defaultModel: string;
  recommendedModels: string[];
  requiresExternalUrl: boolean;
  supportsTransientSessionKey: boolean;
  sessionKeyLabel: string;
}

export const OUTBOUND_PROVIDER_CATALOG: Record<OutboundProviderId, OutboundProviderMeta> = {
  gemini: {
    id: 'gemini',
    name: 'Gemini',
    category: 'Real-Time Experience & Live Solutions',
    badge: 'Best for Real-Time',
    suggestion:
      'Makes real-time experience, real-time computing, and real-time solutions far better — pairs fast reasoning with live Google Search grounding for current schedules, rules, pricing, and up-to-date local solutions.',
    adapterLabel: 'Gemini Interactions Adapter (@google/genai)',
    defaultEndpointUrl: '',
    endpointPlaceholder: 'Optional custom proxy URL (leave blank for native server @google/genai)',
    defaultModel: 'gemini-4-hydrogen',
    recommendedModels: ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
    requiresExternalUrl: false,
    supportsTransientSessionKey: false,
    sessionKeyLabel: '',
  },
  claude: {
    id: 'claude',
    name: 'Anthropic Claude',
    category: 'Structured Synthesis & Policy Reasoning',
    badge: 'Nuanced Synthesis',
    suggestion:
      'Built for careful, structured synthesis, policy and contract breakdown, and balanced multi-constraint planning through the Anthropic Messages API adapter.',
    adapterLabel: 'Anthropic Messages Adapter (/v1/messages)',
    defaultEndpointUrl: 'https://api.anthropic.com/v1/messages',
    endpointPlaceholder: 'https://api.anthropic.com/v1/messages',
    defaultModel: 'claude-sonnet-4-20250514',
    recommendedModels: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
    requiresExternalUrl: true,
    supportsTransientSessionKey: true,
    sessionKeyLabel: 'Anthropic Session API Key (memory-only, optional if ANTHROPIC_API_KEY is set on server)',
  },
  fable: {
    id: 'fable',
    name: 'Fable',
    category: 'Analytical Super-Thinker',
    badge: 'Super Best Analytical Thinker',
    suggestion:
      'The super best thinker in solving analytical problems — our premier analytical super-thinker engineered for deep multi-variable reasoning, rigorous logic chains, and complex analytical problem solving.',
    adapterLabel: 'Fable OpenAI-Compatible Adapter (/v1/chat/completions)',
    defaultEndpointUrl: '',
    endpointPlaceholder: 'https://api.your-fable-endpoint.com/v1/chat/completions',
    defaultModel: 'llama-3.3-70b-instruct',
    recommendedModels: ['llama-3.3-70b-instruct', 'deepseek-r1-distill-llama-70b'],
    requiresExternalUrl: true,
    supportsTransientSessionKey: true,
    sessionKeyLabel: 'Fable Session Bearer Token (memory-only, optional if FABLE_API_KEY is set on server)',
  },
};

export const OUTBOUND_PROVIDER_ORDER: OutboundProviderId[] = ['gemini', 'claude', 'fable'];

export function createDefaultOutboundProviders(
  legacyFable?: { endpointUrl?: string; model?: string },
): OutboundProvidersConfig {
  const legacyUrl = legacyFable?.endpointUrl?.trim() ?? '';
  const legacyModel = legacyFable?.model?.trim() ?? '';
  return {
    activeProvider: legacyUrl ? 'fable' : 'gemini',
    gemini: {
      enabled: true,
      endpointUrl: '',
      model: OUTBOUND_PROVIDER_CATALOG.gemini.defaultModel,
      useSearchGrounding: true,
    },
    claude: {
      enabled: true,
      endpointUrl: OUTBOUND_PROVIDER_CATALOG.claude.defaultEndpointUrl,
      model: OUTBOUND_PROVIDER_CATALOG.claude.defaultModel,
    },
    fable: {
      enabled: true,
      endpointUrl: legacyUrl,
      model: legacyModel || OUTBOUND_PROVIDER_CATALOG.fable.defaultModel,
    },
  };
}

export function normalizeOutboundProviders(
  payload: Pick<EncryptedVaultPayload, 'outboundProviders' | 'fableConfig'>,
): OutboundProvidersConfig {
  const defaults = createDefaultOutboundProviders(payload.fableConfig);
  const existing = payload.outboundProviders;
  if (!existing) {
    return defaults;
  }

  return {
    activeProvider:
      existing.activeProvider === 'claude' ||
      existing.activeProvider === 'fable' ||
      existing.activeProvider === 'gemini'
        ? existing.activeProvider
        : defaults.activeProvider,
    gemini: {
      enabled: existing.gemini?.enabled ?? true,
      endpointUrl: existing.gemini?.endpointUrl ?? defaults.gemini.endpointUrl,
      model: existing.gemini?.model?.trim() || defaults.gemini.model,
      useSearchGrounding: existing.gemini?.useSearchGrounding ?? true,
    },
    claude: {
      enabled: existing.claude?.enabled ?? true,
      endpointUrl: existing.claude?.endpointUrl ?? defaults.claude.endpointUrl,
      model: existing.claude?.model?.trim() || defaults.claude.model,
    },
    fable: {
      enabled: existing.fable?.enabled ?? true,
      endpointUrl:
        existing.fable?.endpointUrl !== undefined
          ? existing.fable.endpointUrl
          : defaults.fable.endpointUrl,
      model: existing.fable?.model?.trim() || defaults.fable.model,
    },
  };
}

export function formatProviderDisplayName(provider: string): string {
  switch (provider) {
    case 'gemini':
      return 'Gemini · Real-Time Intelligence';
    case 'claude':
      return 'Anthropic Claude';
    case 'fable':
      return 'Fable · Analytical Super-Thinker';
    case 'public-llama':
      return 'Fable / Public Llama';
    default:
      return provider;
  }
}
