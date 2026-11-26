import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Database, Download, Calendar, Layers, ArrowRight, RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import { useNavigate } from 'react-router-dom';

export const Datasets: React.FC = () => {
  const navigate = useNavigate();

  const { data: events = [], isLoading, refetch } = useQuery({
    queryKey: ['events'],
    queryFn: api.getEvents,
  });

  // Group events by dataset_id
  const datasets = React.useMemo(() => {
    const map = new Map<string, { id: string; count: number; time: string; reviewCount: number }>();
    events.forEach((item) => {
      const dId = item.event.metadata?.dataset_id || 'legacy-batch';
      if (!map.has(dId)) {
        map.set(dId, {
          id: dId,
          count: 0,
          time: item.event.eventTime,
          reviewCount: 0,
        });
      }
      const d = map.get(dId)!;
      d.count++;
      if (item.status === 'review') d.reviewCount++;
    });
    return Array.from(map.values());
  }, [events]);

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-[#1e2a3d]">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Database className="w-5 h-5 text-portal-azure" />
            Telemetry Datasets
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Manage batches of synthesized audit telemetry records and export them to external SIEM systems.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-white dark:bg-[#121927] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <a
            href={api.getExportUrl()}
            download
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-portal-azure hover:bg-portal-azureHover text-white shadow-sm"
          >
            <Download className="w-3.5 h-3.5" />
            Export Complete Store (JSONL)
          </a>
        </div>
      </div>

      {/* Datasets Table */}
      <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-lg overflow-hidden shadow-subtle">
        {isLoading ? (
          <div className="p-12 text-center text-xs text-slate-400">Loading datasets...</div>
        ) : datasets.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-400">
            No datasets recorded yet.{' '}
            <button
              onClick={() => navigate('/log-studio')}
              className="text-portal-azure font-medium hover:underline"
            >
              Generate your first batch in Log Studio
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50/80 dark:bg-[#0e1626] border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-2.5 px-4">Dataset ID</th>
                  <th className="py-2.5 px-4">Total Records</th>
                  <th className="py-2.5 px-4">Review Anomalies</th>
                  <th className="py-2.5 px-4">Created Time</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {datasets.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3 px-4 font-mono font-medium text-slate-900 dark:text-sky-300">
                      {d.id}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-700 dark:text-slate-200">
                      {d.count} events
                    </td>
                    <td className="py-3 px-4">
                      {d.reviewCount > 0 ? (
                        <span className="text-rose-600 dark:text-rose-400 font-semibold">
                          {d.reviewCount} anomalies
                        </span>
                      ) : (
                        <span className="text-emerald-600 dark:text-emerald-400">0 (Clean baseline)</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-500 font-mono text-[11px]">
                      {new Date(d.time).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => navigate(`/event-explorer?q=${encodeURIComponent(d.id)}`)}
                        className="text-portal-azure hover:underline font-medium inline-flex items-center gap-1"
                      >
                        Inspect <ArrowRight className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
