import { useState, useEffect, useMemo, type FC, type ReactNode, type FormEvent } from 'react';
import {
  LayoutDashboard,
  CheckSquare,
  ListTodo,
  LogOut,
  Plus,
  Trash2,
  Crown,
  Inbox as InboxIcon,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Copy,
  Moon,
  Sun,
  Monitor,
  Download,
  Settings,
  Edit2,
  GripVertical,
  CheckCircle2,
  Clock,
  StickyNote,
  Menu,
  X,
  Search,
  HardDrive,
  MoreHorizontal
} from 'lucide-react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable
} from '@dnd-kit/sortable';
import { restrictToVerticalAxis, restrictToParentElement } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import SmartQuickAdd from './SmartQuickAdd';
import TaskItem from './TaskItem';
import ConfirmationDialog from './ConfirmationDialog';
import DuplicateProjectDialog from './DuplicateProjectDialog';
import SettingsDialog from './SettingsDialog';
import ScratchpadDrawer from './ScratchpadDrawer';
import Logo from './Logo';
import UserAvatar from './UserAvatar';
import { isTaskSnoozed } from './linkUtils';
import type { Project, Task, User, Checklist, UserPreferences } from './types';
import type { ImportTargetOptions } from './useCheckmateData';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

interface SortableProjectRowProps {
  project: Project;
  isActive: boolean;
  isCompleted: boolean;
  isCollapsed: boolean;
  isEditing: boolean;
  editName: string;
  draggable: boolean;
  onSelect: () => void;
  onStartEdit: () => void;
  onEditNameChange: (val: string) => void;
  onEditSubmit: (e?: FormEvent) => void;
  onCancelEdit: () => void;
  onDuplicate: (e: React.MouseEvent) => void;
  onDelete: (e: React.MouseEvent) => void;
}

