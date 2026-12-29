'use client';

import { useState, useEffect } from 'react';
import { SlidersHorizontal, Save, Loader2, AlertCircle, Info } from 'lucide-react';
import type { AlertRule, AlertRulePatch, AlertSeverity, ThresholdAlertType } from '@/types/alerts';

interface AlertRulesPanelProps {
  rules: AlertRule[];
  isLoading: boolean;
  error: string | null;
  savingId: string | null;
  onUpdateRule: (id: string, patch: AlertRulePatch) => Promise<boolean>;
  onToggleRule: (rule: AlertRule) => Promise<boolean>;
}

const RULE_MAX_THRESHOLD: Record<ThresholdAlertType, number> = {
  HIGH_ALTITUDE: 150000,
  LOW_ALTITUDE: 100000,
  HIGH_GROUND_SPEED: 3000,
  HIGH_CLIMB_RATE: 30000,
  HIGH_DESCENT_RATE: 30000,
};

const RULE_DESCRIPTIONS: Record<ThresholdAlertType, string> = {
  HIGH_ALTITUDE: 'Alert when altitude exceeds threshold',
  LOW_ALTITUDE: 'Alert when airborne altitude drops below threshold',
  HIGH_GROUND_SPEED: 'Alert when ground speed exceeds threshold',
  HIGH_CLIMB_RATE: 'Alert when climb rate exceeds threshold',
  HIGH_DESCENT_RATE: 'Alert when descent rate exceeds threshold',
};

const SEVERITY_OPTIONS: AlertSeverity[] = ['INFO', 'WARNING', 'CRITICAL'];

interface RuleDraft {
  threshold: string;
  severity: AlertSeverity;
}

export function AlertRulesPanel({
  rules,
  isLoading,
  error,
  savingId,
  onUpdateRule,
  onToggleRule,
}: AlertRulesPanelProps) {
  const [drafts, setDrafts] = useState<Record<string, RuleDraft>>({});
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [savedId, setSavedId] = useState<string | null>(null);

  useEffect(() => {
    setDrafts((prev) => {
      const next: Record<string, RuleDraft> = { ...prev };
      for (const rule of rules) {
        if (!next[rule.id]) {
          next[rule.id] = {
            threshold: String(rule.threshold),
            severity: rule.severity,
          };
        }
      }
      return next;
    });
  }, [rules]);

  function getDraft(rule: AlertRule): RuleDraft {
    return (
      drafts[rule.id] ?? {
        threshold: String(rule.threshold),
        severity: rule.severity,
      }
    );
  }

  function updateDraft(ruleId: string, patch: Partial<RuleDraft>) {
    setDrafts((prev) => ({
      ...prev,
      [ruleId]: {
        ...(prev[ruleId] ?? { threshold: '', severity: 'WARNING' }),
        ...patch,
      },
    }));
    setValidationErrors((prev) => {
      if (!prev[ruleId]) return prev;
      const copy = { ...prev };
      delete copy[ruleId];
      return copy;
    });
  }

  async function handleSave(rule: AlertRule) {
    const draft = getDraft(rule);
    const parsed = Number(draft.threshold);
    const max = RULE_MAX_THRESHOLD[rule.type];

    if (draft.threshold.trim() === '' || !Number.isFinite(parsed)) {
      setValidationErrors((prev) => ({
        ...prev,
        [rule.id]: 'Threshold must be a valid finite number',
      }));
      return;
    }

    if (parsed <= 0) {
      setValidationErrors((prev) => ({
        ...prev,
        [rule.id]: 'Threshold must be greater than 0',
      }));
      return;
    }

    if (parsed > max) {
      setValidationErrors((prev) => ({
        ...prev,
        [rule.id]: `Threshold must be <= ${max.toLocaleString()} ${rule.unit}`,
      }));
      return;
    }

    const ok = await onUpdateRule(rule.id, {
      threshold: parsed,
      unit: rule.unit,
      severity: draft.severity,
    });

    if (ok) {
      setSavedId(rule.id);
      setTimeout(() => setSavedId((curr) => (curr === rule.id ? null : curr)), 2000);
    }
  }

  return (
    <section
      className="rounded-[3px] border border-slate-700/60 bg-[#171918] p-4"
      aria-label="Threshold alert rules"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-cyan-400" aria-hidden />
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-widest text-slate-200">
              Threshold Alert Rules
            </h2>
            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
              <Info className="h-3 w-3 shrink-0" aria-hidden />
              User-configurable monitoring thresholds — not aviation regulations.
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div
          className="mb-3 flex items-center gap-2 rounded-[3px] border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400"
          role="alert"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      {isLoading && rules.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {[...Array(5)].map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-[3px] border border-slate-800 bg-slate-800/30 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {rules.map((rule) => {
            const draft = getDraft(rule);
            const validationError = validationErrors[rule.id];
            const isSaving = savingId === rule.id;
            const isDirty =
              draft.threshold !== String(rule.threshold) || draft.severity !== rule.severity;

            return (
              <div
                key={rule.id}
                className={[
                  'flex flex-col gap-2.5 rounded-[3px] border p-3 transition-colors',
                  rule.enabled
                    ? 'border-cyan-500/40 bg-cyan-500/5'
                    : 'border-slate-800 bg-slate-900/50',
                ].join(' ')}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-200">{rule.name}</p>
                    <p className="text-[11px] text-slate-500">{RULE_DESCRIPTIONS[rule.type]}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={rule.enabled}
                    aria-label={`${rule.enabled ? 'Disable' : 'Enable'} ${rule.name} rule`}
                    disabled={isSaving}
                    onClick={() => void onToggleRule(rule)}
                    className={[
                      'shrink-0 rounded-[3px] border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase transition-colors disabled:opacity-50',
                      rule.enabled
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-slate-800 text-slate-400 hover:text-slate-200',
                    ].join(' ')}
                  >
                    {rule.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex flex-1 items-center rounded-[3px] border border-slate-700 bg-[#111312] overflow-hidden focus-within:border-cyan-500">
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={draft.threshold}
                      onChange={(e) => updateDraft(rule.id, { threshold: e.target.value })}
                      aria-label={`${rule.name} threshold (${rule.unit})`}
                      className="w-full bg-transparent px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:outline-none"
                    />
                    <span className="border-l border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-[10px] text-slate-400">
                      {rule.unit}
                    </span>
                  </div>

                  <select
                    value={draft.severity}
                    aria-label={`${rule.name} severity`}
                    onChange={(e) =>
                      updateDraft(rule.id, { severity: e.target.value as AlertSeverity })
                    }
                    className="rounded-[3px] border border-slate-700 bg-[#111312] px-2 py-1.5 font-mono text-[11px] text-slate-200 focus:border-cyan-500 focus:outline-none"
                  >
                    {SEVERITY_OPTIONS.map((sev) => (
                      <option key={sev} value={sev}>
                        {sev}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={isSaving || !isDirty}
                    onClick={() => void handleSave(rule)}
                    aria-label={`Save ${rule.name} rule`}
                    className="inline-flex items-center gap-1 rounded-[3px] border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-medium text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-40 transition-colors"
                  >
                    {isSaving ? (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                    ) : (
                      <Save className="h-3 w-3" aria-hidden />
                    )}
                    {savedId === rule.id ? 'Saved' : 'Save'}
                  </button>
                </div>

                {validationError && (
                  <p className="text-[11px] text-red-400" role="alert">
                    {validationError}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
