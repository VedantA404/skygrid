'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Download,
  Printer,
  Pin,
  AlertCircle,
  Loader2,
  Plus,
  Archive,
  RotateCcw,
} from 'lucide-react';
import {
  addInvestigationEvidenceApi,
  addInvestigationNoteApi,
  fetchInvestigationActivity,
  fetchInvestigationById,
  fetchInvestigationEvidence,
  fetchInvestigationNotes,
  fetchInvestigationSummary,
  fetchInvestigationTimeline,
  getInvestigationReportUrl,
  updateInvestigationApi,
  updateInvestigationNoteApi,
} from '@/lib/api';
import type {
  CasePriority,
  CaseStatus,
  EvidenceRecord,
  EvidenceType,
  InvestigationActivity,
  InvestigationCase,
  InvestigationNote,
  InvestigationSummary,
  InvestigationTimelineItem,
} from '@/types/investigations';

const STATUS_OPTIONS: CaseStatus[] = ['OPEN', 'IN_PROGRESS', 'UNDER_REVIEW', 'CLOSED', 'ARCHIVED'];
const PRIORITY_OPTIONS: CasePriority[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const EVIDENCE_OPTIONS: EvidenceType[] = [
  'AIRCRAFT_IDENTITY',
  'AIRCRAFT_TRACK',
  'FLIGHT_INTELLIGENCE',
  'PATTERN_DETECTION',
  'MONITORING_ZONE',
  'ALERT',
  'INCIDENT',
  'CONFLICT_EVENT',
  'AIRSPACE_ANALYTICS',
];

type Tab = 'overview' | 'evidence' | 'timeline' | 'notes' | 'summary' | 'activity' | 'report';

function fmtUtc(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

export function InvestigationDetailWorkspace({ caseId }: { caseId: number }) {
  const [tab, setTab] = useState<Tab>('overview');
  const [caseData, setCaseData] = useState<InvestigationCase | null>(null);
  const [evidence, setEvidence] = useState<EvidenceRecord[]>([]);
  const [notes, setNotes] = useState<InvestigationNote[]>([]);
  const [timeline, setTimeline] = useState<InvestigationTimelineItem[]>([]);
  const [activity, setActivity] = useState<InvestigationActivity[]>([]);
  const [summary, setSummary] = useState<InvestigationSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [noteInput, setNoteInput] = useState('');
  const [notePinned, setNotePinned] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [editingContent, setEditingContent] = useState('');

  const [evType, setEvType] = useState<EvidenceType>('AIRCRAFT_IDENTITY');
  const [evRef, setEvRef] = useState('');
  const [evIcao, setEvIcao] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evError, setEvError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [cRes, eRes, nRes, tRes, aRes, sRes] = await Promise.all([
        fetchInvestigationById(caseId),
        fetchInvestigationEvidence(caseId),
        fetchInvestigationNotes(caseId),
        fetchInvestigationTimeline(caseId),
        fetchInvestigationActivity(caseId),
        fetchInvestigationSummary(caseId),
      ]);
      setCaseData(cRes.data);
      setEvidence(eRes.data);
      setNotes(nRes.data);
      setTimeline(tRes.data);
      setActivity(aRes.data);
      setSummary(sRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load investigation');
    } finally {
      setIsLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleStatusChange(next: CaseStatus) {
    if (!caseData) return;
    await updateInvestigationApi(caseData.id, { status: next });
    await loadAll();
  }

  async function handlePriorityChange(next: CasePriority) {
    if (!caseData) return;
    await updateInvestigationApi(caseData.id, { priority: next });
    await loadAll();
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteInput.trim()) return;
    await addInvestigationNoteApi(caseId, noteInput.trim(), notePinned);
    setNoteInput('');
    setNotePinned(false);
    await loadAll();
  }

  async function handleSaveNoteEdit(noteId: number) {
    if (!editingContent.trim()) return;
    await updateInvestigationNoteApi(caseId, noteId, { content: editingContent.trim() });
    setEditingNoteId(null);
    setEditingContent('');
    await loadAll();
  }

  async function handleTogglePin(n: InvestigationNote) {
    await updateInvestigationNoteApi(caseId, n.id, { pinned: !n.pinned });
    await loadAll();
  }

  async function handleAddEvidence(e: React.FormEvent) {
    e.preventDefault();
    if (!evRef.trim()) {
      setEvError('Source reference is required.');
      return;
    }
    setEvError(null);
    try {
      await addInvestigationEvidenceApi(caseId, {
        evidenceType: evType,
        sourceRef: evRef.trim(),
        aircraftIcao24: evIcao.trim() || null,
        description: evDesc.trim(),
      });
      setEvRef('');
      setEvIcao('');
      setEvDesc('');
      await loadAll();
    } catch (err) {
      setEvError(err instanceof Error ? err.message : 'Failed to attach evidence');
    }
  }

  if (isLoading && !caseData) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-cyan-400">
        <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading investigation case" />
      </div>
    );
  }

  if (error || !caseData) {
    return (
      <div className="p-6 space-y-3">
        <Link href="/investigations" className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Investigations
        </Link>
        <div className="flex items-center gap-2 rounded-[3px] border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error ?? 'Investigation not found'}</span>
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'evidence', label: `Evidence (${evidence.length})` },
    { id: 'timeline', label: `Timeline (${timeline.length})` },
    { id: 'notes', label: `Notes (${notes.length})` },
    { id: 'summary', label: 'Summary' },
    { id: 'activity', label: `Activity (${activity.length})` },
    { id: 'report', label: 'Report & Exports' },
  ];

  return (
    <div className="flex h-full flex-col gap-4 overflow-auto bg-background p-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <Link href="/investigations" className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" /> All Investigations
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold text-cyan-300">{caseData.caseRef}</span>
            <h1 className="text-xl font-bold text-slate-100">{caseData.title}</h1>
          </div>
          <p className="text-xs text-slate-400">
            Created {fmtUtc(caseData.createdAt)} · Updated {fmtUtc(caseData.updatedAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={caseData.status}
            aria-label="Case status"
            onChange={(e) => void handleStatusChange(e.target.value as CaseStatus)}
            className="rounded-[3px] border border-slate-700 bg-[#171918] px-2.5 py-1.5 font-mono text-xs text-slate-200"
          >
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>{s.replace('_', ' ')}</option>
            ))}
          </select>

          <select
            value={caseData.priority}
            aria-label="Case priority"
            onChange={(e) => void handlePriorityChange(e.target.value as CasePriority)}
            className="rounded-[3px] border border-slate-700 bg-[#171918] px-2.5 py-1.5 font-mono text-xs text-slate-200"
          >
            {PRIORITY_OPTIONS.map((p) => (
              <option key={p} value={p}>Priority: {p}</option>
            ))}
          </select>

          {caseData.status !== 'ARCHIVED' ? (
            <button
              type="button"
              onClick={() => void handleStatusChange('ARCHIVED')}
              className="inline-flex items-center gap-1 rounded-[3px] border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:text-amber-300"
            >
              <Archive className="h-3.5 w-3.5" /> Archive
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleStatusChange('OPEN')}
              className="inline-flex items-center gap-1 rounded-[3px] border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 text-xs text-cyan-300"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reopen
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <nav className="flex flex-wrap gap-1 border-b border-slate-800 pb-2" aria-label="Investigation sections">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={[
              'rounded-[3px] px-3 py-1.5 text-xs font-medium transition-colors',
              tab === t.id
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent',
            ].join(' ')}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* Overview Tab */}
      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="rounded-[3px] border border-slate-800 bg-[#171918] p-4 space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-widest text-slate-400">Description</h2>
            <p className="text-sm text-slate-200">{caseData.description || 'No description provided.'}</p>
            {summary && (
              <p className="text-xs text-slate-400 pt-2 border-t border-slate-800">{summary.overview}</p>
            )}
          </div>
          {summary && summary.aircraftInvolved.length > 0 && (
            <div className="rounded-[3px] border border-slate-800 bg-[#171918] p-4 space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-widest text-slate-400">Linked Aircraft</h2>
              <div className="flex flex-wrap gap-2">
                {summary.aircraftInvolved.map((icao) => (
                  <Link
                    key={icao}
                    href={`/replay?icao24=${encodeURIComponent(icao.toLowerCase())}`}
                    className="rounded-[3px] border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 font-mono text-xs text-cyan-300 hover:bg-cyan-500/20"
                  >
                    {icao} · Replay
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Evidence Tab */}
      {tab === 'evidence' && (
        <div className="space-y-4">
          <form onSubmit={(e) => void handleAddEvidence(e)} className="rounded-[3px] border border-slate-800 bg-[#171918] p-4 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-widest text-slate-400">Attach Evidence</h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
              <select
                value={evType}
                onChange={(e) => setEvType(e.target.value as EvidenceType)}
                aria-label="Evidence type"
                className="rounded-[3px] border border-slate-700 bg-[#111312] px-2 py-1.5 text-xs text-slate-200"
              >
                {EVIDENCE_OPTIONS.map((t) => (
                  <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>
                ))}
              </select>
              <input
                type="text"
                value={evRef}
                onChange={(e) => setEvRef(e.target.value)}
                placeholder="Source record ID / ref"
                aria-label="Source record reference"
                className="rounded-[3px] border border-slate-700 bg-[#111312] px-2.5 py-1.5 text-xs text-slate-200"
              />
              <input
                type="text"
                value={evIcao}
                onChange={(e) => setEvIcao(e.target.value)}
                placeholder="Aircraft ICAO24 (optional)"
                aria-label="Aircraft ICAO24"
                className="rounded-[3px] border border-slate-700 bg-[#111312] px-2.5 py-1.5 font-mono text-xs text-slate-200"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 rounded-[3px] border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-300"
              >
                <Plus className="h-3.5 w-3.5" /> Attach
              </button>
            </div>
            <input
              type="text"
              value={evDesc}
              onChange={(e) => setEvDesc(e.target.value)}
              placeholder="Analyst description (optional)"
              aria-label="Evidence description"
              className="w-full rounded-[3px] border border-slate-700 bg-[#111312] px-2.5 py-1.5 text-xs text-slate-200"
            />
            {evError && <p className="text-xs text-red-400" role="alert">{evError}</p>}
          </form>

          {evidence.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No evidence records attached yet.</p>
          ) : (
            <div className="space-y-2.5">
              {evidence.map((ev) => (
                <div key={ev.id} className="rounded-[3px] border border-slate-800 bg-[#171918] p-3.5 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-cyan-300">
                        {ev.evidenceType.replace(/_/g, ' ')}
                      </span>
                      <span className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-slate-300">
                        {ev.sourceKind.replace(/_/g, ' ')}
                      </span>
                      {ev.dataQuality && (
                        <span className="text-slate-400">QUALITY: {ev.dataQuality}</span>
                      )}
                    </div>
                    <span className="text-slate-500">Added {fmtUtc(ev.addedAt)}</span>
                  </div>
                  <p className="text-xs font-medium text-slate-100">
                    Ref: <span className="font-mono">{ev.sourceRef}</span>
                    {ev.aircraftIcao24 ? ` · Aircraft: ${ev.aircraftIcao24.toUpperCase()}` : ''}
                  </p>
                  {ev.description && <p className="text-xs text-slate-400">{ev.description}</p>}
                  <p className="text-[10px] font-mono text-slate-500">Provenance: {ev.provenance}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Timeline Tab */}
      {tab === 'timeline' && (
        <div className="space-y-2.5">
          {timeline.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No timeline entries yet.</p>
          ) : (
            timeline.map((item) => (
              <div key={item.id} className="rounded-[3px] border border-slate-800 bg-[#171918] p-3 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-400">
                  <span>{item.category} · {item.sourceKind ?? 'WORKFLOW'}</span>
                  <span>{fmtUtc(item.timestamp)}</span>
                </div>
                <p className="font-medium text-slate-100">{item.label}</p>
                <p className="text-slate-400">{item.detail}</p>
                {item.link && (
                  <Link href={item.link} className="inline-block text-[10px] font-mono text-cyan-400 hover:underline">
                    Open related view →
                  </Link>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Notes Tab */}
      {tab === 'notes' && (
        <div className="space-y-4">
          <form onSubmit={(e) => void handleAddNote(e)} className="rounded-[3px] border border-slate-800 bg-[#171918] p-4 space-y-2.5">
            <textarea
              rows={3}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Add an analyst note…"
              aria-label="Analyst note"
              className="w-full rounded-[3px] border border-slate-700 bg-[#111312] px-3 py-2 text-xs text-slate-100"
            />
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-xs text-slate-400">
                <input type="checkbox" checked={notePinned} onChange={(e) => setNotePinned(e.target.checked)} />
                Pin note
              </label>
              <button
                type="submit"
                className="rounded-[3px] border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-300"
              >
                Add Note
              </button>
            </div>
          </form>

          {notes.map((n) => (
            <div key={n.id} className="rounded-[3px] border border-slate-800 bg-[#171918] p-3.5 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>
                  {n.pinned ? '📌 PINNED · ' : ''}Note #{n.id} · Rev {n.revisionCount} · {fmtUtc(n.updatedAt)}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleTogglePin(n)}
                    className="inline-flex items-center gap-1 text-slate-400 hover:text-amber-300"
                  >
                    <Pin className="h-3 w-3" /> {n.pinned ? 'Unpin' : 'Pin'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingNoteId(n.id);
                      setEditingContent(n.content);
                    }}
                    className="text-cyan-400 hover:underline"
                  >
                    Edit
                  </button>
                </div>
              </div>
              {editingNoteId === n.id ? (
                <div className="space-y-2">
                  <textarea
                    rows={3}
                    value={editingContent}
                    onChange={(e) => setEditingContent(e.target.value)}
                    className="w-full rounded-[3px] border border-slate-700 bg-[#111312] px-2.5 py-1.5 text-xs text-slate-100"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSaveNoteEdit(n.id)}
                      className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-xs text-cyan-300"
                    >
                      Save Revision
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingNoteId(null)}
                      className="rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-400"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-200 whitespace-pre-wrap">{n.content}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Summary Tab */}
      {tab === 'summary' && summary && (
        <div className="space-y-3">
          <div className="rounded-[3px] border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            {summary.experimentalDisclaimer}
          </div>
          <div className="rounded-[3px] border border-slate-800 bg-[#171918] p-4 space-y-2 text-xs">
            <h2 className="font-semibold text-slate-100">Overview</h2>
            <p className="text-slate-300">{summary.overview}</p>
            <h3 className="font-semibold text-slate-100 pt-2">Data Quality &amp; Limitations</h3>
            <ul className="list-disc pl-5 text-slate-400 space-y-1">
              {summary.dataQualityAndLimitations.map((l, i) => <li key={i}>{l}</li>)}
            </ul>
            <h3 className="font-semibold text-slate-100 pt-2">Unresolved Questions</h3>
            <ul className="list-disc pl-5 text-slate-400 space-y-1">
              {summary.unresolvedQuestions.length === 0
                ? <li>None flagged.</li>
                : summary.unresolvedQuestions.map((q, i) => <li key={i}>{q}</li>)}
            </ul>
          </div>
        </div>
      )}

      {/* Activity Tab */}
      {tab === 'activity' && (
        <div className="space-y-2">
          {activity.map((a) => (
            <div key={a.id} className="rounded-[3px] border border-slate-800 bg-[#171918] px-3.5 py-2.5 text-xs flex justify-between gap-4">
              <div>
                <span className="font-mono text-[10px] text-cyan-300 mr-2">{a.action}</span>
                <span className="text-slate-300">{a.detail}</span>
              </div>
              <span className="font-mono text-[10px] text-slate-500 whitespace-nowrap">{fmtUtc(a.createdAt)}</span>
            </div>
          ))}
        </div>
      )}

      {/* Report & Exports Tab */}
      {tab === 'report' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <a
              href={getInvestigationReportUrl(caseData.id, 'html')}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-[3px] border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-300"
            >
              <Printer className="h-3.5 w-3.5" /> Open Print-Ready HTML / PDF
            </a>
            <a
              href={getInvestigationReportUrl(caseData.id, 'json')}
              download={`${caseData.caseRef}-report.json`}
              className="inline-flex items-center gap-1.5 rounded-[3px] border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-500/50"
            >
              <Download className="h-3.5 w-3.5" /> Export JSON
            </a>
            <a
              href={getInvestigationReportUrl(caseData.id, 'evidence-csv')}
              download={`${caseData.caseRef}-evidence.csv`}
              className="inline-flex items-center gap-1.5 rounded-[3px] border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-500/50"
            >
              <Download className="h-3.5 w-3.5" /> Export Evidence CSV
            </a>
            <a
              href={getInvestigationReportUrl(caseData.id, 'timeline-csv')}
              download={`${caseData.caseRef}-timeline.csv`}
              className="inline-flex items-center gap-1.5 rounded-[3px] border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-500/50"
            >
              <Download className="h-3.5 w-3.5" /> Export Timeline CSV
            </a>
          </div>
          {summary && (
            <div className="rounded-[3px] border border-slate-800 bg-[#171918] p-4 space-y-2 text-xs">
              <p className="font-mono text-[10px] text-cyan-400">REPORT PREVIEW — {caseData.caseRef}</p>
              <p className="text-slate-200">{summary.overview}</p>
              <p className="text-[11px] text-amber-300/90">{summary.experimentalDisclaimer}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
