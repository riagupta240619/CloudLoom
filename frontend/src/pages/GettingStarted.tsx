import React, { useState } from 'react';
import { 
  BookOpen, 
  Search, 
  ShieldCheck, 
  Sparkles, 
  SlidersHorizontal, 
  FileSearch, 
  Layers, 
  HelpCircle,
  ExternalLink,
  ChevronRight,
  Info
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { GlossaryTerm } from '../types';

const GLOSSARY_TERMS: GlossaryTerm[] = [
  {
    term: 'Synthetic Telemetry',
    category: 'Security',
    shortDef: 'Computer-generated event logs simulating real systems without real-world risk or cost.',
    fullDef: 'Artificially generated audit events that mimic the structure, syntax, and semantics of genuine production cloud logs. CloudLoom produces synthetic AWS CloudTrail events so developers and security engineers can test SOC alerts, SIEM parsers, and incident pipelines without incurring AWS API bills or provisioning live cloud infrastructure.',
    plainEnglishExample: 'Like a flight simulator for pilots: security teams practice identifying threats on realistic fake data without crashing a real plane.',
  },
  {
    term: 'AccessDenied',
    category: 'IAM',
    shortDef: 'A standard authorization refusal indicating missing privileges, NOT necessarily a cyberattack.',
    fullDef: 'An error response returned when an IAM user, service principal, or assumed role attempts to perform an action on a cloud resource without explicit authorization in their IAM policies. Beginners often misinterpret AccessDenied as a malicious hacking attempt; in production, >95% of AccessDenied errors are benign human typos, expired sessions, or least-privilege guardrails functioning as intended.',
    plainEnglishExample: 'Your office badge buzzer making a red beep when you accidentally try the door to the server room you do not have keycard access for.',
  },
  {
    term: 'AWS CloudTrail',
    category: 'Cloud',
    shortDef: 'Amazon Web Services audit log recording every API call made in an account.',
    fullDef: 'A managed auditing service that logs every identity action, console login, SDK call, and CLI command across AWS accounts. Records include who called the API (userIdentity), what they called (eventName), when (eventTime), from where (sourceIPAddress), and whether it succeeded or failed.',
    plainEnglishExample: 'The building visitor sign-in book that logs every person who walked in and every door they accessed.',
  },
  {
    term: 'SIEM & XDR',
    category: 'Security',
    shortDef: 'Security Information and Event Management / Extended Detection and Response.',
    fullDef: 'Enterprise platforms (such as Microsoft Sentinel, Microsoft Defender XDR, Splunk, Elastic, Wazuh) that collect audit logs from thousands of endpoints, servers, and cloud accounts to detect correlated attacks across an entire organization.',
    plainEnglishExample: 'The central security control room monitoring hundreds of CCTV cameras simultaneously for coordinated intruders.',
  },
  {
    term: 'Air-Gapped / Local Isolation',
    category: 'Security',
    shortDef: 'Operating completely locally with zero connections to public cloud credentials.',
    fullDef: 'A security practice where sensitive software or simulations are executed in an isolated network environment with no outbound or inbound connections to live production cloud providers, ensuring test data cannot leak and live resources cannot be accidentally altered.',
    plainEnglishExample: 'Running on airplane mode: safe from outside interference and impossible to accidentally charge a credit card.',
  },
  {
    term: 'User Identity (IAMUser)',
    category: 'IAM',
    shortDef: 'The digital credentials and username associated with a cloud request.',
    fullDef: 'In AWS IAM, an IAM User represents a human person or application service with distinct long-term credentials (access keys or password) that grants permissions to invoke cloud APIs.',
    plainEnglishExample: 'Your personal company login username and badge number.',
  },
];

export const GettingStarted: React.FC = () => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  const filteredGlossary = GLOSSARY_TERMS.filter((item) => {
    const matchesCategory = selectedCategory === 'All' || item.category === selectedCategory;
    const q = search.toLowerCase();
    const matchesSearch =
      item.term.toLowerCase().includes(q) ||
      item.shortDef.toLowerCase().includes(q) ||
      item.fullDef.toLowerCase().includes(q) ||
      item.plainEnglishExample.toLowerCase().includes(q);
    return matchesCategory && matchesSearch;
  });

  const categories = ['All', 'Security', 'IAM', 'Cloud'];

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Hero Welcome */}
      <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-lg p-6 shadow-subtle">
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-portal-azure shrink-0">
            <BookOpen className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                Getting Started with CloudLoom
              </h1>
              <span className="text-xs px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-medium">
                Beginner Friendly
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
              Welcome to CloudLoom — an enterprise cloud security telemetry laboratory. CloudLoom allows you to safely generate, explore, and analyze cloud audit logs (like AWS CloudTrail) without spending money on cloud bills, needing AWS credentials, or risking production environments.
            </p>
          </div>
        </div>

        {/* 3 Step Onboarding Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6 pt-6 border-t border-slate-100 dark:border-slate-800">
          <div className="p-4 rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
            <div className="space-y-2">
              <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">
                1
              </span>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Generate Telemetry</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Use Log Studio to simulate benign routine calls or denied authorization scenarios.
              </p>
            </div>
            <Link
              to="/log-studio"
              className="mt-4 text-xs font-semibold text-portal-azure hover:underline inline-flex items-center gap-1"
            >
              Open Log Studio <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="p-4 rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
            <div className="space-y-2">
              <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">
                2
              </span>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Explore Events</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Search, filter by user or IP, and inspect both human-friendly summaries and raw JSON logs.
              </p>
            </div>
            <Link
              to="/event-explorer"
              className="mt-4 text-xs font-semibold text-portal-azure hover:underline inline-flex items-center gap-1"
            >
              Open Event Explorer <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="p-4 rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
            <div className="space-y-2">
              <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">
                3
              </span>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Investigate Threats</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Review detection rationale, understand why an event was flagged, and review recommended defenses.
              </p>
            </div>
            <Link
              to="/threat-detection"
              className="mt-4 text-xs font-semibold text-portal-azure hover:underline inline-flex items-center gap-1"
            >
              Open Threat Detection <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* Security Principles & Plain-English Clarifications */}
      <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-lg p-6 shadow-subtle space-y-4">
        <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Info className="w-4 h-4 text-blue-500" />
          Key Cybersecurity Principles for Beginners
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-3.5 rounded border border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 space-y-1.5">
            <div className="font-semibold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
              <span>Why AccessDenied is not always an attack</span>
            </div>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              When an IAM identity receives an <code className="bg-amber-100 dark:bg-amber-900/50 px-1 py-0.5 rounded font-mono">AccessDenied</code> error code, it simply means their request was rejected by cloud policy. In enterprise operations, this occurs constantly due to expired credentials, typos, or security guardrails. CloudLoom flags them for review without falsely labeling them as confirmed hostile breaches.
            </p>
          </div>

          <div className="p-3.5 rounded border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20 space-y-1.5">
            <div className="font-semibold text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
              <span>Safe Synthetic Isolation Guarantee</span>
            </div>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              CloudLoom generates test records completely locally in SQLite. It never reaches out to genuine AWS/Azure credentials, executes zero cloud attacks, and costs zero dollars. You can safely simulate thousands of audit events without affecting any production system.
            </p>
          </div>
        </div>
      </div>

      {/* Interactive Searchable Security Glossary */}
      <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-lg p-6 shadow-subtle space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-portal-azure" />
              Cloud Security & Telemetry Glossary
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Clear, plain-English explanations of cloud audit terms without gatekeeping jargon.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search glossary terms..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-8 pl-8 pr-3 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-portal-azure"
              />
            </div>
          </div>
        </div>

        {/* Category Pills */}
        <div className="flex gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                selectedCategory === cat
                  ? 'bg-portal-azure text-white font-semibold'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Terms List */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          {filteredGlossary.map((term) => (
            <div
              key={term.term}
              className="p-4 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 space-y-2 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900 dark:text-white">{term.term}</span>
                <span className="text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                  {term.category}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{term.fullDef}</p>
              <div className="p-2.5 rounded bg-blue-50/60 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/40 text-[11px] text-blue-900 dark:text-sky-300">
                <span className="font-semibold">Plain-English analogy:</span> {term.plainEnglishExample}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
