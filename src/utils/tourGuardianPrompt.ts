import type {
  ParsedTripsBlueprint,
  TripTourPlan,
} from '../components/TripsResponseDashboard';

export interface TourGuardianPromptParams {
  plan: TripTourPlan;
  planIndex: number;
  allPlans: TripTourPlan[];
  parsed: ParsedTripsBlueprint;
  title?: string;
  destination?: string;
  providerLabel?: string;
  snapshotNumber?: number;
  snapshotLabel?: string;
  activeHotelName?: string;
  activeHotelArea?: string;
  activeHotelPrice?: string;
  activeHotelVerdict?: string;
  costEstimateLine?: string;
}

export interface TourGuardianPromptResult {
  planShortLabel: string;
  planName: string;
  fileSlug: string;
  jsonPayload: Record<string, unknown>;
  jsonString: string;
  fullPrompt: string;
}

function getShortPlanLabel(plan: TripTourPlan, index: number): string {
  const m = plan.name.match(/^\s*(Plan\s+[A-Z0-9]+)/i);
  if (m) return m[1].replace(/\s+/g, ' ').trim();
  const letter = String.fromCharCode(65 + index);
  return `Plan ${letter}`;
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 44) || 'trip-plan'
  );
}

function parseTransitMeta(raw?: string): {
  raw: string;
  mode?: string;
  duration?: string;
  distance?: string;
} | null {
  if (!raw || !raw.trim()) return null;
  const cleaned = raw.trim();
  const parts = cleaned
    .split(/[·|]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  let mode: string | undefined;
  let duration: string | undefined;
  let distance: string | undefined;

  for (const part of parts) {
    if (!distance && /\b\d+(?:\.\d+)?\s*(?:km|m|mi)\b/i.test(part)) {
      distance = part;
    } else if (!duration && /\b\d+\s*(?:hr|hrs|hour|hours|h|min|mins|minute|minutes)\b/i.test(part)) {
      duration = part;
    } else if (!mode) {
      mode = part;
    }
  }

  return {
    raw: cleaned,
    ...(mode ? { mode } : {}),
    ...(duration ? { duration } : {}),
    ...(distance ? { distance } : {}),
  };
}

export function buildTourGuardianPrompt(
  params: TourGuardianPromptParams,
): TourGuardianPromptResult {
  const {
    plan,
    planIndex,
    allPlans,
    parsed,
    title,
    destination,
    providerLabel,
    snapshotNumber,
    snapshotLabel,
    activeHotelName,
    activeHotelArea,
    activeHotelPrice,
    activeHotelVerdict,
    costEstimateLine,
  } = params;

  const planShortLabel = getShortPlanLabel(plan, planIndex);
  const cleanPlanName = plan.name.replace(/^Plan\s+[A-Z0-9]+\s*[—–:-]\s*/i, '').trim() || plan.name;
  const tripName = (title || destination || 'Trip Plan').trim();

  // Group stops cleanly by day while preserving exact order
  const daysMap = new Map<
    string,
    Array<Record<string, unknown>>
  >();

  plan.stops.forEach((stop, idx) => {
    const dayKey = stop.day?.trim() || `Day ${idx + 1}`;
    const list = daysMap.get(dayKey) ?? [];
    const transit = parseTransitMeta(stop.commuteToNext);
    list.push({
      stopNumber: idx + 1,
      timeSlot: stop.time || '',
      place: stop.location || '',
      stayDuration: stop.duration || '',
      weatherNote: stop.weather || '',
      whatToDo: stop.todo || '',
      foodNote: stop.food || '',
      watchOut: stop.watchOut || '',
      ...(transit ? { travelToNextStop: transit } : {}),
      ...(stop.link?.href ? { referenceUrl: stop.link.href } : {}),
    });
    daysMap.set(dayKey, list);
  });

  const days = Array.from(daysMap.entries()).map(([day, stops]) => ({
    day,
    stopCount: stops.length,
    stops,
  }));

  const alternatePlans = allPlans
    .map((other, idx) => ({ other, idx }))
    .filter(({ idx }) => idx !== planIndex)
    .map(({ other, idx }) => ({
      planLabel: getShortPlanLabel(other, idx),
      planName: other.name,
      stops: other.stops.map((st, sIdx) => ({
        stopNumber: sIdx + 1,
        day: st.day,
        timeSlot: st.time,
        place: st.location,
        ...(st.commuteToNext ? { travelToNext: st.commuteToNext } : {}),
      })),
    }));

  const jsonPayload: Record<string, unknown> = {
    schema: 'tour-guardian-live-itinerary-v1',
    trip: {
      title: tripName,
      ...(destination ? { destination } : {}),
      selectedPlan: `${planShortLabel} — ${cleanPlanName}`,
      ...(providerLabel ? { generatedBy: providerLabel } : {}),
      ...(snapshotNumber
        ? {
            snapshot: `Snapshot ${snapshotNumber}${snapshotLabel ? ` · ${snapshotLabel}` : ''}`,
          }
        : {}),
      ...(costEstimateLine ? { estimatedCostNote: costEstimateLine } : {}),
      totalStops: plan.stops.length,
      ...(activeHotelName
        ? {
            baseStay: {
              name: activeHotelName,
              ...(activeHotelArea ? { area: activeHotelArea } : {}),
              ...(activeHotelPrice ? { approxPrice: activeHotelPrice } : {}),
              ...(activeHotelVerdict ? { timeVerdict: activeHotelVerdict } : {}),
            },
          }
        : {}),
    },
    itineraryDays: days,
    alertsAndWatchOuts: parsed.alerts.map((a) => ({
      category: a.category,
      checkWindow: a.window,
      headline: a.title,
      detail: a.detail,
      ...(a.link?.href ? { url: a.link.href } : {}),
    })),
    additionalExplorePlaces: parsed.explore.map((ex) => ({
      place: ex.title,
      location: ex.location,
      category: ex.category,
      whyWorthVisiting: ex.why,
      costNote: ex.cost,
      ...(ex.link?.href ? { url: ex.link.href } : {}),
      ...(ex.contact ? { phoneOrWhatsApp: ex.contact } : {}),
    })),
    ...(alternatePlans.length > 0 ? { alternatePlans } : {}),
    transitOptions: parsed.transit.map((tr) => ({
      mode: tr.modeLabel,
      title: tr.title,
      ...(tr.topPick ? { topPick: true, topPickReason: tr.topPickReason } : {}),
      outbound: {
        route: tr.outboundRoute,
        durationOrTime: tr.outboundTime,
        cost: tr.outboundCost,
      },
      returnTrip: {
        route: tr.returnRoute,
        durationOrTime: tr.returnTime,
        cost: tr.returnCost,
      },
      ...(tr.bufferTip ? { bufferTip: tr.bufferTip } : {}),
      detail: tr.detail,
      ...(tr.link?.href ? { url: tr.link.href } : {}),
    })),
    usefulLinksAndContacts: {
      links: parsed.links.map((l) => ({ label: l.label, url: l.href })),
      phones: parsed.phones.map((p) => ({ label: p.label, phone: p.raw })),
    },
  };

  const jsonString = JSON.stringify(jsonPayload, null, 2);

  const fullPrompt = [
    `You are my live, real-time **Tour Guardian** for my trip: **${tripName}** (${planShortLabel} — ${cleanPlanName}).`,
    `Below is my finalized itinerary JSON, including every scheduled stop, travel mode/duration/distance, my base stay, important watch-outs, extra Explore suggestions, transit notes, useful contacts, and my alternate plan(s).`,
    '',
    '### HOW TO BEHAVE (STRICT RULES)',
    `1. **Standby until I start:** Do NOT read out the itinerary, do NOT start quizzing me, and do NOT ask planning questions yet. When I paste this message, respond with ONLY ONE short sentence:`,
    `   "Tour Guardian ready for ${planShortLabel} (${cleanPlanName}). Say 'Plan starts' or tell me when you check in."`,
    `   Stay in standby until I say **"Plan starts"**, **"I've checked in"**, **"We landed"**, or give my current time/location.`,
    '2. **Live check-in & clock comparison:** The moment I share when I arrived or checked in (for example, "I checked in at 8:00 AM"), compare that real time against the first relevant time slot in `itineraryDays`. Tell me clearly whether I am **early, on time, or late** and by how many minutes—and if I am early, suggest whether to rest or squeeze in a nearby quick pick from `additionalExplorePlaces`.',
    '3. **Real-time traffic & departure timing:** Whenever I ask about my next stop, check the **current real-time traffic and travel duration** (if live search/maps tools are available in this chat; otherwise clearly tell me to verify on Google Maps and use the JSON estimate). Compare live travel time against `travelToNextStop` and tell me directly: **leave early**, **leave now**, or **you can start later** (with exact suggested departure time).',
    '4. **On-the-ground swaps (boring / crowded / closed / raining / stuck):** If I say a place feels boring, crowded, closed, rainy, or I am stuck in traffic, instantly suggest 1–2 practical replacements from `additionalExplorePlaces` or `alternatePlans` that are closest to where I am and fit the open time window—keeping my `baseStay` and return timing safe.',
    '5. **Respect watch-outs proactively:** Whenever a stop has a `watchOut` or matches an item in `alertsAndWatchOuts` (weather, permits, dress code, cutoff times, hill roads), slip in a brief heads-up right before I head there.',
    '6. **Voice-first / Gemini Live style:** Keep every answer **short, clear, and conversational (2–4 sentences)** so it is easy to listen to while walking or driving. Give full details only when I ask. When a choice is needed, end with **at most one** crisp question.',
    '7. **Resume checkpoint command ("Save status"):** Whenever I say **"Save status"**, reply with a compact 4-line summary (`Day & Date`, `Completed stops`, `Current time & location`, `Skipped/swapped stops & revised next move`) so I can paste it into a fresh chat tomorrow if this session resets.',
    '8. **Stay honest:** Never invent live fares, seat counts, opening hours, or phone numbers not in the JSON or verified live. If something is uncertain, say so briefly and share the official contact/link from `usefulLinksAndContacts`.',
    '',
    '### TRIP DATA (JSON)',
    '```json',
    jsonString,
    '```',
  ].join('\n');

  const fileSlug = `${slugify(tripName)}-${slugify(planShortLabel)}`;

  return {
    planShortLabel,
    planName: cleanPlanName,
    fileSlug,
    jsonPayload,
    jsonString,
    fullPrompt,
  };
}
