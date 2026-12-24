/**
 * Copy-safe, glance-first response contract appended to outbound prompts.
 * Plain-text markers survive browser copy/paste from consumer Gemini and Claude
 * web apps, allowing Fresh Breath to render attractive quick-read summary cards
 * identically in both Test Mode and Dev Mode.
 */
export const QUICK_READ_RESPONSE_FORMAT = `OUTPUT FORMAT — QUICK-READ SUMMARY CARDS (STRICT, COPY-SAFE):
Do NOT write long paragraphs. Format every section using these exact plain-text markers so it reads fast at a glance:

=== SUMMARY ===
TAKEAWAY: 1 crisp sentence summarizing the smartest move
HIGHLIGHT: key fact or timing (short)
HIGHLIGHT: key cost/trade-off or watch-out (short)

=== CARD: <Short Option or Section Title> ===
TAG: <tier/category e.g. Fastest | Balanced | Budget | Top Pick>
TIME: <duration or timing window, if relevant>
COST: <price/fare/budget range, if relevant>
BEST FOR: <who/when this fits best in under 10 words>
HOURS: <opening/closing hours, if relevant>
LOCATION: <area/stop/address, if relevant>
CONTACT: <public phone/WhatsApp if verified, omit if none>
OFFER: <verified offer/deal if any, omit if none>
LINK: <verified official URL, omit if none>
- <short, concrete action or highlight under 18 words>
- <short, concrete highlight or trade-off under 18 words>

(Repeat === CARD: ... === for every viable option, venue, or section.)

URL SAFETY (STRICT):
- Only include verified, official, trusted HTTPS URLs (government/e-pass portals like .gov/.nic.in, official tourism boards, official transit/rail/bus/airline sites, established booking/maps platforms, or reputable major news outlets).
- NEVER include shortened links (bit.ly, tinyurl, etc.), non-HTTPS http:// links, affiliate/redirect URLs, personal blogs, unknown aggregators, or fabricated URLs. If no verified official URL exists, omit LINK completely and just name the official portal.

=== BACKUP ===
- <1-2 short fallback options or watch-outs if plans shift>`;

export function appendQuickReadFormat(basePrompt: string): string {
  const trimmed = basePrompt.trim();
  if (!trimmed) return QUICK_READ_RESPONSE_FORMAT;
  if (
    (trimmed.includes('=== SUMMARY ===') && trimmed.includes('=== CARD:')) ||
    trimmed.includes('=== VARIANTS ===') ||
    trimmed.includes('=== CHANNEL_NOTE ===') ||
    (trimmed.includes('=== VERDICT ===') &&
      (trimmed.includes('=== ONLINE ===') || trimmed.includes('=== OFFLINE ==='))) ||
    (trimmed.includes('=== HOSPITALS ===') ||
      (trimmed.includes('=== PHARMACIES ===') && trimmed.includes('=== ONLINE_PHARMACY ==='))) ||
    (trimmed.includes('=== ALERTS ===') &&
      (trimmed.includes('=== MODES ===') ||
        trimmed.includes('=== TRANSIT ===') ||
        trimmed.includes('=== STAY:') ||
        trimmed.includes('=== PLAN:')))
  ) {
    return trimmed;
  }
  return `${trimmed}\n\n${QUICK_READ_RESPONSE_FORMAT}`;
}