const SortableProjectRow: FC<SortableProjectRowProps> = ({
  project,
  isActive,
  isCompleted,
  isCollapsed,
  isEditing,
  editName,
  draggable,
  onSelect,
  onStartEdit,
  onEditNameChange,
  onEditSubmit,
  onCancelEdit,
  onDuplicate,
  onDelete
}) => {
  const [showMobileActions, setShowMobileActions] = useState(false);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: project.id, disabled: !draggable || isCollapsed });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group relative w-full flex items-center rounded-xl transition-all ${
        isCollapsed ? 'justify-center px-0 py-2' : 'px-3 py-2'
      } ${
        isActive
          ? 'bg-action-indigo text-white shadow-md shadow-indigo-500/20'
          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
      }`}
    >
      {isEditing && !isCollapsed ? (
        <form onSubmit={onEditSubmit} className="flex-grow min-w-0 px-0.5">
          <input
            autoFocus
            type="text"
            value={editName}
            onChange={(e) => onEditNameChange(e.target.value)}
            onBlur={() => onEditSubmit()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onCancelEdit();
            }}
            className={`w-full bg-transparent border-b outline-none text-sm font-medium ${
              isActive
                ? 'border-white text-white placeholder:text-indigo-200'
                : 'border-action-indigo text-slate-900 dark:text-white'
            }`}
          />
        </form>
      ) : (
        /* Bug #20 fix: do NOT put `truncate` (overflow:hidden) on the outer button containing the bouncing Crown */
        <button
          onClick={onSelect}
          title={project.name}
          className={`flex items-center flex-grow min-w-0 text-left focus:outline-none ${
            isCollapsed ? 'justify-center' : 'space-x-2.5'
          }`}
        >
          {/* Fixed-width icon slot: swaps dot -> drag grip on desktop hover without stealing text width */}
          {isCompleted ? (
            <span className="flex-shrink-0 pt-1">
              <Crown className="w-4 h-4 text-amber-400 animate-bounce" />
            </span>
          ) : draggable && !isCollapsed ? (
            <span className="relative w-4 h-4 flex items-center justify-center flex-shrink-0">
              <span
                className={`w-2 h-2 rounded-full sm:group-hover:hidden ${
                  isActive ? 'bg-white' : project.completed ? 'bg-victory-green' : 'bg-slate-400'
                }`}
              />
              <span
                {...attributes}
                {...listeners}
                onClick={(e) => e.stopPropagation()}
                className={`hidden sm:group-hover:flex items-center justify-center cursor-grab active:cursor-grabbing touch-none ${
                  isActive ? 'text-indigo-100' : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                }`}
                title="Drag to reorder project"
                aria-label={`Reorder project ${project.name}`}
              >
                <GripVertical className="w-3.5 h-3.5" />
              </span>
            </span>
          ) : (
            <div
              className={`w-2 h-2 rounded-full flex-shrink-0 ${
                isCollapsed ? '' : 'mx-1'
              } ${isActive ? 'bg-white' : project.completed ? 'bg-victory-green' : 'bg-slate-400'}`}
            />
          )}

          {!isCollapsed && (
            <span
              className={`truncate text-sm font-medium block flex-grow min-w-0 ${
                isCompleted && !isActive ? 'text-amber-600 dark:text-amber-400 font-bold' : ''
              }`}
            >
              {project.name}
            </span>
          )}
        </button>
      )}

      {/* Desktop: floating action pill expands cleanly on hover without stealing idle text width */}
      {!isCollapsed && !isEditing && (
        <div
          className={`hidden sm:flex items-center space-x-0.5 absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg px-1 py-0.5 shadow-sm ring-1 backdrop-blur-md opacity-0 pointer-events-none translate-x-1 group-hover:opacity-100 group-hover:pointer-events-auto group-hover:translate-x-0 focus-within:opacity-100 focus-within:pointer-events-auto focus-within:translate-x-0 transition-all duration-150 ${
            isActive
              ? 'bg-indigo-600/95 ring-white/20 text-indigo-100'
              : 'bg-slate-100/95 dark:bg-slate-800/95 ring-slate-200/80 dark:ring-slate-700/80 text-slate-500 dark:text-slate-300'
          }`}
        >
          <button
            onClick={(e) => { e.stopPropagation(); onStartEdit(); }}
            className={`p-1 rounded transition-colors ${isActive ? 'hover:bg-white/20 text-white' : 'hover:bg-white dark:hover:bg-slate-700 hover:text-action-indigo'}`}
            title="Rename project"
            aria-label={`Rename project ${project.name}`}
          >
            <Edit2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); onDuplicate(e); }}
            className={`p-1 rounded transition-colors ${isActive ? 'hover:bg-white/20 text-white' : 'hover:bg-white dark:hover:bg-slate-700 hover:text-action-indigo'}`}
            title="Duplicate project"
            aria-label={`Duplicate project ${project.name}`}
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); onDelete(e); }}
            className={`p-1 rounded transition-colors ${isActive ? 'hover:bg-red-500/80 text-white' : 'hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-500'}`}
            title="Delete project"
            aria-label={`Delete project ${project.name}`}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Mobile: single compact trigger that toggles inline actions to keep full text readable */}
      {!isCollapsed && !isEditing && (
        <div className="sm:hidden flex items-center flex-shrink-0 ml-1">
          {showMobileActions ? (
            <div className="flex items-center space-x-0.5">
              <button
                onClick={(e) => { e.stopPropagation(); setShowMobileActions(false); onStartEdit(); }}
                className={`p-1 rounded ${isActive ? 'text-white' : 'text-slate-400'}`}
                aria-label={`Rename project ${project.name}`}
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); setShowMobileActions(false); onDuplicate(e); }}
                className={`p-1 rounded ${isActive ? 'text-white' : 'text-slate-400'}`}
                aria-label={`Duplicate project ${project.name}`}
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); setShowMobileActions(false); onDelete(e); }}
                className={`p-1 rounded ${isActive ? 'text-white' : 'text-red-500'}`}
                aria-label={`Delete project ${project.name}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); setShowMobileActions(false); }}
                className={`p-1 rounded ${isActive ? 'text-indigo-100' : 'text-slate-400'}`}
                aria-label="Close project actions"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              onClick={(e) => { e.stopPropagation(); setShowMobileActions(true); }}
              className={`p-1 rounded ${isActive ? 'text-indigo-100' : 'text-slate-400'}`}
              aria-label={`Project actions for ${project.name}`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};

interface DashboardProps {
  user: User;
  projects: Project[];
  checklists: Checklist[];
  tasks: Task[];
  preferences: UserPreferences;
  activeProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  onOpenCommandPalette: () => void;
  onUpdatePreferences: (updates: Partial<UserPreferences>) => Promise<void>;
  onAddTask: (text: string, projectId: string, checklistId: string) => void;
  onAddSubtask: (parentId: string, text: string) => void;
  onToggleTask: (taskId: string) => void;
  onEditTask: (taskId: string, newText: string) => void;
  onUpdateTask: (taskId: string, updates: Partial<Task>) => void;
  onDeleteTask: (taskId: string) => void;
  onMoveTask: (taskId: string, newProjectId: string, newChecklistId: string) => void;
  onReorderBoardTasks: (newOrderedTasks: Task[]) => void;
  onAddProject: (name: string) => void;
  onRenameProject: (projectId: string, newName: string) => void;
  onReorderProjects: (newOrderedProjects: Project[]) => void;
  onDeleteProject: (id: string) => void;
  onDuplicateProject: (projectId: string, newName: string, copyTasks: boolean) => void;
  onDeleteAccountData: () => void;
  onResetOnboarding: () => void;
  onImportRawText: (text: string, target: ImportTargetOptions) => Promise<string | undefined>;
  onMigrateLocalToCloud: () => Promise<void>;
  onMigrateCloudToLocal: () => Promise<void>;
  onLogout: () => void;
  theme: 'light' | 'dark' | 'system';
  onThemeToggle: (theme: 'light' | 'dark' | 'system') => void;
  children?: ReactNode;
}

