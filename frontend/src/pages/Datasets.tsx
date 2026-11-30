import React, {useState} from 'react';
import { useQuery } from '@tanstack/react-query';
import { Database, Download, RefreshCw, FileJson, FileSpreadsheet } from 'lucide-react';
import { api } from '../api/client';

export const Datasets: React.FC = () => {
  const {data: datasets = [], isLoading, refetch} = useQuery({queryKey: ['datasets'], queryFn: api.getDatasets});
  const [publishing, setPublishing] = useState<string | null>(null);
  const [published, setPublished] = useState<Record<string, {download_url: string; manifest_url?: string}>>({});
  const [error, setError] = useState<string | null>(null);
  const publish = async (id: string) => {
    setPublishing(id); setError(null);
    try {
      const result = await api.publishDataset(id);
      setPublished(prev => ({...prev, [id]: result}));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not publish dataset');
    } finally {setPublishing(null);}
  };
  return <div className="space-y-5 max-w-5xl mx-auto">
    <div className="flex items-center justify-between border-b pb-3 dark:border-slate-800">
      <div><h1 className="text-xl font-bold flex gap-2 items-center text-slate-900 dark:text-white"><Database className="w-5 h-5 text-blue-500"/>Telemetry Datasets</h1>
      <p className="text-xs mt-1 text-slate-500">Complete batches, source provenance, Wazuh-compatible JSONL (plus JSON/CSV) and SHA-256 manifests of the JSONL file.</p></div>
      <button onClick={() => refetch()} className="text-xs text-blue-600 flex gap-1 items-center"><RefreshCw className="w-4 h-4"/>Refresh</button>
    </div>
    <p className="text-xs text-slate-500">Optional S3 publishing requires deliberate AWS configuration and is disabled by default. Signed links expire after 15 minutes.</p>
    {error && <p role="alert" className="text-rose-600 text-xs">{error}</p>}
    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121927]">
      {isLoading ? <p className="p-6 text-xs text-slate-500">Loading datasets…</p> : datasets.length === 0 ?
        <p className="p-6 text-xs text-slate-500">No unified datasets yet. Go to Cloud Sources to ingest synthetic or real audit logs.</p> :
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-100 dark:bg-slate-900 text-slate-500"><tr>
            <th className="p-3">Dataset ID</th><th className="p-3">Sources</th><th className="p-3">Accepted</th><th className="p-3">Time</th><th className="p-3">Export / delivery</th>
          </tr></thead>
          <tbody>{datasets.map(d => <tr key={d.dataset_id} className="border-t border-slate-100 dark:border-slate-800 text-slate-700 dark:text-slate-200">
            <td className="p-3 font-mono">{d.dataset_id}</td>
            <td className="p-3 font-semibold">{d.mode === 'both' ? 'REAL + SYNTHETIC' : d.mode.toUpperCase()}
              {d.recovered && <span className="block text-[10px] font-normal text-amber-600">re-catalogued from OpenSearch</span>}</td>
            <td className="p-3">{d.count} / {d.requested}</td>
            <td className="p-3">{new Date(d.created_at).toLocaleString()}</td>
            <td className="p-3 whitespace-nowrap">
              <a className="text-blue-600 inline-flex gap-1 items-center mr-3" href={api.datasetDownload(d.dataset_id)}><Download className="w-3.5 h-3.5"/>JSONL</a>
              <a className="text-blue-600 inline-flex gap-1 items-center mr-3" href={api.datasetDownload(d.dataset_id, 'json')}><FileJson className="w-3.5 h-3.5"/>JSON</a>
              <a className="text-blue-600 inline-flex gap-1 items-center mr-3" href={api.datasetDownload(d.dataset_id, 'csv')}><FileSpreadsheet className="w-3.5 h-3.5"/>CSV</a>
              <a className="text-blue-600 inline-flex gap-1 items-center" href={api.datasetManifest(d.dataset_id)} target="_blank" rel="noreferrer"><FileJson className="w-3.5 h-3.5"/>Manifest</a>
              <button disabled={publishing === d.dataset_id} onClick={() => publish(d.dataset_id)} className="ml-3 text-blue-600 underline disabled:opacity-40">
                {publishing === d.dataset_id ? 'Publishing…' : 'Publish to private S3'}
              </button>
              {published[d.dataset_id] && <span className="block mt-2 text-emerald-600">
                <a href={published[d.dataset_id].download_url} target="_blank" rel="noreferrer" className="underline mr-3">Signed dataset link</a>
                {published[d.dataset_id].manifest_url && <a href={published[d.dataset_id].manifest_url} target="_blank" rel="noreferrer" className="underline">Signed manifest link</a>}
              </span>}
            </td>
          </tr>)}</tbody>
        </table>}
    </div>
  </div>;
};
