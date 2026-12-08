import React, { useEffect, useState } from 'react';
import { PersonalWazuh, accountRequest } from './PersonalWorkspace';
import { Network, CheckCircle2, AlertCircle, ArrowUpRight, Download, Lock } from 'lucide-react';
import { IntegrationItem } from '../types';
import { StatusBadge } from '../components/common/StatusBadge';
import { api } from '../api/client';

const INTEGRATIONS: IntegrationItem[] = [
  {
    id: 'int-jsonl',
    name: 'Direct JSONL / NDJSON Export',
    category: 'Storage',
    status: 'ready',
    description: 'High-throughput newline-delimited JSON stream compatible with any log collector, SIEM, or Python pipeline.',
    endpoint: '/api/export',
  },
  {
    id: 'int-wazuh',
    name: 'Wazuh SIEM Connector',
    category: 'SIEM/XDR',
    status: 'ready',
    description: 'Local pull connector for your own enrolled Wazuh agent. Verified dataset files are separated by log origin. This installation is not multi-user.',
    docsUrl: 'https://github.com/riagupta240619/CloudLoom/blob/feat/personal-workspaces-wazuh/docs/WAZUH.md',
  },
  {
    id: 'int-kafka',
    name: 'Apache Kafka Event Bus',
    category: 'Messaging',
    status: 'planned',
    description: 'Publish generated audit records to a Kafka topic for distributed stream consumers and real-time security processing.',
  },
  {
    id: 'int-webhook',
    name: 'Custom Alerting Webhook',
    category: 'Webhook',
    status: 'planned',
    description: 'Trigger instant HTTP POST notifications to Microsoft Teams, Slack, or SOAR playbooks when review events are synthesized.',
  },
];

export const Integrations: React.FC = () => {
  const [testResult, setTestResult] = useState<string | null>(null);
  const [localMode, setLocalMode] = useState(false);
  useEffect(() => { accountRequest<{multiuser:boolean}>('/api/account/mode').then(r => setLocalMode(!r.multiuser)).catch(() => setLocalMode(false)); }, []);

  const testDirectExport = async () => {
    try {
      const res = await fetch('/api/export');
      if (res.ok) {
        setTestResult('Success: /api/export endpoint responded with 200 OK');
      } else {
        setTestResult(`Error: Status ${res.status}`);
      }
    } catch (e: unknown) {
      if (e instanceof Error) {
        setTestResult(`Failed: ${e.message}`);
      } else {
        setTestResult('Failed to connect to export endpoint');
      }
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="pb-3 border-b border-slate-200 dark:border-[#1e2a3d]">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Network className="w-5 h-5 text-portal-azure" />
          Enterprise Integrations & Export Channels
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Connect CloudLoom synthetic telemetry to downstream SIEM, XDR, message brokers, and storage pools.
        </p>
      </div>

      {testResult && (
        <div className="p-3 rounded bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-xs text-blue-800 dark:text-sky-300 flex items-center justify-between">
          <span>{testResult}</span>
          <button onClick={() => setTestResult(null)} className="text-xs font-bold">✕</button>
        </div>
      )}

      <PersonalWazuh/>
      {/* Integrations Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {INTEGRATIONS.filter(item => item.id !== 'int-wazuh' || localMode).map((item) => (
          <div
            key={item.id}
            className="p-5 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927] shadow-subtle flex flex-col justify-between space-y-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
          >
            <div>
              <div className="flex items-center justify-between mb-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{item.name}</h3>
                  <span className="text-[10px] uppercase font-semibold text-slate-400">{item.category}</span>
                </div>
                <StatusBadge status={item.status === 'ready' ? 'connected' : 'planned'} label={item.id === 'int-wazuh' ? 'Local connector' : item.status === 'ready' ? 'Active' : 'Roadmap'} />
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                {item.description}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
              {item.id === 'int-wazuh' ? (
                <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
                  <p>Run the connector on the CloudLoom host with your own enrolled Wazuh agent.</p>
                  <code className="block break-all">python integration/wazuh_pull.py --spool ./wazuh-spool --origin real_aws --interval 60</code>
                  <a href={item.docsUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-portal-azure">Connection setup guide</a>
                  <p>Connection and delivery status are not verified by this page.</p>
                </div>
              ) : item.status === 'ready' ? (
                <div className="flex items-center gap-2">
                  <a
                    href={api.getExportUrl()}
                    download
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-portal-azure hover:bg-portal-azureHover text-white shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download JSONL
                  </a>
                  <button
                    type="button"
                    onClick={testDirectExport}
                    className="px-2.5 py-1.5 rounded text-xs border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                  >
                    Test Connection
                  </button>
                </div>
              ) : (
                <span className="text-[11px] text-slate-400 italic">
                  Integration scheduled for subsequent release
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
