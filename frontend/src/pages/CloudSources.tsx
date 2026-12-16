import React, { useState } from 'react';
import { PersonalAWS } from './PersonalWorkspace';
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
  const {data: job, refetch: refreshJob} = useQuery({queryKey: ['job'], queryFn: api.getIngestionStatus, refetchInterval: 5000});
  const [interval, setInterval] = useState(300);
  const [jobWorking, setJobWorking] = useState(false);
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
  const control = async (action: 'start' | 'pause' | 'resume' | 'stop') => {
    setJobWorking(true); setError(null);
    try {
      await api.controlIngestion({action, mode, provider, scenario, count, max_objects: maxObjects, interval_seconds: interval});
      await refreshJob();
    } catch (exc) { setError(exc instanceof Error ? exc.message : 'Could not control ingestion'); }
    finally {setJobWorking(false);}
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

      <PersonalAWS onChange={()=>{void refetch();}}/>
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
                {SCENARIOS[provider].map(x => <option key={x} value={x}>{x.replace(/_/g, ' ')}</option>)}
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
              <p className="text-xs text-amber-700">Connect your AWS account above in personal mode, or configure the local AWS environment in single-user mode.</p>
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

      <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap justify-between gap-3 items-center">
          <div><h2 className="text-sm font-semibold text-slate-900 dark:text-white">Scheduled / Continuous Polling</h2>
            <p className="text-xs mt-1 text-slate-500">Optional. Each cycle uses the source selection above. Personal-mode schedules resume on server restart; legacy local schedules do not.</p></div>
          <span className="text-xs font-semibold text-blue-600">Status: {job?.state ?? 'unknown'}</span>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-slate-500">Interval (seconds, min 60)
            <input type="number" min={60} max={86400} value={interval} onChange={e => setInterval(Number(e.target.value))}
              className="mt-1 block w-36 border rounded p-2 dark:bg-slate-900 dark:text-white"/>
          </label>
          <button onClick={() => control('start')} disabled={!enabled || jobWorking || job?.state === 'running' || job?.state === 'paused' || interval < 60 || interval > 86400}
            className="text-xs rounded bg-blue-600 text-white px-3 py-2 disabled:opacity-40">Start recurring</button>
          <button onClick={() => control('pause')} disabled={jobWorking || job?.state !== 'running'}
            className="text-xs rounded border dark:border-slate-700 px-3 py-2 disabled:opacity-40">Pause</button>
          <button onClick={() => control('resume')} disabled={jobWorking || job?.state !== 'paused'}
            className="text-xs rounded border dark:border-slate-700 px-3 py-2 disabled:opacity-40">Resume</button>
          <button onClick={() => control('stop')} disabled={jobWorking || (job?.state !== 'running' && job?.state !== 'paused')}
            className="text-xs rounded border border-rose-400 text-rose-600 px-3 py-2 disabled:opacity-40">Stop</button>
        </div>
        {job?.state && job.state !== 'stopped' && job.interval_seconds && <p className="text-xs text-slate-500">
          Mode: {job.mode} · every {job.interval_seconds}s · cycles completed: {job.runs ?? 0}
          {job.next_run && job.state === 'running' ? ` · next cycle ≈ ${new Date(job.next_run).toLocaleTimeString()}` : ''}
        </p>}
        {job?.last_run && <p className="text-xs text-slate-500">Last cycle: {new Date(job.last_run).toLocaleString()}, records stored: {job.last_result?.count ?? 0}, duplicates skipped: {job.last_result?.duplicates ?? 0}{job.last_result?.batch_limit_reached ? ' · Batch limit reached; more records pending' : ''}{job.last_result?.message ? ` (${job.last_result.message})` : ''}</p>}
        {job?.last_error && <p className="text-xs text-rose-600">Last cycle error: {job.last_error}</p>}
      </div>

      {error && <div role="alert" className="rounded border border-rose-300 p-4 text-sm text-rose-700 dark:text-rose-300 flex gap-2"><AlertCircle className="w-4 h-4 shrink-0"/>{error}</div>}
      {result && <div role="status" className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121927] p-4 text-sm space-y-2">
        {(result.failed_count ?? 0) > 0 || result.errors.length > 0 ? (
          <div className="flex items-center gap-2 text-amber-600 font-semibold"><AlertCircle className="w-4 h-4"/>Ingestion completed with partial errors</div>
        ) : (
          <div className="flex items-center gap-2 text-emerald-600 font-semibold"><CheckCircle2 className="w-4 h-4"/>{result.batch_limit_reached ? 'Batch completed — more logs pending' : 'Ingestion request completed'}</div>
        )}
        <p className="text-slate-600 dark:text-slate-300">
          {result.count} new records stored; {result.duplicates} duplicates skipped
          {(result.failed_count ?? 0) > 0 ? `; ${result.failed_count} failed` : ''}
          {(result.persisted_with_warnings ?? 0) > 0 ? `; ${result.persisted_with_warnings} stored with CloudGuardian warnings` : ''}.
          {' '}Synthetic received: {result.synthetic_received ?? 0}; real received: {result.real_received ?? 0}.
        </p>
        {result.dataset_id && <a className="text-blue-600 text-xs underline" href={api.datasetDownload(result.dataset_id)}>Download dataset JSONL</a>}
        {result.batch_limit_reached && <p className="text-xs text-sky-700 dark:text-sky-300">
          The configured batch limit was reached. Remaining records have not been discarded; run another real ingestion or let scheduled polling continue.
        </p>}
        {result.errors.map((e, idx) => <p key={`${idx}-${e}`} className="text-xs text-amber-600">{e}</p>)}
        {result.message && <p className="text-xs text-slate-500">{result.message}</p>}
      </div>}

      <div className="text-xs text-slate-500 flex gap-2 items-start"><Database className="w-4 h-4 shrink-0"/>
        Each dataset records its source and checksum. Synthetic events are never labeled as genuine AWS evidence. Set up an AWS trail and an IAM read-only role separately when ready.
      </div>
    </div>
  );
};

