import React from 'react';
import { Outlet, useLocation, Link } from 'react-router-dom';
import { TopNav } from './TopNav';
import { Sidebar } from './Sidebar';
import { ChevronRight } from 'lucide-react';

export const AppShell: React.FC = () => {
  const location = useLocation();

  // Create breadcrumb items based on current path
  const pathSegments = location.pathname.split('/').filter(Boolean);
  const breadcrumbNameMap: Record<string, string> = {
    '': 'Overview',
    'getting-started': 'Getting Started',
    'log-studio': 'Log Studio',
    'sources': 'Cloud Sources',
    'event-explorer': 'Event Explorer',
    'datasets': 'Datasets',
    'threat-detection': 'Threat Detection',
    'incidents': 'Security Incidents',
    'analytics': 'Security Analytics',
    'integrations': 'Integrations',
    'export': 'Export Centre',
    'system-health': 'System Health',
    'settings': 'Settings',
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f8f9fa] dark:bg-[#0b0f19]">
      <TopNav />
      
      <div className="flex-1 flex overflow-hidden">
        <Sidebar />
        
        <div className="flex-1 flex flex-col overflow-y-auto">
          {/* Breadcrumb Header */}
          <div className="h-9 px-6 bg-white dark:bg-[#0e1626] border-b border-slate-200 dark:border-[#1e2a3d] flex items-center text-xs text-slate-500 dark:text-slate-400">
            <Link to="/" className="hover:text-slate-800 dark:hover:text-slate-200 transition-colors">
              CloudLoom
            </Link>
            {pathSegments.map((segment, index) => {
              const url = `/${pathSegments.slice(0, index + 1).join('/')}`;
              const isLast = index === pathSegments.length - 1;
              const title = breadcrumbNameMap[segment] || segment;

              return (
                <React.Fragment key={url}>
                  <ChevronRight className="w-3.5 h-3.5 mx-1.5 text-slate-400" />
                  {isLast ? (
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{title}</span>
                  ) : (
                    <Link to={url} className="hover:text-slate-800 dark:hover:text-slate-200 transition-colors">
                      {title}
                    </Link>
                  )}
                </React.Fragment>
              );
            })}
          </div>

          {/* Main page content container */}
          <main className="flex-1 p-6">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
};
