// src/lib/utils/api.ts — EMH Dashboard API client
// All HTTP calls go through apiFetch — never fetch directly in components.

import { base } from '$app/paths';
import type {
  ApiResponse,
  OverviewKpi, StatusMatrixRow, StatusDonut, OpenJob,
  LiveMachine,
  InventoryKpi, InventoryMachine,
  TechScore,
  MachineProfile, MachineMetrics, StatusTimelineEvent,
  MachineArea, JobType,
  TopDowntimeMachineRow, MtbfPayload,
} from '$types';

// ─── Base fetch wrapper ────────────────────────────────────────────────────

async function apiFetch<T>(path: string, options?: RequestInit): Promise<ApiResponse<T>> {
  const url = path;  // API paths are always /api/v1/... — no base prefix needed
  try {
    const res  = await fetch(url, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...options?.headers },
      ...options,
    });
    const text = await res.text()
    const json: ApiResponse<T> = JSON.parse(text);
    if (!res.ok && !json.error) {
      return { data: null, error: { code: 'HTTP_ERROR', message: `HTTP ${res.status}` } };
    }
    return json;
  } catch (err) {
    return {
      data: null,
      error: { code: 'NETWORK_ERROR', message: err instanceof Error ? err.message : 'Network error' },
    };
  }
}

// ─── Query string builder ──────────────────────────────────────────────────

function qs(params: Record<string, string | string[] | number | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      if (v.length > 0) p.set(k, v.join(','));
    } else {
      p.append(k, String(v));
    }
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

// ─── Shared filter params ─────────────────────────────────────────────────

interface FilterParams {
  start?: string;
  end?: string;
  areas?: MachineArea[];
  shift?: 'all' | 'day' | 'night';
  job_types?: JobType[];
}

// ─── Overview ─────────────────────────────────────────────────────────────

export interface OverviewPayload {
  kpi: OverviewKpi;
  matrix: StatusMatrixRow[];
  donut: StatusDonut;
}

export const overviewApi = {
  // Base-prefixed: this route has its own +server.ts that transforms overview data
  all: (areas?: MachineArea[]) =>
    apiFetch<OverviewPayload>(`${base}/api/overview${qs({ areas })}`),

  // Base-prefixed: this route has its own +server.ts that transforms job data
  openJobs: (areas?: MachineArea[], job_types?: JobType[]) =>
    apiFetch<OpenJob[]>(`${base}/api/overview/open-jobs${qs({ areas, job_types })}`),

  // Base-prefixed: proxies to the Rust backend's new MTBF endpoint
  mtbf: (p: FilterParams) =>
    apiFetch<MtbfPayload>(`${base}/api/overview/mtbf${qs(p as Record<string, string | string[] | number | undefined>)}`),
};

// ─── Live Board ───────────────────────────────────────────────────────────

export const liveApi = {
  // Base-prefixed: this route has its own +server.ts that aggregates machine status,
  // open jobs, and package data from multiple backend endpoints.
  machines: (areas?: MachineArea[]) =>
    apiFetch<LiveMachine[]>(`${base}/api/live/machines${qs({ areas })}`),
};

// ─── Utilization ──────────────────────────────────────────────────────────

export const utilizationApi = {
  // Base-prefixed: this route has its own +server.ts that merges in machine_rows from a
  // second backend call — it must reach SvelteKit's router, not the dev proxy's direct passthrough.
  detail: (p: FilterParams & { selected_month?: string }) =>
    apiFetch<UtilizationDetailPayload>(`${base}/api/utilization/detail${qs(p as Record<string, string | string[] | number | undefined>)}`),
};

export interface UtilizationDetailPayload {
  raw?: {
    kpi_totals?: KpiTotalRow[];
    area_totals?: AreaTotalRow[];
    area_counts?: unknown[];
    machine_count?: number;
    prev_kpi_totals?: KpiTotalRow[];
    prev_machine_count?: number;
  };
  monthly_trend?: MonthlyTrendRaw[];
  scatter?: ScatterRaw[];
  top_down?: TopCauseRow[];
  top_lost?: TopCauseRow[];
  machines_per_cause?: unknown[];
  machine_rows?: MachineUtilRaw[];
}

