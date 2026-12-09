import { useState, useEffect, type FC, type FormEvent } from 'react';
import {
  X,
  Settings as SettingsIcon,
  HelpCircle,
  AlertTriangle,
  Download,
  Upload,
  FileText,
  Clock,
  ShieldCheck,
  Link2,
  Plus,
  Trash2,
  HardDrive,
  Cloud,
  ArrowRightLeft,
  Check,
  Sparkles,
  Copy,
  Eye,
  EyeOff
} from 'lucide-react';
import { auth } from './firebase';
import type { User, Project, Task, Checklist, UserPreferences } from './types';
import type { ImportTargetOptions } from './useCheckmateData';
import UserAvatar from './UserAvatar';

interface SettingsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  user: User;
  projects: Project[];
  checklists: Checklist[];
  tasks: Task[];
  preferences: UserPreferences;
  onUpdatePreferences: (updates: Partial<UserPreferences>) => Promise<void>;
  onDeleteData: () => void;
  onResetOnboarding: () => void;
  onImportRawText: (text: string, target: ImportTargetOptions) => Promise<string | undefined>;
  onMigrateLocalToCloud: () => Promise<void>;
  onMigrateCloudToLocal: () => Promise<void>;
}

interface ExportedTaskNode {
  text: string;
  completed: boolean;
  priority: string;
  dueDate: Date | null;
  completedAt: Date | null;
  snoozedUntil: Date | null;
  isWaiting: boolean;
  links: NonNullable<Task['links']>;
  subtasks: ExportedTaskNode[];
}

