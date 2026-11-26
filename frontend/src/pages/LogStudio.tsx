import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  SlidersHorizontal, 
  Check, 
  Cloud, 
  Layers, 
  Settings2, 
  Eye, 
  Sparkles, 
  ArrowRight, 
  ArrowLeft,
  AlertCircle,
  FileCheck2,
  Lock,
  Cpu,
  Bot,
  BrainCircuit,
  Download
} from 'lucide-react';
import { api } from '../api/client';
import { useQueryClient } from '@tanstack/react-query';

export const LogStudio: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [currentStep, setCurrentStep] = useState(1);
  const [engine, setEngine] = useState<'scenario' | 'rule'>('scenario');
  const [provider, setProvider] = useState<'aws' | 'azure' | 'gcp'>('aws');
  const [scenario, setScenario] = useState<'routine' | 'denied'>('routine');
  const [count, setCount] = useState<number>(20);

  const [isGenerating, setIsGenerating] = useState(false);
  const [generationResult, setGenerationResult] = useState<{ dataset_id: string; count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const steps = [
    { number: 1, label: 'Engine' },
    { number: 2, label: 'Cloud Provider' },
    { number: 3, label: 'Scenario' },
    { number: 4, label: 'Parameters' },
    { number: 5, label: 'Preview' },
    { number: 6, label: 'Review' },
  ];

  const handleGenerate = async () => {
    setIsGenerating(true);
    setError(null);
    try {
      const res = await api.generateEvents({ count, scenario });
      setGenerationResult(res);
      queryClient.invalidateQueries({ queryKey: ['stats'] });
      queryClient.invalidateQueries({ queryKey: ['events'] });
      setCurrentStep(6);
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Failed to generate telemetry records');
      }
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="pb-3 border-b border-slate-200 dark:border-[#1e2a3d]">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <SlidersHorizontal className="w-5 h-5 text-portal-azure" />
          Synthetic Log Studio
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Guided 6-step wizard to model, configure, and generate enterprise-grade synthetic security telemetry.
        </p>
      </div>

      {/* Step Progress Bar */}
      <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-lg p-4 shadow-subtle">
        <div className="flex items-center justify-between relative">
          <div className="absolute left-6 right-6 top-1/2 -translate-y-1/2 h-0.5 bg-slate-200 dark:bg-slate-800 -z-0" />
          {steps.map((s) => {
            const isCompleted = currentStep > s.number;
            const isCurrent = currentStep === s.number;

            return (
              <div key={s.number} className="flex flex-col items-center relative z-10">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                    isCompleted
                      ? 'bg-emerald-600 text-white'
                      : isCurrent
                      ? 'bg-portal-azure text-white ring-4 ring-blue-100 dark:ring-blue-950'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {isCompleted ? <Check className="w-4 h-4" /> : s.number}
                </div>
                <span
                  className={`mt-1.5 text-[11px] font-medium ${
                    isCurrent
                      ? 'text-portal-azure font-semibold'
                      : isCompleted
                      ? 'text-slate-800 dark:text-slate-200'
                      : 'text-slate-400'
                  }`}
                >
                  {s.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Step Content Card */}
      <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-lg p-6 shadow-subtle min-h-[380px] flex flex-col justify-between">
        {error && (
          <div className="mb-4 p-3 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* STEP 1: Generation Engine */}
        {currentStep === 1 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Step 1: Select Generation Engine</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Choose the telemetry synthesis engine. Unsupported engines are clearly marked.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Implemented: Scenario */}
              <label
                onClick={() => setEngine('scenario')}
                className={`p-4 rounded-md border cursor-pointer transition-all flex flex-col justify-between ${
                  engine === 'scenario'
                    ? 'border-portal-azure bg-blue-50/50 dark:bg-blue-950/20 ring-1 ring-portal-azure'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-portal-azure" />
                      Scenario-Based Generator
                    </span>
                    <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      Live
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Generates realistic audit sequences for predefined security contexts (e.g. routine IAM audit vs denied request anomalies).
                  </p>
                </div>
              </label>

              {/* Implemented: Rule-based */}
              <label
                onClick={() => setEngine('rule')}
                className={`p-4 rounded-md border cursor-pointer transition-all flex flex-col justify-between ${
                  engine === 'rule'
                    ? 'border-portal-azure bg-blue-50/50 dark:bg-blue-950/20 ring-1 ring-portal-azure'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-portal-azure" />
                      Rule-Based Engine
                    </span>
                    <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      Live
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Strict deterministic synthesis enforcing CloudTrail schema specifications and cryptographic event UUIDs.
                  </p>
                </div>
              </label>

              {/* Planned: Machine Learning */}
              <div className="p-4 rounded-md border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 opacity-60 cursor-not-allowed">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <BrainCircuit className="w-4 h-4" />
                    ML Statistical Model
                  </span>
                  <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                    Roadmap
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Learned Markov chains & probability distributions from historical baseline traffic.
                </p>
              </div>

              {/* Planned: LLM Based */}
              <div className="p-4 rounded-md border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 opacity-60 cursor-not-allowed">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <Bot className="w-4 h-4" />
                    LLM Natural Language Generator
                  </span>
                  <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                    Roadmap
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Prompt-driven synthetic attack chains and APT campaign simulations.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: Cloud Provider */}
        {currentStep === 2 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Step 2: Select Cloud Provider / Source</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Specify the target audit log format and cloud provider schema.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* AWS CloudTrail - Live */}
              <label
                onClick={() => setProvider('aws')}
                className={`p-4 rounded-md border cursor-pointer transition-all flex flex-col justify-between ${
                  provider === 'aws'
                    ? 'border-portal-azure bg-blue-50/50 dark:bg-blue-950/20 ring-1 ring-portal-azure'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">AWS CloudTrail</span>
                    <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      Live
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    IAM, EC2, S3 audit event structure, ISO-8601 timestamps and user identity blocks.
                  </p>
                </div>
              </label>

              {/* Azure Activity Logs - Roadmap */}
              <div className="p-4 rounded-md border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 opacity-60 cursor-not-allowed">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-semibold text-slate-600 dark:text-slate-400">Azure Activity Logs</span>
                  <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                    Roadmap
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Microsoft Entra ID & Azure Resource Manager audit schemas.
                </p>
              </div>

              {/* GCP Audit - Roadmap */}
              <div className="p-4 rounded-md border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 opacity-60 cursor-not-allowed">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-semibold text-slate-600 dark:text-slate-400">GCP Cloud Audit</span>
                  <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                    Roadmap
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Google Cloud Platform Admin Activity and Data Access telemetry.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: Scenario Selection */}
        {currentStep === 3 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Step 3: Select Security Scenario</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Choose the behavioral pattern to synthesize. All records are safe fixtures with zero real attacks.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label
                onClick={() => setScenario('routine')}
                className={`p-4 rounded-md border cursor-pointer transition-all flex flex-col justify-between ${
                  scenario === 'routine'
                    ? 'border-emerald-500 bg-emerald-50/30 dark:bg-emerald-950/20 ring-1 ring-emerald-500'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                      Routine Audit Baseline
                    </span>
                    <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      Informational
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Standard authorized IAM operations (<code className="font-mono text-emerald-700 dark:text-emerald-300">iam:GetUser</code>). Simulates routine service discovery and health checks by legitimate microservices.
                  </p>
                </div>
                <div className="mt-3 text-[11px] text-slate-500 font-mono">
                  ErrorCode: None · Status: 200 OK
                </div>
              </label>

              <label
                onClick={() => setScenario('denied')}
                className={`p-4 rounded-md border cursor-pointer transition-all flex flex-col justify-between ${
                  scenario === 'denied'
                    ? 'border-rose-500 bg-rose-50/30 dark:bg-rose-950/20 ring-1 ring-rose-500'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                      Denied Request Fixture
                    </span>
                    <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                      Needs Review
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Simulates unauthorized reconnaissance or privilege boundaries triggered by an identity (<code className="font-mono text-rose-700 dark:text-rose-300">AccessDenied</code>). Flagged for review.
                  </p>
                </div>
                <div className="mt-3 text-[11px] text-slate-500 font-mono">
                  ErrorCode: AccessDenied · Status: 403 Forbidden
                </div>
              </label>
            </div>
          </div>
        )}

        {/* STEP 4: Parameters */}
        {currentStep === 4 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Step 4: Configure Dataset Parameters</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Define the batch size and volume of synthetic events to generate (1 to 1000).
              </p>
            </div>

            <div className="max-w-md space-y-3">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Event Count
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={count}
                  onChange={(e) => setCount(Math.min(1000, Math.max(1, Number(e.target.value) || 1)))}
                  className="w-28 h-9 px-3 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 font-semibold focus:outline-none focus:border-portal-azure"
                />
                <div className="flex gap-1.5">
                  {[10, 25, 50, 100, 250].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setCount(num)}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded border transition-colors ${
                        count === num
                          ? 'bg-portal-azure text-white border-portal-azure'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      +{num}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Records are instantly created in your local SQLite store and assigned a unique dataset ID.
              </p>
            </div>
          </div>
        )}

        {/* STEP 5: Preview Configuration */}
        {currentStep === 5 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Step 5: Preview Configuration</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Verify parameters before executing synthetic generation.
              </p>
            </div>

            <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Engine</span>
                  <span className="font-semibold text-slate-900 dark:text-white capitalize">{engine} Engine</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Provider</span>
                  <span className="font-semibold text-slate-900 dark:text-white uppercase">{provider} CloudTrail</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Scenario</span>
                  <span className="font-semibold text-slate-900 dark:text-white capitalize">{scenario} Fixture</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Batch Size</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{count} events</span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                <strong>Simulated Output Sample:</strong>
                <pre className="mt-1.5 p-3 rounded bg-slate-900 text-sky-300 text-[11px] font-mono overflow-x-auto">
{JSON.stringify(
  {
    eventID: 'c8e44b82-58e1-4561-9c60-843818e38f92',
    eventTime: new Date().toISOString(),
    eventSource: 'iam.amazonaws.com',
    eventName: 'GetUser',
    awsRegion: 'ap-south-1',
    sourceIPAddress: '192.0.2.10',
    userIdentity: { type: 'IAMUser', userName: 'demo' },
    ...(scenario === 'denied' ? { errorCode: 'AccessDenied' } : {}),
    metadata: { origin: 'cloudloom', synthetic: true, dataset_id: '<generated-guid>' }
  },
  null,
  2
)}
                </pre>
              </div>
            </div>
          </div>
        )}

        {/* STEP 6: Review & Results */}
        {currentStep === 6 && generationResult && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center">
                <FileCheck2 className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Telemetry Generation Successful</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Created {generationResult.count} synthetic records in local database.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-md bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Dataset Identifier:</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">{generationResult.dataset_id}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Total Records:</span>
                <span className="font-semibold text-slate-900 dark:text-white">{generationResult.count}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Scenario Applied:</span>
                <span className="font-semibold text-slate-900 dark:text-white capitalize">{scenario}</span>
              </div>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('/event-explorer')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded text-xs font-semibold bg-portal-azure hover:bg-portal-azureHover text-white shadow-sm"
              >
                Inspect in Event Explorer <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <a
                href={api.getExportUrl()}
                download
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200"
              >
                <Download className="w-3.5 h-3.5" />
                Export JSONL
              </a>
              <button
                type="button"
                onClick={() => {
                  setCurrentStep(1);
                  setGenerationResult(null);
                }}
                className="px-3 py-2 text-xs text-slate-500 hover:underline"
              >
                Generate Another Batch
              </button>
            </div>
          </div>
        )}

        {/* Wizard Footer Controls */}
        <div className="pt-4 mt-6 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
          {currentStep > 1 && currentStep < 6 ? (
            <button
              type="button"
              onClick={() => setCurrentStep((prev) => prev - 1)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back
            </button>
          ) : <div />}

          {currentStep < 5 && (
            <button
              type="button"
              onClick={() => setCurrentStep((prev) => prev + 1)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded text-xs font-semibold bg-portal-azure hover:bg-portal-azureHover text-white"
            >
              Next <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          {currentStep === 5 && (
            <button
              type="button"
              disabled={isGenerating}
              onClick={handleGenerate}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              {isGenerating ? 'Synthesizing...' : 'Execute Generation'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
