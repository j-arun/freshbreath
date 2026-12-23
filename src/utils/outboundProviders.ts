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
  modelHint: string;
  supportsTransientSessionKey: boolean;
  sessionKeyLabel: string;
}

export const OUTBOUND_PROVIDER_CATALOG: Record<OutboundProviderId, OutboundProviderMeta> = {
  gemini: {
    id: 'gemini',
    name: "Google's Gemini",
    category: 'Real-Time Experience & Live Solutions',
    badge: 'Real-Time Computing & Grounding',
    suggestion:
      'Makes real-time experience, real-time computing, and real-time solutions far better — pairs fast reasoning with live Google Search grounding and supports Gemini 4 Hydrogen, Gemini 3.5 Flash-Lite, and upcoming Gemini models.',
    adapterLabel: 'Google Gemini Proxy / Interactions Adapter (@google/genai)',
    defaultEndpointUrl: '',
    endpointPlaceholder: 'Optional proxy URL (e.g. https://your-proxy.com/gemini or leave blank for direct)',
    defaultModel: 'gemini-4-hydrogen',
    recommendedModels: ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'],
    modelHint: 'Try gemini-helium or gemini-3.5-flash-lite if gemini-4-hydrogen hits quota limits; any upcoming Gemini model ID is supported.',
    supportsTransientSessionKey: false,
    sessionKeyLabel: '',
  },
  claude: {
    id: 'claude',
    name: "Anthropic's Claude",
    category: 'Fable · Analytical Super-Thinker',
    badge: 'Fable Only',
    suggestion:
      'Anthropic Claude (Fable) — super best thinker in solving analytical problems, connecting directly to Anthropic or through your cyber proxy endpoint.',
    adapterLabel: 'Anthropic Claude (Fable) Proxy / Messages Adapter',
    defaultEndpointUrl: 'https://api.anthropic.com/v1/messages',
    endpointPlaceholder: 'https://api.anthropic.com/v1/messages or your cyber proxy URL',
    defaultModel: 'fable',
    recommendedModels: ['fable'],
    modelHint: 'Configured exclusively for Anthropic Claude Fable (custom proxy model IDs also supported).',
    supportsTransientSessionKey: true,
    sessionKeyLabel: 'Anthropic / Proxy Session Key (memory-only, optional if ANTHROPIC_API_KEY is set on server)',
  },
};

export const OUTBOUND_PROVIDER_ORDER: OutboundProviderId[] = ['gemini', 'claude'];

export function createDefaultOutboundProviders(
  legacyFable?: { endpointUrl?: string; model?: string },
): OutboundProvidersConfig {
  const legacyUrl = legacyFable?.endpointUrl?.trim() ?? '';
  return {
    activeProvider: 'gemini',
    gemini: {
      enabled: true,
      endpointUrl: '',
      model: OUTBOUND_PROVIDER_CATALOG.gemini.defaultModel,
      useSearchGrounding: true,
    },
    claude: {
      enabled: true,
      endpointUrl: legacyUrl || OUTBOUND_PROVIDER_CATALOG.claude.defaultEndpointUrl,
      model: OUTBOUND_PROVIDER_CATALOG.claude.defaultModel,
    },
  };
}

export function normalizeOutboundProviders(
  payload: Pick<EncryptedVaultPayload, 'outboundProviders' | 'fableConfig'>,
): OutboundProvidersConfig {
  const defaults = createDefaultOutboundProviders(payload.fableConfig);
  const existing = payload.outboundProviders as
    | (Omit<Partial<OutboundProvidersConfig>, 'activeProvider'> & {
        activeProvider?: string;
        fable?: { endpointUrl?: string; model?: string };
      })
    | undefined;

  if (!existing) {
    return defaults;
  }

  const rawClaudeModel = existing.claude?.model?.trim() || '';
  const migratedClaudeModel =
    !rawClaudeModel ||
    rawClaudeModel.toLowerCase() === 'fabable' ||
    rawClaudeModel.startsWith('claude-sonnet-') ||
    rawClaudeModel.startsWith('claude-3-')
      ? defaults.claude.model
      : rawClaudeModel;

  const activeProvider: OutboundProviderId =
    existing.activeProvider === 'claude' || existing.activeProvider === 'fable'
      ? 'claude'
      : 'gemini';

  return {
    activeProvider,
    gemini: {
      enabled: existing.gemini?.enabled ?? true,
      endpointUrl: existing.gemini?.endpointUrl ?? defaults.gemini.endpointUrl,
      model: existing.gemini?.model?.trim() || defaults.gemini.model,
      useSearchGrounding: existing.gemini?.useSearchGrounding ?? true,
    },
    claude: {
      enabled: existing.claude?.enabled ?? true,
      endpointUrl:
        existing.claude?.endpointUrl?.trim() ||
        existing.fable?.endpointUrl?.trim() ||
        defaults.claude.endpointUrl,
      model: migratedClaudeModel,
    },
  };
}

export function formatProviderDisplayName(provider: string): string {
  switch (provider) {
    case 'gemini':
      return "Google's Gemini · Real-Time Intelligence";
    case 'claude':
    case 'fable':
    case 'public-llama':
      return "Anthropic's Claude · Fable";
    default:
      return provider;
  }
}
