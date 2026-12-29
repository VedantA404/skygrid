'use client';

import { useState } from 'react';
import { FolderPlus, Check, Loader2, X } from 'lucide-react';
import {
  addInvestigationEvidenceApi,
  createInvestigationApi,
  fetchInvestigations,
} from '@/lib/api';
import type { AddEvidencePayload, InvestigationCase } from '@/types/investigations';

interface AddToInvestigationButtonProps {
  evidence: AddEvidencePayload;
  defaultCaseTitle: string;
  label?: string;
}

export function AddToInvestigationButton({
  evidence,
  defaultCaseTitle,
  label = 'Add to Investigation',
}: AddToInvestigationButtonProps) {
  const [open, setOpen] = useState(false);
  const [cases, setCases] = useState<InvestigationCase[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newTitle, setNewTitle] = useState(defaultCaseTitle);
  const [selectedCaseId, setSelectedCaseId] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleOpen() {
    setOpen(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setLoading(true);
    try {
      const res = await fetchInvestigations({ limit: 50 });
      setCases(res.data ?? []);
      if (res.data?.[0]) {
        setSelectedCaseId(String(res.data[0].id));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load cases');
    } finally {
      setLoading(false);
    }
  }

  async function handleAttachExisting() {
    const id = parseInt(selectedCaseId, 10);
    if (!Number.isInteger(id) || id <= 0) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await addInvestigationEvidenceApi(id, evidence);
      setStatusMsg('Attached to case.');
      setTimeout(() => setOpen(false), 900);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to attach evidence');
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateAndAttach() {
    const title = newTitle.trim();
    if (!title) {
      setErrorMsg('Case title is required');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const created = await createInvestigationApi({ title, priority: 'MEDIUM' });
      await addInvestigationEvidenceApi(created.data.id, evidence);
      setStatusMsg(`Created ${created.data.caseRef}`);
      setTimeout(() => setOpen(false), 900);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create case');
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => void handleOpen()}
        className="inline-flex items-center gap-1 rounded-[3px] border border-slate-700 bg-slate-900/70 px-2.5 py-1 text-[11px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 transition-colors"
      >
        <FolderPlus className="h-3 w-3" aria-hidden />
        {label}
      </button>
    );
  }

  return (
    <div className="rounded-[3px] border border-cyan-500/40 bg-[#111312] p-2.5 text-xs space-y-2 max-w-sm">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
          Add to Investigation
        </span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-slate-500 hover:text-slate-200"
          aria-label="Close investigation picker"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {loading ? (
        <div className="flex items-center gap-1.5 text-slate-400">
          <Loader2 className="h-3 w-3 animate-spin" />
          Loading cases…
        </div>
      ) : (
        <>
          {cases.length > 0 && (
            <div className="flex gap-1.5">
              <select
                value={selectedCaseId}
                onChange={(e) => setSelectedCaseId(e.target.value)}
                aria-label="Select existing investigation"
                className="flex-1 min-w-0 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200"
              >
                {cases.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.caseRef}: {c.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleAttachExisting()}
                className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-1 text-[11px] text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-50"
              >
                Attach
              </button>
            </div>
          )}

          <div className="flex gap-1.5">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="New case title"
              aria-label="New investigation title"
              className="flex-1 min-w-0 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200"
            />
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleCreateAndAttach()}
              className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
            >
              New
            </button>
          </div>
        </>
      )}

      {statusMsg && (
        <p className="flex items-center gap-1 text-[11px] text-emerald-300">
          <Check className="h-3 w-3" /> {statusMsg}
        </p>
      )}
      {errorMsg && <p className="text-[11px] text-red-400">{errorMsg}</p>}
    </div>
  );
}
