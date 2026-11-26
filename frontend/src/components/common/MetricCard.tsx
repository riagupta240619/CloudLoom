import React from 'react';
import { LucideIcon } from 'lucide-react';

interface MetricCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  iconColor?: string;
  iconBg?: string;
  statusText?: string;
  isAvailable?: boolean;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  title,
  value,
  subtitle,
  icon: Icon,
  iconColor = 'text-blue-600 dark:text-blue-400',
  iconBg = 'bg-blue-50 dark:bg-blue-950/50',
  statusText,
  isAvailable = true,
}) => {
  return (
    <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-md p-4 shadow-subtle flex flex-col justify-between transition-all hover:border-slate-300 dark:hover:border-slate-700">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">{title}</p>
          <div className="mt-1 flex items-baseline gap-2">
            {isAvailable ? (
              <span className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums">
                {typeof value === 'number' ? value.toLocaleString() : value}
              </span>
            ) : (
              <span className="text-sm font-medium text-slate-400 dark:text-slate-500 italic">
                Roadmap / Unavailable
              </span>
            )}
          </div>
        </div>
        <div className={`p-2.5 rounded-md ${iconBg} ${iconColor} shrink-0`}>
          <Icon className="w-5 h-5" />
        </div>
      </div>

      <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs">
        <span className="text-slate-500 dark:text-slate-400 truncate">{subtitle}</span>
        {statusText && (
          <span className="font-medium text-slate-600 dark:text-slate-300 shrink-0">{statusText}</span>
        )}
      </div>
    </div>
  );
};
