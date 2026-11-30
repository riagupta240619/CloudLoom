import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Cloud, CheckCircle2, AlertCircle, Play, Database, ShieldCheck, RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import { IngestRequest, IngestResponse } from '../types';

const SCENARIOS: Record<string, string[]> = {
  aws: ['privilege_escalation', 'data_exposure', 'defense_evasion'],
  azure: ['privilege_escalation', 'secret_harvesting', 'resource_destruction'],
  gcp: ['persistence_key', 'firewall_breach']
};

export const CloudSources: React.FC = () => {
  const cache = useQueryClient();
  const {data: sources, isLoading, refetch} = useQuery({queryKey: ['sources'], queryFn: api.getSourceStatus, refetchInterval: 15000});
  const [mode, setMode] = useState<IngestRequest['mode']>('synthetic');
  const [provider, setProvider] = useState<IngestRequest['provider']>('aws');
  const [scenario, setScenario] = useState('privilege_escalation');
  const [count, setCount] = useState(20);
  const [maxObjects, setMaxObjects] = useState(10);
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<IngestResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setWorking(true); setError(null); setResult(null);
    try {
      const response = await api.ingest({mode, provider, scenario, count, max_objects: maxObjects});
      setResult(response);
      await Promise.all([
        cache.invalidateQueries({queryKey: ['events']}),
        cache.invalidateQueries({queryKey: ['stats']}),
        cache.invalidateQueries({queryKey: ['datasets']}),
        cache.invalidateQueries({queryKey: ['incidents']})
      ]);
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : 'Ingestion failed');
    } finally {setWorking(false);}
  };
  const realRequired = mode === 'real' || mode === 'both';
  const synthRequired = mode === 'synthetic' || mode === 'both';
  const enabled = !working && !!sources?.guardian.configured && (!realRequired || !!sources?.real.configured) && (!synthRequired || !!sources?.synthetic.configured);

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2"><Cloud className="w-5 h-5 text-blue-500"/>Cloud Telemetry Sources</h1>
          <p className="text-xs text-slate-500 mt-1">Choose synthetic, genuine AWS, or both. All events go through CloudGuardian analysis.</p>
        </div>
        <button onClick={() => refetch()} className="text-xs flex items-center gap-1 text-blue-600"><RefreshCw className="w-4 h-4"/>Refresh</button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          {name: 'SynthoSec', active: sources?.synthetic.configured, info: 'AWS / Azure / GCP scenario generation'},
          {name: 'AWS CloudTrail S3', active: sources?.real.configured, info: 'Read-only collection from your approved AWS account'},
          {name: 'CloudGuardian', active: sources?.guardian.configured, info: 'Threat intelligence, correlation, risk and incidents'}
        ].map(s => (
          <div key={s.name} className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-slate-800 p-4 rounded-lg">
            <div className="flex items-center justify-between text-sm font-semibold text-slate-900 dark:text-white">{s.name}
              <span className={s.active ? 'text-emerald-600 text-xs' : 'text-amber-600 text-xs'}>{isLoading ? 'Checking…' : s.active ? 'Configured' : 'Not configured'}</span>
            </div>
            <p className="text-xs mt-2 text-slate-500">{s.info}</p>
          </div>
        ))}
      </div>

      <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-slate-800 p-6 rounded-lg space-y-5">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Ingestion Control Panel</h2>
        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">1. Log sources</label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {([['synthetic', 'Synthetic only', 'Generate through SynthoSec'], ['real', 'Real AWS only', 'Collect CloudTrail from S3'], ['both', 'Both sources', 'Combine in one dataset']] as const).map(([id, label, description]) => (
              <button key={id} onClick={() => setMode(id)} className={mode === id ? 'rounded border-2 border-blue-500 bg-blue-50 dark:bg-blue-950/20 p-3 text-left' : 'rounded border border-slate-200 dark:border-slate-700 p-3 text-left'}>
                <span className="block text-sm font-semibold text-slate-900 dark:text-white">{label}</span>
                <span className="text-xs text-slate-500">{description}</span>
              </button>
            ))}
          </div>
        </div>

        {synthRequired && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="text-xs text-slate-600 dark:text-slate-300">2. Synthetic cloud provider
              <select value={provider} onChange={e => {
                const p = e.target.value as IngestRequest['provider'];
                setProvider(p); setScenario(SCENARIOS[p][0]);
              }} className="block mt-2 w-full p-2 rounded border dark:bg-slate-900 dark:text-white">
                <option value="aws">AWS</option><option value="azure">Azure</option><option value="gcp">Google Cloud</option>
              </select>
            </label>
            <label className="text-xs text-slate-600 dark:text-slate-300">3. Security scenario
              <select value={scenario} onChange={e => setScenario(e.target.value)} className="block mt-2 w-full p-2 rounded border dark:bg-slate-900 dark:text-white">
                {SCENARIOS[provider].map(x => <option key={x} value={x}>{x.replaceAll('_', ' ')}</option>)}
              </select>
            </label>
            <label className="text-xs text-slate-600 dark:text-slate-300">4. Synthetic event count (5–200)
              <input type="number" min={5} max={200} value={count} onChange={e => setCount(Number(e.target.value))} className="block mt-2 w-full p-2 rounded border dark:bg-slate-900 dark:text-white"/>
            </label>
          </div>
        )}
        {realRequired && (
          <div className="space-y-3">
            <div className="p-3 rounded bg-sky-50 dark:bg-sky-950/30 text-xs text-sky-800 dark:text-sky-200">
              <ShieldCheck className="w-4 h-4 inline mr-2"/>Real AWS mode only reads the configured private S3 CloudTrail location. It never creates resources or performs attacks.
            </div>
            {sources?.real.configured ? (
              <p className="text-xs text-slate-600 dark:text-slate-300 font-mono break-all">
                s3://{sources.real.bucket}/{sources.real.prefix}/
              </p>
            ) : (
              <p className="text-xs text-amber-700">Configure ENABLE_REAL_AWS, AWS_CLOUDTRAIL_BUCKET, AWS_CLOUDTRAIL_PREFIX and AWS identity in .env before using real logs.</p>
            )}
            <label className="text-xs block text-slate-600 dark:text-slate-300">S3 objects per run (1–25)
              <input type="number" min={1} max={25} value={maxObjects} onChange={e => setMaxObjects(Number(e.target.value))} className="block mt-2 w-36 p-2 rounded border dark:bg-slate-900 dark:text-white"/>
            </label>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
          <button disabled={!enabled || count < 5 || count > 200 || maxObjects < 1 || maxObjects > 25} onClick={start} className="inline-flex gap-2 items-center px-4 py-2 rounded bg-blue-600 text-white text-sm font-semibold disabled:opacity-40">
            <Play className="w-4 h-4"/>{working ? 'Processing…' : 'Start manual ingestion'}
          </button>
          <span className="text-xs text-slate-500">No unapproved AWS setup or deployment is performed.</span>
        </div>
      </div>

      {error && <div role="alert" className="rounded border border-rose-300 p-4 text-sm text-rose-700 dark:text-rose-300 flex gap-2"><AlertCircle className="w-4 h-4 shrink-0"/>{error}</div>}
      {result && <div className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121927] p-4 text-sm space-y-2">
        <div className="flex items-center gap-2 text-emerald-600 font-semibold"><CheckCircle2 className="w-4 h-4"/>Ingestion request completed</div>
        <p className="text-slate-600 dark:text-slate-300">{result.count} new records stored; {result.duplicates} duplicates skipped. Synthetic received: {result.synthetic_received ?? 0}; real received: {result.real_received ?? 0}.</p>
        {result.dataset_id && <a className="text-blue-600 text-xs underline" href={api.datasetDownload(result.dataset_id)}>Download dataset JSONL</a>}
        {result.errors.map(e => <p key={e} className="text-xs text-amber-600">{e}</p>)}
        {result.message && <p className="text-xs text-slate-500">{result.message}</p>}
      </div>}

      <div className="text-xs text-slate-500 flex gap-2 items-start"><Database className="w-4 h-4 shrink-0"/>
        Each dataset records its source and checksum. Synthetic events are never labeled as genuine AWS evidence. Set up an AWS trail and an IAM read-only role separately when ready.
      </div>
    </div>
  );
};
