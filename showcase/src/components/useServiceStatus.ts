"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  probedServices,
  type CoreMode,
  type ServiceId,
  type ServiceStatus,
  type StatusResponse,
} from "@/data/services";

export interface StatusState {
  loading: boolean;
  error: string | null;
  checkedAt: string | null;
  byId: Partial<Record<ServiceId, ServiceStatus>>;
  anyUp: boolean;
  allUp: boolean;
  /** Deployment mode reported by /api/status ("local" until known). */
  mode: CoreMode;
  /** Base URL per service as resolved server-side (localhost defaults). */
  bases: Record<ServiceId, string>;
  refresh: () => void;
}

const defaultBases = Object.fromEntries(
  probedServices.map((s) => [s.id, s.baseUrl]),
) as Record<ServiceId, string>;

/**
 * Fetches the showcase's own /api/status route (which probes the core
 * services server-side) and exposes per-service status with explicit
 * loading and error states.
 */
export function useServiceStatus(
  pollMs = 15000,
  initial?: { mode: CoreMode; bases: Record<ServiceId, string> },
): StatusState {
  const [data, setData] = useState<StatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      if (!res.ok) throw new Error(`status route returned ${res.status}`);
      const json = (await res.json()) as StatusResponse;
      setData(json);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "status check failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    if (pollMs > 0) {
      timer.current = setInterval(() => void load(), pollMs);
    }
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [load, pollMs]);

  const byId: Partial<Record<ServiceId, ServiceStatus>> = {};
  if (data) {
    for (const s of data.services) byId[s.id] = s.status;
  }
  const statuses = data?.services.map((s) => s.status) ?? [];

  return {
    loading,
    error,
    checkedAt: data?.checkedAt ?? null,
    byId,
    anyUp: statuses.some((s) => s === "up"),
    allUp: statuses.length === 5 && statuses.every((s) => s === "up"),
    mode: data?.mode ?? initial?.mode ?? "local",
    bases: data?.bases ?? initial?.bases ?? defaultBases,
    refresh: () => {
      setLoading(true);
      void load();
    },
  };
}
