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
      'All commute options—fastest at-any-cost, smart mixed-mode, and budget—with live URLs, timings, fares, and boarding tips.',
    suggestedTitle: 'Commute Plan: All Modes by Priority & Reach-By Time',
    starterPrompt:
      'I need to travel from [Origin / Place 1] to [Destination / Place 2] on [Day / Date] and reach by [Target Arrival Time, e.g., 8:45 AM] (departing around [Window, e.g., 7:00 – 8:00 AM]). Trip priority: [High Criticality (Interview / Exam / Flight — must reach on time at any cost) | Routine Work (balanced time & cost) | Leisure / Outing (relaxed & affordable)]. Show me ALL viable single-mode and mixed-mode options (costliest/fastest, moderate mixed-mode, and most affordable) with official route/booking URLs, station/stop details, operating hours, helpline numbers if available, how to board/approach each leg, cut-off departure times, and a backup route.',
    realTimeFocus:
      'Cover all budget tiers (fastest at-any-cost, smart mixed-mode connectors, and budget transit) working backward from reach-by time, weighted by trip criticality, with verified public transit/booking URLs, operating hours, and practical boarding guidance.',
    explorationGuide:
      'Confirm Origin -> Destination, strict reach-by deadline ("what time I must arrive"), and trip priority/criticality (Must-Not-Be-Late like Interview vs Routine Work vs Low-Priority Leisure) in 1 crisp question.',
    escalationStructure:
      'Ask Gemini NOT to limit to a single mode like only metro or only bus. Ask for ALL practical commute options from Origin to Destination arriving safely before the target reach-by time across 3 tiers: (1) Fastest / Highest-Reliability (costliest direct cab/express at any cost for critical trips), (2) Smart Mixed-Mode Combinations (e.g., Metro + Last-Mile Auto/Cab, Express Bus + Feeder, Rail + Bike-Taxi balancing speed, comfort & moderate fare), and (3) Most Affordable / Budget Transit (city bus, suburban rail, shared shuttle). For every option include: exact cut-off departure slots, door-to-door time, fare ranges, operating hours, boarding point/location, official public URLs (transit schedule/booking/map links), helpline or booking contact if listed, how to approach/book cleanly, safety/comfort notes, and 1 fallback route. Never fabricate URLs or phone numbers.',
    embeddingFormat:
      'Format appliedNarrative with clean section headings:\n- Priority Match & Recommended Departure Cut-Off (tied to Interview/Critical vs Work vs Leisure)\n- All Commute Options Across Tiers (1. Fastest / Any-Cost · 2. Smart Mixed-Mode / Balanced · 3. Most Affordable / Budget — with Public URLs, Hours, Contacts & How to Approach)\n- Last-Mile Transfers & Weather/Surge Backup',
  },
  {
    id: 'shopping',
    label: "Buyer's Choice",
    shortTag: 'All Tiers & Fit',
    description:
      'All product categories and price/quality tiers rated and matched discreetly to your buying profile, with live URLs, stores, and optional photos.',
    suggestedTitle: "Buyer's Choice: All Options, Ratings & Best Fit to Buy",
    starterPrompt:
      'I am looking for [items to buy — e.g., casual t-shirts, a quiet room cooler, and an everyday fragrance] around [City / Neighborhood]. Please break down ALL viable product types/categories across budget, balanced mid-range, and premium tiers—rate each on real quality, performance/longevity, and value—recommend the best tier matching my buying profile, and include verified public product/store URLs, local shop locations, opening hours, contact/WhatsApp numbers if listed, how to approach (check stock/try/order online), current offers if available, and direct public image URLs when genuinely available.',
    realTimeFocus:
      'Present ALL worthwhile product categories and Entry/Mid/Premium tiers with clear performance ratings, discreetly highlight the tier best aligned to the user’s buying capability, and verify live public store/product URLs, locations, hours, contact details, offers, and optional real product images.',
    explorationGuide:
      'Clarify the exact items, primary use-case/climate, and any personal taste or local-vs-online preference in 1 step—using buying capability from the private profile discreetly rather than asking intrusive budget questions.',
    escalationStructure:
      'Ask Gemini for ALL solid product types/categories across the full value spectrum (Entry/Affordable, Balanced Mid-Range, and Premium/Flagship — never just one narrow pick) for each requested item. For each option/store include: durability and key performance ratings, current stock/availability, verified public store or product URLs, physical shop address/area (for local picks), opening & closing hours, public phone or WhatsApp number if listed, how to approach (walk-in check, call ahead, return/warranty policy), any live offer/discount, and a direct public image URL ONLY if genuinely returned by search (never fabricate URLs, images, or numbers).',
    embeddingFormat:
      'Format appliedNarrative with clean section headings:\n- Recommended Fit for Your Buying Profile (calibrated discreetly without quoting income/PII)\n- All Choices Across Tiers (Budget Value · Balanced Mid-Range · Premium Flagship — with Ratings, Trade-Offs, Public URLs & Offers)\n- Verified Local Stores & Online Sellers (Location, Hours, Contact/WhatsApp & How to Approach)',
  },
  {
    id: 'trips',
    label: 'Trips',
    shortTag: 'Routes & Odds',
    description:
      'Origin-to-destination itineraries with live URLs, stay/spot hours, contact numbers, approach tips, and optional destination photos.',
    suggestedTitle: 'Trip Plan & Live Reality Check',
    starterPrompt:
      'I am planning a trip from [Origin City] to [Destination] around [Dates / Duration] for [number of travelers]. Suggest the smoothest travel modes, realistic weather/crowd odds for those dates, well-located stay areas, a relaxed day-by-day flow, and practical contingencies. Include verified public URLs for routes/stays/attractions, location details, opening & closing hours, contact or WhatsApp numbers where listed, how to approach/book each spot, best times to visit, and direct public image URLs for key destinations when available.',
    realTimeFocus:
      'Compare transit legs, seasonal weather or crowd probabilities, safe/convenient neighborhoods to stay, verified public booking/attraction URLs, operating hours, contact/WhatsApp info, how to approach, realistic buffers, and optional real public images.',
    explorationGuide:
      'Confirm Origin -> Destination, exact travel dates/days, pace preference (relaxed vs packed), and budget tier so live transit + seasonal odds can be checked immediately.',
    escalationStructure:
      'Ask Gemini for: (1) best transit options from Origin to Destination (flight/train/road timings, reliability & official booking URLs), (2) seasonal weather, road, and crowd probabilities for those dates, (3) 2-3 best-located neighborhoods/stays with public URLs, location details, check-in/operating notes, and public phone/WhatsApp contacts where listed, (4) an unhurried day-by-day route with opening & closing hours, how to approach/reach each spot, ticket/booking tips, and best time of day to visit, plus (5) direct public image URLs for notable places/stays ONLY when genuinely available from search. Never fabricate URLs, images, or contact numbers.',
    embeddingFormat:
      'Format appliedNarrative with clean section headings:\n- Transit Legs, Booking URLs & Best Timing\n- Weather, Crowd Odds & Stay Neighborhoods (Location, Contacts & How to Approach)\n- Relaxed Day Flow (Hours, Best Visit Window, Public Links & Contingencies)',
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
      'Time-blocked plan combining cinema, malls, parks, and amusements with public URLs, exact locations, hours, and contact numbers.',
    suggestedTitle: 'Cinema, Mall & Park Day-Out Time Planner',
    starterPrompt:
      'Plan a smooth, unhurried outing around [City / Mall / Area] on [Day] from [Start Time] to [End Time]. Combine [cinema showtimes], [mall browsing & dining], and nearby [park walk or amusement/arcade spots] in the smartest order so I beat peak crowds, balance walking/breaks, and stick to [budget]. For every venue include verified public URLs, exact location details, opening & closing hours, contact numbers if publicly listed, and how to approach (entry gate, parking/metro, ticket booking).',
    realTimeFocus:
      'Check showtime windows, mall & park opening/closing hours, verified public URLs, exact locations, public contact numbers, parking/metro approach notes, crowd-avoidance sequence, dining breaks, and nearby amusement options.',
    explorationGuide:
      'Confirm target mall/area, start-to-end hours, must-include stops (cinema / shopping / dining / park / amusements), and walking pace so Gemini can build an exact sequence.',
    escalationStructure:
      'Ask Gemini for: (1) current cinema showtime windows, mall hours, and nearby park/amusement opening & closing hours in that area on that day, (2) for EACH venue/mall/cinema/park: verified public URL (official site/showtimes/maps), exact location/address/landmark, public contact number (phone/booking desk if listed), and how to approach (best entrance, parking, nearest metro/drop point, ticket window or app), (3) peak crowd hours to avoid, and (4) logical sequence minimizing walking/backtracking with good rest/dining stops. Never fabricate URLs or phone numbers.',
    embeddingFormat:
      'Format appliedNarrative as a clean chronological planner:\n- Optimal Time-Block Sequence (Cinema -> Mall -> Dining -> Park/Amusements)\n- Venue Details (Public URLs, Locations, Opening/Closing Hours, Contact Numbers & How to Approach)\n- Crowd, Parking/Transit & Smart Swaps If Showtimes Shift',
  },
  {
    id: 'gifts',
    label: 'Gifts',
    shortTag: 'Ideas & Shops',
    description:
      'Thoughtful gift tiers paired with verified shops, public URLs, contact numbers, opening hours, how to approach, and optional photos.',
    suggestedTitle: 'Gift Ideas, Tiers & Where to Buy',
    starterPrompt:
      'I want a thoughtful gift for [recipient / occasion] within a budget of [amount] around [City / Area]. Suggest 3–4 distinct gift directions (practical, experiential, and memorable), explain why each lands well, and point me to reputable local boutiques or trusted stores. Include verified public URLs, shop details & locations, opening & closing hours, contact/WhatsApp numbers where listed, how to approach (walk-in, call ahead, gift wrapping, same-day delivery), and direct public image URLs when genuinely available.',
    realTimeFocus:
      'Generate distinct budget-aligned gift categories paired with verified public shop/product URLs, opening & closing hours, phone/WhatsApp contacts, approach instructions (wrapping, pickup/delivery), and optional real public product images.',
    explorationGuide:
      'Confirm occasion, strict budget ceiling, recipient style/interests, and deadline (in-store today vs delivery) in 1 crisp step.',
    escalationStructure:
      'Ask Gemini for: (1) 3-4 distinct gift directions across budget tiers (practical, experiential, keepsake) with direct public product/shop URLs and direct public image URLs ONLY when genuinely available from search, (2) reputable local boutiques, specialty gift shops, or reliable fast-delivery options in that city/area with exact area/address details, opening & closing hours, public contact/WhatsApp numbers if listed, and how to approach (call ahead for stock, custom engraving/wrapping, pickup vs courier window), and (3) simple presentation touches. Never fabricate URLs, images, or contact numbers.',
    embeddingFormat:
      'Format appliedNarrative with clean section headings:\n- Top Gift Directions & Why Each Fits (with Public URLs & Presentation Ideas)\n- Verified Local Shops & Quick-Buy Options (Details, Hours, Contact/WhatsApp & How to Approach)\n- Presentation & Final Pick Tip',
  },
  {
    id: 'medicines',
    label: 'Medicines',
    shortTag: 'Stock & Timing',
    description:
      'Discreet check on trusted pharmacies with public URLs, 24×7 hours, contact/WhatsApp details, and how to approach.',
    suggestedTitle: 'Medicine Availability & Pharmacy Check',
    starterPrompt:
      'I need to source [medicine names / wellness refills] around [City / Neighborhood] by [timeframe]. Check nearby trusted pharmacies (including 24×7 stores or verified delivery options) with public URLs, shop/branch details, opening & closing hours, contact/WhatsApp numbers if publicly listed, how to approach (walk-in counter, call ahead to reserve, prescription upload, doorstep delivery), and practical refill reminders without exposing private details.',
    realTimeFocus:
      'Locate nearby reputable pharmacies, 24×7 branches, verified public URLs, exact branch locations, opening & closing hours, phone/WhatsApp contact info, and step-by-step approach (reserve by phone, prescription check, authorized delivery) while keeping health notes strictly private.',
    explorationGuide:
      'Confirm general city/area, urgency (today vs routine refill), and pickup vs doorstep delivery preference—without ever exporting private medical history.',
    escalationStructure:
      'Ask Gemini strictly (zero health history or personal details) for trusted major or 24x7 pharmacy branches and authorized delivery platforms operating in that neighborhood/city. For EACH pharmacy/service include: verified public URL (official store/app page), exact location/area details, opening & closing hours (marking 24x7 branches clearly), public contact phone or WhatsApp number if listed, how to approach (call desk to confirm stock, bring/upload prescription, express pickup vs doorstep delivery window), and general availability tips. Never fabricate URLs or phone numbers.',
    embeddingFormat:
      'Format appliedNarrative with clean section headings:\n- Trusted Nearby & 24x7 Pharmacies (Public URLs, Locations, Hours & Contact/WhatsApp)\n- How to Approach & Verified Delivery Windows (Backup Stores Included)\n- Refill & Pickup Checklist (Private Locally)',
  },
  {
    id: 'grocery',
    label: 'Grocery',
    shortTag: 'Pantry & Fresh',
    description:
      'Structured fresh-vs-staple lists with local market details, public URLs, hours, WhatsApp/phone contacts, approach tips, and optional photos.',
    suggestedTitle: 'Smart Grocery & Fresh Restock Plan',
    starterPrompt:
      'Help me plan a [weekly / monthly] grocery run around [Neighborhood / City] for [fresh produce, pantry staples, and light snacks] within [budget]. Organize the list by aisle/freshness, suggest seasonal picks or smarter swaps, and highlight the best local markets, supermarkets, or wholesale spots with verified public URLs, shop details & locations, opening & closing hours, phone or WhatsApp order numbers if publicly listed, how to approach each shop (best morning slot, parking, bulk/WhatsApp ordering vs walk-in), and direct public image URLs when genuinely available.',
    realTimeFocus:
      'Check seasonal produce quality, well-reviewed local supermarkets/farmers-markets with public URLs, opening & closing hours, phone/WhatsApp order numbers, clear how-to-approach tips, optional real public images, and batching order so perishables stay fresh.',
    explorationGuide:
      'Confirm restock span (weekly/monthly), budget, neighborhood, and fresh produce vs pantry focus in 1 quick step.',
    escalationStructure:
      'Ask Gemini for: (1) current in-season produce and value picks in that region (with direct public image URLs ONLY when genuinely available from search), (2) well-reviewed local supermarkets, fresh mandis/farmers markets, or wholesale/delivery options in that neighborhood — for EACH shop include: verified public URL (official site/app/maps), exact location & shop details, opening & closing hours, public phone or WhatsApp number if listed, how to approach the shop (best time for freshest stock, parking/carry bags, WhatsApp pre-order or delivery slot, cash/UPI tips), and any current offers/value days, and (3) smart shopping sequence (dry goods before chilled/fresh). Never fabricate URLs, images, or contact numbers.',
    embeddingFormat:
      'Format appliedNarrative with clean section headings:\n- Structured List (Fresh Produce · Pantry Staples · Light Snacks)\n- Seasonal Picks, Gentle Swaps & Value Offers\n- Best Nearby Markets & Delivery Options (Public URLs, Hours, WhatsApp/Contact & How to Approach)',
  },
  {
    id: 'diet',
    label: 'Diet & Meals',
    shortTag: 'Meals & Spots',
    description:
      'Nearby dining halls, hotels & eateries with public URLs, hours, contacts, what is best about them, best time to eat, offers, and optional photos.',
    suggestedTitle: 'Balanced Meal Ideas & Local Food Picks',
    starterPrompt:
      'Suggest a practical [weekday / travel / lighter] meal rotation around [City / Area] that keeps energy steady with [minimal / moderate] cooking effort. Include simple home swaps plus nearby dining halls, hotels, food joints, or reliable clean outlets/tiffin spots matching my requirement. For each place include: verified public URLs, location details, contact/WhatsApp numbers where listed, opening & closing hours, what is best about it, best time to eat there, any current offer/combo/deal going on, how to approach (walk-in, table booking, takeaway/delivery), and direct public image URLs when genuinely available.',
    realTimeFocus:
      'Recommend balanced meal structures plus verified nearby dining halls, hotels, outlets, and clean food joints with public URLs, opening & closing hours, contact/WhatsApp info, signature highlight ("what is best about it"), best time to eat, live offers/combos, approach tips, and optional real public images.',
    explorationGuide:
      'Confirm setting (home weekday vs travel), cooking effort available, dining-out vs delivery preference, and meal windows needing help in 1 focused round.',
    escalationStructure:
      'Ask Gemini (strictly Zero-PII—only general preferences like light/fresh/low-spice/balanced/veg/non-veg) for well-reviewed, hygienic nearby dining halls, hotels, restaurants, clean food joints, outlets, or tiffin/meal services in that neighborhood. For EACH food spot include: verified public URL (official page, menu, Zomato/Swiggy/Maps link), exact location/area details, public phone or WhatsApp number if listed, exact opening & closing hours, WHAT IS BEST about it (signature dishes, hygiene, homestyle quality, value, ambience), BEST TIME to eat (fresh batch timings, breakfast/lunch/dinner rush vs quiet window), any CURRENT OFFER, thali, or combo deal (state clearly if none is verified), how to approach (walk-in, reserve, takeaway, delivery app), and a direct public image URL ONLY if genuinely returned by search. Also include simple balanced home meal formats. Never fabricate URLs, offers, images, or contact numbers.',
    embeddingFormat:
      'Format appliedNarrative with clean section headings:\n- Practical Meal Rotation & Gentle Swaps\n- Nearby Dining Halls, Hotels & Clean Food Joints (Public URLs · Location · Hours · Contact/WhatsApp · What Is Best · Best Time to Eat · Current Offers · How to Approach)\n- Prep & Hydration Rhythm',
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
