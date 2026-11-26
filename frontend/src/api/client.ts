import { StatsResponse, EventItem, GenerateRequest, GenerateResponse, HealthResponse } from '../types';

const BASE_URL = '';

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  if (!res.ok) {
    let message = `API request failed: ${res.status} ${res.statusText}`;
    try {
      const err = await res.json();
      if (err.detail) message = err.detail;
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
    
  getExportUrl: (): string => `${BASE_URL}/api/export`,
};