interface SaveFilePickerWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<{
    createWritable: () => Promise<{
      write: (data: string) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

const CONFIRM_PHRASE = 'MOVE TO LOCAL';

const SettingsDialog: FC<SettingsDialogProps> = ({
  isOpen,
  onClose,
  user,
  projects,
  checklists,
  tasks,
  preferences,
  onUpdatePreferences,
  onDeleteData,
  onResetOnboarding,
  onImportRawText,
  onMigrateLocalToCloud,
  onMigrateCloudToLocal
}) => {
  // Bulk Import State (#3)
  const [importMode, setImportMode] = useState<'existing' | 'new'>('existing');
  const [importText, setImportText] = useState('');
  const [importProjectName, setImportProjectName] = useState('Bulk Import');
  const [importProjectId, setImportProjectId] = useState('');
  const [importChecklistId, setImportChecklistId] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Custom Link Prefixes State (#8)
  const [newPrefix, setNewPrefix] = useState('');
  const [newBaseUrl, setNewBaseUrl] = useState('');

  // Cloud <-> Local Migration State (#17)
  const [isMigrating, setIsMigrating] = useState(false);
  const [showCloudToLocalModal, setShowCloudToLocalModal] = useState(false);
  const [confirmTypedText, setConfirmTypedText] = useState('');

  // AI / MCP Sync State
  const [mcpReadOnly, setMcpReadOnly] = useState(false);
  const [mcpRunnerMode, setMcpRunnerMode] = useState<'npx' | 'local'>('npx');
  const [showMcpToken, setShowMcpToken] = useState(false);
  const [mcpCopied, setMcpCopied] = useState(false);

  // Keep selected project/checklist in sync
  useEffect(() => {
    if (projects.length > 0 && !projects.some(p => p.id === importProjectId)) {
      setImportProjectId(projects[0].id);
    }
  }, [projects, importProjectId]);

  const selectedProjectChecklists = checklists.filter(c => c.projectId === importProjectId);
  useEffect(() => {
    if (selectedProjectChecklists.length > 0 && !selectedProjectChecklists.some(c => c.id === importChecklistId)) {
      setImportChecklistId(selectedProjectChecklists[0].id);
    }
  }, [importProjectId, selectedProjectChecklists, importChecklistId]);

  useEffect(() => {
    if (!isOpen) {
      setStatusBanner(null);
      setShowCloudToLocalModal(false);
      setConfirmTypedText('');
      setShowMcpToken(false);
      setMcpCopied(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const flashBanner = (type: 'success' | 'error', message: string) => {
    setStatusBanner({ type, message });
    window.setTimeout(() => setStatusBanner(null), 4000);
  };

  // #13 Save As dialog using File System Access API with fallback
  const handleExport = async () => {
    const getTasksTree = (parentId: string | null, checklistId: string): ExportedTaskNode[] => {
      return tasks
        .filter(t => t.checklistId === checklistId && t.parentId === parentId)
        .sort((a, b) => a.order - b.order)
        .map(t => ({
          text: t.text,
          completed: t.completed,
          priority: t.priority || 'low',
          dueDate: t.dueDate || null,
          completedAt: t.completedAt || null,
          snoozedUntil: t.snoozedUntil || null,
          isWaiting: Boolean(t.isWaiting),
          links: t.links || [],
          subtasks: getTasksTree(t.id, checklistId)
        }));
    };

    const exportedProjects = projects.map(p => ({
      name: p.name,
      isInbox: !!p.isInbox,
      notes: p.notes || '',
      checklists: checklists
        .filter(c => c.projectId === p.id)
        .sort((a, b) => a.order - b.order)
        .map(c => ({
          name: c.name,
          tasks: getTasksTree(null, c.id)
        }))
    }));

    const exportData = {
      version: '2.0',
      exportDate: new Date().toISOString(),
      preferences,
      projects: exportedProjects
    };

    const jsonString = JSON.stringify(exportData, null, 2);
    const defaultFilename = `checkmate-backup-${new Date().toISOString().split('T')[0]}.json`;

    // Use native Save File Picker when available (Chrome/Edge desktop)
    const pickerWindow = window as SaveFilePickerWindow;
    if (pickerWindow.showSaveFilePicker) {
      try {
        const handle = await pickerWindow.showSaveFilePicker({
          suggestedName: defaultFilename,
          types: [
            {
              description: 'JSON Backup File',
              accept: { 'application/json': ['.json'] }
            }
          ]
        });
        const writable = await handle.createWritable();
        await writable.write(jsonString);
        await writable.close();
        flashBanner('success', 'Backup saved successfully.');
        return;
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return; // User cancelled Save dialog
        console.warn('SaveFilePicker failed, falling back to browser download:', err);
      }
    }

    // Fallback for browsers without showSaveFilePicker (Firefox, Safari, mobile)
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = defaultFilename;
    link.click();
    URL.revokeObjectURL(url);
    flashBanner('success', 'Backup downloaded.');
  };

  const handleImport = async () => {
    if (!importText.trim()) return;
    setIsImporting(true);
    try {
      if (importMode === 'existing') {
        if (!importProjectId || !importChecklistId) {
          flashBanner('error', 'Please select a target project and checklist.');
          return;
        }
        await onImportRawText(importText, {
          mode: 'existing',
          projectId: importProjectId,
          checklistId: importChecklistId
        });
      } else {
        await onImportRawText(importText, {
          mode: 'new',
          projectName: importProjectName
        });
      }
      setImportText('');
      setImportProjectName('Bulk Import');
      flashBanner('success', 'Tasks imported successfully!');
    } catch (err) {
      console.error(err);
      flashBanner('error', 'Import failed. Please try again.');
    } finally {
      setIsImporting(false);
    }
  };

  const handleAddLinkPrefix = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedPrefix = newPrefix.trim();
    const cleanedBase = newBaseUrl.trim();
    if (!cleanedPrefix || !cleanedBase) return;

    const schemeMatch = cleanedBase.match(/^([a-z][a-z0-9+.-]*):/i);
    if (schemeMatch && schemeMatch[1].toLowerCase() !== 'http' && schemeMatch[1].toLowerCase() !== 'https') {
      flashBanner('error', 'Target URL must use http:// or https://');
      return;
    }
    const normalizedBase = /^https?:\/\//i.test(cleanedBase) ? cleanedBase : `https://${cleanedBase}`;
    const existing = preferences.customLinkPrefixes || [];
    const filtered = existing.filter(p => p.prefix.toLowerCase() !== cleanedPrefix.toLowerCase());
    await onUpdatePreferences({
      customLinkPrefixes: [...filtered, { prefix: cleanedPrefix, baseUrl: normalizedBase }]
    });
    setNewPrefix('');
    setNewBaseUrl('');
    flashBanner('success', `Added link identifier "${cleanedPrefix}"`);
  };

  const handleRemoveLinkPrefix = async (prefixToRemove: string) => {
    const next = (preferences.customLinkPrefixes || []).filter(p => p.prefix !== prefixToRemove);
    await onUpdatePreferences({ customLinkPrefixes: next });
  };

  const handleLocalToCloudClick = async () => {
    setIsMigrating(true);
    try {
      await onMigrateLocalToCloud();
      onClose();
    } catch (err: unknown) {
      console.error(err);
      const message = err instanceof Error ? err.message : 'Cloud migration failed. Your local data is still intact.';
      flashBanner('error', message);
    } finally {
      setIsMigrating(false);
    }
  };

  const handleCloudToLocalConfirm = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmTypedText.trim().toUpperCase() !== CONFIRM_PHRASE) return;
    setIsMigrating(true);
    try {
      await onMigrateCloudToLocal();
      setShowCloudToLocalModal(false);
      setConfirmTypedText('');
      onClose();
    } catch (err: unknown) {
      console.error(err);
      const message = err instanceof Error ? err.message : 'Migration failed. Cloud data was not wiped.';
      flashBanner('error', message);
    } finally {
      setIsMigrating(false);
    }
  };

  const buildMcpConfigJson = (maskToken: boolean) => {
    const refreshToken = auth.currentUser?.refreshToken || '';
    const displayToken = !refreshToken
      ? '<sign-in-with-google-to-populate>'
      : maskToken
        ? `${refreshToken.slice(0, 6)}••••••••••••••••${refreshToken.slice(-4)}`
        : refreshToken;

    const serverConfig =
      mcpRunnerMode === 'npx'
        ? {
            command: 'npx',
            args: ['-y', 'checkmate-mcp'],
            env: {
              CHECKMATE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY || '<firebase-api-key>',
              CHECKMATE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID || '<firebase-project-id>',
              CHECKMATE_REFRESH_TOKEN: displayToken,
              CHECKMATE_READ_ONLY: String(mcpReadOnly),
            },
          }
        : {
            command: 'node',
            args: ['/path/to/Checkmate/mcp-server/dist/index.js'],
            env: {
              CHECKMATE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY || '<firebase-api-key>',
              CHECKMATE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID || '<firebase-project-id>',
              CHECKMATE_REFRESH_TOKEN: displayToken,
              CHECKMATE_READ_ONLY: String(mcpReadOnly),
            },
          };

    return JSON.stringify({ mcpServers: { checkmate: serverConfig } }, null, 2);
  };

  const handleCopyMcpConfig = async () => {
    try {
      await navigator.clipboard.writeText(buildMcpConfigJson(false));
      setMcpCopied(true);
      flashBanner('success', 'MCP configuration copied to clipboard!');
      window.setTimeout(() => setMcpCopied(false), 2500);
    } catch {
      flashBanner('error', 'Could not copy automatically — reveal and copy the snippet manually.');
    }
  };

  return (
    <div className="fixed inset-0 z-[600] flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-dialog-title"
        className="bg-white dark:bg-slate-900 w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 flex flex-col max-h-[90dvh]"
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-900/50 flex-shrink-0">
          <div className="flex items-center space-x-2 font-bold text-slate-800 dark:text-white">
            <SettingsIcon className="w-5 h-5 text-action-indigo" />
            <h2 id="settings-dialog-title">Settings</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 transition-colors"
            aria-label="Close settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status Toast Banner */}
        {statusBanner && (
          <div
            className={`px-5 py-2.5 text-xs font-bold flex items-center gap-2 ${
              statusBanner.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-b border-emerald-200 dark:border-emerald-800'
                : 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-b border-red-200 dark:border-red-800'
            }`}
          >
            {statusBanner.type === 'success' ? <Check className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            <span>{statusBanner.message}</span>
          </div>
        )}

        <div className="p-5 sm:p-6 space-y-7 overflow-y-auto custom-scrollbar">
          {/* Account & Storage Mode (#17) */}
          <section className="space-y-3">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Account &amp; Storage Mode</h3>
            <div className="flex items-center space-x-4 p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200/70 dark:border-slate-700/70">
              <UserAvatar user={user} size="lg" />
              <div className="flex-grow min-w-0">
                <div className="flex items-center gap-2">
                  <p className="font-bold text-slate-900 dark:text-white truncate text-sm">
                    {user.displayName || 'Local Workspace'}
                  </p>
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                      user.isLocal
                        ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300'
                        : 'bg-indigo-100 dark:bg-indigo-900/50 text-action-indigo'
                    }`}
                  >
                    {user.isLocal ? 'Local Only' : 'Cloud Sync'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  {user.isLocal ? 'Stored exclusively on this browser — zero server sync.' : user.email}
                </p>
              </div>
            </div>

            {user.isLocal ? (
              <div className="p-4 bg-indigo-50/60 dark:bg-indigo-950/20 rounded-xl border border-indigo-200/70 dark:border-indigo-800/40 space-y-3">
                <div className="flex items-start space-x-3">
                  <Cloud className="w-5 h-5 text-action-indigo flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-100">Move to Cloud Account</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Sign in with Google to migrate all your local projects, checklists, tasks, and notes to synced cloud storage.
                    </p>
                  </div>
                </div>
                <button
                  onClick={handleLocalToCloudClick}
                  disabled={isMigrating}
                  className="w-full flex items-center justify-center gap-2 py-2.5 bg-action-indigo hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all shadow-sm"
                >
                  <ArrowRightLeft className="w-4 h-4" />
                  <span>{isMigrating ? 'Migrating to Cloud...' : 'Sign in & Migrate Data to Cloud'}</span>
                </button>
              </div>
            ) : (
              <div className="p-4 bg-amber-50/60 dark:bg-amber-950/20 rounded-xl border border-amber-200/70 dark:border-amber-800/40 space-y-3">
                <div className="flex items-start space-x-3">
                  <HardDrive className="w-5 h-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-100">Switch to Local-Only Mode</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Download a full copy of your workspace to this device, permanently delete all your data from our servers, and switch to private offline mode.
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setShowCloudToLocalModal(true)}
                  className="w-full flex items-center justify-center gap-2 py-2 bg-white dark:bg-slate-900 hover:bg-amber-100/70 dark:hover:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700/60 text-xs font-bold rounded-xl transition-all"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>Move to Local-Only &amp; Wipe Server Data</span>
                </button>
              </div>
            )}
          </section>

          {/* AI & MCP Integration */}
          <section className="space-y-3">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">AI &amp; MCP Sync</h3>
            {user.isLocal ? (
              <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200/70 dark:border-slate-700/70 flex items-start space-x-3">
                <Sparkles className="w-4 h-4 text-slate-400 flex-shrink-0 mt-0.5" />
                <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
                  <p className="font-bold text-slate-700 dark:text-slate-200">Cloud Sync Required for AI / MCP</p>
                  <p>
                    Local-Only mode keeps all data locked inside this browser for privacy. Sign in &amp; migrate to Cloud above to connect CheckMate to AI tools like Antigravity, Claude Desktop, Cursor, or Gemini CLI.
                  </p>
                </div>
              </div>
            ) : (
              <div className="p-4 bg-indigo-50/40 dark:bg-indigo-950/15 rounded-xl border border-indigo-200/60 dark:border-indigo-800/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center space-x-2 text-indigo-700 dark:text-indigo-300">
                    <Sparkles className="w-4 h-4" />
                    <span className="text-sm font-bold">Connect AI Clients (MCP)</span>
                  </div>
                  <div className="flex items-center bg-white dark:bg-slate-900 rounded-lg p-0.5 border border-slate-200 dark:border-slate-700 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setMcpRunnerMode('npx')}
                      className={`px-2 py-1 rounded-md transition-colors ${
                        mcpRunnerMode === 'npx' ? 'bg-action-indigo text-white' : 'text-slate-500'
                      }`}
                    >
                      npx
                    </button>
                    <button
                      type="button"
                      onClick={() => setMcpRunnerMode('local')}
                      className={`px-2 py-1 rounded-md transition-colors ${
                        mcpRunnerMode === 'local' ? 'bg-action-indigo text-white' : 'text-slate-500'
                      }`}
                    >
                      Local Build
                    </button>
                  </div>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Paste this into your AI client&apos;s MCP settings (Antigravity, Claude Desktop, Cursor, Gemini CLI). Uses your Firebase session so Firestore rules isolate your data.
                </p>

                <div className="flex items-center justify-between px-3 py-2 bg-white dark:bg-slate-900 rounded-lg border border-slate-200/70 dark:border-slate-700">
                  <div>
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Read-only AI access</p>
                    <p className="text-[11px] text-slate-400">Blocks AI from creating, editing, or deleting tasks</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMcpReadOnly(prev => !prev)}
                    className={`w-10 h-5 rounded-full transition-colors relative flex-shrink-0 ${
                      mcpReadOnly ? 'bg-victory-green' : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                    aria-label="Toggle MCP read-only mode"
                  >
                    <div
                      className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${
                        mcpReadOnly ? 'right-1' : 'left-1'
                      }`}
                    />
                  </button>
                </div>

                <pre className="p-3 rounded-lg bg-slate-900 dark:bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto custom-scrollbar leading-relaxed border border-slate-800">
                  {buildMcpConfigJson(!showMcpToken)}
                </pre>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMcpToken(prev => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-action-indigo transition-colors"
                  >
                    {showMcpToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{showMcpToken ? 'Hide Token' : 'Reveal Token'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyMcpConfig}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold bg-action-indigo hover:bg-indigo-700 text-white transition-colors shadow-sm"
                  >
                    {mcpCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{mcpCopied ? 'Copied!' : 'Copy MCP Config'}</span>
                  </button>
                </div>

                <p className="text-[10px] text-amber-600 dark:text-amber-400">
                  Keep this config private — your refresh token grants access to your CheckMate account.
                </p>
              </div>
            )}
          </section>

          {/* Custom Link Identifiers (#8) */}
          <section className="space-y-3">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Custom Link Identifiers</h3>
            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200/70 dark:border-slate-700/70 space-y-3">
              <div className="flex items-center space-x-2 text-slate-700 dark:text-slate-200">
                <Link2 className="w-4 h-4 text-action-indigo" />
                <span className="text-sm font-bold">Shortlink Prefixes (e.g. go/, b/, cl/)</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Matching prefixes in task text or Markdown links automatically become clickable links.
              </p>

              <div className="space-y-1.5">
                {(preferences.customLinkPrefixes || []).map(item => (
                  <div
                    key={item.prefix}
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-slate-900 rounded-lg border border-slate-200/70 dark:border-slate-700 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-bold text-action-indigo bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded">
                        {item.prefix}
                      </span>
                      <span className="text-slate-400">→</span>
                      <span className="text-slate-600 dark:text-slate-300 truncate">{item.baseUrl}</span>
                    </div>
                    <button
                      onClick={() => handleRemoveLinkPrefix(item.prefix)}
                      className="p-1 text-slate-400 hover:text-red-500 rounded transition-colors flex-shrink-0"
                      title={`Remove ${item.prefix}`}
                      aria-label={`Remove prefix ${item.prefix}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddLinkPrefix} className="flex flex-col sm:flex-row gap-2 pt-1">
                <input
                  type="text"
                  value={newPrefix}
                  onChange={(e) => setNewPrefix(e.target.value)}
                  placeholder="Prefix (e.g. b/)"
                  className="sm:w-32 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs outline-none focus:border-action-indigo"
                />
                <input
                  type="text"
                  value={newBaseUrl}
                  onChange={(e) => setNewBaseUrl(e.target.value)}
                  placeholder="Target URL (e.g. https://b/)"
                  className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs outline-none focus:border-action-indigo"
                />
                <button
                  type="submit"
                  disabled={!newPrefix.trim() || !newBaseUrl.trim()}
                  className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-action-indigo text-white text-xs font-bold rounded-lg hover:bg-indigo-700 disabled:opacity-40 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </form>
            </div>
          </section>

          {/* Workflow Section */}
          <section className="space-y-3">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Workflow</h3>
            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200/70 dark:border-slate-700/70">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center space-x-2 text-slate-700 dark:text-slate-200">
                  <ShieldCheck className="w-4 h-4 text-victory-green" />
                  <span className="text-sm font-bold">Auto-clear Done Tasks</span>
                </div>
                <button
                  onClick={() => onUpdatePreferences({ autoClearEnabled: !preferences.autoClearEnabled })}
                  className={`w-10 h-5 rounded-full transition-colors relative ${
                    preferences.autoClearEnabled ? 'bg-victory-green' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                  aria-label="Toggle auto-clear completed tasks"
                >
                  <div
                    className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${
                      preferences.autoClearEnabled ? 'right-1' : 'left-1'
                    }`}
                  />
                </button>
              </div>

              {preferences.autoClearEnabled && (
                <div className="flex items-center space-x-3 mt-2">
                  <Clock className="w-4 h-4 text-slate-400" />
                  <span className="text-xs text-slate-500">Remove after</span>
                  <input
                    type="number"
                    min={1}
                    value={preferences.autoClearHours}
                    onChange={(e) => onUpdatePreferences({ autoClearHours: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                    className="w-16 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 text-xs outline-none focus:border-action-indigo"
                  />
                  <span className="text-xs text-slate-500">hours</span>
                </div>
              )}
              <p className="text-[11px] text-slate-400 mt-2">
                Automatically clear completed tasks once they pass the configured window.
              </p>
            </div>
          </section>

          {/* Data Portability (#3 & #13) */}
          <section className="space-y-4">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Data Portability</h3>

            {/* Export (#13 Save As) */}
            <div className="p-4 bg-indigo-50/50 dark:bg-action-indigo/5 rounded-xl border border-indigo-100 dark:border-action-indigo/20">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center space-x-2 text-indigo-700 dark:text-indigo-400">
                  <Download className="w-4 h-4" />
                  <span className="text-sm font-bold">Export My Data</span>
                </div>
                <button
                  onClick={handleExport}
                  className="px-4 py-1.5 bg-action-indigo text-white text-xs font-bold rounded-lg hover:bg-indigo-700 transition-all shadow-sm"
                >
                  Save JSON...
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Choose where to save a full JSON backup of your projects, checklists, tasks, links, and notes.
              </p>
            </div>

            {/* Bulk Import (#3 Existing or New Project) */}
            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200/70 dark:border-slate-700/70 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center space-x-2 text-slate-700 dark:text-slate-200">
                  <Upload className="w-4 h-4" />
                  <span className="text-sm font-bold">Bulk Import Tasks</span>
                </div>

                <div className="flex items-center bg-white dark:bg-slate-900 rounded-lg p-0.5 border border-slate-200 dark:border-slate-700 text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => setImportMode('existing')}
                    className={`px-2 py-1 rounded-md transition-colors ${
                      importMode === 'existing' ? 'bg-action-indigo text-white' : 'text-slate-500'
                    }`}
                  >
                    Existing Project
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('new')}
                    className={`px-2 py-1 rounded-md transition-colors ${
                      importMode === 'new' ? 'bg-action-indigo text-white' : 'text-slate-500'
                    }`}
                  >
                    New Project
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {importMode === 'existing' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={importProjectId}
                      onChange={(e) => setImportProjectId(e.target.value)}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs outline-none focus:border-action-indigo"
                    >
                      {projects.map(p => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                    <select
                      value={importChecklistId}
                      onChange={(e) => setImportChecklistId(e.target.value)}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs outline-none focus:border-action-indigo"
                    >
                      {selectedProjectChecklists.map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <input
                    type="text"
                    value={importProjectName}
                    onChange={(e) => setImportProjectName(e.target.value)}
                    placeholder="New Project Name..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs outline-none focus:border-action-indigo"
                  />
                )}

                <textarea
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="Paste tasks here (one per line)..."
                  className="w-full h-28 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs outline-none focus:border-action-indigo resize-none"
                />
              </div>

              <button
                onClick={handleImport}
                disabled={isImporting || !importText.trim()}
                className="w-full flex items-center justify-center space-x-2 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-lg transition-all"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{isImporting ? 'Importing...' : 'Import Task List'}</span>
              </button>
            </div>
          </section>

          {/* Preferences */}
          <section>
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3">Preferences</h3>
            <button
              onClick={() => {
                onResetOnboarding();
                onClose();
              }}
              className="w-full flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors group border border-transparent hover:border-slate-200 dark:hover:border-slate-700"
            >
              <div className="flex items-center space-x-3 text-slate-700 dark:text-slate-300">
                <HelpCircle className="w-5 h-5 text-action-indigo" />
                <span className="text-sm font-medium">Replay Welcome Tour</span>
              </div>
              <div className="text-[10px] font-bold text-slate-400 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 rounded">
                RESET
              </div>
            </button>
          </section>

          {/* Danger Zone */}
          <section>
            <h3 className="text-xs font-bold text-red-500/80 uppercase tracking-widest mb-3">Danger Zone</h3>
            <div className="p-4 border border-red-200/70 dark:border-red-900/40 bg-red-50/40 dark:bg-red-950/10 rounded-xl space-y-3">
              <div className="flex items-start space-x-3 text-red-600 dark:text-red-400">
                <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold">Wipe All Data</p>
                  <p className="text-xs opacity-85">
                    Permanently delete all projects, checklists, tasks, and notes {user.isLocal ? 'from this browser' : 'from your account'}. Cannot be undone.
                  </p>
                </div>
              </div>
              <button
                onClick={onDeleteData}
                className="w-full py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-sm transition-all"
              >
                Permanently Delete Everything
              </button>
            </div>
          </section>
        </div>

        <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-800 text-center flex-shrink-0">
          <p className="text-[10px] text-slate-400 font-medium">CheckMate v2.0 • Master your strategy</p>
        </div>
      </div>

      {/* High-Friction Type-to-Confirm Modal for Cloud -> Local-Only Migration (#17) */}
      {showCloudToLocalModal && (
        <div className="fixed inset-0 z-[700] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
          <form
            onSubmit={handleCloudToLocalConfirm}
            className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl shadow-2xl border border-red-200 dark:border-red-900/50 overflow-hidden"
          >
            <div className="p-5 bg-red-50/70 dark:bg-red-950/30 border-b border-red-100 dark:border-red-900/40 flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-base">
                  Move to Local-Only &amp; Delete Server Data
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  Your projects, checklists, tasks, and notes will be saved to this browser first, then <strong>permanently deleted from CheckMate&apos;s cloud servers</strong> and you will be signed out.
                </p>
              </div>
            </div>

            <div className="p-5 space-y-4">
              <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200/70 dark:border-slate-700">
                <p>• Clearing browser data will permanently erase local-only data unless you export a JSON backup.</p>
                <p>• Other devices currently signed in will lose access to this workspace.</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Type <span className="font-mono text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/50 px-1.5 py-0.5 rounded">{CONFIRM_PHRASE}</span> to confirm:
                </label>
                <input
                  autoFocus
                  type="text"
                  value={confirmTypedText}
                  onChange={(e) => setConfirmTypedText(e.target.value)}
                  placeholder={CONFIRM_PHRASE}
                  className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-mono outline-none focus:border-red-500 focus:ring-2 focus:ring-red-500/20"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isMigrating}
                  onClick={() => { setShowCloudToLocalModal(false); setConfirmTypedText(''); }}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isMigrating || confirmTypedText.trim().toUpperCase() !== CONFIRM_PHRASE}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white transition-colors"
                >
                  {isMigrating ? 'Migrating & Wiping Cloud...' : 'Confirm & Switch to Local'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default SettingsDialog;
