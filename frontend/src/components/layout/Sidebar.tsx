import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  BookOpen,
  SlidersHorizontal,
  Cloud,
  FileSearch,
  Database,
  ShieldAlert,
  AlertOctagon,
  BarChart3,
  Network,
  Download,
  Activity,
  Settings,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from 'lucide-react';

interface NavItem {
  name: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  isPlanned?: boolean;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

export const Sidebar: React.FC = () => {
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();

  const navigationGroups: NavGroup[] = [
    {
      title: 'Workspace',
      items: [
        { name: 'Overview', path: '/', icon: LayoutDashboard },
        { name: 'Getting Started', path: '/getting-started', icon: BookOpen },
      ],
    },
    {
      title: 'Telemetry',
      items: [
        { name: 'Log Studio', path: '/log-studio', icon: SlidersHorizontal, badge: 'Live' },
        { name: 'Cloud Sources', path: '/sources', icon: Cloud },
        { name: 'Event Explorer', path: '/event-explorer', icon: FileSearch, badge: 'Live' },
        { name: 'Datasets', path: '/datasets', icon: Database },
      ],
    },
    {
      title: 'Security Operations',
      items: [
        { name: 'Threat Detection', path: '/threat-detection', icon: ShieldAlert, badge: 'Live' },
        { name: 'Incidents', path: '/incidents', icon: AlertOctagon },
        { name: 'Security Analytics', path: '/analytics', icon: BarChart3 },
      ],
    },
    {
      title: 'Management',
      items: [
        { name: 'Integrations', path: '/integrations', icon: Network },
        { name: 'Export Centre', path: '/export', icon: Download },
        { name: 'System Health', path: '/system-health', icon: Activity },
        { name: 'Settings', path: '/settings', icon: Settings },
      ],
    },
  ];

  return (
    <aside
      className={`bg-white dark:bg-[#0d1424] border-r border-slate-200 dark:border-[#1e2a3d] flex flex-col justify-between transition-all duration-200 select-none ${
        collapsed ? 'w-16' : 'w-64'
      }`}
    >
      <div className="flex-1 overflow-y-auto py-3">
        {navigationGroups.map((group) => (
          <div key={group.title} className="mb-4">
            {!collapsed && (
              <h2 className="px-4 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {group.title}
              </h2>
            )}
            <ul className="space-y-0.5 px-2">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = location.pathname === item.path;

                return (
                  <li key={item.path}>
                    <NavLink
                      to={item.path}
                      className={`flex items-center gap-3 px-3 py-2 rounded text-xs font-medium transition-colors ${
                        isActive
                          ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-sky-300 font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                      title={collapsed ? item.name : undefined}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-600 dark:text-sky-400' : 'text-slate-400 dark:text-slate-500'}`} />
                      {!collapsed && (
                        <div className="flex-1 flex items-center justify-between">
                          <span>{item.name}</span>
                          {item.badge && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300">
                              {item.badge}
                            </span>
                          )}
                        </div>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      {/* Collapse toggle footer */}
      <div className="p-3 border-t border-slate-200 dark:border-[#1e2a3d] flex items-center justify-between">
        {!collapsed && (
          <div className="flex items-center gap-2 text-[11px] text-slate-400 dark:text-slate-500">
            <Sparkles className="w-3.5 h-3.5 text-blue-500" />
            <span>v1.0 Standalone</span>
          </div>
        )}
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors ml-auto"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>
    </aside>
  );
};
