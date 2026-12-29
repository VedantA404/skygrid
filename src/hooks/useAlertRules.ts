'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { fetchAlertRules, updateAlertRuleApi } from '@/lib/api';
import type { AlertRule, AlertRulePatch } from '@/types/alerts';

export interface UseAlertRulesReturn {
  rules: AlertRule[];
  isLoading: boolean;
  error: string | null;
  savingId: string | null;
  updateRule: (id: string, patch: AlertRulePatch) => Promise<boolean>;
  toggleRule: (rule: AlertRule) => Promise<boolean>;
  refresh: () => void;
}

export function useAlertRules(): UseAlertRulesReturn {
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadRules = useCallback(async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setIsLoading(true);
    setError(null);

    try {
      const res = await fetchAlertRules(ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (res.status !== 'success' || !Array.isArray(res.data)) {
        setError(res.message || 'Invalid alert rules response');
        return;
      }
      setRules(res.data);
    } catch (err: unknown) {
      if (ctrl.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load alert rules');
    } finally {
      if (!ctrl.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadRules();
    return () => abortRef.current?.abort();
  }, [loadRules]);

  const updateRule = useCallback(async (id: string, patch: AlertRulePatch): Promise<boolean> => {
    setSavingId(id);
    setError(null);

    try {
      const res = await updateAlertRuleApi(id, patch);
      if (res.status !== 'success' || !res.data) {
        throw new Error(res.message || 'Failed to update alert rule');
      }
      const updated = res.data;
      setRules((prev) => prev.map((r) => (r.id === id ? updated : r)));
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update alert rule');
      return false;
    } finally {
      setSavingId(null);
    }
  }, []);

  const toggleRule = useCallback(
    async (rule: AlertRule): Promise<boolean> => {
      return updateRule(rule.id, { enabled: !rule.enabled });
    },
    [updateRule],
  );

  return {
    rules,
    isLoading,
    error,
    savingId,
    updateRule,
    toggleRule,
    refresh: () => void loadRules(),
  };
}
