import JSZip from 'jszip';
import type {
  ParsedTripsBlueprint,
  StayTierKey,
  TripStayOption,
  TripTimelineStop,
  TripTourPlan,
  TripTransitOption,
  TripTransitServiceOption,
} from '../components/TripsResponseDashboard';
import type { EscalationRecord } from '../types/planner';

export interface TripExportSnapshot {
  title: string;
  provider?: 'gemini' | 'claude';
  generatedAt: string;
  snapshotNumber?: number;
  snapshotLabel?: string;
  costEstimateLine?: string;
  activeStayName?: string;
  activeStaySummary?: string;
  parsed: ParsedTripsBlueprint;
  quickAnswers: Array<{
    id: string;
    questionNote?: string;
    responseText: string;
    createdAt: string;
    provider?: string;
  }>;
  rawText: string;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeWebHref(raw?: string): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
    return null;
  } catch {
    return null;
  }
}

function safeTelOrWaHref(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^tel:\+?\d[\d-]{5,20}$/.test(trimmed)) return trimmed;
  return safeWebHref(trimmed);
}

function slugifyFilename(
  title: string,
  snapshotNumber?: number,
  snapshotLabel?: string,
  provider?: 'gemini' | 'claude',
): string {
  const cleaned = title
    .replace(/^Real-Time Intelligence Trip Plan:\s*/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44);
  const provPart = provider ? `-${provider}` : '';
  const snapNum = snapshotNumber ?? 1;
  const snapSlug = (snapshotLabel || 'default')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 26);
  return `${cleaned || 'trip'}${provPart}-snapshot-${snapNum}-${snapSlug || 'default'}.zip`;
}

function formatDateReadable(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString();
  } catch {
    return iso;
  }
}

function getPlanShortLabel(plan: TripTourPlan, idx: number): string {
  const m = plan.name.match(/\bPlan\s+([A-Z])\b/i);
  return m ? `Plan ${m[1].toUpperCase()}` : `Plan ${String.fromCharCode(65 + idx)}`;
}

function renderServiceOption(opt: TripTransitServiceOption): string {
  return `
    <div class="service-opt">
      <div class="service-opt-top">
        <strong>${escapeHtml(opt.name)}</strong>
        ${opt.fare ? `<span class="num font-strong">${escapeHtml(opt.fare)}</span>` : ''}
      </div>
      ${opt.route ? `<p class="muted">${escapeHtml(opt.route)}</p>` : ''}
      ${opt.timing ? `<p class="small num">${escapeHtml(opt.timing)}</p>` : ''}
      ${opt.note ? `<p class="small muted">${escapeHtml(opt.note)}</p>` : ''}
    </div>
  `;
}

