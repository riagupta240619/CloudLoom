import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertOctagon, RefreshCw } from 'lucide-react';
import { api } from '../api/client';

export const Incidents: React.FC = () => {
  const {data: incidents = [], isLoading, refetch} = useQuery({queryKey: ['incidents'], queryFn: api.getIncidents, refetchInterval: 15000});
  return <div className="space-y-5 max-w-5xl mx-auto">
    <div className="flex items-center justify-between border-b pb-3 dark:border-slate-800">
      <div><h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2"><AlertOctagon className="w-5 h-5 text-amber-500"/>CloudGuardian Incidents</h1>
      <p className="text-xs text-slate-500 mt-1">Actual CloudGuardian findings from unified synthetic and AWS source processing. Inspect original logs in Event Explorer.</p></div>
      <button onClick={() => refetch()} className="text-xs text-blue-600 flex gap-1 items-center"><RefreshCw className="w-4 h-4"/>Refresh</button>
    </div>
    <div className="p-4 rounded bg-blue-50 dark:bg-blue-950/20 text-xs text-slate-700 dark:text-slate-300">A CloudGuardian risk finding is a detection candidate, not proof of an attack. Dataset origin stays visible in each incident.</div>
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121927] overflow-x-auto">
      {isLoading ? <p className="p-6 text-xs text-slate-500">Loading incidents…</p> :
        incidents.length === 0 ? <p className="p-6 text-xs text-slate-500">No CloudGuardian incidents have been recorded. This does not certify your AWS environment as risk-free.</p> :
        <table className="w-full text-xs text-left"><thead className="bg-slate-50 dark:bg-slate-900"><tr>
          <th className="p-3">Finding</th><th className="p-3">Event</th><th className="p-3">Origin</th><th className="p-3">Risk</th><th className="p-3">Time</th>
        </tr></thead><tbody>{incidents.map(i => <tr key={i.incident_id} className="border-t dark:border-slate-800">
          <td className="p-3 font-mono text-blue-600">{i.incident_id}</td>
          <td className="p-3">{i.eventName}</td>
          <td className="p-3 font-semibold">{i.origin}</td>
          <td className="p-3">{i.risk_score}</td>
          <td className="p-3">{new Date(i.eventTime).toLocaleString()}</td>
        </tr>)}</tbody></table>}
    </div>
  </div>;
};
