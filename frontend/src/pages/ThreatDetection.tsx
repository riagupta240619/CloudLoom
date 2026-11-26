import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { 
  ShieldAlert, 
  AlertTriangle, 
  CheckCircle2, 
  Info, 
  ArrowRight, 
  FileSearch, 
  ExternalLink,
  ShieldCheck,
  Lock,
  Search
} from 'lucide-react';
import { api } from '../api/client';
import { useNavigate } from 'react-router-dom';
import { StatusBadge } from '../components/common/StatusBadge';
import { Drawer } from '../components/common/Drawer';
import { EventItem } from '../types';

export const ThreatDetection: React.FC = () => {
  const navigate = useNavigate();
  const [selectedAnomaly, setSelectedAnomaly] = useState<EventItem | null>(null);

  const { data: events = [], isLoading } = useQuery({
    queryKey: ['events'],
    queryFn: api.getEvents,
  });

  const reviewEvents = events.filter((e) => e.status === 'review');

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-[#1e2a3d]">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-rose-500" />
            Threat Detection & Anomaly Review
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Investigate access violations, permission boundaries, and audit anomalies requiring defensive triage.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/log-studio')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-portal-azure hover:bg-portal-azureHover text-white shadow-sm"
        >
          Synthesize Attack Scenarios
        </button>
      </div>

      {/* Detection Philosophy Guide */}
      <div className="p-4 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 text-xs space-y-1.5">
        <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-300">
          <Info className="w-4 h-4 text-amber-600 shrink-0" />
          <span>SOC Analyst Note: Triaging AccessDenied Events</span>
        </div>
        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
          CloudLoom does not blindly mark every rejected call as an active hostile attacker. An <code className="font-mono bg-amber-100 dark:bg-amber-900/40 px-1 py-0.5 rounded text-amber-800 dark:text-amber-300">AccessDenied</code> error code signifies that an identity lacked sufficient IAM permissions. Distinguish between <strong>benign permission bugs</strong> (a developer forgetting an IAM policy) and <strong>hostile reconnaissance</strong> (repeated unauthorized calls across multiple administrative services).
        </p>
      </div>

      {/* Detection Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927]">
          <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">Events Flagged For Review</span>
          <div className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1">{reviewEvents.length}</div>
          <span className="text-[11px] text-slate-400">Policy violations & rejected calls</span>
        </div>

        <div className="p-4 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927]">
          <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">Detection Strategy</span>
          <div className="text-base font-bold text-slate-900 dark:text-white mt-1">Error Code Boundary Matching</div>
          <span className="text-[11px] text-slate-400">Deterministic per-event classification</span>
        </div>

        <div className="p-4 rounded-lg border border-slate-200 dark:border-[#223049] bg-white dark:bg-[#121927]">
          <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">Automated Defensive Guidance</span>
          <div className="text-base font-bold text-emerald-600 dark:text-emerald-400 mt-1">Available for all items</div>
          <span className="text-[11px] text-slate-400">Includes IAM mitigation steps</span>
        </div>
      </div>

      {/* Flagged Events List */}
      <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-lg overflow-hidden shadow-subtle">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Events Requiring Investigation ({reviewEvents.length})</h2>
          <span className="text-xs text-slate-500">Sorted by newest first</span>
        </div>

        {isLoading ? (
          <div className="p-12 text-center text-xs text-slate-400">Loading detection records...</div>
        ) : reviewEvents.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-400 space-y-2">
            <ShieldCheck className="w-8 h-8 text-emerald-500 mx-auto" />
            <div className="font-semibold text-slate-700 dark:text-slate-300">Clean Baseline — No Pending Review Events</div>
            <p className="max-w-md mx-auto text-slate-500">
              All processed telemetry records represent routine authorized activity. You can simulate anomalies in Log Studio to test detection rules.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {reviewEvents.map((item, idx) => (
              <div
                key={item.event.eventID || idx}
                onClick={() => setSelectedAnomaly(item)}
                className="p-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <StatusBadge status="review" />
                    <span className="font-mono font-bold text-xs text-slate-900 dark:text-white">
                      {item.event.eventName}
                    </span>
                    <span className="text-[11px] font-mono text-rose-600 bg-rose-50 dark:bg-rose-950/60 px-1.5 py-0.5 rounded border border-rose-200 dark:border-rose-900">
                      {item.event.errorCode}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    <strong>Detection reason:</strong> {item.reason}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    Identity: {item.event.userIdentity?.userName} · Source: {item.event.sourceIPAddress} · Region: {item.event.awsRegion}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs text-portal-azure font-medium hover:underline flex items-center gap-1">
                    Review Triage <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Investigation Drawer */}
      <Drawer
        isOpen={!!selectedAnomaly}
        onClose={() => setSelectedAnomaly(null)}
        title="Threat Analysis & Recommended Defenses"
        subtitle={selectedAnomaly?.event.eventID}
      >
        {selectedAnomaly && (
          <div className="space-y-5 text-xs">
            {/* Detection Summary Box */}
            <div className="p-4 rounded-md bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900 space-y-2">
              <span className="font-bold text-rose-800 dark:text-rose-300 uppercase text-[10px] tracking-wider block">
                Detection Findings
              </span>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Attempted call to <code className="font-mono">{selectedAnomaly.event.eventName}</code> was blocked by cloud policy.
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                The requesting identity <code className="font-mono font-semibold">{selectedAnomaly.event.userIdentity?.userName}</code> received an <code className="font-mono text-rose-600 dark:text-rose-400 font-bold">{selectedAnomaly.event.errorCode}</code> response.
              </p>
            </div>

            {/* Recommended Defensive Actions */}
            <div className="p-4 rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
              <h3 className="text-xs font-bold uppercase text-slate-700 dark:text-slate-300 tracking-wider flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-blue-500" />
                Recommended Defensive Actions (SecOps Playbook)
              </h3>
              <ol className="list-decimal pl-4 space-y-2 text-slate-600 dark:text-slate-300">
                <li>
                  <strong>Verify Identity Intent:</strong> Check whether <code className="font-mono text-slate-800 dark:text-slate-200">{selectedAnomaly.event.userIdentity?.userName}</code> is an authorized engineer or automated CI/CD pipeline expected to call <code className="font-mono">{selectedAnomaly.event.eventName}</code>.
                </li>
                <li>
                  <strong>Audit IAM Policy:</strong> If this action was legitimate, verify whether least-privilege policies need an updated statement granting permission for this specific resource ARN.
                </li>
                <li>
                  <strong>Check Source IP:</strong> Verify whether <code className="font-mono text-slate-800 dark:text-slate-200">{selectedAnomaly.event.sourceIPAddress}</code> originates from your corporate VPN, approved cloud VPC, or an unexpected external network.
                </li>
                <li>
                  <strong>Correlation Check:</strong> Check whether the same identity triggered additional failures across other AWS services within a short window.
                </li>
              </ol>
            </div>

            {/* Raw JSON */}
            <div>
              <span className="text-[11px] font-bold uppercase text-slate-400 block mb-1">
                Full Technical Event Record
              </span>
              <pre className="p-3 rounded bg-slate-900 text-slate-200 font-mono text-[11px] overflow-x-auto max-h-60">
                {JSON.stringify(selectedAnomaly.event, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