function renderTransitPane(transit: TripTransitOption[]): string {
  if (transit.length === 0) return '';
  const tabsHtml = transit
    .map(
      (tr, idx) => `
      <button type="button" role="tab" class="seg-btn${idx === 0 ? ' is-active' : ''}"
        aria-selected="${idx === 0 ? 'true' : 'false'}"
        data-mode-tab="${idx}">
        ${escapeHtml(tr.modeLabel)}${tr.topPick ? ' · Top pick' : ''}
      </button>`,
    )
    .join('');

  const panelsHtml = transit
    .map((tr, idx) => {
      const linkHref = safeWebHref(tr.link?.href);
      return `
      <div class="mode-panel${idx === 0 ? ' is-active' : ''}" data-mode-panel="${idx}">
        <div class="panel-head-inline">
          <div>
            <h4>${escapeHtml(tr.title || tr.modeLabel)}</h4>
            ${tr.topPickReason ? `<p class="small teal-text">${escapeHtml(tr.topPickReason)}</p>` : ''}
          </div>
          ${
            linkHref
              ? `<a class="btn-link" href="${escapeHtml(linkHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(tr.link?.label || 'Book / Check')} ↗</a>`
              : ''
          }
        </div>
        <div class="two-col">
          <div class="subcard">
            <div class="kicker">Outbound (From → To)</div>
            <p class="route-title">${escapeHtml(tr.outboundRoute || 'Check schedule')}</p>
            <p class="small num">${escapeHtml([tr.outboundTime, tr.outboundCost].filter(Boolean).join(' · '))}</p>
            ${tr.outboundOptions.length > 0 ? `<div class="service-list">${tr.outboundOptions.map(renderServiceOption).join('')}</div>` : ''}
          </div>
          <div class="subcard">
            <div class="kicker">Return (To → From)</div>
            <p class="route-title">${escapeHtml(tr.returnRoute || 'Check schedule')}</p>
            <p class="small num">${escapeHtml([tr.returnTime, tr.returnCost].filter(Boolean).join(' · '))}</p>
            ${tr.returnOptions.length > 0 ? `<div class="service-list">${tr.returnOptions.map(renderServiceOption).join('')}</div>` : ''}
          </div>
        </div>
        ${
          tr.bufferTip
            ? `<div class="callout-amber"><strong>${tr.modeKey === 'flight' ? 'Airport Buffer: ' : 'Boarding Buffer: '}</strong>${escapeHtml(tr.bufferTip)}</div>`
            : ''
        }
        ${tr.detail ? `<p class="detail-copy">${escapeHtml(tr.detail)}</p>` : ''}
      </div>`;
    })
    .join('');

  return `
    <section class="glass-card">
      <div class="section-head">
        <h3>Commute</h3>
        <span class="meta">${transit.length} travel mode${transit.length === 1 ? '' : 's'} · Outbound &amp; Return legs</span>
      </div>
      <div class="seg-bar" role="tablist" aria-label="Travel modes">${tabsHtml}</div>
      ${panelsHtml}
    </section>
  `;
}

function renderAlertsSection(parsed: ParsedTripsBlueprint): string {
  if (parsed.alerts.length === 0) return '';
  const cards = parsed.alerts
    .map((a) => {
      const href = safeWebHref(a.link?.href);
      const toneClass = /closure|closed|ban|danger|avoid|warning|alert|urgent|critical/i.test(
        `${a.category} ${a.title}`,
      )
        ? 'tone-red'
        : /permit|pass|id|book|weather|rain|timing|tip|crowd|fee/i.test(`${a.category} ${a.title}`)
          ? 'tone-amber'
          : 'tone-slate';
      return `
      <article class="alert-card ${toneClass}">
        <div class="alert-top">
          <span class="alert-cat">${escapeHtml(a.category)}</span>
          ${a.window ? `<span class="small num">${escapeHtml(a.window)}</span>` : ''}
        </div>
        ${a.title ? `<h4>${escapeHtml(a.title)}</h4>` : ''}
        <p>${escapeHtml(a.detail)}</p>
        ${href ? `<a class="inline-link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(a.link?.label || 'Details')} ↗</a>` : ''}
      </article>`;
    })
    .join('');

  return `
    <section class="glass-card">
      <div class="section-head">
        <h3>Alerts &amp; Prerequisites</h3>
        <span class="meta">${parsed.alerts.length} item${parsed.alerts.length === 1 ? '' : 's'} flagged</span>
      </div>
      <div class="grid-3">${cards}</div>
    </section>
  `;
}

function renderQuickAnswersSection(
  quickAnswers: TripExportSnapshot['quickAnswers'],
): string {
  if (quickAnswers.length === 0) return '';
  const items = quickAnswers
    .map(
      (qa) => `
      <article class="subcard">
        <div class="alert-top">
          <strong>${escapeHtml(qa.questionNote || 'Follow-up Answer')}</strong>
          <span class="small num muted">${escapeHtml(formatDateReadable(qa.createdAt))}</span>
        </div>
        <div class="qa-body">${escapeHtml(qa.responseText)}</div>
      </article>`,
    )
    .join('');
  return `
    <section class="glass-card">
      <div class="section-head">
        <h3>Saved Quick Answers</h3>
        <span class="meta">${quickAnswers.length} follow-up${quickAnswers.length === 1 ? '' : 's'}</span>
      </div>
      <div class="stack-sm">${items}</div>
    </section>
  `;
}

function renderStayCardHtml(stay: TripStayOption, activeStayName?: string): string {
  const isPreferred =
    Boolean(activeStayName) && stay.name.toLowerCase() === activeStayName!.toLowerCase();
  const links = [
    ...(stay.link ? [{ label: 'Official', href: stay.link.href }] : []),
    ...stay.bookLinks,
  ].slice(0, 4);

  const linkHtml = links
    .map((l) => {
      const href = safeWebHref(l.href);
      return href
        ? `<a class="btn-link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label)} ↗</a>`
        : '';
    })
    .filter(Boolean)
    .join('');

  const planButtons = stay.matchedPlans
    .map(
      (lbl) =>
        `<button type="button" class="mini-plan-btn" data-jump-plan="${escapeHtml(lbl)}">Matches ${escapeHtml(lbl)}</button>`,
    )
    .join('');

  return `
    <article class="stay-card${isPreferred ? ' is-preferred' : ''}">
      <div class="stay-top">
        <div>
          <h4>${escapeHtml(stay.name)}${isPreferred ? ' ★ Preferred' : ''}</h4>
          <p class="small muted">${escapeHtml([stay.area, stay.rating].filter(Boolean).join(' · '))}</p>
        </div>
        <div class="stay-price num">${escapeHtml(stay.price || stay.priceHero)}</div>
      </div>
      ${planButtons ? `<div class="inline-row">${planButtons}</div>` : ''}
      ${stay.summary ? `<p class="detail-copy">${escapeHtml(stay.summary)}</p>` : ''}
      ${stay.matchedPerks.length > 0 ? `<p class="small"><strong>Perks:</strong> ${escapeHtml(stay.matchedPerks.join(' · '))}</p>` : ''}
      ${stay.included ? `<p class="small"><strong>Included:</strong> ${escapeHtml(stay.included)}</p>` : ''}
      ${stay.excluded ? `<p class="small"><strong>Excluded:</strong> ${escapeHtml(stay.excluded)}</p>` : ''}
      ${stay.extra ? `<p class="small"><strong>Extra:</strong> ${escapeHtml(stay.extra)}</p>` : ''}
      ${stay.commuteNote ? `<p class="small muted"><strong>Commute:</strong> ${escapeHtml(stay.commuteNote)}</p>` : ''}
      ${stay.contact ? `<p class="small num"><strong>Contact:</strong> ${escapeHtml(stay.contact)}</p>` : ''}
      ${linkHtml ? `<div class="inline-row">${linkHtml}</div>` : ''}
    </article>
  `;
}

