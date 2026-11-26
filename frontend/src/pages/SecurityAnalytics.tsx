import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, TrendingUp, PieChart as PieIcon, ShieldAlert, Sparkles } from 'lucide-react';
import { api } from '../api/client';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';

export const SecurityAnalytics: React.FC = () => {
  const { data: stats } = useQuery({ queryKey: ['stats'], queryFn: api.getStats });
  const { data: events = [] } = useQuery({ queryKey: ['events'], queryFn: api.getEvents });

  // Compute action distribution
  const actionDistribution = React.useMemo(() => {
    const counts: Record<string, { total: number; review: number }> = {};
    events.forEach((item) => {
      const name = item.event.eventName || 'Unknown';
      if (!counts[name]) counts[name] = { total: 0, review: 0 };
      counts[name].total++;
      if (item.status === 'review') counts[name].review++;
    });
    return Object.entries(counts).map(([name, data]) => ({
      name,
      total: data.total,
      review: data.review,
      routine: data.total - data.review,
    }));
  }, [events]);

  // Compute identity distribution
  const identityDistribution = React.useMemo(() => {
    const counts: Record<string, number> = {};
    events.forEach((item) => {
      const user = item.event.userIdentity?.userName || 'anonymous';
      counts[user] = (counts[user] || 0) + 1;
    });
    return Object.entries(counts).map(([user, count]) => ({
      name: user,
      count,
    }));
  }, [events]);

  const COLORS = ['#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899'];

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="pb-3 border-b border-slate-200 dark:border-[#1e2a3d]">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-portal-azure" />
          Security Analytics & Trends
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Quantitative telemetry metrics, identity behavior profiles, and action error distributions.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Action Call Frequency */}
        <div className="p-5 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927] shadow-subtle flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-portal-azure" />
              Event Volume by Action
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Comparison of routine vs reviewed calls per API method
            </p>
          </div>

          <div className="h-60 mt-4">
            {actionDistribution.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={actionDistribution}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
                  <XAxis dataKey="name" stroke="#64748b" fontSize={11} tickLine={false} />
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
                  <Bar dataKey="routine" name="Routine" fill="#10b981" stackId="a" />
                  <Bar dataKey="review" name="Needs Review" fill="#f43f5e" stackId="a" />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No events to display
              </div>
            )}
          </div>
        </div>

        {/* Identity Activity Distribution */}
        <div className="p-5 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927] shadow-subtle flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <PieIcon className="w-4 h-4 text-emerald-500" />
              Activity by Identity
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Proportion of API calls executed per IAM principal
            </p>
          </div>

          <div className="h-60 mt-4">
            {identityDistribution.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={identityDistribution}
                    cx="50%"
                    cy="50%"
                    outerRadius={75}
                    dataKey="count"
                    label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                    labelLine={false}
                  >
                    {identityDistribution.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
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
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No events to display
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
