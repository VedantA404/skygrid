'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { fetchReplayAircraft, fetchReplayData } from '@/lib/api';
import {
  findNearestWaypointIndex,
  type ApiReplayDataResponse,
  type ReplayAircraftSummary,
  type ReplaySpeed,
} from '@/types/replay';

const BASE_STEP_MS = 1000;

export interface UseReplayOptions {
  initialIcao?: string | null;
  initialWindow?: number;
}

export function useReplay(options: UseReplayOptions = {}) {
  const { initialIcao = null, initialWindow = 3600 } = options;

  const [aircraftList, setAircraftList] = useState<ReplayAircraftSummary[]>([]);
  const [selectedIcao, setSelectedIcaoState] = useState<string | null>(
    initialIcao ? initialIcao.trim().toLowerCase() : null,
  );
  const [windowSeconds, setWindowSeconds] = useState<number>(initialWindow);
  const [replayData, setReplayData] = useState<ApiReplayDataResponse | null>(null);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingTrack, setIsLoadingTrack] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [speed, setSpeed] = useState<ReplaySpeed>(1);

  const abortTrackRef = useRef<AbortController | null>(null);

  // Load list of recorded aircraft
  useEffect(() => {
    const ctrl = new AbortController();
    setIsLoadingList(true);

    fetchReplayAircraft(100, ctrl.signal)
      .then((res) => {
        if (ctrl.signal.aborted) return;
        const list = res.data ?? [];
        setAircraftList(list);
        if (!selectedIcao && list.length > 0 && !initialIcao) {
          setSelectedIcaoState(list[0]!.icao24);
        }
      })
      .catch(() => {
        // Non-fatal: manual ICAO entry still works
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setIsLoadingList(false);
      });

    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load replay track & correlated events whenever selected aircraft or window changes
  useEffect(() => {
    if (!selectedIcao) {
      setReplayData(null);
      setCurrentIndex(0);
      setIsPlaying(false);
      return;
    }

    abortTrackRef.current?.abort();
    const ctrl = new AbortController();
    abortTrackRef.current = ctrl;

    setIsLoadingTrack(true);
    setIsPlaying(false);
    setError(null);

    fetchReplayData(
      selectedIcao,
      { windowSeconds, limit: 1000, offset: 0, gapThresholdSec: 300 },
      ctrl.signal,
    )
      .then((res) => {
        if (ctrl.signal.aborted) return;
        if (res.status !== 'success') {
          setError(res.message || 'Invalid replay response');
          setReplayData(null);
          return;
        }
        setReplayData(res);
        setCurrentIndex(0);
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to load replay data');
        setReplayData(null);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setIsLoadingTrack(false);
      });

    return () => ctrl.abort();
  }, [selectedIcao, windowSeconds]);

  const positions = replayData?.positions ?? [];
  const totalPositions = positions.length;

  // Playback timer scaled by selected speed (0.5x, 1x, 2x, 4x)
  useEffect(() => {
    if (!isPlaying || totalPositions <= 1) return;

    const intervalMs = Math.max(100, Math.round(BASE_STEP_MS / speed));
    const id = setInterval(() => {
      setCurrentIndex((prev) => {
        if (prev >= totalPositions - 1) {
          setIsPlaying(false);
          return totalPositions - 1;
        }
        return prev + 1;
      });
    }, intervalMs);

    return () => clearInterval(id);
  }, [isPlaying, speed, totalPositions]);

  const setSelectedIcao = useCallback((icao: string | null) => {
    setIsPlaying(false);
    setCurrentIndex(0);
    setSelectedIcaoState(icao ? icao.trim().toLowerCase() : null);
  }, []);

  const togglePlay = useCallback(() => {
    if (totalPositions <= 1) return;
    setIsPlaying((prev) => {
      if (!prev && currentIndex >= totalPositions - 1) {
        setCurrentIndex(0);
      }
      return !prev;
    });
  }, [totalPositions, currentIndex]);

  const seekToIndex = useCallback(
    (idx: number) => {
      if (totalPositions === 0) {
        setCurrentIndex(0);
        return;
      }
      const clamped = Math.min(Math.max(0, Math.round(idx)), totalPositions - 1);
      setCurrentIndex(clamped);
    },
    [totalPositions],
  );

  const jumpToStart = useCallback(() => {
    setIsPlaying(false);
    setCurrentIndex(0);
  }, []);

  const jumpToEnd = useCallback(() => {
    setIsPlaying(false);
    setCurrentIndex(Math.max(0, totalPositions - 1));
  }, [totalPositions]);

  const seekToTimestamp = useCallback(
    (timestampSec: number) => {
      const idx = findNearestWaypointIndex(positions, timestampSec);
      if (idx >= 0) {
        setIsPlaying(false);
        setCurrentIndex(idx);
      }
    },
    [positions],
  );

  return {
    aircraftList,
    selectedIcao,
    setSelectedIcao,
    windowSeconds,
    setWindowSeconds,
    replayData,
    positions,
    gaps: replayData?.gaps ?? [],
    events: replayData?.events ?? [],
    incidents: replayData?.incidents ?? [],
    patternAnalysis: replayData?.patternAnalysis ?? null,
    isLoadingList,
    isLoadingTrack,
    error,
    isPlaying,
    togglePlay,
    currentIndex,
    seekToIndex,
    jumpToStart,
    jumpToEnd,
    seekToTimestamp,
    speed,
    setSpeed,
    currentPosition: positions[currentIndex] ?? null,
  };
}
