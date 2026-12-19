import { LifeProjectTemplateId } from '../types/planner';

export interface LifeProjectTemplate {
  id: LifeProjectTemplateId;
  label: string;
  shortTag: string;
  description: string;
  suggestedTitle: string;
  starterPrompt: string;
  realTimeFocus: string;
  explorationGuide: string;
  escalationStructure: string;
  embeddingFormat: string;
}

export const LIFE_PROJECT_TEMPLATES: LifeProjectTemplate[] = [
  {
    id: 'commute',
    label: 'Personal Commute',
    shortTag: 'Modes & Priority',
    description:
      'All commute options—fastest at-any-cost, smart mixed-mode, and budget—matched to your deadline and trip priority.',
    suggestedTitle: 'Commute Plan: All Modes by Priority & Reach-By Time',
    starterPrompt:
      'I need to travel from [Origin / Place 1] to [Destination / Place 2] on [Day / Date] and reach by [Target Arrival Time, e.g., 8:45 AM] (departing around [Window, e.g., 7:00 – 8:00 AM]). Trip priority: [High Criticality (Interview / Exam / Flight — must reach on time at any cost) | Routine Work (balanced time & cost) | Leisure / Outing (relaxed & affordable)]. Show me ALL viable single-mode and mixed-mode options (costliest/fastest, moderate mixed-mode, and most affordable) with cut-off departure times and a backup route.',
    realTimeFocus:
      'Cover all budget tiers (fastest at-any-cost, smart mixed-mode connectors, and budget transit) working backward from reach-by time and weighted by trip criticality (interview vs daily work vs leisure).',
    explorationGuide:
      'Confirm Origin -> Destination, strict reach-by deadline ("what time I must arrive"), and trip priority/criticality (Must-Not-Be-Late like Interview vs Routine Work vs Low-Priority Leisure) in 1 crisp question.',
    escalationStructure:
      'Ask Gemini NOT to limit to a single mode like only metro or only bus. Ask for ALL practical commute options from Origin to Destination arriving safely before the target reach-by time across 3 tiers: (1) Fastest / Highest-Reliability (costliest direct cab/express at any cost for critical trips), (2) Smart Mixed-Mode Combinations (e.g., Metro + Last-Mile Auto/Cab, Express Bus + Feeder, Rail + Bike-Taxi balancing speed, comfort & moderate fare), and (3) Most Affordable / Budget Transit (city bus, suburban rail, shared shuttle). Include exact cut-off departure slots, door-to-door time, safety/comfort notes, fare ranges, and 1 fallback route.',
    embeddingFormat:
      'Format appliedNarrative with clean section headings:\n- Priority Match & Recommended Departure Cut-Off (tied to Interview/Critical vs Work vs Leisure)\n- All Commute Options Across Tiers (1. Fastest / Any-Cost · 2. Smart Mixed-Mode / Balanced · 3. Most Affordable / Budget)\n- Last-Mile Transfers & Weather/Surge Backup',
  },
  {
    id: 'shopping',
    label: "Buyer's Choice",
    shortTag: 'All Tiers & Fit',
    description:
      'All product categories and price/quality tiers rated and matched discreetly to your buying capability and buying profile.',
    suggestedTitle: "Buyer's Choice: All Options, Ratings & Best Fit to Buy",
    starterPrompt:
      'I am looking for [items to buy — e.g., casual t-shirts, a quiet room cooler, and an everyday fragrance] around [City / Neighborhood]. Please break down ALL viable product types/categories across budget, balanced mid-range, and premium tiers—rate each on real quality, performance/fragrance/longevity, and value—recommend the best tier matching my buying profile, and show current availability plus verified local stores or online sellers.',
    realTimeFocus:
      'Present ALL worthwhile product categories and Entry/Mid/Premium tiers with clear performance ratings, discreetly highlight the tier best aligned to the user’s buying capability and lifestyle, and verify live store/online stock.',
    explorationGuide:
      'Clarify the exact items, primary use-case/climate, and any personal taste or local-vs-online preference in 1 step—using buying capability from the private profile discreetly rather than asking intrusive budget questions.',
    escalationStructure:
      'Ask Gemini for ALL solid product types/categories across the full value spectrum (Entry/Affordable, Balanced Mid-Range, and Premium/Flagship — never just one narrow pick) for each requested item: rate each on durability, key performance specs (e.g., fragrance longevity/notes, fabric breathability, cooling/noise), current stock availability, and verified local shops plus trusted online sellers.',
    embeddingFormat:
      'Format appliedNarrative with clean section headings:\n- Recommended Fit for Your Buying Profile (calibrated discreetly to your private capability & comfort preferences without quoting income/PII)\n- All Choices Across Tiers (Budget Value · Balanced Mid-Range · Premium Flagship — with Ratings & Trade-Offs)\n- Verified Local Stores & Online Availability',
  },
  {
    id: 'trips',
    label: 'Trips',
    shortTag: 'Routes & Odds',
    description:
      'Origin-to-destination itineraries, transport reliability, seasonal weather/crowd odds, and realistic pacing.',
    suggestedTitle: 'Trip Plan & Live Reality Check',
    starterPrompt:
      'I am planning a trip from [Origin City] to [Destination] around [Dates / Duration] for [number of travelers]. Suggest the smoothest travel modes, realistic weather/crowd odds for those dates, well-located stay areas, a relaxed day-by-day flow, and practical contingencies.',
    realTimeFocus:
      'Compare transit legs, seasonal weather or crowd probabilities, safe/convenient neighborhoods to stay, realistic daily buffer times, and local highlights.',
    explorationGuide:
      'Confirm Origin -> Destination, exact travel dates/days, pace preference (relaxed vs packed), and budget tier so live transit + seasonal odds can be checked immediately.',
    escalationStructure:
      'Ask Gemini for: (1) best transit options from Origin to Destination (flight/train/road timings & reliability), (2) seasonal weather, road, and crowd probabilities for those dates, (3) 2-3 best-located neighborhoods to stay, and (4) an unhurried day-by-day route with realistic transit buffers.',
    embeddingFormat:
      'Format appliedNarrative with clean section headings:\n- Transit Legs & Best Timing\n- Weather, Crowd Odds & Stay Neighborhoods\n- Relaxed Day Flow & Practical Contingencies',
  },
  {
    id: 'party',
    label: 'Party',
    shortTag: 'Wear, Order & Flow',
    description:
      'Complete event gameplan: getting there smoothly, what to wear, smart menu picks, and easy conversation.',
    suggestedTitle: 'Party Plan: Travel, Outfit, Menu & Social Flow',
    starterPrompt:
      'I am attending / hosting a [occasion — e.g., evening birthday / dinner gathering] on [Day & Date] around [Area / Venue] during [Time Slot]. Help me plan how to commute comfortably, what outfit fits the venue and weather best, smart food & drink picks to order or serve, and natural ways to mingle and wrap up smoothly.',
    realTimeFocus:
      'Cover arrival/return commute timing, venue-appropriate outfit suggestions, thoughtful menu/drink selections matching personal preferences discreetly, and relaxed social conversation cues.',
    explorationGuide:
      'Clarify venue vibe/area, day/time slot, role (guest vs host), and whether outfit, menu, or return commute needs priority in 1 quick round.',
    escalationStructure:
      'Ask Gemini for: (1) venue vibe, dress code norm, and local weather for that date/evening, (2) traffic/parking or reliable late-evening return commute around that venue, (3) smart menu/starter/mocktail or drink pairing styles that fit the venue comfortably, and (4) natural conversation/etiquette tips for that setting.',
    embeddingFormat:
      'Format appliedNarrative around the 4 Party Pillars:\n- 1. Arrival & Return Commute\n- 2. What to Wear (Venue & Weather Fit)\n- 3. What to Order / Serve\n- 4. Social Flow & Easy Conversation',
  },
  {
    id: 'outing',
    label: 'Outing & Mall',
    shortTag: 'Time Planner',
    description:
      'Time-blocked plan combining cinema showtimes, shopping malls, parks, and amusement spots without rushing.',
    suggestedTitle: 'Cinema, Mall & Park Day-Out Time Planner',
    starterPrompt:
      'Plan a smooth, unhurried outing around [City / Mall / Area] on [Day] from [Start Time] to [End Time]. Combine [cinema showtimes], [mall browsing & dining], and nearby [park walk or amusement/arcade spots] in the smartest order so I beat peak crowds, balance walking/breaks, and stick to [budget].',
    realTimeFocus:
      'Check showtime windows, mall & park opening hours, crowd-avoidance sequence, easy parking/metro access, dining breaks, and nearby amusement options.',
    explorationGuide:
      'Confirm target mall/area, start-to-end hours, must-include stops (cinema / shopping / dining / park / amusements), and walking pace so Gemini can build an exact sequence.',
    escalationStructure:
      'Ask Gemini for: (1) current cinema showtime windows, mall hours, and nearby park/amusement opening hours in that area on that day, (2) peak crowd hours to avoid, (3) logical sequence minimizing walking/backtracking, and (4) convenient parking/metro points and good rest/dining stops.',
    embeddingFormat:
      'Format appliedNarrative as a clean chronological planner:\n- Optimal Time-Block Sequence (Cinema -> Mall -> Dining -> Park/Amusements)\n- Crowd & Energy Notes (Parking / Transit / Rest Breaks)\n- Smart Swaps If Showtimes Shift',
  },
  {
    id: 'gifts',
    label: 'Gifts',
    shortTag: 'Ideas & Shops',
    description:
      'Thoughtful gift tiers matched to personality and budget, paired with verified local shops.',
    suggestedTitle: 'Gift Ideas, Tiers & Where to Buy',
    starterPrompt:
      'I want a thoughtful gift for [recipient / occasion] within a budget of [amount] around [City / Area]. Suggest 3–4 distinct gift directions (practical, experiential, and memorable), explain why each lands well, and point me to reputable local boutiques or trusted stores.',
    realTimeFocus:
      'Generate distinct budget-aligned gift categories, creative presentation touches, and verified local shops or reliable same-day/quick-delivery options.',
    explorationGuide:
      'Confirm occasion, strict budget ceiling, recipient style/interests, and deadline (in-store today vs delivery) in 1 crisp step.',
    escalationStructure:
      'Ask Gemini for: (1) 3-4 distinct gift directions across budget tiers (practical, experiential, keepsake), (2) reputable local boutiques, specialty gift shops, or reliable fast-delivery options in that city/area, and (3) simple presentation/wrapping touches.',
    embeddingFormat:
      'Format appliedNarrative with clean section headings:\n- Top Gift Directions & Why Each Fits\n- Verified Local Shops & Quick-Buy Options\n- Presentation & Final Pick Tip',
  },
  {
    id: 'medicines',
    label: 'Medicines',
    shortTag: 'Stock & Timing',
    description:
      'Discreet check on pharmacy availability, generic/brand options, refill timing, and 24×7 access.',
    suggestedTitle: 'Medicine Availability & Pharmacy Check',
    starterPrompt:
      'I need to source [medicine names / wellness refills] around [City / Neighborhood] by [timeframe]. Check nearby trusted pharmacies (including 24×7 stores or verified delivery options), confirm practical pack/timing logistics, and suggest clean reminders without exposing private details.',
    realTimeFocus:
      'Locate nearby reputable pharmacies, 24×7 branches, authorized delivery windows, and practical refill scheduling while keeping personal health notes strictly private.',
    explorationGuide:
      'Confirm general city/area, urgency (today vs routine refill), and pickup vs doorstep delivery preference—without ever exporting private medical history.',
    escalationStructure:
      'Ask Gemini strictly (zero health history or personal details) for: trusted major or 24x7 pharmacy chains and verified authorized delivery platforms operating in that neighborhood/city, typical operating hours, and general availability/prescription-desk tips.',
    embeddingFormat:
      'Format appliedNarrative with clean section headings:\n- Trusted Nearby & 24x7 Pharmacies\n- Verified Delivery Windows & Backup Stores\n- Refill & Pickup Checklist (Private Locally)',
  },
  {
    id: 'grocery',
    label: 'Grocery',
    shortTag: 'Pantry & Fresh',
    description:
      'Structured fresh-vs-staple shopping lists, seasonal picks, gentle pantry swaps, and local markets.',
    suggestedTitle: 'Smart Grocery & Fresh Restock Plan',
    starterPrompt:
      'Help me plan a [weekly / monthly] grocery run around [Neighborhood / City] for [fresh produce, pantry staples, and light snacks] within [budget]. Organize the list by aisle/freshness, suggest seasonal picks or smarter swaps, and highlight the best local markets or value spots.',
    realTimeFocus:
      'Check seasonal produce quality, local supermarket/farmers-market choices, smart pantry staples, and batching order so perishables stay fresh.',
    explorationGuide:
      'Confirm restock span (weekly/monthly), budget, neighborhood, and fresh produce vs pantry focus in 1 quick step.',
    escalationStructure:
      'Ask Gemini for: (1) current in-season produce and value picks in that region, (2) well-reviewed local supermarkets, fresh markets, or wholesale spots in that neighborhood, and (3) smart shopping sequence (dry goods before chilled/fresh).',
    embeddingFormat:
      'Format appliedNarrative with clean section headings:\n- Structured List (Fresh Produce · Pantry Staples · Light Snacks)\n- Seasonal Picks & Gentle Swaps\n- Best Nearby Markets & Value Timing',
  },
  {
    id: 'diet',
    label: 'Diet & Meals',
    shortTag: 'Meals & Spots',
    description:
      'Practical meal rotations, gentle ingredient swaps, and clean dine-out or delivery choices.',
    suggestedTitle: 'Balanced Meal Ideas & Local Food Picks',
    starterPrompt:
      'Suggest a practical [weekday / travel / lighter] meal rotation around [City / Area] that keeps energy steady with [minimal / moderate] cooking effort. Include simple home swaps plus reliable nearby eateries or clean tiffin/delivery spots.',
    realTimeFocus:
      'Recommend balanced meal structures, gentle ingredient alternatives, and clean, well-reviewed nearby restaurants or healthy meal spots tailored discreetly.',
    explorationGuide:
      'Confirm setting (home weekday vs travel), cooking effort available, and meal windows needing help in 1 focused round.',
    escalationStructure:
      'Ask Gemini for (strictly Zero-PII—only general preferences like light/fresh/low-spice/balanced): well-reviewed, hygienic nearby eateries, clean tiffin/meal services, or healthy restaurant spots in that neighborhood along with simple balanced meal formats.',
    embeddingFormat:
      'Format appliedNarrative with clean section headings:\n- Practical Meal Rotation & Gentle Swaps\n- Verified Nearby Clean Eateries / Delivery Spots\n- Prep & Hydration Rhythm',
  },
  {
    id: 'custom',
    label: 'Custom Project',
    shortTag: 'Open Explore',
    description:
      'Blank canvas for any open-ended idea, scenario comparison, or live real-time lookup.',
    suggestedTitle: '',
    starterPrompt: '',
    realTimeFocus:
      'Explore scenarios, widen trade-offs, and pull real-world facts, comparisons, or locations via Gemini whenever live data strengthens the plan.',
    explorationGuide:
      'Identify the top 1–2 missing specifics (location, budget, timeline, or key trade-off) and determine whether live search adds clarity.',
    escalationStructure:
      'Ask Gemini for crisp real-world comparisons, concrete options with pros/cons, and verified locations or live facts matching the user goal.',
    embeddingFormat:
      'Format appliedNarrative cleanly into:\n- Key Options & Comparisons\n- Verified Locations / Real-World Context\n- Recommended Direction & Backup',
  },
];

export function getLifeProjectTemplate(id?: LifeProjectTemplateId): LifeProjectTemplate | undefined {
  if (!id) return undefined;
  return LIFE_PROJECT_TEMPLATES.find((t) => t.id === id);
}
