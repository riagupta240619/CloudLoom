import React from 'react';
import { ShieldCheck, AlertTriangle, ShieldAlert, Info } from 'lucide-react';
import { EventStatus } from '../../types';

interface StatusBadgeProps {
  status: EventStatus | 'high' | 'critical' | 'connected' | 'simulated' | 'planned' | 'disconnected';
  label?: string;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, label, className = '' }) => {
  switch (status) {
    case 'informational':
      return (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800/60 ${className}`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{label || 'Informational'}</span>
        </span>
      );
    case 'review':
      return (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800/60 ${className}`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>{label || 'Needs Review'}</span>
        </span>
      );
    case 'critical':
    case 'high':
      return (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-semibold bg-red-100 text-red-800 border border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800 ${className}`}
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>{label || 'High Severity'}</span>
        </span>
      );
    case 'connected':
      return (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:text-blue-400 dark:border-blue-800/60 ${className}`}
        >
          <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
          <span>{label || 'Connected'}</span>
        </span>
      );
    case 'simulated':
      return (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-semibold bg-cyan-50 text-cyan-700 border border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-400 dark:border-cyan-800/60 ${className}`}
        >
          <Info className="w-3.5 h-3.5" />
          <span>{label || 'Synthetic Lab'}</span>
        </span>
      );
    case 'planned':
    default:
      return (
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700 ${className}`}
        >
          <span>{label || 'Planned / Future'}</span>
        </span>
      );
  }
};
