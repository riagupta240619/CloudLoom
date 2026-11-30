import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Database, ShieldCheck, RefreshCw, Scale, AlertCircle, CheckCircle2 } from 'lucide-react';
import { api } from '../api/client';
import { RecoveryResult } from '../types';

const SOURCE_LABELS: Record<string, string> = { synthetic: 'Synthetic (SynthoSec)', real_aws: 'Real AWS (CloudTrail S3)' };

const StatusText: React.FC<{ ok: boolean | undefined; good: string; bad: string }> = ({ ok, good, bad }) => (
  <span className={`font-mono font-bold ${ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'}`}>
    {ok === undefined ? 'CHECKING' : ok ? good : bad}
  </span>
);

export const SystemHealth: React.FC = () => {
  const cache = useQueryClient();
  const { data: health, isLoading, refetch } = useQuery({
    queryKey: ['health'],
    queryFn: api.getHealth,
    refetchInterval: 10000,
  });

  const { data: stats } = useQuery({ queryKey: ['stats'], queryFn: api.getStats });
  const { data: sources } = useQuery({ queryKey: ['sources'], queryFn: api.getSourceStatus, refetchInterval: 15000 });
  const { data: recon, error: reconError, isFetching: reconLoading, refetch: refetchRecon } = useQuery({
    queryKey: ['reconciliation'],
    queryFn: api.getReconciliation,
    enabled: !!sources?.guardian.configured,
    retry: false,
  });
  const [recovering, setRecovering] = useState(false);
  const [recovery, setRecovery] = useState<RecoveryResult | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  const recover = async () => {
    setRecovering(true); setRecoveryError(null); setRecovery(null);
    try {
      const result = await api.recoverCatalogue();
      setRecovery(result);
      cache.setQueryData(['reconciliation'], result.after);
      await Promise.all(['stats', 'events', 'datasets', 'incidents'].map(key => cache.invalidateQueries({ queryKey: [key] })));
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : 'Re-catalogue failed');
    } finally { setRecovering(false); }
  };

  const missingFromCatalogue = recon ? Object.values(recon.sources).reduce((n, s) => n + s.missing_from_catalogue, 0) : 0;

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
            Live status of the CloudLoom API, SQLite catalogue, SynthoSec, CloudGuardian and the optional AWS CloudTrail source.
          </p>
        </div>

        <button
          type="button"
          onClick={() => { refetch(); refetchRecon(); }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Ping
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Core Status */}
        <div className="p-5 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927] shadow-subtle space-y-2">
          <span className="text-[10px] uppercase font-bold text-slate-400">CloudLoom API</span>
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full ${health?.status === 'ok' ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
            <span className="text-base font-bold text-slate-900 dark:text-white capitalize">
              {health?.status === 'ok' ? 'Online & Healthy' : isLoading ? 'Connecting...' : 'Unreachable'}
            </span>
          </div>
          <p className="text-xs text-slate-500">Port 8080 · FastAPI + React SPA</p>
        </div>

        {/* Database Persistence */}
        <div className="p-5 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927] shadow-subtle space-y-2">
          <span className="text-[10px] uppercase font-bold text-slate-400">Catalogue Storage</span>
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-portal-azure" />
            <span className="text-base font-bold text-slate-900 dark:text-white">
              SQLite Active
            </span>
          </div>
          <p className="text-xs text-slate-500">
            {stats?.total ?? 0} events catalogued · {stats?.synthetic ?? 0} synthetic · {stats?.real ?? 0} real AWS
          </p>
        </div>

        {/* Source isolation */}
        <div className="p-5 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927] shadow-subtle space-y-2">
          <span className="text-[10px] uppercase font-bold text-slate-400">Source Isolation</span>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span className="text-base font-bold text-slate-900 dark:text-white">
              Dedicated Engines
            </span>
          </div>
          <p className="text-xs text-slate-500">Synthetic and real AWS events use separate CloudGuardian processes and namespaced IDs</p>
        </div>
      </div>

      {/* Reconciliation */}
      <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-lg overflow-hidden shadow-subtle">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2"><Scale className="w-4 h-4 text-portal-azure" />Catalogue ↔ OpenSearch Reconciliation</h2>
            <p className="text-xs text-slate-500 mt-0.5">Compares CloudLoom's SQLite catalogue with CloudGuardian's OpenSearch <code className="font-mono">events</code> index. Nothing is ever deleted.</p>
          </div>
          <button type="button" onClick={() => refetchRecon()} disabled={reconLoading || !sources?.guardian.configured}
            className="text-xs text-blue-600 inline-flex items-center gap-1 disabled:opacity-40 shrink-0">
            <RefreshCw className="w-3.5 h-3.5" />{reconLoading ? 'Checking…' : 'Re-check'}
          </button>
        </div>
        <div className="p-5 space-y-3 text-xs">
          {!sources?.guardian.configured ? (
            <p className="text-slate-500">CloudGuardian is not configured, so there is nothing to reconcile.</p>
          ) : reconError ? (
            <p role="alert" className="text-rose-600 flex gap-2 items-center"><AlertCircle className="w-4 h-4 shrink-0" />{(reconError as Error).message}</p>
          ) : !recon ? (
            <p className="text-slate-500">Checking stores…</p>
          ) : (
            <>
              <p className={`flex gap-2 items-center font-semibold ${recon.consistent ? 'text-emerald-600' : 'text-amber-600'}`}>
                {recon.consistent ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                {recon.consistent ? 'Stores are consistent' : 'Stores differ'} · catalogue {recon.catalogue_total} · OpenSearch {recon.opensearch_total}
                {recon.local_only_events > 0 && ` · ${recon.local_only_events} local-only legacy events`}
              </p>
              <table className="w-full text-left">
                <thead className="text-slate-500"><tr>
                  <th className="py-1.5">Source</th><th className="py-1.5">Catalogue</th><th className="py-1.5">OpenSearch</th>
                  <th className="py-1.5">Not catalogued</th><th className="py-1.5">Not in OpenSearch</th>
                </tr></thead>
                <tbody className="text-slate-700 dark:text-slate-200">
                  {Object.entries(recon.sources).map(([origin, s]) => (
                    <tr key={origin} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="py-1.5 font-semibold">{SOURCE_LABELS[origin] ?? origin}</td>
                      <td className="py-1.5 font-mono">{s.catalogue}</td>
                      <td className="py-1.5 font-mono">{s.opensearch}</td>
                      <td className={`py-1.5 font-mono ${s.missing_from_catalogue ? 'text-amber-600' : ''}`}>{s.missing_from_catalogue}</td>
                      <td className={`py-1.5 font-mono ${s.missing_from_opensearch ? 'text-amber-600' : ''}`}>{s.missing_from_opensearch}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {missingFromCatalogue > 0 && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button type="button" onClick={recover} disabled={recovering}
                    className="px-3.5 py-1.5 rounded text-xs font-semibold bg-portal-azure hover:bg-portal-azureHover text-white disabled:opacity-50">
                    {recovering ? 'Re-cataloguing…' : `Re-catalogue ${missingFromCatalogue} OpenSearch event(s)`}
                  </button>
                  <span className="text-slate-500">Adds analysed CloudGuardian documents back to the catalogue with their original dataset and provenance.</span>
                </div>
              )}
              {recovery && <p role="status" className="text-emerald-600">Re-catalogued {recovery.recovered} event(s){recovery.unrecoverable ? `; ${recovery.unrecoverable} could not be verified and were left untouched` : ''}.</p>}
              {recoveryError && <p role="alert" className="text-rose-600">{recoveryError}</p>}
              <p className="text-slate-400">Last checked {new Date(recon.checked_at).toLocaleTimeString()}</p>
            </>
          )}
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
            <StatusText ok={health ? health.status === 'ok' : undefined} good="200 OK" bad="DOWN" />
          </div>

          <div className="p-4 flex items-center justify-between">
            <div>
              <span className="font-semibold text-slate-900 dark:text-white block">SynthoSec Generator</span>
              <span className="text-slate-500">AWS / Azure / GCP scenario engine (synthetic source)</span>
            </div>
            <StatusText ok={sources?.synthetic.configured} good="CONFIGURED" bad="NOT CONFIGURED" />
          </div>

          <div className="p-4 flex items-center justify-between">
            <div>
              <span className="font-semibold text-slate-900 dark:text-white block">CloudGuardian Bridges</span>
              <span className="text-slate-500">Dedicated synthetic and real_aws analysis processes backed by OpenSearch</span>
            </div>
            <StatusText ok={sources?.guardian.configured} good="CONFIGURED" bad="NOT CONFIGURED" />
          </div>

          <div className="p-4 flex items-center justify-between">
            <div>
              <span className="font-semibold text-slate-900 dark:text-white block">AWS CloudTrail S3 (read-only)</span>
              <span className="text-slate-500">{sources?.real.configured ? `s3://${sources.real.bucket}/${sources.real.prefix}/` : 'Disabled until ENABLE_REAL_AWS and a bucket/prefix are set'}</span>
            </div>
            <StatusText ok={sources?.real.configured} good="ENABLED" bad="DISABLED" />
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
