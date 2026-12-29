import {
  buildCaseTimeline,
  getInvestigationCaseById,
  listCaseEvidence,
  listCaseNotes,
  type EvidenceRecord,
  type InvestigationCaseRecord,
  type InvestigationNoteRecord,
  type InvestigationTimelineItem,
} from './investigations.js';

export interface InvestigationSummary {
  caseRef: string;
  generatedAt: string;
  overview: string;
  aircraftInvolved: string[];
  observationPeriod: {
    startUtc: string | null;
    endUtc: string | null;
  };
  recordedActivity: string[];
  flightIntelligenceMetrics: string[];
  associatedAlerts: string[];
  associatedIncidents: string[];
  detectedPatterns: string[];
  experimentalProximityCorrelations: string[];
  dataQualityAndLimitations: string[];
  analystNotesSummary: string[];
  unresolvedQuestions: string[];
  experimentalDisclaimer: string;
}

export const EXPERIMENTAL_DISCLAIMER =
  'Phase 8 proximity/conflict correlations are EXPERIMENTAL and NON-OPERATIONAL. ' +
  'They are derived from open ADS-B observations and do not constitute a certified aviation safety or collision-avoidance capability. ' +
  'This report does not infer aircraft intent, pilot intent, military activity, criminal activity, or hostile behavior.';

