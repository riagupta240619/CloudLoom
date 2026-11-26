import React from 'react';
import { Settings as SettingsIcon, Sun, Moon, Shield, Info } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

export const Settings: React.FC = () => {
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="pb-3 border-b border-slate-200 dark:border-[#1e2a3d]">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <SettingsIcon className="w-5 h-5 text-portal-azure" />
          Portal Settings & Preferences
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Configure appearance, local lab parameters, and display options.
        </p>
      </div>

      <div className="bg-white dark:bg-[#121927] border border-slate-200 dark:border-[#223049] rounded-lg p-5 shadow-subtle space-y-6 text-xs">
        {/* Appearance */}
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-1">Appearance</h2>
          <p className="text-slate-500 mb-3">Choose how CloudLoom looks to you.</p>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-2 px-4 py-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white font-medium hover:bg-slate-100"
            >
              {theme === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              <span>Current Theme: {theme === 'dark' ? 'Dark Mode (Microsoft Entra Dark)' : 'Light Mode (Enterprise Neutral)'}</span>
            </button>
          </div>
        </div>

        <hr className="border-slate-100 dark:border-slate-800" />

        {/* Local Security Guardrails */}
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-1">Local Security Guardrails</h2>
          <p className="text-slate-500 mb-3">Safety enforcement rules for synthetic simulations.</p>

          <div className="space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" checked readOnly className="mt-0.5 rounded text-portal-azure" />
              <div>
                <span className="font-semibold text-slate-800 dark:text-slate-200 block">Strict Synthetic Isolation</span>
                <span className="text-slate-500">Prevent any background attempts to communicate with real AWS STS or CloudTrail endpoints.</span>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" checked readOnly className="mt-0.5 rounded text-portal-azure" />
              <div>
                <span className="font-semibold text-slate-800 dark:text-slate-200 block">Progressive Disclosure for Beginners</span>
                <span className="text-slate-500">Display human-friendly plain English explanations alongside technical JSON payloads.</span>
              </div>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