function renderStaySection(stays: TripStayOption[], activeStayName?: string): string {
  if (stays.length === 0) return '';
  const tiers: Array<{ key: StayTierKey; label: string; hint: string }> = [
    { key: 'below', label: 'Below Budget', hint: '~20–40% under' },
    { key: 'within', label: 'On Par', hint: 'Target budget' },
    { key: 'above', label: 'Little More', hint: '+10–30% max' },
  ];
  const nonEmptyTiers = tiers.filter((t) => stays.some((s) => s.tierKey === t.key));
  const defaultTier =
    nonEmptyTiers.find((t) => t.key === 'within')?.key || nonEmptyTiers[0]?.key || 'within';

  const tabsHtml = nonEmptyTiers
    .map((t) => {
      const count = stays.filter((s) => s.tierKey === t.key).length;
      const isActive = t.key === defaultTier;
      return `
      <button type="button" role="tab" class="seg-btn${isActive ? ' is-active' : ''}"
        aria-selected="${isActive ? 'true' : 'false'}"
        data-stay-tab="${t.key}">
        ${escapeHtml(t.label)} (${count}) · ${escapeHtml(t.hint)}
      </button>`;
    })
    .join('');

  const panelsHtml = nonEmptyTiers
    .map((t) => {
      const isActive = t.key === defaultTier;
      const cards = stays
        .filter((s) => s.tierKey === t.key)
        .map((s) => renderStayCardHtml(s, activeStayName))
        .join('');
      return `
      <div class="stay-panel${isActive ? ' is-active' : ''}" data-stay-panel="${t.key}">
        <div class="tier-print-title">${escapeHtml(t.label)} · ${escapeHtml(t.hint)}</div>
        <div class="grid-3">${cards}</div>
      </div>`;
    })
    .join('');

  return `
    <section class="glass-card">
      <div class="section-head">
        <h3>Stay</h3>
        <span class="meta">${stays.length} option${stays.length === 1 ? '' : 's'}</span>
      </div>
      <div class="seg-bar" role="tablist" aria-label="Stay budget tiers">${tabsHtml}</div>
      ${panelsHtml}
    </section>
  `;
}

