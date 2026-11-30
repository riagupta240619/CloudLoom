import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  FileSearch,
  Search,
  Filter,
  Download,
  Copy,
  Check,
  Eye,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  Columns3,
  ExternalLink,
  Code2,
  FileText
} from 'lucide-react';
import { api } from '../api/client';
import { EventItem } from '../types';
import { StatusBadge } from '../components/common/StatusBadge';
import { Drawer } from '../components/common/Drawer';
import { EmptyState } from '../components/common/EmptyState';

export const EventExplorer: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') || '';

  const [search, setSearch] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState<'all' | 'review' | 'informational'>('all');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [originFilter, setOriginFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [selectedEvent, setSelectedEvent] = useState<EventItem | null>(null);
  const [drawerTab, setDrawerTab] = useState<'summary' | 'raw'>('summary');
  const [copied, setCopied] = useState(false);

  // Column visibility
  const [visibleColumns, setVisibleColumns] = useState({
    time: true,
    action: true,
    user: true,
    regionSource: true,
    ip: true,
    error: true,
  });
  const [showColMenu, setShowColMenu] = useState(false);

  const { data: events = [], isLoading, refetch, isFetching } = useQuery({
    queryKey: ['events'],
    queryFn: api.getEvents,
    refetchInterval: 15000,
  });

  // Filtered list
  const filteredEvents = useMemo(() => {
    return events.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (providerFilter !== 'all' && String(item.event.provider || 'aws').toLowerCase() !== providerFilter) return false;
      if (originFilter !== 'all' && item.event.metadata?.origin !== originFilter) return false;

      if (!search.trim()) return true;
      const q = search.toLowerCase();
      const evt = item.event;
      return (
        (evt.eventID || '').toLowerCase().includes(q) ||
        (evt.eventName || '').toLowerCase().includes(q) ||
        (evt.eventSource || '').toLowerCase().includes(q) ||
        (evt.userIdentity?.userName || '').toLowerCase().includes(q) ||
        (evt.sourceIPAddress || '').toLowerCase().includes(q) ||
        (evt.awsRegion || '').toLowerCase().includes(q) ||
        (evt.errorCode || '').toLowerCase().includes(q) ||
        (item.reason || '').toLowerCase().includes(q)
      );
    });
  }, [events, search, statusFilter, providerFilter, originFilter]);

  // Pagination calculation
  const totalItems = filteredEvents.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const paginatedEvents = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredEvents.slice(start, start + pageSize);
  }, [filteredEvents, page, pageSize]);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-[#1e2a3d]">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileSearch className="w-5 h-5 text-portal-azure" />
            Security Event Explorer
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Search, filter, inspect and export structured cloud telemetry events.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-white dark:bg-[#121927] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <a
            href={api.getExportUrl()}
            download
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-white dark:bg-[#121927] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSONL
          </a>
        </div>
      </div>

      <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
        <label htmlFor="originFilter" className="font-semibold">Dataset origin</label>
        <select id="originFilter" value={originFilter} onChange={e => {setOriginFilter(e.target.value); setPage(1);}}
          className="border dark:border-slate-700 rounded px-2 py-1.5 bg-white dark:bg-slate-900">
          <option value="all">All sources</option>
          <option value="synthetic">SynthoSec (synthetic)</option>
          <option value="real_aws">Real AWS CloudTrail</option>
          <option value="cloudloom">Legacy local simulation</option>
        </select>
        <span>Real and simulated data remain independently identifiable.</span>
      </div>
      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-lg p-3 shadow-subtle flex flex-wrap items-center justify-between gap-3">
        {/* Left search & status tabs */}
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[280px]">
          {/* Search box */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search action, user, IP, error code or event ID..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full h-8 pl-8 pr-3 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-portal-azure"
            />
          </div>

          {/* Status filter tabs */}
          <div className="flex bg-slate-100 dark:bg-slate-900 p-0.5 rounded border border-slate-200 dark:border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded font-medium transition-colors ${
                statusFilter === 'all'
                  ? 'bg-white dark:bg-[#1a2436] text-slate-900 dark:text-white shadow-sm font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              All ({events.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('review');
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded font-medium transition-colors ${
                statusFilter === 'review'
                  ? 'bg-white dark:bg-[#1a2436] text-rose-600 dark:text-rose-400 shadow-sm font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              Needs Review ({events.filter((e) => e.status === 'review').length})
            </button>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('informational');
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded font-medium transition-colors ${
                statusFilter === 'informational'
                  ? 'bg-white dark:bg-[#1a2436] text-emerald-600 dark:text-emerald-400 shadow-sm font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              Informational ({events.filter((e) => e.status === 'informational').length})
            </button>
          </div>
        </div>

        {/* Right filter options */}
        <div className="flex items-center gap-2">
          {/* Provider dropdown */}
          <select
            value={providerFilter}
            onChange={(e) => {
              setProviderFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 px-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 focus:outline-none"
          >
            <option value="all">All Providers</option>
            <option value="aws">AWS CloudTrail (Active)</option>
            <option value="azure" disabled>Azure Activity (Roadmap)</option>
            <option value="gcp" disabled>GCP Audit (Roadmap)</option>
          </select>

          {/* Column selector menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowColMenu(!showColMenu)}
              className="h-8 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-300 flex items-center gap-1.5 hover:bg-slate-50"
            >
              <Columns3 className="w-3.5 h-3.5" />
              Columns
            </button>

            {showColMenu && (
              <div className="absolute right-0 mt-1 w-44 bg-white dark:bg-[#121927] border border-slate-200 dark:border-slate-700 rounded shadow-elevation p-2 z-30 text-xs space-y-1">
                <label className="flex items-center gap-2 p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visibleColumns.time}
                    onChange={(e) => setVisibleColumns({ ...visibleColumns, time: e.target.checked })}
                  />
                  <span>Time</span>
                </label>
                <label className="flex items-center gap-2 p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visibleColumns.action}
                    onChange={(e) => setVisibleColumns({ ...visibleColumns, action: e.target.checked })}
                  />
                  <span>Action</span>
                </label>
                <label className="flex items-center gap-2 p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visibleColumns.user}
                    onChange={(e) => setVisibleColumns({ ...visibleColumns, user: e.target.checked })}
                  />
                  <span>User</span>
                </label>
                <label className="flex items-center gap-2 p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visibleColumns.regionSource}
                    onChange={(e) => setVisibleColumns({ ...visibleColumns, regionSource: e.target.checked })}
                  />
                  <span>Region & Source</span>
                </label>
                <label className="flex items-center gap-2 p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visibleColumns.ip}
                    onChange={(e) => setVisibleColumns({ ...visibleColumns, ip: e.target.checked })}
                  />
                  <span>Source IP</span>
                </label>
                <label className="flex items-center gap-2 p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visibleColumns.error}
                    onChange={(e) => setVisibleColumns({ ...visibleColumns, error: e.target.checked })}
                  />
                  <span>Error / Reason</span>
                </label>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Table */}
      <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-lg overflow-hidden shadow-subtle">
        {isLoading ? (
          <div className="p-12 text-center text-xs text-slate-400">Loading security events...</div>
        ) : filteredEvents.length === 0 ? (
          <EmptyState
            icon={FileSearch}
            title="No events match your criteria"
            description="Try modifying search keywords or switching status filter tabs. If no events have been created yet, launch Log Studio to synthesize a batch."
            actionLabel="Generate Events"
            onAction={() => window.location.assign('/log-studio')}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50/80 dark:bg-[#0e1626] border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[10px] tracking-wider select-none">
                <tr>
                  <th className="py-2.5 px-3">Status</th>
                  {visibleColumns.time && <th className="py-2.5 px-3">Time (UTC)</th>}
                  {visibleColumns.action && <th className="py-2.5 px-3">Event Action</th>}
                  {visibleColumns.user && <th className="py-2.5 px-3">Identity</th>}
                  {visibleColumns.regionSource && <th className="py-2.5 px-3">Source & Region</th>}
                  {visibleColumns.ip && <th className="py-2.5 px-3">Source IP</th>}
                  {visibleColumns.error && <th className="py-2.5 px-3">Security Rationale</th>}
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {paginatedEvents.map((item) => {
                  const evt = item.event;
                  return (
                    <tr
                      key={evt.eventID}
                      onClick={() => setSelectedEvent(item)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-3">
                        <StatusBadge status={item.status} />
                      </td>
                      {visibleColumns.time && (
                        <td className="py-2.5 px-3 text-slate-500 font-mono text-[11px]">
                          {new Date(evt.eventTime).toLocaleTimeString([], { hour12: false })}{' '}
                          <span className="text-[10px] text-slate-400">UTC</span>
                        </td>
                      )}
                      {visibleColumns.action && (
                        <td className="py-2.5 px-3">
                          <span className="font-mono font-medium text-slate-900 dark:text-sky-300 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                            {evt.eventName}
                          </span>
                        </td>
                      )}
                      {visibleColumns.user && (
                        <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-300">
                          {evt.userIdentity?.userName || 'anonymous'}{' '}
                          <span className="text-slate-400 text-[10px]">({evt.userIdentity?.type})</span>
                        </td>
                      )}
                      {visibleColumns.regionSource && (
                        <td className="py-2.5 px-3 text-slate-500">
                          {evt.awsRegion} · {evt.eventSource}
                        </td>
                      )}
                      {visibleColumns.ip && (
                        <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-400">
                          {evt.sourceIPAddress}
                        </td>
                      )}
                      {visibleColumns.error && (
                        <td className="py-2.5 px-3">
                          {evt.errorCode ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                              {evt.errorCode}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[11px]">{item.reason}</span>
                          )}
                        </td>
                      )}
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedEvent(item);
                          }}
                          className="px-2 py-1 rounded text-xs text-portal-azure hover:bg-blue-50 dark:hover:bg-blue-950/50 font-medium"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        {filteredEvents.length > 0 && (
          <div className="px-4 py-3 bg-slate-50/60 dark:bg-[#0e1626] border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
            <div>
              Showing {(page - 1) * pageSize + 1} to{' '}
              {Math.min(page * pageSize, totalItems)} of {totalItems} events
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span>Rows:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300"
                >
                  <option value={15}>15</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={page === 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-2">
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Detail Slide-Over Drawer */}
      <Drawer
        isOpen={!!selectedEvent}
        onClose={() => setSelectedEvent(null)}
        title="Telemetry Event Inspector"
        subtitle={selectedEvent?.event.eventID}
      >
        {selectedEvent && (
          <div className="space-y-5">
            {/* Toggle Summary vs Raw JSON */}
            <div className="flex border-b border-slate-200 dark:border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setDrawerTab('summary')}
                className={`flex items-center gap-1.5 px-4 py-2 border-b-2 font-medium transition-colors ${
                  drawerTab === 'summary'
                    ? 'border-portal-azure text-portal-azure font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                Executive Summary
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab('raw')}
                className={`flex items-center gap-1.5 px-4 py-2 border-b-2 font-medium transition-colors ${
                  drawerTab === 'raw'
                    ? 'border-portal-azure text-portal-azure font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                Raw JSON Payload
              </button>
            </div>

            {/* SUMMARY TAB */}
            {drawerTab === 'summary' && (
              <div className="space-y-5">
                {/* Status Box */}
                <div
                  className={`p-4 rounded-md border text-xs space-y-1.5 ${
                    selectedEvent.status === 'review'
                      ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/60'
                      : 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                      {selectedEvent.status === 'review' ? (
                        <>
                          <ShieldAlert className="w-4 h-4 text-rose-600" />
                          Security Review Required
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4 text-emerald-600" />
                          Routine Benign Operation
                        </>
                      )}
                    </span>
                    <StatusBadge status={selectedEvent.status} />
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">
                    {selectedEvent.reason}
                  </p>
                  {selectedEvent.event.errorCode && (
                    <div className="mt-2 pt-2 border-t border-rose-200/60 dark:border-rose-900/40 text-[11px] text-slate-700 dark:text-slate-300">
                      <strong>Plain-English Security Context:</strong> An <code className="font-mono bg-rose-100 dark:bg-rose-900/40 px-1 py-0.5 rounded text-rose-800 dark:text-rose-300">AccessDenied</code> error indicates the requesting identity lacked policy permission for <code className="font-mono">{selectedEvent.event.eventName}</code>. This is normal during privilege boundary testing or misconfigured role assumptions, but warrants investigation if occurring in clusters across sensitive administrative actions.
                    </div>
                  )}
                </div>

                {/* Structured Metadata Grid */}
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Event Action</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {selectedEvent.event.eventName}
                    </span>
                  </div>

                  <div className="p-3 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Event Source</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {selectedEvent.event.eventSource}
                    </span>
                  </div>

                  <div className="p-3 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">User Identity</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {selectedEvent.event.userIdentity?.userName || 'anonymous'} ({selectedEvent.event.userIdentity?.type})
                    </span>
                  </div>

                  <div className="p-3 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Source IP & Region</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {selectedEvent.event.sourceIPAddress} · {selectedEvent.event.awsRegion}
                    </span>
                  </div>

                  <div className="p-3 rounded bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 col-span-2">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Dataset ID</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300 text-[11px]">
                      {selectedEvent.event.metadata?.dataset_id || '-'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* RAW JSON TAB */}
            {drawerTab === 'raw' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">
                    Provenance: {selectedEvent.event.metadata?.origin || 'unknown'}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(JSON.stringify(selectedEvent.event, null, 2))}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 font-medium"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy JSON'}
                  </button>
                </div>

                <pre className="p-4 rounded-md bg-slate-900 text-slate-200 font-mono text-[11px] leading-relaxed overflow-x-auto max-h-[460px]">
                  {JSON.stringify(selectedEvent.event, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
};
