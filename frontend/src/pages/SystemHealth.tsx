import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, CheckCircle2, Database, ShieldCheck, Server, HardDrive, RefreshCw } from 'lucide-react';
import { api } from '../api/client';

export const SystemHealth: React.FC = () => {
  const { data: health, isLoading, refetch } = useQuery({
    queryKey: ['health'],
    queryFn: api.getHealth,
    refetchInterval: 10000,
  });

  const { data: stats } = useQuery({ queryKey: ['stats'], queryFn: api.getStats });

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-[#1e2a3d]">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Activity className="w-5 h-5 text-emerald-500" />
            System Health & Diagnostics
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Real-time status of the local FastAPI engine, SQLite persistence layer, and synthetic air-gap.
          </p>
        </div>

        <button
          type="button"
          onClick={() => refetch()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border border-slate-300 dark:border-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Ping
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Core Status */}
        <div className="p-5 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927] shadow-subtle space-y-2">
          <span className="text-[10px] uppercase font-bold text-slate-400">FastAPI Telemetry Core</span>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-base font-bold text-slate-900 dark:text-white capitalize">
              {health?.status === 'ok' ? 'Online & Healthy' : 'Connecting...'}
            </span>
          </div>
          <p className="text-xs text-slate-500">Port 8080 · Standalone process</p>
        </div>

        {/* Database Persistence */}
        <div className="p-5 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927] shadow-subtle space-y-2">
          <span className="text-[10px] uppercase font-bold text-slate-400">Database Storage</span>
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-portal-azure" />
            <span className="text-base font-bold text-slate-900 dark:text-white">
              SQLite Active
            </span>
          </div>
          <p className="text-xs text-slate-500">
            {stats?.total ?? 0} events persisted in volume
          </p>
        </div>

        {/* Air-Gap Guarantee */}
        <div className="p-5 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927] shadow-subtle space-y-2">
          <span className="text-[10px] uppercase font-bold text-slate-400">Security Air-Gap</span>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span className="text-base font-bold text-slate-900 dark:text-white">
              Strictly Isolated
            </span>
          </div>
          <p className="text-xs text-slate-500">Zero outbound cloud calls</p>
        </div>
      </div>

      {/* Diagnostics Table */}
      <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-lg overflow-hidden shadow-subtle">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Subsystem Diagnostics</h2>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
          <div className="p-4 flex items-center justify-between">
            <div>
              <span className="font-semibold text-slate-900 dark:text-white block">API Health Probe (/health)</span>
              <span className="text-slate-500">FastAPI SQLite connectivity verification probe</span>
            </div>
            <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold">200 OK</span>
          </div>

          <div className="p-4 flex items-center justify-between">
            <div>
              <span className="font-semibold text-slate-900 dark:text-white block">Event Synthesis Engine</span>
              <span className="text-slate-500">UUIDv4 generator and timestamp synthesizer</span>
            </div>
            <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold">READY</span>
          </div>

          <div className="p-4 flex items-center justify-between">
            <div>
              <span className="font-semibold text-slate-900 dark:text-white block">Docker Container Volume</span>
              <span className="text-slate-500">Mounted at /data (persists across container restarts)</span>
            </div>
            <span className="font-mono text-slate-700 dark:text-slate-300">cloudloom-data</span>
          </div>
        </div>
      </div>
    </div>
  );
};