function renderStopHtml(stop: TripTimelineStop): string {
  const href = safeWebHref(stop.link?.href);
  return `
    <article class="stop-card">
      <div class="stop-meta num">
        <span class="stop-day">${escapeHtml(stop.day || 'Day')}</span>
        <span>${escapeHtml(stop.time)}</span>
        ${stop.duration ? `<span>· ${escapeHtml(stop.duration)}</span>` : ''}
        ${stop.weather ? `<span>· ${escapeHtml(stop.weather)}</span>` : ''}
      </div>
      <h4>${escapeHtml(stop.location)}</h4>
      ${stop.todo ? `<p class="detail-copy">${escapeHtml(stop.todo)}</p>` : ''}
      ${stop.food ? `<p class="small"><strong>Food:</strong> ${escapeHtml(stop.food)}</p>` : ''}
      ${stop.watchOut ? `<p class="small amber-text"><strong>Watch out:</strong> ${escapeHtml(stop.watchOut)}</p>` : ''}
      ${stop.commuteToNext ? `<p class="small muted"><strong>Next leg:</strong> ${escapeHtml(stop.commuteToNext)}</p>` : ''}
      ${href ? `<a class="inline-link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(stop.link?.label || 'Open')} ↗</a>` : ''}
    </article>
  `;
}

function renderItinerarySection(
  plans: TripTourPlan[],
  activeStayName?: string,
  activeStaySummary?: string,
): string {
  if (plans.length === 0) return '';
  const tabsHtml = plans
    .map((plan, idx) => {
      const short = getPlanShortLabel(plan, idx);
      return `
      <button type="button" role="tab" class="seg-btn${idx === 0 ? ' is-active' : ''}"
        aria-selected="${idx === 0 ? 'true' : 'false'}"
        data-plan-tab="${escapeHtml(short)}" data-plan-idx="${idx}">
        ${escapeHtml(plan.name)}
      </button>`;
    })
    .join('');

  const panelsHtml = plans
    .map((plan, idx) => {
      const short = getPlanShortLabel(plan, idx);
      return `
      <div class="plan-panel${idx === 0 ? ' is-active' : ''}" data-plan-panel="${escapeHtml(short)}" data-plan-idx="${idx}">
        <div class="tier-print-title">${escapeHtml(plan.name)}</div>
        <div class="stop-grid">${plan.stops.map(renderStopHtml).join('')}</div>
      </div>`;
    })
    .join('');

  return `
    <section class="glass-card" id="tour-navigation">
      <div class="section-head">
        <h3>Tour Navigation</h3>
        <span class="meta">${plans.length} itinerary plan${plans.length === 1 ? '' : 's'}</span>
      </div>
      ${
        activeStayName
          ? `<div class="callout-teal"><strong>Preferred Stay Active: ${escapeHtml(activeStayName)}</strong>${activeStaySummary ? ` — ${escapeHtml(activeStaySummary)}` : ''}</div>`
          : ''
      }
      ${plans.length > 1 ? `<div class="seg-bar" role="tablist" aria-label="Tour plans">${tabsHtml}</div>` : ''}
      ${panelsHtml}
    </section>
  `;
}

function renderExploreSection(parsed: ParsedTripsBlueprint): string {
  if (parsed.explore.length === 0) return '';
  const cards = parsed.explore
    .map((item) => {
      const linkHref = safeWebHref(item.link?.href);
      const telHref = safeTelOrWaHref(item.phoneHref || undefined);
      const waHref = safeTelOrWaHref(item.waHref || undefined);
      const initials = (item.title || 'P')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() || '')
        .join('') || 'P';
      return `
      <article class="explore-card">
        <div class="thumb-box" aria-hidden="true">
          <span class="thumb-fallback">${escapeHtml(initials)}</span>
        </div>
        <div class="explore-body">
          <h4>${escapeHtml(item.title)}</h4>
          <p class="small muted">${escapeHtml([item.category, item.location].filter(Boolean).join(' · '))}</p>
          ${item.why ? `<p class="small">${escapeHtml(item.why)}</p>` : ''}
          ${item.contact ? `<p class="small num muted">${escapeHtml(item.contact)}</p>` : ''}
          <div class="explore-foot">
            <span class="small num">${escapeHtml(item.cost || 'Check local fee')}</span>
            <div class="inline-row">
              ${telHref ? `<a class="btn-link" href="${escapeHtml(telHref)}">Call</a>` : ''}
              ${waHref ? `<a class="btn-link" href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
              ${linkHref ? `<a class="inline-link" href="${escapeHtml(linkHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.link?.label || 'Open')} ↗</a>` : ''}
            </div>
          </div>
        </div>
      </article>`;
    })
    .join('');

  return `
    <section class="glass-card">
      <div class="section-head">
        <h3>What to Explore</h3>
        <span class="meta">${parsed.explore.length} must-do pick${parsed.explore.length === 1 ? '' : 's'}</span>
      </div>
      <div class="grid-3">${cards}</div>
    </section>
  `;
}

function renderLinksSection(parsed: ParsedTripsBlueprint): string {
  if (parsed.links.length === 0 && parsed.phones.length === 0) return '';
  const linksHtml = parsed.links
    .map((l) => {
      const href = safeWebHref(l.href);
      if (!href) return '';
      return `
      <a class="resource-row" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">
        <div>
          <strong>${escapeHtml(l.label)}</strong>
          <div class="small muted">${escapeHtml(l.hostname)}${l.official ? ' · Official' : ''}</div>
        </div>
        <span class="teal-text">↗</span>
      </a>`;
    })
    .filter(Boolean)
    .join('');

  const phonesHtml = parsed.phones
    .map((p) => {
      const tel = safeTelOrWaHref(p.telHref);
      const wa = safeTelOrWaHref(p.waHref || undefined);
      return `
      <div class="resource-row">
        <div>
          <strong>${escapeHtml(p.label)}</strong>
          <div class="small num muted">${escapeHtml(p.raw)}</div>
        </div>
        <div class="inline-row">
          ${tel ? `<a class="btn-link" href="${escapeHtml(tel)}">Call</a>` : ''}
          ${wa ? `<a class="btn-link" href="${escapeHtml(wa)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
        </div>
      </div>`;
    })
    .join('');

  return `
    <section class="glass-card">
      <div class="section-head">
        <h3>Useful Links &amp; Contacts</h3>
        <span class="meta">${parsed.links.length} link${parsed.links.length === 1 ? '' : 's'} · ${parsed.phones.length} contact${parsed.phones.length === 1 ? '' : 's'}</span>
      </div>
      <div class="two-col">
        ${linksHtml ? `<div class="stack-sm"><div class="kicker">Web Links</div>${linksHtml}</div>` : ''}
        ${phonesHtml ? `<div class="stack-sm"><div class="kicker">Phone &amp; WhatsApp</div>${phonesHtml}</div>` : ''}
      </div>
    </section>
  `;
}

