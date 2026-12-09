import { useState, useEffect, useRef, useMemo } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, signInWithGoogle, logout } from './firebase';
import Dashboard from './Dashboard';
import ProjectView from './ProjectView';
import CommandPalette from './CommandPalette';
import OnboardingModal from './OnboardingModal';
import Logo from './Logo';
import { useCheckmateData } from './useCheckmateData';
import { LOCAL_MODE_FLAG_KEY, LOCAL_USER_UID } from './localStorageDb';
import type { User } from './types';
import { HardDrive, ShieldCheck } from 'lucide-react';

const LOCAL_USER: User = {
  uid: LOCAL_USER_UID,
  displayName: 'Local Workspace',
  email: null,
  photoURL: null,
  isLocal: true,
};

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [manualShowOnboarding, setManualShowOnboarding] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);

  // Handle Global Shortcuts (Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        e.stopPropagation();
        setIsPaletteOpen(prev => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, []);

  const {
    projects,
    checklists,
    tasks,
    preferences,
    loading: dataLoading,
    handleUpdatePreferences,
    handleAddTask,
    handleToggleTask,
    handleEditTask,
    handleUpdateTask,
    handleDeleteTask,
    handleMoveTask,
    handleReorderTasks,
    handleReorderBoardTasks,
    handleReorderChecklists,
    handleReorderProjects,
    handleMoveChecklist,
    handleMarkAllDone,
    handleAddSubtask,
    handleAddProject,
    handleRenameProject,
    handleUpdateProjectNotes,
    handleDeleteProject,
    handleDuplicateProject,
    handleDeleteChecklist,
    handleEditChecklist,
    handleClearDoneTasks,
    onAddChecklist,
    handleInitializeSampleData,
    handleDeleteAccountData,
    handleImportRawText,
    handleAutoClear,
    handleMigrateLocalToCloud,
    handleMigrateCloudToLocal
  } = useCheckmateData(user);

  // Keep latest autoClear callback in a ref to avoid re-triggering on every task change
  const autoClearRef = useRef(handleAutoClear);
  useEffect(() => {
    autoClearRef.current = handleAutoClear;
  }, [handleAutoClear]);

  // Auto-clear Effect (fixed per roadmap: does not depend on tasks.length)
  useEffect(() => {
    if (user && !dataLoading && preferences.autoClearEnabled) {
      const hours = preferences.autoClearHours || 24;
      autoClearRef.current(hours);

      const interval = setInterval(() => {
        autoClearRef.current(hours);
      }, 1000 * 60 * 60);

      return () => clearInterval(interval);
    }
  }, [user, dataLoading, preferences.autoClearEnabled, preferences.autoClearHours]);

  // Derive onboarding visibility cleanly without calling setState in an effect
  const showOnboarding = useMemo(() => {
    if (manualShowOnboarding) return true;
    if (onboardingDismissed || dataLoading || !user || projects.length === 0) return false;
    const hasOnlyInbox = projects.length === 1 && Boolean(projects[0].isInbox);
    const seenOnboarding = localStorage.getItem(`onboarding_seen_${user.uid}`);
    return hasOnlyInbox && !seenOnboarding;
  }, [manualShowOnboarding, onboardingDismissed, dataLoading, user, projects]);

  const onInitializeSample = async () => {
    const newId = await handleInitializeSampleData();
    if (newId) setActiveProjectId(newId);
    setManualShowOnboarding(false);
    setOnboardingDismissed(true);
    if (user) localStorage.setItem(`onboarding_seen_${user.uid}`, 'true');
  };

  const closeOnboarding = () => {
    setManualShowOnboarding(false);
    setOnboardingDismissed(true);
    if (user) localStorage.setItem(`onboarding_seen_${user.uid}`, 'true');
  };

  const onResetOnboarding = () => {
    if (user) localStorage.removeItem(`onboarding_seen_${user.uid}`);
    setOnboardingDismissed(false);
    setManualShowOnboarding(true);
  };

  const onDeleteAccountData = async () => {
    const msg = user?.isLocal
      ? "ARE YOU ABSOLUTELY SURE? This will wipe all your local projects, checklists, tasks, and notes forever."
      : "ARE YOU ABSOLUTELY SURE? This will wipe all your projects and tasks forever. You will be logged out automatically.";
    if (window.confirm(msg)) {
      await handleDeleteAccountData();
      setActiveProjectId(null);
      if (!user?.isLocal) {
        await logout();
      }
    }
  };

  // Theme State
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>(() => {
    const saved = localStorage.getItem('checkmate-theme');
    return (saved as 'light' | 'dark' | 'system') || 'system';
  });

  // Auth listener + Local-Only session restore
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (firebaseUser) {
        localStorage.removeItem(LOCAL_MODE_FLAG_KEY);
        setUser({
          uid: firebaseUser.uid,
          displayName: firebaseUser.displayName,
          email: firebaseUser.email,
          photoURL: firebaseUser.photoURL,
          isLocal: false,
        });
      } else if (localStorage.getItem(LOCAL_MODE_FLAG_KEY) === 'true') {
        setUser(LOCAL_USER);
      } else {
        setUser(null);
      }
      setAuthLoading(false);
    });

    return () => unsubscribe();
  }, []);

  // Apply Theme Logic
  useEffect(() => {
    const root = window.document.documentElement;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const systemDark = mediaQuery.matches;
      const isDark = theme === 'dark' || (theme === 'system' && systemDark);

      if (isDark) {
        root.classList.add('dark');
      } else {
        root.classList.remove('dark');
      }
    };

    applyTheme();

    mediaQuery.addEventListener('change', applyTheme);
    localStorage.setItem('checkmate-theme', theme);

    return () => mediaQuery.removeEventListener('change', applyTheme);
  }, [theme]);

  const handleEnterLocalMode = () => {
    setAuthError(null);
    localStorage.setItem(LOCAL_MODE_FLAG_KEY, 'true');
    setUser(LOCAL_USER);
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed. Please try again or continue offline.';
      setAuthError(msg);
    }
  };

  const handleLogoutOrExitLocal = async () => {
    setActiveProjectId(null);
    if (user?.isLocal) {
      localStorage.removeItem(LOCAL_MODE_FLAG_KEY);
      setUser(null);
    } else {
      await logout();
    }
  };

  // Bidirectional Migration Handlers (#17)
  const onMigrateLocalToCloudFlow = async () => {
    const cloudUser = await signInWithGoogle();
    if (!cloudUser) return;
    await handleMigrateLocalToCloud(cloudUser.uid);
    localStorage.removeItem(LOCAL_MODE_FLAG_KEY);
    setActiveProjectId(null);
    setUser({
      uid: cloudUser.uid,
      displayName: cloudUser.displayName,
      email: cloudUser.email,
      photoURL: cloudUser.photoURL,
      isLocal: false,
    });
  };

  const onMigrateCloudToLocalFlow = async () => {
    await handleMigrateCloudToLocal();
    localStorage.setItem(LOCAL_MODE_FLAG_KEY, 'true');
    setActiveProjectId(null);
    await logout();
    setUser(LOCAL_USER);
  };

  const onAddProject = async (name: string) => {
    const newId = await handleAddProject(name);
    if (newId) setActiveProjectId(newId);
  };

  const onDuplicateProject = async (projectId: string, newName: string, copyTasks: boolean) => {
    const newId = await handleDuplicateProject(projectId, newName, copyTasks);
    if (newId) setActiveProjectId(newId);
  };

  const resolvedActiveProjectId = useMemo(() => {
    if (!activeProjectId) return null;
    if (!dataLoading && !projects.some(p => p.id === activeProjectId)) return null;
    return activeProjectId;
  }, [activeProjectId, projects, dataLoading]);

  const activeProject = useMemo(
    () => projects.find(p => p.id === resolvedActiveProjectId),
    [projects, resolvedActiveProjectId]
  );
  const activeProjectChecklists = useMemo(
    () => checklists.filter(c => c.projectId === resolvedActiveProjectId).sort((a, b) => a.order - b.order),
    [checklists, resolvedActiveProjectId]
  );
  const activeProjectTasks = useMemo(
    () => tasks.filter(t => t.projectId === resolvedActiveProjectId),
    [tasks, resolvedActiveProjectId]
  );

  if (authLoading || (user && dataLoading)) {
    return (
      <div className="h-dvh flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-action-indigo font-bold">
        <div className="flex flex-col items-center space-y-4">
          <Logo className="w-16 h-16 animate-pulse drop-shadow-lg" />
          <span className="text-sm tracking-wide">Loading Strategy...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 px-4 py-8">
        <div className="bg-white dark:bg-slate-900 p-8 sm:p-10 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 text-center max-w-md w-full space-y-6">
          <div className="flex flex-col items-center">
            <Logo className="w-20 h-20 drop-shadow-xl mb-5" />
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Check<span className="text-action-indigo">Mate</span>
            </h1>
            <p className="text-slate-500 dark:text-slate-400 text-sm mt-2">
              Master your projects with strategic precision, parallel checklists, and effortless focus.
            </p>
          </div>

          {authError && (
            <div className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-xl px-3.5 py-2.5">
              {authError}
            </div>
          )}

          <div className="space-y-3">
            <button
              onClick={handleGoogleSignIn}
              className="w-full bg-action-indigo text-white font-bold py-3.5 px-6 rounded-2xl hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-500/25 dark:shadow-none text-sm"
            >
              Sign in with Google
            </button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              <span className="px-3 text-[11px] font-bold uppercase tracking-widest text-slate-400">or</span>
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            </div>

            <button
              onClick={handleEnterLocalMode}
              className="w-full flex items-center justify-center gap-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold py-3 px-6 rounded-2xl transition-all border border-slate-200 dark:border-slate-700 text-sm"
            >
              <HardDrive className="w-4 h-4 text-amber-500" />
              <span>Continue Offline (Local Only)</span>
            </button>

            <p className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 pt-1">
              <ShieldCheck className="w-3.5 h-3.5 text-victory-green flex-shrink-0" />
              <span>Local mode keeps 100% of your data on this device.</span>
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-dvh flex flex-col">
      <OnboardingModal
        isOpen={showOnboarding}
        onClose={closeOnboarding}
        onInitializeSample={onInitializeSample}
      />
      <CommandPalette
        projects={projects}
        tasks={tasks}
        onSelectProject={setActiveProjectId}
        isOpen={isPaletteOpen}
        onOpenChange={setIsPaletteOpen}
      />
      <Dashboard
        user={user}
        projects={projects}
        checklists={checklists}
        tasks={tasks}
        preferences={preferences}
        activeProjectId={resolvedActiveProjectId}
        onSelectProject={setActiveProjectId}
        onOpenCommandPalette={() => setIsPaletteOpen(true)}
        onUpdatePreferences={handleUpdatePreferences}
        onAddTask={handleAddTask}
        onAddSubtask={handleAddSubtask}
        onToggleTask={handleToggleTask}
        onEditTask={handleEditTask}
        onUpdateTask={handleUpdateTask}
        onDeleteTask={handleDeleteTask}
        onMoveTask={handleMoveTask}
        onReorderBoardTasks={handleReorderBoardTasks}
        onAddProject={onAddProject}
        onRenameProject={handleRenameProject}
        onReorderProjects={handleReorderProjects}
        onDeleteProject={handleDeleteProject}
        onDuplicateProject={onDuplicateProject}
        onDeleteAccountData={onDeleteAccountData}
        onResetOnboarding={onResetOnboarding}
        onImportRawText={handleImportRawText}
        onMigrateLocalToCloud={onMigrateLocalToCloudFlow}
        onMigrateCloudToLocal={onMigrateCloudToLocalFlow}
        onLogout={handleLogoutOrExitLocal}
        theme={theme}
        onThemeToggle={setTheme}
      >
        {resolvedActiveProjectId && activeProject && (
          <ProjectView
            project={activeProject}
            checklists={activeProjectChecklists}
            tasks={activeProjectTasks}
            allProjects={projects}
            allChecklists={checklists}
            customLinkPrefixes={preferences.customLinkPrefixes}
            onToggleTask={handleToggleTask}
            onAddSubtask={handleAddSubtask}
            onEditTask={handleEditTask}
            onUpdateTask={handleUpdateTask}
            onDeleteTask={handleDeleteTask}
            onMoveTask={handleMoveTask}
            onAddTask={handleAddTask}
            onReorderTasks={handleReorderTasks}
            onReorderChecklists={handleReorderChecklists}
            onDeleteChecklist={handleDeleteChecklist}
            onEditChecklist={handleEditChecklist}
            onMoveChecklist={handleMoveChecklist}
            onMarkAllDone={handleMarkAllDone}
            onRenameProject={handleRenameProject}
            onUpdateProjectNotes={handleUpdateProjectNotes}
            onImportRawText={handleImportRawText}
            onClearDoneTasks={handleClearDoneTasks}
            onAddChecklist={(name) => onAddChecklist(name, resolvedActiveProjectId)}
          />
        )}
      </Dashboard>
    </div>
  );
}

export default App;
