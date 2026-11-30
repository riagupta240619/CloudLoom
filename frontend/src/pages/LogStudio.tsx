import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Sparkles, ShieldCheck, Download, AlertCircle, Database, Cloud } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { IngestRequest, IngestResponse } from '../types';

const OPTIONS: Record<string, string[]> = {
  aws: ['privilege_escalation', 'data_exposure', 'defense_evasion'],
  azure: ['privilege_escalation', 'secret_harvesting', 'resource_destruction'],
  gcp: ['persistence_key', 'firewall_breach']
};

export const LogStudio: React.FC = () => {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [provider, setProvider] = useState<IngestRequest['provider']>('aws');
  const [scenario, setScenario] = useState('privilege_escalation');
  const [count, setCount] = useState(20);
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<IngestResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const generate = async () => {
    setError(null); setResult(null); setWorking(true);
    try {
      const response = await api.ingest({mode: 'synthetic', provider, scenario, count, max_objects: 10});
      setResult(response);
      await Promise.all([cache.invalidateQueries({queryKey: ['events']}),
        cache.invalidateQueries({queryKey: ['stats']}),
        cache.invalidateQueries({queryKey: ['incidents']}),
        cache.invalidateQueries({queryKey: ['datasets']})]);
    } catch (exc) {setError(exc instanceof Error ? exc.message : 'Generation failed');}
    finally {setWorking(false);}
  };

  return <div className="max-w-4xl mx-auto space-y-6">
    <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
      <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2"><Sparkles className="w-5 h-5 text-blue-600"/>SynthoSec Log Studio</h1>
      <p className="text-xs text-slate-500 mt-1">Generate from the real SynthoSec cloud scenario engine, then analyze using CloudGuardian.</p>
    </div>
    <div className="bg-white dark:bg-[#121927] rounded-lg border dark:border-slate-800 p-6 space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">1. Cloud provider
          <select value={provider} onChange={e => {const p = e.target.value as IngestRequest['provider']; setProvider(p); setScenario(OPTIONS[p][0]);}} className="mt-2 block w-full border p-2 rounded dark:bg-slate-900 dark:text-white">
            <option value="aws">Amazon Web Services</option>
            <option value="azure">Microsoft Azure</option>
            <option value="gcp">Google Cloud Platform</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">2. Scenario
          <select value={scenario} onChange={e => setScenario(e.target.value)} className="mt-2 block w-full border p-2 rounded dark:bg-slate-900 dark:text-white">
            {OPTIONS[provider].map(x => <option key={x} value={x}>{x.replace(/_/g, ' ')}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">3. Number of events (5–200)
          <input type="number" min={5} max={200} value={count} onChange={e => setCount(Number(e.target.value))}
            className="mt-2 block w-full border p-2 rounded dark:bg-slate-900 dark:text-white"/>
        </label>
      </div>
      <div className="rounded bg-slate-50 dark:bg-slate-900/50 border dark:border-slate-800 p-4 text-xs text-slate-600 dark:text-slate-300 space-y-2">
        <p className="flex gap-2 items-center font-semibold"><ShieldCheck className="w-4 h-4 text-emerald-500"/>SynthoSec → CloudGuardian</p>
        <p>Synthetic cloud logs remain clearly tagged <code>synthetic: true</code>. Simulated security behavior is analyzed, but is not evidence of real-world compromise. Only approved AWS S3 telemetry can be tagged as real.</p>
      </div>
      <div className="flex items-center gap-3 flex-wrap">
        <button disabled={working || count < 5 || count > 200} onClick={generate}
          className="rounded bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-5 py-2 disabled:opacity-40 inline-flex gap-2 items-center">
          <Sparkles className="w-4 h-4"/>{working ? 'Generating and analyzing…' : 'Generate and analyze'}
        </button>
        <button onClick={() => navigate('/sources')} className="border dark:border-slate-700 rounded px-4 py-2 text-sm text-slate-700 dark:text-slate-300 inline-flex items-center gap-2"><Cloud className="w-4 h-4"/>Use real AWS or both</button>
      </div>
    </div>
    {error && <div role="alert" className="p-4 rounded border border-rose-300 text-rose-700 dark:text-rose-300 flex gap-2 items-center text-sm"><AlertCircle className="w-4 h-4"/>{error}</div>}
    {result && <div className="bg-white dark:bg-[#121927] rounded-lg border dark:border-slate-800 p-5 text-sm space-y-3">
      <p className={`${(result.failed_count ?? 0) > 0 ? 'text-amber-600' : 'text-emerald-600'} font-semibold flex gap-2 items-center`}>
        <Database className="w-4 h-4"/>Dataset created: {result.dataset_id || 'no new events'}
      </p>
      <p className="text-slate-500">
        {result.count} unique events processed through CloudGuardian; {result.duplicates} duplicates skipped
        {(result.failed_count ?? 0) > 0 ? `; ${result.failed_count} failed` : ''}.
      </p>
      {result.errors.map((e, idx) => <p key={`${idx}-${e}`} className="text-xs text-amber-600">{e}</p>)}
      {result.dataset_id && <div className="flex flex-wrap gap-3">
        <a href={api.datasetDownload(result.dataset_id)} className="text-blue-600 underline text-xs inline-flex gap-1 items-center"><Download className="w-4 h-4"/>Download JSONL</a>
        <button className="text-blue-600 underline text-xs" onClick={() => navigate('/event-explorer')}>Explore events</button>
      </div>}
    </div>}
  </div>;
};
