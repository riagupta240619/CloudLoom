import React, { useState } from 'react';
import { 
  Cloud, 
  Plus, 
  CheckCircle2, 
  AlertCircle, 
  Clock, 
  ExternalLink, 
  ShieldCheck, 
  HelpCircle,
  KeyRound,
  Lock,
  Layers,
  Database
} from 'lucide-react';
import { CloudSourceItem } from '../types';
import { StatusBadge } from '../components/common/StatusBadge';
import { Modal } from '../components/common/Modal';

const INITIAL_SOURCES: CloudSourceItem[] = [
  {
    id: 'src-aws-01',
    name: 'AWS CloudTrail (Synthetic)',
    provider: 'AWS',
    type: 'Management & IAM Events',
    status: 'connected',
    lastSync: 'Live (In-Memory Engine)',
    eventCount: 200,
    description: 'Local synthetic telemetry generator mimicking AWS CloudTrail IAM authentication and access events.',
    isSynthetic: true,
  },
  {
    id: 'src-azure-01',
    name: 'Azure Activity Logs',
    provider: 'Azure',
    type: 'Administrative & Security Logs',
    status: 'planned',
    lastSync: 'Not Configured',
    eventCount: 0,
    description: 'Microsoft Entra ID sign-in logs and Azure Resource Manager (ARM) deployment audits.',
    isSynthetic: true,
  },
  {
    id: 'src-gcp-01',
    name: 'Google Cloud Audit Logs',
    provider: 'GCP',
    type: 'Admin Activity & Data Access',
    status: 'planned',
    lastSync: 'Not Configured',
    eventCount: 0,
    description: 'GCP Cloud IAM, Compute Engine, and Cloud Storage administrative telemetry.',
    isSynthetic: true,
  },
  {
    id: 'src-custom-01',
    name: 'Custom Syslog / Webhook Ingest',
    provider: 'Custom',
    type: 'Generic JSON Telemetry',
    status: 'planned',
    lastSync: 'Not Configured',
    eventCount: 0,
    description: 'HTTP POST listener for proprietary SIEM logs or custom microservice security streams.',
    isSynthetic: false,
  },
];

export const CloudSources: React.FC = () => {
  const [sources] = useState<CloudSourceItem[]>(INITIAL_SOURCES);
  const [showConnectModal, setShowConnectModal] = useState(false);

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-[#1e2a3d]">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Cloud className="w-5 h-5 text-portal-azure" />
            Cloud Telemetry Sources
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Enterprise cloud log connector hub. Manage synthetic simulation sources and external ingest pipelines.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowConnectModal(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-portal-azure hover:bg-portal-azureHover text-white shadow-sm"
        >
          <Plus className="w-3.5 h-3.5" />
          Connect Cloud Source
        </button>
      </div>

      {/* Security Notice Banner */}
      <div className="p-4 rounded-md border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 flex items-start gap-3 text-xs">
        <ShieldCheck className="w-5 h-5 text-portal-azure shrink-0 mt-0.5" />
        <div className="space-y-1">
          <span className="font-semibold text-slate-900 dark:text-white">
            Security Guarantee & Air-Gapped Operation
          </span>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            CloudLoom runs locally. All connected sources are purely synthetic test fixtures. CloudLoom does not store real cloud credentials, never calls paid cloud provider APIs, and does not automatically provision billable cloud infrastructure.
          </p>
        </div>
      </div>

      {/* Sources Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sources.map((src) => (
          <div
            key={src.id}
            className="p-5 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927] shadow-subtle flex flex-col justify-between space-y-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
          >
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded bg-slate-100 dark:bg-slate-800 flex items-center justify-center font-bold text-xs text-slate-700 dark:text-slate-300">
                    {src.provider}
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{src.name}</h3>
                    <span className="text-[10px] text-slate-400">{src.type}</span>
                  </div>
                </div>
                <StatusBadge status={src.status} />
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                {src.description}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] flex items-center justify-between text-slate-500">
              <span className="flex items-center gap-1">
                <Clock className="w-3 h-3 text-slate-400" />
                {src.lastSync}
              </span>
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {src.isSynthetic ? 'Synthetic Fixture' : 'Genuine Log Source'}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Connect Source Guide Modal */}
      <Modal
        isOpen={showConnectModal}
        onClose={() => setShowConnectModal(false)}
        title="Connect Cloud Log Source"
        description="Configuration instructions for cloud audit ingestion"
      >
        <div className="space-y-4 text-xs">
          <div className="p-3 rounded bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong>Production Safe Guardrail:</strong>
              <p className="mt-0.5">
                In this local lab environment, live external cloud harvesting is disabled by default to prevent accidental AWS billing or credential leakage.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="font-semibold text-slate-800 dark:text-slate-200">Supported Ingestion Paths:</h4>
            <ul className="list-disc pl-5 space-y-1 text-slate-600 dark:text-slate-400">
              <li>
                <strong>Synthetic Simulation (Active):</strong> Generate mock CloudTrail JSON via Log Studio.
              </li>
              <li>
                <strong>JSONL Batch Import (Roadmap):</strong> Upload offline NDJSON audit files for analysis.
              </li>
              <li>
                <strong>Kafka Telemetry Stream (Roadmap):</strong> Ingest events from existing enterprise message buses.
              </li>
            </ul>
          </div>
        </div>
      </Modal>
    </div>
  );
};