function buildStandaloneCss(): string {
  return `*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  color: #0f172a;
  background: linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%);
  line-height: 1.5;
  min-height: 100vh;
}
.num { font-variant-numeric: tabular-nums; }
.shell {
  max-width: 1240px;
  margin: 0 auto;
  padding: 20px 18px 48px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.topbar {
  background: rgba(255, 255, 255, 0.88);
  border: 1px solid rgba(15, 23, 42, 0.09);
  border-radius: 20px;
  padding: 18px 20px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  box-shadow: 0 12px 30px -20px rgba(15, 23, 42, 0.18);
}
.topbar h1 { margin: 0; font-size: 1.25rem; line-height: 1.3; letter-spacing: -0.015em; }
.topbar-meta { margin: 4px 0 0; font-size: 0.78rem; color: #475569; }
.btn-print {
  appearance: none;
  border: 1px solid #0f766e;
  background: #0f766e;
  color: #fff;
  border-radius: 12px;
  padding: 9px 15px;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.btn-print:hover { background: #115e59; }
.main-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 5px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.78);
  border: 1px solid rgba(15, 23, 42, 0.09);
  width: fit-content;
}
.main-tab {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: #334155;
  padding: 9px 16px;
  border-radius: 12px;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.main-tab:hover { color: #0f172a; background: rgba(255, 255, 255, 0.7); }
.main-tab.is-active {
  background: #0f766e;
  color: #fff;
  box-shadow: 0 6px 14px -8px rgba(15, 118, 110, 0.55);
}
.pane { display: none; flex-direction: column; gap: 18px; }
.pane.is-active { display: flex; }
.pane-print-heading { display: none; font-size: 1.05rem; font-weight: 700; margin: 0 0 8px; padding-bottom: 6px; border-bottom: 1px solid #cbd5e1; }
.tier-print-title { display: none; font-size: 0.86rem; font-weight: 700; color: #334155; margin: 6px 0 8px; }
.glass-card {
  background: rgba(255, 255, 255, 0.9);
  border: 1px solid rgba(15, 23, 42, 0.08);
  border-radius: 20px;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  box-shadow: 0 12px 28px -22px rgba(15, 23, 42, 0.16);
}
.section-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px; }
.section-head h3 { margin: 0; font-size: 1.05rem; }
.meta { font-size: 0.78rem; color: #64748b; }
.seg-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 4px;
  border-radius: 12px;
  background: #f1f5f9;
  width: fit-content;
}
.seg-btn {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: #475569;
  padding: 7px 12px;
  border-radius: 9px;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
}
.seg-btn.is-active { background: #fff; color: #0f172a; border-color: rgba(15, 23, 42, 0.08); box-shadow: 0 2px 6px rgba(15, 23, 42, 0.06); }
.mode-panel, .stay-panel, .plan-panel { display: none; flex-direction: column; gap: 12px; }
.mode-panel.is-active, .stay-panel.is-active, .plan-panel.is-active { display: flex; }
.panel-head-inline { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 10px; }
.panel-head-inline h4 { margin: 0; font-size: 0.96rem; }
.two-col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.stop-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.subcard, .stay-card, .alert-card, .stop-card, .explore-card {
  background: #ffffff;
  border: 1px solid rgba(15, 23, 42, 0.09);
  border-radius: 14px;
  padding: 13px 14px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  break-inside: avoid;
}
.stay-card.is-preferred { border-color: #0f766e; background: #f0fdfa; }
.stay-top, .alert-top, .service-opt-top, .explore-foot {
  display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;
}
.stay-card h4, .alert-card h4, .stop-card h4, .explore-card h4 { margin: 0; font-size: 0.92rem; }
.stay-price { font-size: 0.88rem; font-weight: 700; color: #0f766e; white-space: nowrap; }
.kicker { font-size: 0.7rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; }
.route-title { margin: 0; font-size: 0.92rem; font-weight: 600; }
.service-list { display: flex; flex-direction: column; gap: 8px; margin-top: 6px; padding-top: 8px; border-top: 1px solid #e2e8f0; }
.service-opt p { margin: 2px 0 0; }
.small { font-size: 0.78rem; margin: 0; }
.detail-copy { font-size: 0.83rem; color: #334155; margin: 0; }
.muted { color: #64748b; margin: 0; }
.teal-text { color: #0f766e; }
.amber-text { color: #92400e; }
.font-strong { font-weight: 700; }
.alert-card.tone-red { background: #fef2f2; border-color: #fecaca; }
.alert-card.tone-amber { background: #fffbeb; border-color: #fde68a; }
.alert-card.tone-slate { background: #f8fafc; border-color: #e2e8f0; }
.alert-cat { font-size: 0.76rem; font-weight: 700; }
.alert-card p { margin: 0; font-size: 0.82rem; color: #334155; }
.callout-amber { background: #fffbeb; border: 1px solid #fcd34d; border-radius: 12px; padding: 10px 12px; font-size: 0.8rem; color: #78350f; }
.callout-teal { background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 12px; padding: 10px 12px; font-size: 0.82rem; color: #115e59; }
.stop-meta { display: flex; flex-wrap: wrap; gap: 6px; font-size: 0.74rem; color: #475569; align-items: center; }
.stop-day { font-weight: 700; color: #0f766e; }
.explore-card { flex-direction: row; align-items: flex-start; gap: 11px; }
.thumb-box {
  position: relative; width: 56px; height: 56px; border-radius: 10px; overflow: hidden; flex-shrink: 0;
  background: linear-gradient(135deg, #0d9488, #0369a1);
  display: flex; align-items: center; justify-content: center;
}
.thumb-box img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: 2; }
.thumb-fallback { color: #fff; font-weight: 700; font-size: 1.15rem; z-index: 1; }
.explore-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.explore-foot { margin-top: 4px; align-items: center; }
.stack-sm { display: flex; flex-direction: column; gap: 8px; }
.inline-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.btn-link {
  display: inline-flex; align-items: center; padding: 5px 10px; border-radius: 8px;
  border: 1px solid rgba(15, 23, 42, 0.14); background: #fff; color: #0f766e;
  font-size: 0.75rem; font-weight: 600; text-decoration: none;
}
.btn-link:hover { background: #f0fdfa; }
.inline-link { font-size: 0.78rem; font-weight: 600; color: #0f766e; text-decoration: underline; text-underline-offset: 2px; width: fit-content; }
.mini-plan-btn {
  appearance: none; border: 1px solid #0f766e; background: #0f766e; color: #fff;
  border-radius: 999px; padding: 3px 9px; font-size: 0.72rem; font-weight: 600; cursor: pointer;
}
.resource-row {
  display: flex; justify-content: space-between; align-items: center; gap: 10px;
  border: 1px solid rgba(15, 23, 42, 0.08); background: #fff; border-radius: 12px;
  padding: 10px 12px; text-decoration: none; color: inherit;
}
.qa-body { font-size: 0.83rem; white-space: pre-wrap; color: #334155; }
.empty-note { padding: 24px; text-align: center; color: #64748b; font-size: 0.9rem; }
@media (max-width: 960px) {
  .grid-3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .two-col, .stop-grid { grid-template-columns: 1fr; }
}
@media (max-width: 640px) {
  .grid-3 { grid-template-columns: 1fr; }
}
@media print {
  body { background: #fff; }
  .shell { max-width: none; padding: 0; }
  .btn-print, .main-tabs, .seg-bar { display: none !important; }
  .pane, .mode-panel, .stay-panel, .plan-panel { display: flex !important; }
  .pane-print-heading, .tier-print-title { display: block !important; }
  .glass-card, .topbar { box-shadow: none; border-color: #cbd5e1; break-inside: auto; }
  .grid-3, .two-col, .stop-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
`;
}

