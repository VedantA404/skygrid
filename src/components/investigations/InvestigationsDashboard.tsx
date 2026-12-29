'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  FileText,
  Plus,
  Search,
  RefreshCw,
  AlertCircle,
  Loader2,
  X,
} from 'lucide-react';
import { createInvestigationApi, fetchInvestigations } from '@/lib/api';
import type {
  CaseCounts,
  CasePriority,
  CaseStatus,
  InvestigationCase,
} from '@/types/investigations';

const STATUS_OPTIONS: CaseStatus[] = ['OPEN', 'IN_PROGRESS', 'UNDER_REVIEW', 'CLOSED', 'ARCHIVED'];
const PRIORITY_OPTIONS: CasePriority[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

const STATUS_STYLE: Record<CaseStatus, string> = {
  OPEN: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  IN_PROGRESS: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300',
  UNDER_REVIEW: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
  CLOSED: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  ARCHIVED: 'border-slate-700 bg-slate-800 text-slate-400',
};

const PRIORITY_STYLE: Record<CasePriority, string> = {
  LOW: 'border-slate-600 bg-slate-800 text-slate-300',
  MEDIUM: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  HIGH: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  CRITICAL: 'border-red-500/40 bg-red-500/15 text-red-300',
};

function fmtUtc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate(),
  ).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(
    d.getUTCMinutes(),
  ).padStart(2, '0')} UTC`;
}

export function InvestigationsDashboard() {
  const [cases, setCases] = useState<InvestigationCase[]>([]);
  const [counts, setCounts] = useState<CaseCounts>({
    total: 0,
    open: 0,
    inProgress: 0,
    underReview: 0,
    closed: 0,
    archived: 0,
  });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<CaseStatus | ''>('');
  const [priority, setPriority] = useState<CasePriority | ''>('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPriority, setNewPriority] = useState<CasePriority>('MEDIUM');
  const [newTags, setNewTags] = useState('');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetchInvestigations({
        search: search || undefined,
        status: status || undefined,
        priority: priority || undefined,
        limit: 100,
      });
      setCases(res.data ?? []);
      if (res.counts) setCounts(res.counts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load investigations');
    } finally {
      setIsLoading(false);
    }
  }, [search, status, priority]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) {
      setFormError('Case title is required.');
      return;
    }
    setCreating(true);
    setFormError(null);
    try {
      const tags = newTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      await createInvestigationApi({
        title,
        description: newDesc.trim(),
        priority: newPriority,
        tags,
      });
      setNewTitle('');
      setNewDesc('');
      setNewPriority('MEDIUM');
      setNewTags('');
      setShowCreate(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create case');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="flex h-full flex-col gap-5 overflow-auto bg-background p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-[3px] border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
            <FileText className="h-5 w-5" aria-hidden />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-100">Investigations &amp; Reports</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Persistent case management, evidence register, analyst notes, and intelligence reports
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="flex items-center gap-1.5 rounded-[3px] border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-500/50 hover:text-cyan-400"
            aria-label="Refresh investigations"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="flex items-center gap-1.5 rounded-[3px] border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/25"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
            New Case
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="rounded-[3px] border border-slate-700/60 bg-slate-800/40 p-3.5">
          <p className="text-[10px] uppercase tracking-wider text-slate-400">Total Cases</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-100 tabular-nums">{counts.total}</p>
        </div>
        <div className="rounded-[3px] border border-amber-500/20 bg-slate-800/40 p-3.5">
          <p className="text-[10px] uppercase tracking-wider text-slate-400">Open</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-300 tabular-nums">{counts.open}</p>
        </div>
        <div className="rounded-[3px] border border-cyan-500/20 bg-slate-800/40 p-3.5">
          <p className="text-[10px] uppercase tracking-wider text-slate-400">In Progress</p>
          <p className="mt-1 font-mono text-2xl font-bold text-cyan-300 tabular-nums">{counts.inProgress}</p>
        </div>
        <div className="rounded-[3px] border border-violet-500/20 bg-slate-800/40 p-3.5">
          <p className="text-[10px] uppercase tracking-wider text-slate-400">Under Review</p>
          <p className="mt-1 font-mono text-2xl font-bold text-violet-300 tabular-nums">{counts.underReview}</p>
        </div>
        <div className="rounded-[3px] border border-emerald-500/20 bg-slate-800/40 p-3.5">
          <p className="text-[10px] uppercase tracking-wider text-slate-400">Closed</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-300 tabular-nums">{counts.closed}</p>
        </div>
      </div>

      {/* Create form */}
      {showCreate && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-[3px] border border-cyan-500/40 bg-[#171918] p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-widest text-cyan-300">
              Create Investigation Case
            </h2>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="text-slate-500 hover:text-slate-200"
              aria-label="Cancel case creation"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Investigation title"
              aria-label="Investigation title"
              className="md:col-span-2 rounded-[3px] border border-slate-700 bg-[#111312] px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
            <select
              value={newPriority}
              onChange={(e) => setNewPriority(e.target.value as CasePriority)}
              aria-label="Case workflow priority"
              className="rounded-[3px] border border-slate-700 bg-[#111312] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              {PRIORITY_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  Priority: {p}
                </option>
              ))}
            </select>
          </div>
          <textarea
            rows={2}
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Case objective and scope (optional)"
            aria-label="Investigation description"
            className="w-full rounded-[3px] border border-slate-700 bg-[#111312] px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={newTags}
              onChange={(e) => setNewTags(e.target.value)}
              placeholder="Tags (comma-separated)"
              aria-label="Investigation tags"
              className="flex-1 min-w-[200px] rounded-[3px] border border-slate-700 bg-[#111312] px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 rounded-[3px] border border-cyan-500/50 bg-cyan-500/20 px-4 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-50"
            >
              {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Create Case
            </button>
          </div>
          <p className="text-[10px] text-slate-500">
            Note: Priority represents analyst workflow importance, not an aviation safety determination.
          </p>
          {formError && <p className="text-xs text-red-400" role="alert">{formError}</p>}
        </form>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-[3px] border border-slate-700/60 bg-slate-800/30 px-4 py-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search case ref, title, description, or tags…"
            aria-label="Search investigations"
            className="w-full rounded-[3px] border border-slate-700 bg-[#171918] pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
          />
        </div>
        <select
          value={status}
          aria-label="Filter by case status"
          onChange={(e) => setStatus(e.target.value as CaseStatus | '')}
          className="rounded-[3px] border border-slate-700 bg-[#171918] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
        >
          <option value="">All Statuses</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {s.replace('_', ' ')}
            </option>
          ))}
        </select>
        <select
          value={priority}
          aria-label="Filter by case priority"
          onChange={(e) => setPriority(e.target.value as CasePriority | '')}
          className="rounded-[3px] border border-slate-700 bg-[#171918] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
        >
          <option value="">All Priorities</option>
          {PRIORITY_OPTIONS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-[3px] border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Case list */}
      {isLoading && cases.length === 0 ? (
        <div className="space-y-3" aria-label="Loading investigations">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-24 rounded-[3px] border border-slate-800 bg-slate-800/30 animate-pulse" />
          ))}
        </div>
      ) : cases.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-[3px] border border-slate-800 bg-[#171918] py-16 text-center">
          <FileText className="h-10 w-10 text-slate-600" aria-hidden />
          <p className="text-sm font-medium text-slate-300">No investigation cases yet</p>
          <p className="max-w-md text-xs text-slate-500">
            Create a case above or attach evidence directly from Alerts, Incidents, Conflicts, Replay, or Aircraft Detail panels.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {cases.map((c) => (
            <Link
              key={c.id}
              href={`/investigations/${c.id}`}
              className="block rounded-[3px] border border-slate-700/60 bg-[#171918] p-4 hover:border-cyan-500/50 transition-colors"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-cyan-300">{c.caseRef}</span>
                  <span className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${STATUS_STYLE[c.status]}`}>
                    {c.status.replace('_', ' ')}
                  </span>
                  <span className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${PRIORITY_STYLE[c.priority]}`}>
                    {c.priority}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-slate-400">
                  {c.evidenceCount} evidence · {c.noteCount} notes · Updated {fmtUtc(c.updatedAt)}
                </span>
              </div>
              <p className="text-sm font-semibold text-slate-100">{c.title}</p>
              {c.description && <p className="mt-1 text-xs text-slate-400 line-clamp-2">{c.description}</p>}
              {c.tags.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {c.tags.map((t) => (
                    <span key={t} className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                      #{t}
                    </span>
                  ))}
                </div>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
