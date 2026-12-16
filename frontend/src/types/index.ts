export type EventStatus = 'informational' | 'review';

export interface UserIdentity {
  type: string;
  userName: string;
  principalId?: string;
  arn?: string;
  accountId?: string;
}

export interface CloudEventMetadata {
  origin: string;
  synthetic: boolean;
  dataset_id: string;
  guardian?: { incident_id?: string | null; risk_score?: number; status?: string };
}

export interface CloudEvent {
  eventID: string;
  eventTime: string;
  eventSource: string;
  eventName: string;
  awsRegion: string;
  sourceIPAddress: string;
  userIdentity: UserIdentity;
  errorCode?: string;
  errorMessage?: string;
  metadata: CloudEventMetadata;
  [key: string]: unknown;
}

export interface EventItem {
  status: EventStatus;
  reason: string;
  event: CloudEvent;
}

export interface StatsResponse {
  synthetic?: number;
  real?: number;
  total: number;
  review: number;
  informational: number;
}

export interface GenerateRequest {
  count: number;
  scenario: 'routine' | 'denied';
}

export interface GenerateResponse {
  dataset_id: string;
  count: number;
}

export interface HealthResponse {
  status: string;
}

export interface CloudSourceItem {
  id: string;
  name: string;
  provider: 'AWS' | 'Azure' | 'GCP' | 'Custom';
  type: string;
  status: 'connected' | 'simulated' | 'disconnected' | 'planned';
  lastSync: string;
  eventCount: number;
  description: string;
  isSynthetic: boolean;
}

export interface IntegrationItem {
  id: string;
  name: string;
  category: 'SIEM/XDR' | 'Messaging' | 'Storage' | 'Webhook';
  status: 'ready' | 'active' | 'configured' | 'planned';
  description: string;
  endpoint?: string;
  docsUrl?: string;
}

export interface GlossaryTerm {
  term: string;
  category: 'Cloud' | 'IAM' | 'Security' | 'Detection';
  shortDef: string;
  fullDef: string;
  plainEnglishExample: string;
}

export type SourceStatus = {
  synthetic: {configured: boolean; provider: string};
  real: {configured: boolean; bucket: string | null; prefix: string | null};
  guardian: {configured: boolean};
};
export type IngestRequest = {
  mode: 'synthetic' | 'real' | 'both';
  provider: 'aws' | 'azure' | 'gcp';
  scenario: string;
  count: number;
  max_objects: number;
};
export type IngestResponse = {
  dataset_id: string | null;
  count: number;
  failed_count?: number;
  duplicates: number;
  errors: string[];
  correlation_id?: string;
  message?: string;
  synthetic_received?: number;
  real_received?: number;
  persisted_with_warnings?: number;
  batch_limit_reached?: boolean;
};
export type DatasetRecord = {
  dataset_id: string;
  mode: 'synthetic' | 'real' | 'both';
  created_at: string;
  count: number;
  requested: number;
  errors?: string[];
  scenario?: string;
  source?: string;
  recovered?: boolean;
};
export type IncidentRecord = {
  incident_id: string;
  eventID: string;
  eventName: string;
  eventTime: string;
  origin: string;
  dataset_id: string;
  risk_score: number;
};

export type JobControl = IngestRequest & {action: 'start' | 'pause' | 'resume' | 'stop'; interval_seconds: number};
export type JobStatus = {state: 'running' | 'paused' | 'stopping' | 'stopped'; mode: string | null; interval_seconds: number | null; last_run: string | null; last_error: string | null; last_result: IngestResponse | null; next_run?: string | null; runs?: number};
export type ExportFormat = 'jsonl' | 'json' | 'csv';
export type ExportOrigin = 'all' | 'synthetic' | 'real_aws';
export type ReconciliationSource = {
  catalogue: number;
  opensearch: number;
  missing_from_catalogue: number;
  missing_from_opensearch: number;
  missing_from_catalogue_sample: string[];
  missing_from_opensearch_sample: string[];
};
export type ReconciliationReport = {
  consistent: boolean;
  checked_at: string;
  catalogue_total: number;
  opensearch_total: number;
  local_only_events: number;
  sources: Record<'synthetic' | 'real_aws', ReconciliationSource>;
};
export type RecoveryResult = {recovered: number; unrecoverable: number; unrecoverable_sample: string[]; datasets: string[]; after: ReconciliationReport};

