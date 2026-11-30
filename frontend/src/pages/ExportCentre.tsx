import React, { useState } from 'react';
import { Download, FileJson, FileSpreadsheet, Terminal, Trash2, Check, Copy } from 'lucide-react';
import { api } from '../api/client';
import { ExportFormat, ExportOrigin } from '../types';
import { useQueryClient } from '@tanstack/react-query';
import { Modal } from '../components/common/Modal';

export const ExportCentre: React.FC = () => {
  const queryClient = useQueryClient();
  const [showClearModal, setShowClearModal] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const [origin, setOrigin] = useState<ExportOrigin>('all');
  const fileBase = origin === 'all' ? 'cloudloom-all-sources' : `cloudloom-${origin.replace('_', '-')}`;
  const exportLink = (format: ExportFormat) => api.getExportUrl(format, origin);

  const curlSnippet = `curl -OJ "http://localhost:8080${exportLink('csv')}"`;

  const copySnippet = () => {
    navigator.clipboard.writeText(curlSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleClear = async () => {
    setIsClearing(true);
    setClearError(null);
    try {
      await api.clearEvents();
      await Promise.all(['stats', 'events', 'datasets', 'incidents', 'reconciliation'].map(key =>
        queryClient.invalidateQueries({ queryKey: [key] })));
      setShowClearModal(false);
    } catch (err) {
      setClearError(err instanceof Error ? err.message : 'Could not clear the catalogue');
    }
    setIsClearing(false);
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="pb-3 border-b border-slate-200 dark:border-[#1e2a3d]">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Download className="w-5 h-5 text-portal-azure" />
          Export Centre & Data Lifecycle
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Export catalogued telemetry (synthetic and real AWS, always labelled by origin) as JSONL, JSON or CSV, or reset the local catalogue.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Export JSONL Card */}
        <div className="p-5 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927] shadow-subtle space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-portal-azure">
              <FileJson className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Download Telemetry Export</h2>
              <p className="text-xs text-slate-500">JSONL, JSON array or flattened CSV</p>
            </div>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Outputs every catalogued event in ingestion order. JSONL and JSON keep the full CloudTrail payload with provenance metadata; CSV flattens key fields for spreadsheets.
          </p>
          <label className="block text-xs text-slate-600 dark:text-slate-300">Source
            <select value={origin} onChange={e => setOrigin(e.target.value as ExportOrigin)}
              className="block mt-1 w-full p-2 rounded border dark:bg-slate-900 dark:text-white">
              <option value="all">All sources</option>
              <option value="synthetic">Synthetic (SynthoSec) only</option>
              <option value="real_aws">Real AWS (CloudTrail S3) only</option>
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            <a
              href={exportLink('jsonl')}
              download
              className="inline-flex items-center gap-2 px-4 py-2 rounded text-xs font-semibold bg-portal-azure hover:bg-portal-azureHover text-white shadow-sm"
            >
              <Download className="w-4 h-4" /> {fileBase}.jsonl
            </a>
            <a href={exportLink('json')} download
              className="inline-flex items-center gap-2 px-3 py-2 rounded text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
              <FileJson className="w-4 h-4" /> JSON
            </a>
            <a href={exportLink('csv')} download
              className="inline-flex items-center gap-2 px-3 py-2 rounded text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
              <FileSpreadsheet className="w-4 h-4" /> CSV
            </a>
          </div>
        </div>

        {/* cURL Automation Card */}
        <div className="p-5 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927] shadow-subtle space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-md bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400">
              <Terminal className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">API Automation & Scripting</h2>
              <p className="text-xs text-slate-500">Automate exports in your CI/CD pipelines</p>
            </div>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Fetch directly via shell or scripts without opening the browser:
          </p>
          <div className="flex items-center gap-2 bg-slate-900 text-slate-200 p-2.5 rounded font-mono text-xs">
            <code className="flex-1 truncate">{curlSnippet}</code>
            <button
              onClick={copySnippet}
              className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Reset Section */}
      <div className="p-5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/30 dark:bg-rose-950/10 shadow-subtle flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-bold text-rose-900 dark:text-rose-300 flex items-center gap-1.5">
            <Trash2 className="w-4 h-4" />
            Reset Local Telemetry Catalogue
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Empties the CloudLoom catalogue (events, datasets, S3 checkpoints). CloudGuardian's OpenSearch telemetry is kept and can be re-catalogued from System Health.
          </p>
          {clearError && <p role="alert" className="text-xs text-rose-600 mt-1">{clearError}</p>}
        </div>
        <button
          type="button"
          onClick={() => setShowClearModal(true)}
          className="px-3.5 py-1.5 rounded text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white shrink-0"
        >
          Clear All Events
        </button>
      </div>

      {/* Clear Confirmation Modal */}
      <Modal
        isOpen={showClearModal}
        onClose={() => setShowClearModal(false)}
        title="Confirm Telemetry Reset"
        description="Remove all catalogued events from the local SQLite database"
        footer={
          <>
            <button
              type="button"
              onClick={() => setShowClearModal(false)}
              className="px-3 py-1.5 rounded text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isClearing}
              onClick={handleClear}
              className="px-3.5 py-1.5 rounded text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
            >
              {isClearing ? 'Clearing...' : 'Confirm Reset'}
            </button>
          </>
        }
      >
        <p className="text-xs text-slate-600 dark:text-slate-300">
          This removes every catalogued synthetic and real AWS record, dataset and S3 checkpoint from <code className="font-mono">cloudloom.db</code>. Documents already analysed by CloudGuardian remain in OpenSearch; use System Health → Re-catalogue to restore them. With checkpoints cleared, the next real AWS run re-reads S3 objects and skips duplicates.
        </p>
      </Modal>
    </div>
  );
};