function fmtUtc(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return 'Unknown';
  return new Date(ms).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

/**
 * Deterministic, evidence-grounded summary generator (no external AI API).
 * Every factual statement traces directly to attached evidence or analyst notes.
 */
export function generateInvestigationSummary(caseId: number): InvestigationSummary | null {
  const c = getInvestigationCaseById(caseId);
  if (!c) return null;

  const evidence = listCaseEvidence(caseId);
  const notes = listCaseNotes(caseId);

  const aircraftSet = new Set<string>();
  const timestamps: number[] = [];
  const recordedActivity: string[] = [];
  const flightIntelligenceMetrics: string[] = [];
  const associatedAlerts: string[] = [];
  const associatedIncidents: string[] = [];
  const detectedPatterns: string[] = [];
  const experimentalProximityCorrelations: string[] = [];
  const limitations: string[] = [];
  const unresolvedQuestions: string[] = [];

  for (const ev of evidence) {
    if (ev.aircraftIcao24) aircraftSet.add(ev.aircraftIcao24.toUpperCase());
    if (ev.observedAt !== null) timestamps.push(ev.observedAt);
    if (ev.observedEndAt !== null) timestamps.push(ev.observedEndAt);

    if (ev.snapshot && ev.snapshot.sourceAvailable === false) {
      limitations.push(
        `Referenced source record ${ev.evidenceType} (${ev.sourceRef}) was unavailable in SQLite at attachment time.`,
      );
    }
    if (ev.dataQuality === 'LOW' || ev.dataQuality === 'INSUFFICIENT') {
      limitations.push(
        `Evidence ${ev.evidenceType} (${ev.sourceRef}) carries ${ev.dataQuality} data quality.`,
      );
    }

    switch (ev.evidenceType) {
      case 'AIRCRAFT_IDENTITY':
      case 'AIRCRAFT_TRACK':
      case 'MONITORING_ZONE':
        recordedActivity.push(
          `[${ev.sourceKind}] ${ev.evidenceType} ${ev.sourceRef}${ev.observedAt ? ` at ${fmtUtc(ev.observedAt)}` : ''}${ev.description ? ` — ${ev.description}` : ''} (provenance: ${ev.provenance}).`,
        );
        break;
      case 'FLIGHT_INTELLIGENCE':
      case 'AIRSPACE_ANALYTICS':
        flightIntelligenceMetrics.push(
          `[${ev.sourceKind}] ${ev.evidenceType} ${ev.sourceRef}${ev.description ? ` — ${ev.description}` : ''} (provenance: ${ev.provenance}).`,
        );
        break;
      case 'ALERT': {
        const msg =
          ev.snapshot && typeof ev.snapshot.message === 'string'
            ? ev.snapshot.message
            : ev.description || ev.sourceRef;
        associatedAlerts.push(
          `Alert ${ev.sourceRef}${ev.observedAt ? ` (${fmtUtc(ev.observedAt)})` : ''}: ${msg}`,
        );
        break;
      }
      case 'INCIDENT': {
        const title =
          ev.snapshot && typeof ev.snapshot.title === 'string'
            ? ev.snapshot.title
            : ev.description || ev.sourceRef;
        const status =
          ev.snapshot && typeof ev.snapshot.status === 'string' ? ev.snapshot.status : 'UNKNOWN';
        associatedIncidents.push(`Incident ${ev.sourceRef} [${status}]: ${title}`);
        break;
      }
      case 'PATTERN_DETECTION':
        detectedPatterns.push(
          `[DERIVED] ${ev.sourceRef}${ev.description ? ` — ${ev.description}` : ''} (provenance: ${ev.provenance}).`,
        );
        break;
      case 'CONFLICT_EVENT': {
        const msg =
          ev.snapshot && typeof ev.snapshot.message === 'string'
            ? ev.snapshot.message
            : ev.description || ev.sourceRef;
        experimentalProximityCorrelations.push(
          `[EXPERIMENTAL · NON-OPERATIONAL] Conflict ${ev.sourceRef}: ${msg}`,
        );
        break;
      }
    }
  }

  timestamps.sort((a, b) => a - b);
  const startUtc = timestamps.length > 0 ? fmtUtc(timestamps[0]) : null;
  const endUtc = timestamps.length > 0 ? fmtUtc(timestamps[timestamps.length - 1]) : null;

  if (evidence.length === 0) {
    limitations.push('No evidence records are attached to this case yet.');
    unresolvedQuestions.push('Which aircraft, tracks, alerts, or incidents belong to this investigation?');
  }
  if (aircraftSet.size === 0) {
    limitations.push('No aircraft ICAO24 identities are linked to attached evidence.');
  }
  if (timestamps.length === 0) {
    limitations.push('No recorded observation timestamps are available in attached evidence.');
  }
  if (experimentalProximityCorrelations.length > 0) {
    limitations.push(
      'Experimental proximity correlations are included; treat separation estimates as non-operational indicators only.',
    );
  }
  if (c.status === 'OPEN' || c.status === 'IN_PROGRESS') {
    unresolvedQuestions.push('Case remains active pending analyst review and closure criteria.');
  }
  if (notes.length === 0) {
    unresolvedQuestions.push('No analyst notes have been recorded yet.');
  }

  const analystNotesSummary = notes.map(
    (n) => `${n.pinned ? '[PINNED] ' : ''}Note #${n.id} (rev ${n.revisionCount}, ${fmtUtc(n.updatedAt)}): ${n.content}`,
  );

  const overview =
    `Investigation ${c.caseRef} ("${c.title}") is currently ${c.status} with ${c.priority} analyst workflow priority. ` +
    `It contains ${evidence.length} attached evidence record${evidence.length === 1 ? '' : 's'} ` +
    `and ${notes.length} analyst note${notes.length === 1 ? '' : 's'} ` +
    `referencing ${aircraftSet.size} aircraft identifier${aircraftSet.size === 1 ? '' : 's'}.`;

  return {
    caseRef: c.caseRef,
    generatedAt: fmtUtc(Date.now()),
    overview,
    aircraftInvolved: Array.from(aircraftSet).sort(),
    observationPeriod: { startUtc, endUtc },
    recordedActivity,
    flightIntelligenceMetrics,
    associatedAlerts,
    associatedIncidents,
    detectedPatterns,
    experimentalProximityCorrelations,
    dataQualityAndLimitations: limitations,
    analystNotesSummary,
    unresolvedQuestions,
    experimentalDisclaimer: EXPERIMENTAL_DISCLAIMER,
  };
}

function escapeHtml(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildEvidenceCsv(evidence: EvidenceRecord[]): string {
  const header = [
    'id',
    'evidenceType',
    'sourceKind',
    'sourceRef',
    'aircraftIcao24',
    'observedAtUtc',
    'addedAtUtc',
    'dataQuality',
    'provenance',
    'description',
  ].join(',');

  const rows = evidence.map((ev) =>
    [
      ev.id,
      ev.evidenceType,
      ev.sourceKind,
      ev.sourceRef,
      ev.aircraftIcao24 ?? '',
      ev.observedAt ? new Date(ev.observedAt).toISOString() : '',
      new Date(ev.addedAt).toISOString(),
      ev.dataQuality ?? '',
      ev.provenance,
      ev.description,
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return [header, ...rows].join('\n');
}

export function buildTimelineCsv(timeline: InvestigationTimelineItem[]): string {
  const header = ['id', 'category', 'timestampUtc', 'sourceKind', 'aircraftIcao24', 'label', 'detail'].join(',');
  const rows = timeline.map((t) =>
    [
      t.id,
      t.category,
      new Date(t.timestamp).toISOString(),
      t.sourceKind ?? '',
      t.aircraftIcao24 ?? '',
      t.label,
      t.detail,
    ]
      .map(escapeCsvCell)
      .join(','),
  );
  return [header, ...rows].join('\n');
}

export function buildPrintableHtmlReport(
  c: InvestigationCaseRecord,
  summary: InvestigationSummary,
  evidence: EvidenceRecord[],
  notes: InvestigationNoteRecord[],
  timeline: InvestigationTimelineItem[],
): string {
  const listHtml = (items: string[], empty: string) =>
    items.length === 0
      ? `<p class="muted">${escapeHtml(empty)}</p>`
      : `<ul>${items.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`;

  const evidenceRows = evidence
    .map(
      (ev) => `<tr>
        <td>${escapeHtml(ev.id)}</td>
        <td>${escapeHtml(ev.evidenceType)}</td>
        <td>${escapeHtml(ev.sourceKind)}</td>
        <td>${escapeHtml(ev.sourceRef)}</td>
        <td>${escapeHtml(ev.aircraftIcao24 ? ev.aircraftIcao24.toUpperCase() : '—')}</td>
        <td>${escapeHtml(ev.observedAt ? fmtUtc(ev.observedAt) : '—')}</td>
        <td>${escapeHtml(ev.dataQuality ?? '—')}</td>
        <td>${escapeHtml(ev.description || ev.provenance)}</td>
      </tr>`,
    )
    .join('');

  const timelineRows = timeline
    .map(
      (t) => `<tr>
        <td>${escapeHtml(fmtUtc(t.timestamp))}</td>
        <td>${escapeHtml(t.category)}</td>
        <td>${escapeHtml(t.label)}</td>
        <td>${escapeHtml(t.detail)}</td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>SKYGRID Report — ${escapeHtml(c.caseRef)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 24px; line-height: 1.45; }
  h1, h2 { margin-bottom: 6px; }
  h2 { border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-top: 22px; font-size: 16px; }
  .meta { display: flex; flex-wrap: wrap; gap: 16px; font-size: 12px; color: #475569; margin-bottom: 14px; }
  .disclaimer { border: 1px solid #d97706; background: #fffbeb; color: #92400e; padding: 10px 12px; border-radius: 6px; font-size: 12px; margin: 12px 0; }
  .muted { color: #64748b; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; }
  @media print { body { margin: 12mm; } tr { page-break-inside: avoid; } h2 { page-break-after: avoid; } }
</style>
</head>
<body>
  <header>
    <div style="font-family:monospace;font-size:12px;color:#0284c7;letter-spacing:2px;">SKYGRID — AIRSPACE INTELLIGENCE REPORT</div>
    <h1>${escapeHtml(c.caseRef)}: ${escapeHtml(c.title)}</h1>
    <div class="meta">
      <span><strong>Status:</strong> ${escapeHtml(c.status)}</span>
      <span><strong>Workflow Priority:</strong> ${escapeHtml(c.priority)}</span>
      <span><strong>Generated:</strong> ${escapeHtml(summary.generatedAt)}</span>
      <span><strong>Period:</strong> ${escapeHtml(summary.observationPeriod.startUtc ?? 'Unknown')} → ${escapeHtml(summary.observationPeriod.endUtc ?? 'Unknown')}</span>
    </div>
    <div class="disclaimer">${escapeHtml(summary.experimentalDisclaimer)}</div>
  </header>

  <h2>Executive Summary</h2>
  <p>${escapeHtml(summary.overview)}</p>

  <h2>Aircraft Overview</h2>
  ${listHtml(summary.aircraftInvolved, 'No aircraft linked.')}

  <h2>Historical Activity &amp; Observations</h2>
  ${listHtml(summary.recordedActivity, 'No recorded track/zone activity attached.')}

  <h2>Flight Intelligence &amp; Patterns</h2>
  ${listHtml([...summary.flightIntelligenceMetrics, ...summary.detectedPatterns], 'No derived intelligence or patterns attached.')}

  <h2>Alerts, Incidents &amp; Experimental Proximity Events</h2>
  ${listHtml([...summary.associatedAlerts, ...summary.associatedIncidents, ...summary.experimentalProximityCorrelations], 'No alerts, incidents, or experimental proximity events attached.')}

  <h2>Evidence Register (${evidence.length})</h2>
  ${evidence.length === 0 ? '<p class="muted">No evidence attached.</p>' : `<table><thead><tr><th>ID</th><th>Type</th><th>Class</th><th>Ref</th><th>Aircraft</th><th>Observed (UTC)</th><th>Quality</th><th>Details</th></tr></thead><tbody>${evidenceRows}</tbody></table>`}

  <h2>Investigation Timeline (${timeline.length})</h2>
  ${timeline.length === 0 ? '<p class="muted">No timeline entries.</p>' : `<table><thead><tr><th>Timestamp (UTC)</th><th>Category</th><th>Label</th><th>Detail</th></tr></thead><tbody>${timelineRows}</tbody></table>`}

  <h2>Analyst Notes (${notes.length})</h2>
  ${listHtml(summary.analystNotesSummary, 'No analyst notes recorded.')}

  <h2>Data Quality &amp; Limitations</h2>
  ${listHtml(summary.dataQualityAndLimitations, 'No additional limitations recorded.')}

  <h2>Unresolved Questions</h2>
  ${listHtml(summary.unresolvedQuestions, 'None flagged.')}
</body>
</html>`;
}

export function buildInvestigationReportPayload(caseId: number) {
  const c = getInvestigationCaseById(caseId);
  if (!c) return null;
  const evidence = listCaseEvidence(caseId);
  const notes = listCaseNotes(caseId);
  const timeline = buildCaseTimeline(caseId);
  const summary = generateInvestigationSummary(caseId)!;
  return { c, summary, evidence, notes, timeline };
}
