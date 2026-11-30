import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  ShieldAlert,
  ShieldCheck,
  Database,
  Cloud,
  SlidersHorizontal,
  FileSearch,
  Download,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  TrendingUp,
  Sparkles,
} from 'lucide-react';
import { api } from '../api/client';
import { MetricCard } from '../components/common/MetricCard';
import { StatusBadge } from '../components/common/StatusBadge';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';

export const Overview: React.FC = () => {
  const navigate = useNavigate();

  const { data: stats, isLoading: statsLoading, refetch: refetchStats } = useQuery({
    queryKey: ['stats'],
    queryFn: api.getStats,
    refetchInterval: 10000,
  });

  const { data: events, isLoading: eventsLoading, refetch: refetchEvents } = useQuery({
    queryKey: ['events'],
    queryFn: api.getEvents,
    refetchInterval: 10000,
  });

  const {data: sources} = useQuery({queryKey: ['sources'], queryFn: api.getSourceStatus});
  const {data: incidents = []} = useQuery({queryKey: ['incidents'], queryFn: api.getIncidents});
  const total = stats?.total ?? 0;
  const review = stats?.review ?? 0;
  const informational = stats?.informational ?? 0;

  // Prepare chart data based on recent events
  const chartData = React.useMemo(() => {
    if (!events || events.length === 0) {
      return [
        { time: '10:00', routine: 0, review: 0 },
        { time: '10:15', routine: 0, review: 0 },
        { time: '10:30', routine: 0, review: 0 },
        { time: '10:45', routine: 0, review: 0 },
      ];
    }
    // Group into 5 buckets
    const bucketCount = 5;
    const items = [...events].reverse();
    const chunkSize = Math.max(1, Math.ceil(items.length / bucketCount));
    const result = [];

    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize);
      let routineCount = 0;
      let reviewCount = 0;
      let label = 'T-' + i;
      chunk.forEach((item) => {
        if (item.status === 'review') reviewCount++;
        else routineCount++;
        if (item.event.eventTime) {
          try {
            label = new Date(item.event.eventTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          } catch (_) {}
        }
      });
      result.push({ time: label, routine: routineCount, review: reviewCount });
    }
    return result;
  }, [events]);

  const severityPieData = [
    { name: 'Informational', value: informational, color: '#10b981' },
    { name: 'Needs Review', value: review, color: '#f43f5e' },
  ];

  return (
    <div className="space-y-6">
      {/* Page Title & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-[#1e2a3d]">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            Enterprise Security Portal Overview
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
              Unified Cloud Telemetry
            </span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Synthetic and approved real AWS audit events analyzed using CloudGuardian.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              refetchStats();
              refetchEvents();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-white dark:bg-[#121927] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => navigate('/log-studio')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-portal-azure hover:bg-portal-azureHover text-white shadow-sm transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Launch Log Studio
          </button>
        </div>
      </div>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Total Processed Events"
          value={statsLoading ? '...' : total}
          subtitle="Cloud audit log entries"
          icon={Database}
          iconColor="text-blue-600 dark:text-sky-400"
          iconBg="bg-blue-50 dark:bg-blue-950/60"
          statusText={`${stats?.synthetic ?? 0} synthetic / ${stats?.real ?? 0} real`}
          isAvailable={true}
        />
        <MetricCard
          title="Needs Review (Anomalies)"
          value={statsLoading ? '...' : review}
          subtitle="AccessDenied & policy events"
          icon={ShieldAlert}
          iconColor="text-rose-600 dark:text-rose-400"
          iconBg="bg-rose-50 dark:bg-rose-950/60"
          statusText={total > 0 ? `${((review / total) * 100).toFixed(1)}% of total` : '0%'}
          isAvailable={true}
        />
        <MetricCard
          title="Informational (Baseline)"
          value={statsLoading ? '...' : informational}
          subtitle="Routine authorized calls"
          icon={ShieldCheck}
          iconColor="text-emerald-600 dark:text-emerald-400"
          iconBg="bg-emerald-50 dark:bg-emerald-950/60"
          statusText={total > 0 ? `${((informational / total) * 100).toFixed(1)}% of total` : '0%'}
          isAvailable={true}
        />
        <MetricCard
          title="Connected Cloud Sources"
          value={(sources?.synthetic.configured ? 1 : 0) + (sources?.real.configured ? 1 : 0)}
          subtitle="Configured synthetic / AWS sources"
          icon={Cloud}
          iconColor="text-cyan-600 dark:text-cyan-400"
          iconBg="bg-cyan-50 dark:bg-cyan-950/60"
          statusText="Local private integration"
          isAvailable={true}
        />
      </div>

      {/* Secondary Metrics Row (Distinguishing Live vs Planned) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricCard
          title="Synthetic Telemetry"
          value={stats?.synthetic ?? 0}
          subtitle="SynthoSec and local synthetic telemetry"
          icon={Sparkles}
          iconColor="text-purple-600 dark:text-purple-400"
          iconBg="bg-purple-50 dark:bg-purple-950/60"
          statusText="Synthetic provenance"
          isAvailable={true}
        />
        <MetricCard
          title="Genuine Cloud Events"
          value={stats?.real ?? 0}
          subtitle="Approved CloudTrail S3 audit events"
          icon={Cloud}
          statusText={sources?.real.configured ? "AWS configured" : "AWS not connected"}
          isAvailable={true}
        />
        <MetricCard
          title="Confirmed Incidents"
          value={incidents.length}
          subtitle="CloudGuardian findings"
          icon={AlertTriangle}
          statusText="CloudGuardian incident decisions"
          isAvailable={true}
        />
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Activity Over Time */}
        <div className="lg:col-span-2 bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-md p-5 shadow-subtle flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-blue-500" />
                Telemetry Activity Stream
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Processed baseline routine calls vs. security review exceptions over time
              </p>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorRoutine" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="colorReview" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                <XAxis dataKey="time" stroke="#64748b" fontSize={11} tickLine={false} />
                <YAxis stroke="#64748b" fontSize={11} tickLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '6px',
                    fontSize: '12px',
                    color: '#fff',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="routine"
                  name="Informational"
                  stroke="#10b981"
                  fillOpacity={1}
                  fill="url(#colorRoutine)"
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="review"
                  name="Needs Review"
                  stroke="#f43f5e"
                  fillOpacity={1}
                  fill="url(#colorReview)"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Severity Distribution */}
        <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-md p-5 shadow-subtle flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Classification Breakdown</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Proportion of benign vs anomalous events
            </p>
          </div>

          <div className="h-48 my-2 flex items-center justify-center">
            {total > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={severityPieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={75}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {severityPieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: '6px',
                      fontSize: '12px',
                      color: '#fff',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="text-center text-xs text-slate-400">No events generated yet</div>
            )}
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                Informational (Routine)
              </span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{informational}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                Needs Review (Denied)
              </span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{review}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Actions & Recent Telemetry */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Quick Actions Panel */}
        <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-md p-5 shadow-subtle space-y-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Quick Actions</h2>
          <div className="grid grid-cols-1 gap-2.5">
            <button
              type="button"
              onClick={() => navigate('/log-studio')}
              className="w-full p-3 rounded border border-slate-200 dark:border-slate-800 hover:border-portal-azure dark:hover:border-portal-azure bg-slate-50 dark:bg-slate-900/60 hover:bg-blue-50/50 dark:hover:bg-blue-950/20 text-left transition-all flex items-center justify-between group"
            >
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white group-hover:text-portal-azure">
                  Generate Synthetic Logs
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Simulate routine or denied IAM requests
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-portal-azure group-hover:translate-x-0.5 transition-all" />
            </button>

            <button
              type="button"
              onClick={() => navigate('/event-explorer')}
              className="w-full p-3 rounded border border-slate-200 dark:border-slate-800 hover:border-portal-azure dark:hover:border-portal-azure bg-slate-50 dark:bg-slate-900/60 hover:bg-blue-50/50 dark:hover:bg-blue-950/20 text-left transition-all flex items-center justify-between group"
            >
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white group-hover:text-portal-azure">
                  Explore Audit Events
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Filter, search, inspect raw event JSON
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-portal-azure group-hover:translate-x-0.5 transition-all" />
            </button>

            <button
              type="button"
              onClick={() => navigate('/sources')}
              className="w-full p-3 rounded border border-slate-200 dark:border-slate-800 hover:border-portal-azure dark:hover:border-portal-azure bg-slate-50 dark:bg-slate-900/60 hover:bg-blue-50/50 dark:hover:bg-blue-950/20 text-left transition-all flex items-center justify-between group"
            >
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white group-hover:text-portal-azure">
                  Inspect Cloud Sources
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  View connection status & permissions
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-portal-azure group-hover:translate-x-0.5 transition-all" />
            </button>

            <a
              href={api.getExportUrl()}
              download
              className="w-full p-3 rounded border border-slate-200 dark:border-slate-800 hover:border-portal-azure dark:hover:border-portal-azure bg-slate-50 dark:bg-slate-900/60 hover:bg-blue-50/50 dark:hover:bg-blue-950/20 text-left transition-all flex items-center justify-between group"
            >
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white group-hover:text-portal-azure">
                  Export Dataset JSONL
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Download raw NDJSON for SIEM / external tools
                </div>
              </div>
              <Download className="w-4 h-4 text-slate-400 group-hover:text-portal-azure group-hover:translate-y-0.5 transition-all" />
            </a>
          </div>
        </div>

        {/* Recent Security Events */}
        <div className="lg:col-span-2 bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-md p-5 shadow-subtle flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Recent Telemetry Activity</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Latest ingested records</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/event-explorer')}
              className="text-xs font-semibold text-portal-azure hover:underline flex items-center gap-1"
            >
              View all
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase text-[10px] tracking-wider">
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Action</th>
                  <th className="py-2 px-3">Identity</th>
                  <th className="py-2 px-3">Source IP</th>
                  <th className="py-2 px-3">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {eventsLoading ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">Loading telemetry...</td>
                  </tr>
                ) : !events || events.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      No events generated yet.{' '}
                      <button
                        onClick={() => navigate('/log-studio')}
                        className="text-portal-azure font-medium hover:underline"
                      >
                        Create your first dataset
                      </button>
                    </td>
                  </tr>
                ) : (
                  events.slice(0, 5).map((item, idx) => (
                    <tr
                      key={item.event.eventID || idx}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                      onClick={() => navigate('/event-explorer')}
                    >
                      <td className="py-2.5 px-3">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="py-2.5 px-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                        {item.event.eventName}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 font-mono">
                        {item.event.userIdentity?.userName || 'anonymous'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 font-mono">
                        {item.event.sourceIPAddress}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500">
                        {new Date(item.event.eventTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
