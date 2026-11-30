import { StatsResponse, EventItem, GenerateRequest, GenerateResponse, HealthResponse, SourceStatus, IngestRequest, IngestResponse, DatasetRecord, IncidentRecord, JobControl, JobStatus, ExportFormat, ExportOrigin, ReconciliationReport, RecoveryResult } from '../types';

const BASE_URL = '';

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  if (!res.ok) {
    let message = `API request failed: ${res.status} ${res.statusText}`;
    try {
      const err = await res.json();
      if (typeof err.detail === 'string') {
        message = err.detail;
      } else if (err.detail && typeof err.detail === 'object') {
        const d = err.detail as Record<string, unknown>;
        const parts = [d.message || d.upstream_detail || JSON.stringify(d)];
        if (d.service) parts.push(`service=${d.service}`);
        if (d.stage) parts.push(`stage=${d.stage}`);
        if (d.correlation_id) parts.push(`correlation_id=${d.correlation_id}`);
        message = parts.join(' | ');
      }
    } catch (_) {}
    throw new Error(message);
  }
  return res.json();
}

export const api = {
  getHealth: (): Promise<HealthResponse> => fetchJson<HealthResponse>(`${BASE_URL}/health`),
  
  getStats: (): Promise<StatsResponse> => fetchJson<StatsResponse>(`${BASE_URL}/api/stats`),
  
  getEvents: (): Promise<EventItem[]> => fetchJson<EventItem[]>(`${BASE_URL}/api/events`),
  
  generateEvents: (data: GenerateRequest): Promise<GenerateResponse> =>
    fetchJson<GenerateResponse>(`${BASE_URL}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
    
  clearEvents: (): Promise<{ status: string }> =>
    fetchJson<{ status: string }>(`${BASE_URL}/api/events`, {
      method: 'DELETE',
    }),
    
  getExportUrl: (format: ExportFormat = 'jsonl', origin: ExportOrigin = 'all'): string => {
    const params = new URLSearchParams();
    if (format !== 'jsonl') params.set('format', format);
    if (origin !== 'all') params.set('origin', origin);
    const query = params.toString();
    return `${BASE_URL}/api/export${query ? `?${query}` : ''}`;
  },
  getSourceStatus: (): Promise<SourceStatus> => fetchJson<SourceStatus>('/api/sources/status'),
  ingest: (data: IngestRequest): Promise<IngestResponse> => fetchJson<IngestResponse>('/api/ingest', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  }),
  getDatasets: (): Promise<DatasetRecord[]> => fetchJson<DatasetRecord[]>('/api/datasets'),
  getIncidents: (): Promise<IncidentRecord[]> => fetchJson<IncidentRecord[]>('/api/incidents'),
  getIngestionStatus: (): Promise<JobStatus> => fetchJson<JobStatus>('/api/ingestion/status'),
  controlIngestion: (data: JobControl): Promise<JobStatus> => fetchJson<JobStatus>('/api/ingestion/control', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)
  }),
  datasetDownload: (id: string, format: ExportFormat = 'jsonl'): string =>
    `/api/datasets/${encodeURIComponent(id)}/download${format === 'jsonl' ? '' : `?format=${format}`}`,
  datasetManifest: (id: string): string => `/api/datasets/${encodeURIComponent(id)}/manifest`,
  getReconciliation: (): Promise<ReconciliationReport> => fetchJson<ReconciliationReport>('/api/reconciliation'),
  recoverCatalogue: (): Promise<RecoveryResult> => fetchJson<RecoveryResult>('/api/reconciliation/recover', {method: 'POST'}),
  publishDataset: (id: string): Promise<{download_url: string; expires_in: number}> => fetchJson(`/api/datasets/${encodeURIComponent(id)}/publish`, {method: 'POST'}),
};