const Dashboard: FC<DashboardProps> = ({
  user,
  projects,
  checklists,
  tasks,
  preferences,
  activeProjectId,
  onSelectProject,
  onOpenCommandPalette,
  onUpdatePreferences,
  onAddTask,
  onAddSubtask,
  onToggleTask,
  onEditTask,
  onUpdateTask,
  onDeleteTask,
  onMoveTask,
  onReorderBoardTasks,
  onAddProject,
  onRenameProject,
  onReorderProjects,
  onDeleteProject,
  onDuplicateProject,
  onDeleteAccountData,
  onResetOnboarding,
  onImportRawText,
  onMigrateLocalToCloud,
  onMigrateCloudToLocal,
  onLogout,
  theme,
  onThemeToggle,
  children
}) => {
  const [isAddingProject, setIsAddingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [editProjectName, setEditProjectName] = useState('');
  const [projectToDelete, setProjectToDelete] = useState<{ id: string; name: string } | null>(null);
  const [projectToDuplicate, setProjectToDuplicate] = useState<{ id: string; name: string } | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = parseInt(localStorage.getItem('checkmate_sidebar_width') || '256', 10);
    if (isNaN(saved)) return 256;
    return Math.min(440, Math.max(200, saved));
  });
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const [sortBy, setSortBy] = useState<'manual' | 'newest' | 'priority' | 'due'>(() => {
    const saved = localStorage.getItem('checkmate_board_sort');
    return (saved as 'manual' | 'newest' | 'priority' | 'due') || 'manual';
  });
  const [showBoardDone, setShowBoardDone] = useState(false);
  const [showSnoozedSection, setShowSnoozedSection] = useState(false);
  const [isGlobalNotesOpen, setIsGlobalNotesOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [nowTick, setNowTick] = useState(() => new Date());

  // PWA Install State
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstallNudge, setShowInstallNudge] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // Persist Board sort selection
  useEffect(() => {
    localStorage.setItem('checkmate_board_sort', sortBy);
  }, [sortBy]);

  // Desktop sidebar drag-to-resize handler
  const handleStartSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingSidebar(true);
    let latestWidth = sidebarWidth;

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const clamped = Math.min(440, Math.max(200, moveEvent.clientX));
      latestWidth = clamped;
      setSidebarWidth(clamped);
    };

    const handleMouseUp = () => {
      setIsResizingSidebar(false);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      localStorage.setItem('checkmate_sidebar_width', String(latestWidth));
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Minute ticker so timed snoozes automatically wake up
  useEffect(() => {
    const interval = setInterval(() => setNowTick(new Date()), 60000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      if (!isStandalone) {
        setDeferredPrompt(e as BeforeInstallPromptEvent);
        setShowInstallNudge(true);
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) {
      alert('To install this app on your device:\n\n1. Tap the Share button\n2. Scroll down and tap "Add to Home Screen"');
      return;
    }
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setShowInstallNudge(false);
    }
    setDeferredPrompt(null);
  };

  // Memoized Board task lists (#1, #12, #19 + performance)
  const { activeTasks, snoozedTasks, completedBoardTasks } = useMemo(() => {
    const rootTasks = tasks.filter(t => !t.parentId);
    const incomplete = rootTasks.filter(t => !t.completed);
    const done = rootTasks
      .filter(t => t.completed)
      .sort((a, b) => {
        const timeA = a.completedAt ? new Date(a.completedAt).getTime() : 0;
        const timeB = b.completedAt ? new Date(b.completedAt).getTime() : 0;
        return timeB - timeA;
      });

    const active: Task[] = [];
    const snoozed: Task[] = [];

    incomplete.forEach(t => {
      if (isTaskSnoozed(t, nowTick)) {
        snoozed.push(t);
      } else {
        active.push(t);
      }
    });

    active.sort((a, b) => {
      if (sortBy === 'manual') {
        const hasA = typeof a.boardOrder === 'number';
        const hasB = typeof b.boardOrder === 'number';
        if (hasA && hasB && a.boardOrder !== b.boardOrder) {
          return (a.boardOrder as number) - (b.boardOrder as number);
        }
        if (hasA && !hasB) return -1;
        if (!hasA && hasB) return 1;
      }
      if (sortBy === 'priority') {
        const weight = { high: 3, medium: 2, low: 1 };
        const valA = weight[a.priority || 'low'];
        const valB = weight[b.priority || 'low'];
        if (valA !== valB) return valB - valA;
      }
      if (sortBy === 'due') {
        const timeA = a.dueDate ? new Date(a.dueDate).getTime() : Infinity;
        const timeB = b.dueDate ? new Date(b.dueDate).getTime() : Infinity;
        if (timeA !== timeB) return timeA - timeB;
      }
      const timeA = a.createdAt?.getTime?.() || 0;
      const timeB = b.createdAt?.getTime?.() || 0;
      return timeB - timeA;
    });

    snoozed.sort((a, b) => {
      if (a.isWaiting && !b.isWaiting) return 1;
      if (!a.isWaiting && b.isWaiting) return -1;
      const timeA = a.snoozedUntil ? new Date(a.snoozedUntil).getTime() : Infinity;
      const timeB = b.snoozedUntil ? new Date(b.snoozedUntil).getTime() : Infinity;
      return timeA - timeB;
    });

    return { activeTasks: active, snoozedTasks: snoozed, completedBoardTasks: done };
  }, [tasks, sortBy, nowTick]);

  // Project grouping & progress (memoized)
  const { inboxProject, activeProjects, completedProjects, progressMap } = useMemo(() => {
    const map: Record<string, number> = {};
    const counts: Record<string, { total: number; done: number }> = {};
    tasks.forEach(t => {
      if (!counts[t.projectId]) counts[t.projectId] = { total: 0, done: 0 };
      counts[t.projectId].total += 1;
      if (t.completed) counts[t.projectId].done += 1;
    });
    projects.forEach(p => {
      const c = counts[p.id];
      map[p.id] = !c || c.total === 0 ? 0 : (c.done / c.total) * 100;
    });

    const inbox = projects.find(p => p.isInbox);
    const others = projects.filter(p => !p.isInbox);
    return {
      inboxProject: inbox,
      activeProjects: others.filter(p => map[p.id] < 100),
      completedProjects: others.filter(p => map[p.id] === 100),
      progressMap: map
    };
  }, [projects, tasks]);

  const handleSelectProjectAndCloseDrawer = (id: string | null) => {
    onSelectProject(id);
    setIsMobileSidebarOpen(false);
  };

  const handleAddProject = (e: FormEvent) => {
    e.preventDefault();
    if (newProjectName.trim()) {
      onAddProject(newProjectName.trim());
      setNewProjectName('');
      setIsAddingProject(false);
      setIsMobileSidebarOpen(false);
    }
  };

  const handleRenameProjectSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    if (editingProjectId && editProjectName.trim()) {
      onRenameProject(editingProjectId, editProjectName.trim());
    }
    setEditingProjectId(null);
  };

  const handleProjectDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = activeProjects.findIndex(p => p.id === active.id);
      const newIndex = activeProjects.findIndex(p => p.id === over.id);
      if (oldIndex !== -1 && newIndex !== -1) {
        const reorderedActive = arrayMove(activeProjects, oldIndex, newIndex);
        onReorderProjects([...reorderedActive, ...completedProjects]);
      }
    }
  };

  const handleBoardTaskDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = activeTasks.findIndex(t => t.id === active.id);
      const newIndex = activeTasks.findIndex(t => t.id === over.id);
      if (oldIndex !== -1 && newIndex !== -1) {
        const reordered = arrayMove(activeTasks, oldIndex, newIndex);
        if (sortBy !== 'manual') setSortBy('manual');
        onReorderBoardTasks(reordered);
      }
    }
  };

  const handleBoardTaskStep = (taskId: string, direction: 'up' | 'down' | 'bottom') => {
    const idx = activeTasks.findIndex(t => t.id === taskId);
    if (idx === -1) return;

    let targetIdx = idx;
    if (direction === 'up' && idx > 0) targetIdx = idx - 1;
    else if (direction === 'down' && idx < activeTasks.length - 1) targetIdx = idx + 1;
    else if (direction === 'bottom' && idx < activeTasks.length - 1) targetIdx = activeTasks.length - 1;

    if (targetIdx !== idx) {
      const reordered = arrayMove(activeTasks, idx, targetIdx);
      if (sortBy !== 'manual') setSortBy('manual');
      onReorderBoardTasks(reordered);
    }
  };

  const cycleTheme = () => {
    if (theme === 'system') onThemeToggle('light');
    else if (theme === 'light') onThemeToggle('dark');
    else onThemeToggle('system');
  };

  const ThemeIcon = theme === 'system' ? Monitor : theme === 'dark' ? Moon : Sun;
  const activeProject = projects.find(p => p.id === activeProjectId);
  const hasGlobalNotes = Boolean(preferences.globalNotes?.trim());

  const sidebarContent = (isMobileDrawer: boolean) => {
    const collapsed = !isMobileDrawer && isSidebarCollapsed;

    return (
      <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
        {/* Brand Header */}
        <div className={`p-5 flex items-center ${collapsed ? 'justify-center px-2' : 'justify-between'}`}>
          <button
            onClick={() => handleSelectProjectAndCloseDrawer(null)}
            className="flex items-center space-x-2.5 focus:outline-none group"
          >
            <Logo className="w-9 h-9 flex-shrink-0 drop-shadow-sm group-hover:scale-105 transition-transform" />
            {!collapsed && (
              <span className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                Check<span className="text-action-indigo">Mate</span>
              </span>
            )}
          </button>
          {isMobileDrawer && (
            <button
              onClick={() => setIsMobileSidebarOpen(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Close navigation menu"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Navigation */}
        <nav className={`flex-grow space-y-6 overflow-y-auto custom-scrollbar overflow-x-hidden ${collapsed ? 'p-2' : 'px-3.5 py-2'}`}>
          {/* Command Center */}
          <div className="space-y-1">
            <button
              onClick={() => handleSelectProjectAndCloseDrawer(null)}
              title={collapsed ? 'The Board' : ''}
              className={`w-full flex items-center rounded-xl transition-all ${
                collapsed ? 'justify-center px-0 py-2.5' : 'space-x-3 px-3.5 py-2.5'
              } ${
                !activeProjectId
                  ? 'bg-action-indigo text-white shadow-md shadow-indigo-500/20'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <LayoutDashboard className="w-5 h-5 flex-shrink-0" />
              {!collapsed && <span className="text-sm font-semibold">The Board</span>}
            </button>

            {inboxProject && (
              <button
                onClick={() => handleSelectProjectAndCloseDrawer(inboxProject.id)}
                title={collapsed ? 'Inbox' : ''}
                className={`w-full flex items-center rounded-xl transition-all ${
                  collapsed ? 'justify-center px-0 py-2.5' : 'space-x-3 px-3.5 py-2.5'
                } ${
                  activeProjectId === inboxProject.id
                    ? 'bg-action-indigo text-white shadow-md shadow-indigo-500/20'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <InboxIcon className="w-5 h-5 flex-shrink-0" />
                {!collapsed && <span className="text-sm font-semibold">Inbox</span>}
              </button>
            )}
          </div>

          {/* Active Projects (Draggable #7) */}
          <div className="space-y-2.5">
            <div className={`px-3 flex items-center justify-between ${collapsed ? 'px-0 justify-center' : ''}`}>
              {!collapsed && <h3 className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Projects</h3>}
              <button
                onClick={() => {
                  if (collapsed) setIsSidebarCollapsed(false);
                  setIsAddingProject(!isAddingProject);
                }}
                className="text-slate-400 hover:text-action-indigo transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-action-indigo rounded p-0.5"
                title="Add Project"
                aria-label="Add new project"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {!collapsed && isAddingProject && (
              <form onSubmit={handleAddProject} className="px-2">
                <input
                  autoFocus
                  type="text"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setIsAddingProject(false);
                      setNewProjectName('');
                    }
                  }}
                  placeholder="Project name..."
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-sm outline-none focus:border-action-indigo"
                />
              </form>
            )}

            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleProjectDragEnd}
              modifiers={[restrictToVerticalAxis, restrictToParentElement]}
            >
              <SortableContext
                items={activeProjects.map(p => p.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className="space-y-1">
                  {activeProjects.map(project => (
                    <SortableProjectRow
                      key={project.id}
                      project={project}
                      isActive={activeProjectId === project.id}
                      isCompleted={progressMap[project.id] === 100}
                      isCollapsed={collapsed}
                      isEditing={editingProjectId === project.id}
                      editName={editProjectName}
                      draggable={true}
                      onSelect={() => handleSelectProjectAndCloseDrawer(project.id)}
                      onStartEdit={() => {
                        setEditingProjectId(project.id);
                        setEditProjectName(project.name);
                      }}
                      onEditNameChange={setEditProjectName}
                      onEditSubmit={handleRenameProjectSubmit}
                      onCancelEdit={() => setEditingProjectId(null)}
                      onDuplicate={() => setProjectToDuplicate({ id: project.id, name: project.name })}
                      onDelete={() => setProjectToDelete({ id: project.id, name: project.name })}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          </div>

          {/* Checkmated Projects */}
          {completedProjects.length > 0 && (
            <div className="space-y-2">
              <div className={`px-3 ${collapsed ? 'flex justify-center px-0' : ''}`}>
                {!collapsed ? (
                  <h3 className="text-[11px] font-bold text-amber-500/80 uppercase tracking-widest">Checkmated</h3>
                ) : (
                  <div className="h-px w-full bg-slate-100 dark:bg-slate-800" />
                )}
              </div>
              <div className="space-y-1">
                {completedProjects.map(project => (
                  <SortableProjectRow
                    key={project.id}
                    project={project}
                    isActive={activeProjectId === project.id}
                    isCompleted={true}
                    isCollapsed={collapsed}
                    isEditing={editingProjectId === project.id}
                    editName={editProjectName}
                    draggable={false}
                    onSelect={() => handleSelectProjectAndCloseDrawer(project.id)}
                    onStartEdit={() => {
                      setEditingProjectId(project.id);
                      setEditProjectName(project.name);
                    }}
                    onEditNameChange={setEditProjectName}
                    onEditSubmit={handleRenameProjectSubmit}
                    onCancelEdit={() => setEditingProjectId(null)}
                    onDuplicate={() => setProjectToDuplicate({ id: project.id, name: project.name })}
                    onDelete={() => setProjectToDelete({ id: project.id, name: project.name })}
                  />
                ))}
              </div>
            </div>
          )}
        </nav>

        {/* Sidebar Footer */}
        <div className={`p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 safe-bottom ${collapsed ? 'flex flex-col items-center space-y-2' : 'space-y-1.5'}`}>
          {user.isLocal && !collapsed && (
            <button
              onClick={() => { setIsSettingsOpen(true); setIsMobileSidebarOpen(false); }}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-xs font-bold hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors"
              title="Data is stored only on this device. Open Settings to export or migrate to Cloud."
            >
              <span className="flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5" />
                <span>Offline Local Mode</span>
              </span>
              <span className="text-[10px] underline">Sync</span>
            </button>
          )}

          {showInstallNudge && (
            <button
              onClick={handleInstallClick}
              className={`flex items-center space-x-3 px-3 py-2 rounded-xl bg-action-indigo/10 text-action-indigo hover:bg-action-indigo hover:text-white transition-all w-full border border-action-indigo/20 ${collapsed ? 'justify-center px-0' : ''}`}
              title="Install CheckMate"
            >
              <Download className="w-4 h-4 flex-shrink-0" />
              {!collapsed && <span className="text-xs font-bold">Install App</span>}
            </button>
          )}

          <button
            onClick={cycleTheme}
            className={`flex items-center space-x-3 px-3 py-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors w-full ${collapsed ? 'justify-center px-0' : ''}`}
            title={`Theme: ${theme}`}
          >
            <ThemeIcon className="w-4 h-4 flex-shrink-0" />
            {!collapsed && <span className="text-xs font-semibold capitalize">{theme} Mode</span>}
          </button>

          <button
            onClick={() => { setIsSettingsOpen(true); setIsMobileSidebarOpen(false); }}
            className={`flex items-center space-x-3 px-3 py-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors w-full ${collapsed ? 'justify-center px-0' : ''}`}
            title="Settings"
          >
            <Settings className="w-4 h-4 flex-shrink-0" />
            {!collapsed && <span className="text-xs font-semibold">Settings</span>}
          </button>

          <div className={`flex items-center space-x-2.5 px-2 py-1.5 w-full ${collapsed ? 'justify-center px-0' : ''}`}>
            <UserAvatar user={user} size="sm" />
            {!collapsed && (
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate">
                {user.displayName || 'Local Workspace'}
              </span>
            )}
          </div>

          <button
            onClick={onLogout}
            title={collapsed ? (user.isLocal ? 'Exit Local Mode' : 'Logout') : ''}
            className={`flex items-center space-x-3 px-3 py-2 text-slate-600 dark:text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/30 hover:text-red-600 transition-colors rounded-xl w-full ${collapsed ? 'justify-center px-0' : ''}`}
          >
            <LogOut className="w-4 h-4 flex-shrink-0" />
            {!collapsed && (
              <span className="text-xs font-semibold text-red-600 dark:text-red-400">
                {user.isLocal ? 'Exit Local Mode' : 'Logout'}
              </span>
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col md:flex-row h-dvh bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors overflow-hidden">
      {/* Mobile Top Bar (#18) */}
      <header className="md:hidden flex items-center justify-between px-4 py-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex-shrink-0 z-30">
        <div className="flex items-center space-x-3 min-w-0">
          <button
            onClick={() => setIsMobileSidebarOpen(true)}
            className="p-2 -ml-1 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <Logo className="w-7 h-7 flex-shrink-0" />
          <span className="font-bold text-base truncate text-slate-900 dark:text-white">
            {activeProject ? activeProject.name : 'The Board'}
          </span>
        </div>
        <div className="flex items-center space-x-1">
          <button
            onClick={onOpenCommandPalette}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Search tasks and projects"
          >
            <Search className="w-5 h-5" />
          </button>
          <button
            onClick={() => setIsSettingsOpen(true)}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Open settings"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Mobile Slide-Over Sidebar Drawer */}
      {isMobileSidebarOpen && (
        <div className="md:hidden fixed inset-0 z-[400] flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setIsMobileSidebarOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[82vw] h-full shadow-2xl">
            {sidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Desktop Sidebar (Resizable width, collapsible) */}
      <aside
        style={{ width: isSidebarCollapsed ? 80 : sidebarWidth }}
        className={`hidden md:flex flex-col flex-shrink-0 relative ${
          isResizingSidebar ? '' : 'transition-[width] duration-200'
        }`}
      >
        <button
          onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          className="absolute -right-3 top-9 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full p-1 shadow-md z-20 hover:text-action-indigo transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-action-indigo"
          aria-label={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {isSidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>

        {!isSidebarCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            title="Drag to resize sidebar (double-click to reset)"
            onMouseDown={handleStartSidebarResize}
            onDoubleClick={() => {
              setSidebarWidth(256);
              localStorage.setItem('checkmate_sidebar_width', '256');
            }}
            className={`absolute top-0 right-0 w-1.5 h-full cursor-col-resize z-10 transition-colors ${
              isResizingSidebar ? 'bg-action-indigo/70' : 'hover:bg-action-indigo/40'
            }`}
          />
        )}

        {sidebarContent(false)}
      </aside>

      {/* Main Content */}
      <main className="flex-grow overflow-y-auto min-w-0">
        <div className="h-full py-5 px-4 sm:py-8 sm:px-8">
          {!activeProjectId ? (
            <div className="max-w-5xl mx-auto space-y-6 pb-10">
              {/* Board Header */}
              <header className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                    The Board
                  </h1>
                  <p className="text-sm text-slate-500 mt-1">
                    Your unified command center across every project.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setIsGlobalNotesOpen(true)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-all ${
                      hasGlobalNotes
                        ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60 hover:bg-amber-100'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-action-indigo hover:text-action-indigo'
                    }`}
                    title="Open quick scratchpad notes"
                  >
                    <StickyNote className="w-4 h-4" />
                    <span>Scratchpad</span>
                    {hasGlobalNotes && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
                  </button>

                  <button
                    onClick={() => setShowBoardDone(!showBoardDone)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                      showBoardDone
                        ? 'bg-victory-green text-white shadow-md shadow-emerald-200 dark:shadow-none'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-victory-green hover:text-victory-green'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{showBoardDone ? 'Hide Done' : `Done (${completedBoardTasks.length})`}</span>
                  </button>
                </div>
              </header>

              {/* Smart Quick-Add */}
              <SmartQuickAdd
                projects={projects}
                checklists={checklists}
                onAddTask={onAddTask}
                activeProjectId={activeProjectId}
              />

              {/* Up Next Section */}
              <section className="glass-card rounded-2xl overflow-hidden">
                <div className="p-4 bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="font-bold text-slate-800 dark:text-slate-100 flex items-center space-x-2">
                      <ListTodo className="w-5 h-5 text-action-indigo" />
                      <span>Up Next</span>
                    </h2>

                    <div className="flex items-center bg-white dark:bg-slate-900 rounded-xl p-0.5 border border-slate-200 dark:border-slate-700 text-[10px] font-bold uppercase tracking-wider">
                      {(
                        [
                          { key: 'manual', label: 'Manual' },
                          { key: 'newest', label: 'Newest' },
                          { key: 'priority', label: 'Priority' },
                          { key: 'due', label: 'Due' },
                        ] as const
                      ).map(tab => (
                        <button
                          key={tab.key}
                          onClick={() => setSortBy(tab.key)}
                          className={`px-2.5 py-1 rounded-lg transition-all ${
                            sortBy === tab.key
                              ? 'bg-action-indigo text-white shadow-xs'
                              : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <span className="text-xs bg-slate-200/80 dark:bg-slate-700 px-2.5 py-1 rounded-full font-bold text-slate-600 dark:text-slate-300">
                    {activeTasks.length} {activeTasks.length === 1 ? 'task' : 'tasks'}
                  </span>
                </div>

                <div className="p-3 sm:p-4 space-y-1">
                  {activeTasks.length > 0 ? (
                    <DndContext
                      sensors={sensors}
                      collisionDetection={closestCenter}
                      onDragEnd={handleBoardTaskDragEnd}
                      modifiers={[restrictToVerticalAxis, restrictToParentElement]}
                    >
                      <SortableContext
                        items={activeTasks.map(t => t.id)}
                        strategy={verticalListSortingStrategy}
                      >
                        {activeTasks.map((task, idx) => (
                          <TaskItem
                            key={task.id}
                            task={task}
                            allTasks={tasks}
                            projects={projects}
                            checklists={checklists}
                            customLinkPrefixes={preferences.customLinkPrefixes}
                            onToggle={onToggleTask}
                            onAddSubtask={onAddSubtask}
                            onEdit={onEditTask}
                            onUpdate={onUpdateTask}
                            onDelete={onDeleteTask}
                            onMove={onMoveTask}
                            onMoveStep={handleBoardTaskStep}
                            canMoveUp={idx > 0}
                            canMoveDown={idx < activeTasks.length - 1}
                            hideGrip={sortBy !== 'manual'}
                            showProjectName={true}
                          />
                        ))}
                      </SortableContext>
                    </DndContext>
                  ) : (
                    <div className="py-12 text-center text-slate-400">
                      <CheckSquare className="w-12 h-12 mx-auto mb-3 opacity-20" />
                      <p className="font-semibold text-base text-slate-500 dark:text-slate-300">All caught up!</p>
                      <p className="text-xs mt-1">Add a new task above or enjoy the calm.</p>
                    </div>
                  )}
                </div>
              </section>

              {/* Snoozed / Waiting Section (#19) */}
              {snoozedTasks.length > 0 && (
                <section className="glass-card rounded-2xl overflow-hidden border-amber-200/60 dark:border-amber-900/40">
                  <button
                    onClick={() => setShowSnoozedSection(!showSnoozedSection)}
                    className="w-full p-4 bg-amber-50/60 dark:bg-amber-950/20 flex items-center justify-between text-left hover:bg-amber-50 dark:hover:bg-amber-950/30 transition-colors"
                  >
                    <div className="flex items-center space-x-2.5">
                      <Clock className="w-4 h-4 text-amber-500" />
                      <h2 className="font-bold text-sm text-amber-800 dark:text-amber-300">
                        Snoozed &amp; Waiting
                      </h2>
                      <span className="text-xs bg-amber-200/70 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 px-2 py-0.5 rounded-full font-bold">
                        {snoozedTasks.length}
                      </span>
                    </div>
                    {showSnoozedSection ? (
                      <ChevronDown className="w-4 h-4 text-amber-500" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-amber-500" />
                    )}
                  </button>

                  {showSnoozedSection && (
                    <div className="p-3 sm:p-4 space-y-1 border-t border-amber-100 dark:border-amber-900/30">
                      {snoozedTasks.map(task => (
                        <TaskItem
                          key={task.id}
                          task={task}
                          allTasks={tasks}
                          projects={projects}
                          checklists={checklists}
                          customLinkPrefixes={preferences.customLinkPrefixes}
                          onToggle={onToggleTask}
                          onAddSubtask={onAddSubtask}
                          onEdit={onEditTask}
                          onUpdate={onUpdateTask}
                          onDelete={onDeleteTask}
                          onMove={onMoveTask}
                          hideGrip={true}
                          showProjectName={true}
                        />
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Completed Tasks Viewer on The Board (#1) */}
              {showBoardDone && (
                <section className="glass-card rounded-2xl overflow-hidden border-emerald-200/70 dark:border-emerald-900/40">
                  <div className="p-4 bg-emerald-50/60 dark:bg-emerald-950/20 border-b border-emerald-100 dark:border-emerald-900/40 flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <CheckCircle2 className="w-5 h-5 text-victory-green" />
                      <h2 className="font-bold text-victory-green">Completed Tasks</h2>
                    </div>
                    <span className="text-xs bg-emerald-100 dark:bg-emerald-900/50 text-victory-green px-2.5 py-0.5 rounded-full font-bold">
                      {completedBoardTasks.length} done
                    </span>
                  </div>

                  <div className="p-3 sm:p-4 space-y-1">
                    {completedBoardTasks.length > 0 ? (
                      completedBoardTasks.map(task => (
                        <TaskItem
                          key={task.id}
                          task={task}
                          allTasks={tasks}
                          projects={projects}
                          checklists={checklists}
                          customLinkPrefixes={preferences.customLinkPrefixes}
                          onToggle={onToggleTask}
                          onAddSubtask={onAddSubtask}
                          onEdit={onEditTask}
                          onUpdate={onUpdateTask}
                          onDelete={onDeleteTask}
                          onMove={onMoveTask}
                          hideGrip={true}
                          showProjectName={true}
                        />
                      ))
                    ) : (
                      <p className="py-8 text-center text-sm text-slate-400">
                        No completed tasks yet. Check off a task to see it here!
                      </p>
                    )}
                  </div>
                </section>
              )}
            </div>
          ) : (
            children
          )}
        </div>
      </main>

      {/* Global Scratchpad Drawer (#2) */}
      <ScratchpadDrawer
        isOpen={isGlobalNotesOpen}
        onClose={() => setIsGlobalNotesOpen(false)}
        title="Quick Scratchpad"
        subtitle="Global notes across your workspace"
        value={preferences.globalNotes || ''}
        onSave={(notes) => onUpdatePreferences({ globalNotes: notes })}
      />

      {/* Delete Project Confirmation */}
      <ConfirmationDialog
        isOpen={!!projectToDelete}
        title="Delete Project"
        message={`Are you sure you want to delete "${projectToDelete?.name}"? This action cannot be undone and all tasks within it will be lost.`}
        confirmLabel="Delete Project"
        onConfirm={() => {
          if (projectToDelete) onDeleteProject(projectToDelete.id);
          setProjectToDelete(null);
        }}
        onCancel={() => setProjectToDelete(null)}
        isDanger={true}
      />

      {/* Duplicate Project Dialog */}
      <DuplicateProjectDialog
        isOpen={!!projectToDuplicate}
        projectName={projectToDuplicate?.name || ''}
        onConfirm={(newName, copyTasks) => {
          if (projectToDuplicate) onDuplicateProject(projectToDuplicate.id, newName, copyTasks);
          setProjectToDuplicate(null);
        }}
        onCancel={() => setProjectToDuplicate(null)}
      />

      {/* Settings Dialog */}
      <SettingsDialog
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        user={user}
        projects={projects}
        checklists={checklists}
        tasks={tasks}
        preferences={preferences}
        onUpdatePreferences={onUpdatePreferences}
        onDeleteData={onDeleteAccountData}
        onResetOnboarding={onResetOnboarding}
        onImportRawText={onImportRawText}
        onMigrateLocalToCloud={onMigrateLocalToCloud}
        onMigrateCloudToLocal={onMigrateCloudToLocal}
      />
    </div>
  );
};

export default Dashboard;
