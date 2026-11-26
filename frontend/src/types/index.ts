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
