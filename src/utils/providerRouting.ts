import { LifeProjectTemplateId, OutboundProviderId } from '../types/planner';

export interface ProviderRoutingDecision {
  provider: OutboundProviderId;
  label: string;
  reason: string;
}

/**
 * Decides which public LLM is responsible for a given Life / Project scenario.
 * - Gemini handles live real-world lookups (routes, venues, hours, pricing, stock, links).
 * - Claude handles open-ended analytical comparisons, structured trade-offs, and planning logic.
 */
export function getRecommendedProviderForScenario(
  templateId?: LifeProjectTemplateId,
): ProviderRoutingDecision {
  if (templateId === 'custom') {
    return {
      provider: 'claude',
      label: 'Claude',
      reason: 'Deep analytical trade-offs & structured reasoning',
    };
  }

  switch (templateId) {
    case 'commute':
      return {
        provider: 'gemini',
        label: 'Gemini',
        reason: 'Live transit routes, timings, fares & links',
      };
    case 'shopping':
      return {
        provider: 'gemini',
        label: 'Gemini',
        reason: 'Live product tiers, stores, prices & availability',
      };
    case 'trips':
      return {
        provider: 'gemini',
        label: 'Gemini',
        reason: 'Live transit, weather odds, stays & hours',
      };
    case 'outing':
      return {
        provider: 'gemini',
        label: 'Gemini',
        reason: 'Live showtimes, venue hours, locations & links',
      };
    case 'gifts':
      return {
        provider: 'gemini',
        label: 'Gemini',
        reason: 'Live product ideas, shops, hours & delivery',
      };
    case 'medicines':
      return {
        provider: 'gemini',
        label: 'Gemini',
        reason: 'Live pharmacy branches, 24×7 hours & contacts',
      };
    case 'grocery':
      return {
        provider: 'gemini',
        label: 'Gemini',
        reason: 'Live local markets, hours, offers & pre-order',
      };
    case 'diet':
      return {
        provider: 'gemini',
        label: 'Gemini',
        reason: 'Live nearby eateries, hours, highlights & deals',
      };
    case 'party':
      return {
        provider: 'gemini',
        label: 'Gemini',
        reason: 'Live venue context, weather & return transit',
      };
    default:
      return {
        provider: 'gemini',
        label: 'Gemini',
        reason: 'Live real-world facts, options & verified links',
      };
  }
}