export interface KpiTotalRow {
  label: string;
  minutes: number;
  pct: number;
}

export interface AreaTotalRow {
  area: string;
  utilization_pct: number;
  down_pct: number;
  pm_pct: number;
  lost_pct: number;
  target_pct?: number;
}

export interface MonthlyTrendRaw {
  month: string;
  running_min: number;
  down_min: number;
  pm_min: number;
  lost_min: number;
}

export interface ScatterRaw {
  code_machine: string;
  area: string;
  frequency: number;
  avg_duration_h: number;
}

export interface TopCauseRow {
  reason: string;
  hours: number;
  cumulative_pct: number;
}

export interface MachineUtilRaw {
  code_machine: string;
  area: string;
  utilization_pct: number;
  down_min: number;
  pm_min: number;
  lost_min: number;
}

// ─── Downtime ─────────────────────────────────────────────────────────────

export const downtimeApi = {
  // Base-prefixed: this route has its own +server.ts that calls the backend (must reach SvelteKit's router).
  detail: (p: FilterParams & {
    job_types?: JobType[]; limit?: number; drill_day?: string;
    machine?: string; symptom?: string; cause?: string;
    lot_no?: string; die_mask?: string; package_type?: string; reason_col?: 'cause' | 'des_job';
  }) =>
    apiFetch<DowntimeDetailPayload>(`${base}/api/downtime/detail${qs(p as Record<string, string | string[] | number | undefined>)}`),

  // Base-prefixed: proxies to the Rust backend's new top-machines endpoint
  topMachines: (p: FilterParams & { limit?: number }) =>
    apiFetch<{ rows: TopDowntimeMachineRow[] }>(`${base}/api/downtime/top-machines${qs(p as Record<string, string | string[] | number | undefined>)}`),
};

export interface DowntimeDetailPayload {
  reason?: DowntimeReasonRaw[];
  machines_by_reason?: DowntimeMachineRaw[];
  daily_shift?: unknown[];
  machine_daily?: unknown[];
  symptom_cause?: unknown[];
  events?: unknown[];
}

export interface DowntimeReasonRaw {
  reason: string;
  hours: number;
  count: number;
  cumulative_pct: number;
}

export interface DowntimeMachineRaw {
  code_machine: string;
  area: string;
  total_hours: number;
  [reason: string]: unknown;
}

// ─── Machines ─────────────────────────────────────────────────────────────

export const machineDetailApi = {
  // Base-prefixed: this route has its own +server.ts
  list: (areas?: MachineArea[]) =>
    apiFetch<{ machine_id: string; area: string; flag_key: number }[]>(
      `${base}/api/machines${qs({ areas })}`
    ),

  // Base-prefixed: this route has its own +server.ts
  detail: (id: string, limit = 25) =>
    apiFetch<{ profile: MachineProfile; metrics: MachineMetrics; timeline: StatusTimelineEvent[] }>(
      `${base}/api/machines/detail?id=${encodeURIComponent(id)}&limit=${limit}`
    ),
};

// ─── Tech Scores ──────────────────────────────────────────────────────────

export const timelineApi = {
  // Base-prefixed: this route has its own +server.ts that calculates tech scores from raw metrics
  scores: (p: FilterParams) =>
    apiFetch<TechScore[]>(`${base}/api/techs/scores${qs(p as Record<string, string | string[] | number | undefined>)}`),
};

// ─── Inventory ────────────────────────────────────────────────────────────

export interface InventoryPayload {
  kpi: InventoryKpi;
  machines: InventoryMachine[];
}

export const inventoryApi = {
  // Base-prefixed: this route has its own +server.ts that aggregates machine, downtime, and package data
  all: (p?: { areas?: MachineArea[]; search?: string; key_only?: string }) =>
    apiFetch<InventoryPayload>(`${base}/api/inventory${qs(p ?? {})}`),
};
