import React, { useState } from 'react';
import { Download, FileJson, Terminal, Trash2, Check, Copy, AlertTriangle } from 'lucide-react';
import { api } from '../api/client';
import { useQueryClient } from '@tanstack/react-query';
import { Modal } from '../components/common/Modal';

export const ExportCentre: React.FC = () => {
  const queryClient = useQueryClient();
  const [showClearModal, setShowClearModal] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [copied, setCopied] = useState(false);

  const curlSnippet = `curl -O http://localhost:8080/api/export`;

  const copySnippet = () => {
    navigator.clipboard.writeText(curlSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleClear = async () => {
    setIsClearing(true);
    try {
      await api.clearEvents();
      queryClient.invalidateQueries({ queryKey: ['stats'] });
      queryClient.invalidateQueries({ queryKey: ['events'] });
      setShowClearModal(false);
    } catch (_) {}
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
          Export synthetic telemetry records in standard cloud formats or reset your local environment.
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
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Download JSONL Dataset</h2>
              <p className="text-xs text-slate-500">Standard newline-delimited JSON format</p>
            </div>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Outputs every recorded synthetic AWS CloudTrail event in chronological order. Ready to ingest into Splunk, Wazuh, Elastic, or Microsoft Sentinel.
          </p>
          <a
            href={api.getExportUrl()}
            download
            className="inline-flex items-center gap-2 px-4 py-2 rounded text-xs font-semibold bg-portal-azure hover:bg-portal-azureHover text-white shadow-sm"
          >
            <Download className="w-4 h-4" /> Download cloudloom-synthetic.jsonl
          </a>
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
            Reset Local Telemetry Database
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Erase all synthetic events and start fresh with an empty baseline.
          </p>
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
        description="Permanently delete all generated events from local SQLite database"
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
          This operation will delete all synthesized records from your local database file (<code className="font-mono">cloudloom.db</code>). This action cannot be undone.
        </p>
      </Modal>
    </div>
  );
};
