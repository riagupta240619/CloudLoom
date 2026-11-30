import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { 
  Shield, 
  Search, 
  Sun, 
  Moon, 
  HelpCircle, 
  Bell, 
  User, 
  CheckCircle2, 
  AlertCircle 
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';

export const TopNav: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const { data: health } = useQuery({
    queryKey: ['health'],
    queryFn: api.getHealth,
    refetchInterval: 15000,
  });

  const { data: sources } = useQuery({ queryKey: ['sources'], queryFn: api.getSourceStatus, refetchInterval: 30000 });

  const isHealthy = health?.status === 'ok';
  const realAws = !!sources?.real.configured;

  return (
    <header className="h-12 bg-portal-header text-white border-b border-portal-headerBorder flex items-center justify-between px-4 sticky top-0 z-40 select-none">
      {/* Brand & Product */}
      <div className="flex items-center gap-3">
        <Link to="/" className="flex items-center gap-2 group">
          <div className="w-7 h-7 rounded bg-portal-azure flex items-center justify-center text-white shadow-sm transition-transform group-hover:scale-105">
            <Shield className="w-4 h-4 fill-white/20" />
          </div>
          <span className="font-semibold text-sm tracking-tight text-white flex items-center gap-2">
            CloudLoom
            <span className="text-[10px] font-normal uppercase tracking-widest px-1.5 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-800/80">
              Enterprise
            </span>
          </span>
        </Link>
      </div>

      {/* Global Search Bar */}
      <div className="flex-1 max-w-md mx-6 hidden md:block">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search cloud telemetry, events, scenarios or documentation... (Press / to search)"
            className="w-full h-8 pl-8 pr-12 text-xs bg-slate-900/60 text-slate-200 placeholder-slate-400 rounded border border-slate-700/80 focus:outline-none focus:border-portal-azure focus:ring-1 focus:ring-portal-azure transition-all"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.currentTarget.value) {
                navigate(`/event-explorer?q=${encodeURIComponent(e.currentTarget.value)}`);
              }
            }}
          />
          <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-400 bg-slate-800 px-1.5 py-0.5 rounded border border-slate-700">
            /
          </kbd>
        </div>
      </div>

      {/* Right controls */}
      <div className="flex items-center gap-3">
        {/* Environment Indicator */}
        <div className="hidden sm:flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-800/80 border border-slate-700 text-[11px] text-slate-300">
          <span className={`w-1.5 h-1.5 rounded-full ${realAws ? 'bg-amber-400' : 'bg-cyan-400'}`} />
          <span title={realAws ? 'Read-only CloudTrail S3 collection is enabled' : 'No AWS collection configured'}>
            {realAws ? 'Local Lab · Real AWS read-only' : 'Local Synthetic Lab'}
          </span>
        </div>

        {/* Health status */}
        <div 
          className="flex items-center gap-1.5 text-xs px-2 py-0.5 rounded bg-slate-800/60 border border-slate-700 text-slate-300"
          title={isHealthy ? 'FastAPI Core Engine Connected' : 'Connecting to Core Engine'}
        >
          {isHealthy ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 text-amber-400 animate-spin" />
          )}
          <span className="hidden lg:inline">{isHealthy ? 'System Ready' : 'Connecting'}</span>
        </div>

        {/* Notifications */}
        <button
          type="button"
          onClick={() => navigate('/threat-detection')}
          className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded transition-colors relative"
          title="Security Notifications"
        >
          <Bell className="w-4 h-4" />
          <span className="absolute top-1 right-1 w-1.5 h-1.5 bg-rose-500 rounded-full" />
        </button>

        {/* Getting started / Docs */}
        <Link
          to="/getting-started"
          className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded transition-colors"
          title="Documentation & Getting Started"
        >
          <HelpCircle className="w-4 h-4" />
        </Link>

        {/* Theme Switcher */}
        <button
          type="button"
          onClick={toggleTheme}
          className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded transition-colors"
          title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} theme`}
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        {/* User Workspace Profile */}
        <div className="flex items-center gap-2 pl-2 border-l border-slate-700">
          <div className="w-7 h-7 rounded-full bg-slate-700 flex items-center justify-center text-slate-200">
            <User className="w-4 h-4" />
          </div>
          <div className="hidden xl:flex flex-col text-left">
            <span className="text-xs font-semibold leading-tight text-white">SecOps Admin</span>
            <span className="text-[10px] text-slate-400 leading-tight">secops@cloudloom.local</span>
          </div>
        </div>
      </div>
    </header>
  );
};
