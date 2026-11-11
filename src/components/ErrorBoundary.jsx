import React from 'react';
import { downloadBackup, downloadRawBackup } from '../utils/backup';
import { readSetting, lastWorkspace } from '../utils/storage';
import { SCHEMA_VERSION, createPlannerRepository } from '../context/PlannerContext';
import { resetStoredWorkspace } from '../utils/workspaceLease';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, confirmReset: false, resetMessage: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950 p-6">
        <div className="max-w-md w-full bg-white dark:bg-gray-900 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-800 p-8 text-center">
          <div className="w-12 h-12 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-red-500">
              <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </div>
          <h1 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">Something went wrong</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-6 font-mono break-all">
            {this.state.error?.message ?? 'An unexpected error occurred.'}
          </p>
          <div className="flex flex-col gap-3">
            {lastWorkspace() && (
              <button onClick={() => downloadBackup(lastWorkspace(), SCHEMA_VERSION)} className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-xl">Export last in-memory workspace</button>
            )}
            <button onClick={async () => {
              const repository = createPlannerRepository();
              try {
                const value = await repository.read();
                if (value.wrapper) downloadBackup(value.wrapper.state, value.wrapper.version);
                else this.setState({ resetMessage: 'Canonical data could not be read. Export stored recovery data instead.' });
              } catch { this.setState({ resetMessage: 'Transactional storage is unavailable. Your last in-memory export remains available.' }); }
              finally { await repository.close(); }
            }} className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-xl">Export saved workspace</button>
            <button onClick={async () => {
              const repository = createPlannerRepository();
              try { downloadRawBackup(JSON.stringify(await repository.exportStored(), null, 2)); }
              catch { this.setState({ resetMessage: 'Transactional storage is unavailable. Export last in-memory or legacy raw data.' }); }
              finally { await repository.close(); }
            }} className="w-full py-2.5 px-4 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 text-sm font-medium rounded-xl border border-gray-200 dark:border-gray-700">Export stored recovery data</button>
            <button
              onClick={() => window.location.reload()}
              className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-xl transition-colors"
            >
              Reload
            </button>
            <button
              onClick={() => {
                const raw = readSetting('planner_v1') ?? readSetting('planner_v1_backup_unreadable');
                if (raw === null) this.setState({ resetMessage: 'Stored data is unavailable. Reload to retry storage access; nothing has been discarded.' });
                else downloadRawBackup(raw);
              }}
              className="w-full py-2.5 px-4 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 text-sm font-medium rounded-xl border border-gray-200 dark:border-gray-700"
            >
              Export legacy raw data
            </button>
            <button
              onClick={() => this.setState({ confirmReset: true })}
              className="w-full py-2.5 px-4 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-red-600 dark:text-red-400 text-sm font-medium rounded-xl border border-gray-200 dark:border-gray-700 transition-colors"
            >
              Reset app data
            </button>
            {this.state.confirmReset && (
              <div role="alert" className="text-sm text-gray-700 dark:text-gray-200 border border-red-300 dark:border-red-700 rounded-xl p-3">
                <p>Reset replaces the current workspace and preserves stored recovery copies. Export your saved or raw recovery data first. Continue?</p>
                <button onClick={async () => {
                  const result = await resetStoredWorkspace(undefined, createPlannerRepository);
                  if (result.ok) window.location.reload();
                  else this.setState({ resetMessage: result.reason, confirmReset: false });
                }} className="mt-3 mr-4 font-semibold text-red-700 dark:text-red-400 underline">Confirm reset workspace</button>
                <button onClick={() => this.setState({ confirmReset: false })} className="font-semibold underline">Cancel reset</button>
              </div>
            )}
            {this.state.resetMessage && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{this.state.resetMessage}</p>}
          </div>
        </div>
      </div>
    );
  }
}