function buildStandaloneScript(): string {
  return `(function () {
  function setActiveGroup(btns, panels, matchFn) {
    btns.forEach(function (btn) {
      var active = matchFn(btn);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    panels.forEach(function (panel) {
      panel.classList.toggle('is-active', matchFn(panel));
    });
  }

  var paneBtns = Array.prototype.slice.call(document.querySelectorAll('[data-pane-tab]'));
  var panePanels = Array.prototype.slice.call(document.querySelectorAll('[data-pane-panel]'));
  paneBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var target = btn.getAttribute('data-pane-tab');
      setActiveGroup(paneBtns, panePanels, function (el) {
        return (el.getAttribute('data-pane-tab') || el.getAttribute('data-pane-panel')) === target;
      });
    });
  });

  var modeBtns = Array.prototype.slice.call(document.querySelectorAll('[data-mode-tab]'));
  var modePanels = Array.prototype.slice.call(document.querySelectorAll('[data-mode-panel]'));
  modeBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var target = btn.getAttribute('data-mode-tab');
      setActiveGroup(modeBtns, modePanels, function (el) {
        return (el.getAttribute('data-mode-tab') || el.getAttribute('data-mode-panel')) === target;
      });
    });
  });

  var stayBtns = Array.prototype.slice.call(document.querySelectorAll('[data-stay-tab]'));
  var stayPanels = Array.prototype.slice.call(document.querySelectorAll('[data-stay-panel]'));
  stayBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var target = btn.getAttribute('data-stay-tab');
      setActiveGroup(stayBtns, stayPanels, function (el) {
        return (el.getAttribute('data-stay-tab') || el.getAttribute('data-stay-panel')) === target;
      });
    });
  });

  var planBtns = Array.prototype.slice.call(document.querySelectorAll('[data-plan-tab]'));
  var planPanels = Array.prototype.slice.call(document.querySelectorAll('[data-plan-panel]'));
  function activatePlan(label) {
    var lower = String(label || '').toLowerCase();
    setActiveGroup(planBtns, planPanels, function (el) {
      return String(el.getAttribute('data-plan-tab') || el.getAttribute('data-plan-panel') || '').toLowerCase() === lower;
    });
  }
  planBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      activatePlan(btn.getAttribute('data-plan-tab'));
    });
  });

  Array.prototype.slice.call(document.querySelectorAll('[data-jump-plan]')).forEach(function (btn) {
    btn.addEventListener('click', function () {
      var label = btn.getAttribute('data-jump-plan');
      activatePlan(label);
      var tour = document.getElementById('tour-navigation');
      if (tour && tour.scrollIntoView) tour.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  var printBtn = document.getElementById('printBtn');
  if (printBtn) {
    printBtn.addEventListener('click', function () {
      window.print();
    });
  }
})();
`;
}

