import React from 'react';
import { AccountGate } from './pages/PersonalWorkspace';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { Overview } from './pages/Overview';
import { GettingStarted } from './pages/GettingStarted';
import { LogStudio } from './pages/LogStudio';
import { CloudSources } from './pages/CloudSources';
import { EventExplorer } from './pages/EventExplorer';
import { Datasets } from './pages/Datasets';
import { ThreatDetection } from './pages/ThreatDetection';
import { Incidents } from './pages/Incidents';
import { SecurityAnalytics } from './pages/SecurityAnalytics';
import { Integrations } from './pages/Integrations';
import { ExportCentre } from './pages/ExportCentre';
import { SystemHealth } from './pages/SystemHealth';
import { Settings } from './pages/Settings';

export const App: React.FC = () => {
  return (
    <AccountGate><BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<Overview />} />
          <Route path="/getting-started" element={<GettingStarted />} />
          <Route path="/log-studio" element={<LogStudio />} />
          <Route path="/sources" element={<CloudSources />} />
          <Route path="/event-explorer" element={<EventExplorer />} />
          <Route path="/datasets" element={<Datasets />} />
          <Route path="/threat-detection" element={<ThreatDetection />} />
          <Route path="/incidents" element={<Incidents />} />
          <Route path="/analytics" element={<SecurityAnalytics />} />
          <Route path="/integrations" element={<Integrations />} />
          <Route path="/export" element={<ExportCentre />} />
          <Route path="/system-health" element={<SystemHealth />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter></AccountGate>
  );
};
