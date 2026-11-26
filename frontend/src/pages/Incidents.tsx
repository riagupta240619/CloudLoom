import React from 'react';
import { AlertOctagon, Info, ShieldAlert, CheckCircle2, Clock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export const Incidents: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="pb-3 border-b border-slate-200 dark:border-[#1e2a3d]">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <AlertOctagon className="w-5 h-5 text-amber-500" />
          Security Incident Management
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Correlated multi-event incident investigation workspace and case escalation.
        </p>
      </div>

      {/* Architecture Context Banner */}
      <div className="p-4 rounded-md border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 text-xs space-y-1.5">
        <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
          <Info className="w-4 h-4 text-portal-azure shrink-0" />
          <span>Incident Engine Scope & Status</span>
        </div>
        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
          CloudLoom currently implements <strong>per-event classification</strong> (evaluating each incoming audit record for explicit errors such as <code className="font-mono">AccessDenied</code>). The complex multi-event graph correlation engine (grouping 50+ disparate events into an ongoing incident case) is currently in roadmap development.
        </p>
      </div>

      {/* Incident Status Card */}
      <div className="p-8 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927] text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-6 h-6 text-emerald-500" />
        </div>
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">0 Active Security Incidents</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mt-1">
            No correlated multi-event attack incidents are currently registered. Individual anomalies can be triaged in the Threat Detection tab.
          </p>
        </div>
        <div className="pt-2">
          <button
            type="button"
            onClick={() => navigate('/threat-detection')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-portal-azure hover:bg-portal-azureHover text-white"
          >
            Go to Threat Detection
          </button>
        </div>
      </div>
    </div>
  );
};