export function buildStandaloneTripHtml(snapshot: TripExportSnapshot): string {
  const snapNum = snapshot.snapshotNumber ?? 1;
  const snapLabel = snapshot.snapshotLabel || 'Default';
  const commuteHtml = renderTransitPane(snapshot.parsed.transit);
  const alertsHtml = renderAlertsSection(snapshot.parsed);
  const qaHtml = renderQuickAnswersSection(snapshot.quickAnswers);
  const stayHtml = renderStaySection(snapshot.parsed.stays, snapshot.activeStayName);
  const itineraryHtml = renderItinerarySection(
    snapshot.parsed.plans,
    snapshot.activeStayName,
    snapshot.activeStaySummary,
  );
  const exploreHtml = renderExploreSection(snapshot.parsed);
  const linksHtml = renderLinksSection(snapshot.parsed);

  const pane1Empty = !commuteHtml && !alertsHtml && !qaHtml;
  const pane2Empty = !stayHtml && !itineraryHtml;
  const pane3Empty = !exploreHtml && !linksHtml;

  const providerLabel =
    snapshot.provider === 'claude'
      ? 'Claude'
      : snapshot.provider === 'gemini'
        ? 'Gemini'
        : null;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:;" />
  <title>${escapeHtml(snapshot.title)}${providerLabel ? ` (${providerLabel})` : ''} — Snapshot ${snapNum} (${escapeHtml(snapLabel)})</title>
  <link rel="stylesheet" href="styles.css" />
  <script src="script.js" defer></script>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div>
        <h1>${escapeHtml(snapshot.title)}</h1>
        <p class="topbar-meta num">
          ${providerLabel ? `${providerLabel} · ` : ''}Snapshot ${snapNum} · ${escapeHtml(snapLabel)} · Saved ${escapeHtml(formatDateReadable(snapshot.generatedAt))}${
            snapshot.costEstimateLine ? ` · ${escapeHtml(snapshot.costEstimateLine)}` : ''
          } · Static offline copy (no live remote fetches)
        </p>
      </div>
      <button type="button" id="printBtn" class="btn-print">Print / Save as PDF</button>
    </header>

    <nav class="main-tabs" role="tablist" aria-label="Trip sections">
      <button type="button" role="tab" class="main-tab is-active" aria-selected="true" data-pane-tab="commute">
        Commute &amp; Alerts
      </button>
      <button type="button" role="tab" class="main-tab" aria-selected="false" data-pane-tab="stay">
        Stay &amp; Itinerary
      </button>
      <button type="button" role="tab" class="main-tab" aria-selected="false" data-pane-tab="explore">
        Explore &amp; Links
      </button>
    </nav>

    <main>
      <section class="pane is-active" data-pane-panel="commute">
        <h2 class="pane-print-heading">Commute &amp; Alerts</h2>
        ${commuteHtml}
        ${alertsHtml}
        ${qaHtml}
        ${pane1Empty ? '<div class="glass-card empty-note">No commute or alert items were recorded in this plan.</div>' : ''}
      </section>

      <section class="pane" data-pane-panel="stay">
        <h2 class="pane-print-heading">Stay &amp; Itinerary</h2>
        ${stayHtml}
        ${itineraryHtml}
        ${pane2Empty ? '<div class="glass-card empty-note">No stay or itinerary plans were recorded in this snapshot.</div>' : ''}
      </section>

      <section class="pane" data-pane-panel="explore">
        <h2 class="pane-print-heading">Explore &amp; Links</h2>
        ${exploreHtml}
        ${linksHtml}
        ${pane3Empty ? '<div class="glass-card empty-note">No explore items or useful links were recorded in this snapshot.</div>' : ''}
      </section>
    </main>
  </div>
</body>
</html>
`;
}

export async function exportTripPlanZip(snapshot: TripExportSnapshot): Promise<string> {
  const snapNum = snapshot.snapshotNumber ?? 1;
  const snapLabel = snapshot.snapshotLabel || 'Default';
  const zip = new JSZip();
  zip.file('index.html', buildStandaloneTripHtml(snapshot));
  zip.file('styles.css', buildStandaloneCss());
  zip.file('script.js', buildStandaloneScript());
  zip.file(
    'itinerary.json',
    JSON.stringify(
      {
        title: snapshot.title,
        provider: snapshot.provider || null,
        snapshotNumber: snapNum,
        snapshotLabel: snapLabel,
        generatedAt: snapshot.generatedAt,
        costEstimateLine: snapshot.costEstimateLine || null,
        activeStayName: snapshot.activeStayName || null,
        activeStaySummary: snapshot.activeStaySummary || null,
        parsed: snapshot.parsed,
        quickAnswers: snapshot.quickAnswers,
        rawText: snapshot.rawText,
      },
      null,
      2,
    ),
  );

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const filename = slugifyFilename(snapshot.title, snapNum, snapLabel, snapshot.provider);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return filename;
}

export function mapQuickAnswerRecords(records?: EscalationRecord[]): TripExportSnapshot['quickAnswers'] {
  if (!records || records.length === 0) return [];
  return records.map((r) => ({
    id: r.id,
    questionNote: r.questionNote,
    responseText: r.responseText,
    createdAt: r.createdAt,
    provider: r.provider,
  }));
}
