import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldAlert, FileJson } from 'lucide-react';
import { api } from '../api/client';
import { EventItem } from '../types';
import { Drawer } from '../components/common/Drawer';

export const ThreatDetection: React.FC = () => {
  const {data: events = [], isLoading} = useQuery({queryKey: ['events'], queryFn: api.getEvents});
  const [selected, setSelected] = useState<EventItem | null>(null);
  const flagged = events.filter(e => e.status === 'review');
  return <div className="space-y-5 max-w-5xl mx-auto">
    <div className="border-b pb-3 dark:border-slate-800">
      <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2"><ShieldAlert className="w-5 h-5 text-rose-500"/>Threat Detection</h1>
      <p className="text-xs text-slate-500 mt-1">CloudGuardian risk/correlation findings alongside existing local baseline reviews. A finding is not proof of an attack.</p>
    </div>
    <div className="p-4 rounded border bg-blue-50 dark:bg-blue-950/20 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
      Source labels distinguish genuine AWS audit records from simulated events. CloudGuardian findings appear only after successful engine processing.
    </div>
    <div className="bg-white dark:bg-[#121927] rounded border dark:border-slate-800">
      {isLoading ? <p className="p-6 text-xs text-slate-500">Loading alerts…</p> :
       flagged.length === 0 ? <p className="p-6 text-xs text-slate-500">No recent events are flagged for review. This does not certify the connected account as safe.</p> :
       flagged.map((e, i) => <button key={e.event.eventID || i} onClick={() => setSelected(e)}
         className="w-full border-b last:border-b-0 dark:border-slate-800 text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50">
         <div className="flex gap-3 items-center justify-between text-xs">
           <strong className="text-slate-900 dark:text-white">{e.event.eventName}</strong>
           <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-1 text-slate-600 dark:text-slate-300">
             {e.event.metadata?.origin || 'unknown source'}</span>
         </div>
         <p className="text-xs text-slate-500 mt-1">{e.reason}</p>
         <p className="text-[11px] mt-1 text-slate-400">{e.event.eventTime} · {e.event.userIdentity?.userName || 'Unknown identity'}</p>
       </button>)}
    </div>
    <Drawer isOpen={!!selected} onClose={() => setSelected(null)} title="Detection Evidence" subtitle={selected?.event.eventID}>
      {selected && <div className="space-y-3 text-xs text-slate-700 dark:text-slate-300">
        <p><strong>Source:</strong> {selected.event.metadata?.origin}</p>
        <p><strong>Finding:</strong> {selected.reason}</p>
        <p><strong>CloudGuardian score:</strong> {selected.event.metadata?.guardian?.risk_score ?? 'Local baseline only'}</p>
        <p className="flex gap-2 items-center font-semibold"><FileJson className="w-4 h-4"/>Source event</p>
        <pre className="p-3 rounded bg-slate-900 text-slate-200 text-[11px] overflow-auto max-h-96">{JSON.stringify(selected.event, null, 2)}</pre>
      </div>}
    </Drawer>
  </div>;
};
