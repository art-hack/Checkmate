import { useState, type FC, type FormEvent, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckCircle2,
  Circle,
  ChevronDown,
  ChevronRight,
  Plus,
  Edit2,
  Move,
  ListTodo,
  Hash,
  X,
  GripVertical,
  Trash2,
  Calendar,
  Flag,
  MoreHorizontal,
  ExternalLink,
  Link2,
  Clock,
  ArrowUp,
  ArrowDown,
  ArrowDownToLine,
  Sun
} from 'lucide-react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import ConfirmationDialog from './ConfirmationDialog';
import {
  parseTaskContent,
  resolveLinkHref,
  sanitizeSafeUrl,
  isTaskSnoozed,
  formatSnoozeLabel
} from './linkUtils';
import {
  DEFAULT_LINK_PREFIXES,
  type Task,
  type Project,
  type Checklist,
  type CustomLinkPrefix,
  type TaskLink
} from './types';

interface TaskItemProps {
  task: Task;
  allTasks: Task[];
  projects?: Project[];
  checklists?: Checklist[];
  customLinkPrefixes?: CustomLinkPrefix[];
  onToggle: (taskId: string) => void;
  onAddSubtask: (parentId: string, text: string) => void;
  onEdit: (taskId: string, newText: string) => void;
  onUpdate: (taskId: string, updates: Partial<Task>) => void;
  onDelete: (taskId: string) => void;
  onMove?: (taskId: string, newProjectId: string, newChecklistId: string) => void;
  onMoveStep?: (taskId: string, direction: 'up' | 'down' | 'bottom') => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  hideGrip?: boolean;
  showProjectName?: boolean;
}

const TaskItem: FC<TaskItemProps> = ({
  task,
  allTasks,
  projects,
  checklists,
  customLinkPrefixes = DEFAULT_LINK_PREFIXES,
  onToggle,
  onAddSubtask,
  onEdit,
  onUpdate,
  onDelete,
  onMove,
  onMoveStep,
  canMoveUp = false,
  canMoveDown = false,
  hideGrip = false,
  showProjectName = false
}) => {
  const [isExpanded, setIsExpanded] = useState(true);
  const [showAddSubtask, setShowAddSubtask] = useState(false);
  const [newSubtaskText, setNewSubtaskText] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(task.text);

  // Separate Link attachment state (#10)
  const [showAttachLink, setShowAttachLink] = useState(false);
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkLabel, setNewLinkLabel] = useState('');

  // Menus & popovers
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showSnoozeSubmenu, setShowSnoozeSubmenu] = useState(false);
  const [customSnoozeValue, setCustomSnoozeValue] = useState('');
  const [showMoveMenu, setShowMoveMenu] = useState(false);
  const [selectedMoveProject, setSelectedMoveProject] = useState<Project | null>(null);
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0 });
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const editInputRef = useRef<HTMLInputElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const mobileMoreButtonRef = useRef<HTMLButtonElement>(null);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: task.id, disabled: hideGrip });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const subtasks = allTasks.filter(t => t.parentId === task.id).sort((a, b) => a.order - b.order);

  const startEditing = () => {
    setEditText(task.text);
    setIsEditing(true);
  };

  useEffect(() => {
    if (isEditing) {
      editInputRef.current?.focus();
    }
  }, [isEditing]);

  const handleToggle = () => {
    onToggle(task.id);
  };

  const openClampedMenu = (anchor: HTMLElement | null, menuWidth = 224, estimatedHeight = 320) => {
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    let left = rect.right - menuWidth;
    if (left < 12) left = 12;
    if (left + menuWidth > viewportW - 12) left = viewportW - menuWidth - 12;

    let top = rect.bottom + 6;
    if (top + estimatedHeight > viewportH - 12) {
      top = Math.max(12, rect.top - estimatedHeight - 6);
    }

    setMenuPosition({ top, left });
  };

  const toggleMoreMenu = (fromMobile = false) => {
    const anchor = fromMobile ? mobileMoreButtonRef.current : moreButtonRef.current;
    openClampedMenu(anchor, 224, 340);
    setShowSnoozeSubmenu(false);
    setShowMoreMenu(prev => !prev);
  };

  const handleAddSubtask = (e: FormEvent) => {
    e.preventDefault();
    if (newSubtaskText.trim()) {
      onAddSubtask(task.id, newSubtaskText.trim());
      setNewSubtaskText('');
      setShowAddSubtask(false);
      setIsExpanded(true);
    }
  };

  const handleEditSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    if (editText.trim() && editText.trim() !== task.text) {
      onEdit(task.id, editText.trim());
    }
    setIsEditing(false);
  };

  const handleAttachLinkSubmit = (e: FormEvent) => {
    e.preventDefault();
    const rawUrl = newLinkUrl.trim();
    if (!rawUrl) return;

    const resolved = resolveLinkHref(rawUrl, customLinkPrefixes);
    const href = resolved ? resolved.href : sanitizeSafeUrl(rawUrl);
    if (!href) return; // Reject unsafe schemes like javascript: or data:
    const label = newLinkLabel.trim() || resolved?.displayLabel || rawUrl.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0];

    const newLink: TaskLink = {
      id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      url: href,
      label
    };
    const nextLinks = [...(task.links || []), newLink];
    onUpdate(task.id, { links: nextLinks });
    setNewLinkUrl('');
    setNewLinkLabel('');
    setShowAttachLink(false);
  };

  const handleRemoveAttachedLink = (linkId: string) => {
    const nextLinks = (task.links || []).filter(l => l.id !== linkId);
    onUpdate(task.id, { links: nextLinks });
  };

  const handleSnoozePreset = (type: '2h' | 'tomorrow' | 'nextweek' | 'waiting' | 'clear') => {
    if (type === 'clear') {
      onUpdate(task.id, { snoozedUntil: null, isWaiting: false });
    } else if (type === 'waiting') {
      onUpdate(task.id, { snoozedUntil: null, isWaiting: true });
    } else {
      const target = new Date();
      if (type === '2h') {
        target.setHours(target.getHours() + 2);
      } else if (type === 'tomorrow') {
        target.setDate(target.getDate() + 1);
        target.setHours(9, 0, 0, 0);
      } else if (type === 'nextweek') {
        const day = target.getDay();
        const daysUntilMonday = ((8 - day) % 7) || 7;
        target.setDate(target.getDate() + daysUntilMonday);
        target.setHours(9, 0, 0, 0);
      }
      onUpdate(task.id, { snoozedUntil: target, isWaiting: false });
    }
    setShowSnoozeSubmenu(false);
    setShowMoreMenu(false);
  };

  const handleCustomSnoozeSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!customSnoozeValue) return;
    const date = new Date(customSnoozeValue);
    if (!isNaN(date.getTime())) {
      onUpdate(task.id, { snoozedUntil: date, isWaiting: false });
      setCustomSnoozeValue('');
      setShowSnoozeSubmenu(false);
      setShowMoreMenu(false);
    }
  };

  const handleMoveMenuToggle = () => {
    setShowMoreMenu(false);
    setShowMoveMenu(true);
  };

  const handleMoveSelect = (checklistId: string) => {
    if (onMove && selectedMoveProject) {
      onMove(task.id, selectedMoveProject.id, checklistId);
      setShowMoveMenu(false);
      setSelectedMoveProject(null);
    }
  };

  const handleDeleteClick = () => {
    setShowMoreMenu(false);
    if (subtasks.length > 0) {
      setShowDeleteConfirm(true);
    } else {
      onDelete(task.id);
    }
  };

  const cyclePriority = () => {
    const priorities: ('low' | 'medium' | 'high')[] = ['low', 'medium', 'high'];
    const currentIdx = priorities.indexOf(task.priority || 'low');
    const nextPriority = priorities[(currentIdx + 1) % priorities.length];
    onUpdate(task.id, { priority: nextPriority });
  };

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const date = e.target.value ? new Date(e.target.value + 'T00:00:00') : null;
    onUpdate(task.id, { dueDate: date });
    setShowMoreMenu(false);
  };

  const isOverdue = task.dueDate && new Date(task.dueDate) < new Date() && !task.completed;
  const snoozed = isTaskSnoozed(task);
  const snoozeText = snoozed ? formatSnoozeLabel(task) : '';

  const priorityColors = {
    high: 'text-red-500 fill-red-500',
    medium: 'text-amber-500 fill-amber-500',
    low: 'text-emerald-500 fill-emerald-500'
  };

  const { segments, extractedLinks } = parseTaskContent(task.text, customLinkPrefixes);
  const attachedLinks = task.links || [];
  const hasAnyLinkChips = extractedLinks.length > 0 || attachedLinks.length > 0;

  const renderTaskContent = () => {
    return (
      <div className="flex flex-col min-w-0">
        {segments.length > 0 && (
          <span
            className={`whitespace-normal break-words leading-snug ${
              task.completed
                ? 'task-completed'
                : isOverdue
                  ? 'text-red-600 dark:text-red-400 font-medium'
                  : 'text-slate-700 dark:text-slate-200'
            }`}
          >
            {segments.map((seg, idx) =>
              seg.type === 'markdown-link' && seg.href ? (
                <a
                  key={idx}
                  href={seg.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-0.5 text-action-indigo dark:text-indigo-300 font-medium underline decoration-action-indigo/40 hover:decoration-action-indigo underline-offset-2 mx-0.5"
                  style={{ textDecorationLine: 'underline' }}
                  title={seg.href}
                >
                  <span>{seg.text}</span>
                  <ExternalLink className="w-3 h-3 inline flex-shrink-0" />
                </a>
              ) : (
                <span key={idx}>{seg.text}</span>
              )
            )}
          </span>
        )}

        {hasAnyLinkChips && (
          <div className="flex flex-wrap gap-1.5 mt-1.5" style={{ textDecoration: 'none' }}>
            {extractedLinks.map((link, index) => (
              <a
                key={`ext-${index}`}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center space-x-1 px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-action-indigo hover:text-white dark:hover:bg-action-indigo dark:hover:text-white rounded-md text-[11px] font-semibold transition-colors border border-indigo-200/80 dark:border-indigo-700/60 no-underline"
                title={link.href}
              >
                <ExternalLink className="w-2.5 h-2.5 flex-shrink-0" />
                <span className="truncate max-w-[170px]">{link.label}</span>
              </a>
            ))}

            {attachedLinks.map(link => {
              const safeUrl = sanitizeSafeUrl(link.url);
              if (!safeUrl) return null;
              return (
              <span
                key={`att-${link.id}`}
                className="group/chip inline-flex items-center bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 rounded-md text-[11px] font-semibold border border-emerald-200/80 dark:border-emerald-700/60 overflow-hidden"
              >
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center space-x-1 px-2 py-0.5 hover:bg-emerald-600 hover:text-white transition-colors no-underline"
                  title={safeUrl}
                >
                  <Link2 className="w-2.5 h-2.5 flex-shrink-0" />
                  <span className="truncate max-w-[160px]">{link.label || safeUrl}</span>
                </a>
                {!task.completed && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemoveAttachedLink(link.id);
                    }}
                    className="px-1 py-0.5 text-emerald-500 hover:bg-red-500 hover:text-white transition-colors"
                    title="Remove link"
                    aria-label={`Remove link ${link.label || safeUrl}`}
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </span>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`relative ${
        task.parentId
          ? 'ml-6 sm:ml-8 border-l-2 border-slate-200 dark:border-slate-800 pl-3 sm:pl-4'
          : hideGrip
            ? 'pl-2'
            : 'pl-2 sm:pl-8'
      } pr-1 sm:pr-2 py-1.5 min-w-0 rounded-xl hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors ${
        isDragging ? 'z-50 shadow-lg bg-white dark:bg-slate-800' : ''
      }`}
    >
      <div className="flex items-start group min-h-[32px] min-w-0 relative">
        {/* Drag Handle (desktop hover) */}
        {!hideGrip && (
          <div
            {...attributes}
            {...listeners}
            className="hidden sm:flex absolute -left-7 top-1 cursor-grab active:cursor-grabbing text-slate-300 dark:text-slate-600 hover:text-slate-500 dark:hover:text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0 p-1 touch-none"
            aria-label="Drag to reorder"
          >
            <GripVertical className="w-4 h-4" />
          </div>
        )}

        <button
          onClick={handleToggle}
          className="mr-2.5 mt-0.5 focus:outline-none flex-shrink-0"
          aria-label={task.completed ? "Mark as incomplete" : "Mark as complete"}
        >
          {task.completed ? (
            <CheckCircle2 className="w-5 h-5 text-victory-green" />
          ) : (
            <Circle className="w-5 h-5 text-slate-400 dark:text-slate-600 group-hover:text-action-indigo dark:group-hover:text-action-indigo transition-colors" />
          )}
        </button>

        <div className="flex flex-col flex-grow min-w-0 pr-1">
          <div className="flex items-start justify-between gap-2">
            {isEditing ? (
              <form onSubmit={handleEditSubmit} className="flex-grow min-w-0">
                <input
                  ref={editInputRef}
                  type="text"
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  onBlur={() => handleEditSubmit()}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setEditText(task.text);
                      setIsEditing(false);
                    }
                  }}
                  className="w-full bg-transparent border-b border-action-indigo outline-none px-1 py-0.5 text-sm text-slate-900 dark:text-slate-100"
                />
              </form>
            ) : (
              <div
                onDoubleClick={startEditing}
                className="flex-grow cursor-pointer min-w-0 py-0.5 text-sm"
              >
                {renderTaskContent()}
              </div>
            )}

            {/* Metadata Group (hides on desktop hover so floating actions stay clean) */}
            <div className="flex items-center flex-wrap justify-end gap-1.5 flex-shrink-0 sm:group-hover:opacity-0 transition-opacity pt-0.5">
              {/* Skip #11: only display elevated priority flags (medium / high) on the row */}
              {task.priority && task.priority !== 'low' && (
                <Flag className={`w-3.5 h-3.5 ${priorityColors[task.priority]}`} />
              )}
              {snoozed && (
                <div className="flex items-center space-x-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100/80 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60">
                  <Clock className="w-2.5 h-2.5" />
                  <span>{snoozeText}</span>
                </div>
              )}
              {task.dueDate && (
                <div
                  className={`flex items-center space-x-1 text-[10px] font-bold px-1.5 py-0.5 rounded ${
                    isOverdue
                      ? 'bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Calendar className="w-2.5 h-2.5" />
                  <span>{new Date(task.dueDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                </div>
              )}
              {showProjectName && projects && (
                <div className="hidden sm:block text-[10px] font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/70 px-2 py-0.5 rounded uppercase tracking-wider max-w-[140px] truncate border border-slate-200 dark:border-slate-700/60">
                  {projects.find(p => p.id === task.projectId)?.name}
                </div>
              )}
            </div>

            {/* Always-visible compact actions on Mobile / Touch screens */}
            <div className="flex sm:hidden items-center flex-shrink-0 space-x-0.5">
              {subtasks.length > 0 && (
                <button
                  onClick={() => setIsExpanded(!isExpanded)}
                  className="p-1.5 text-slate-400 hover:text-action-indigo rounded-lg"
                  aria-label={isExpanded ? 'Collapse subtasks' : 'Expand subtasks'}
                >
                  {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>
              )}
              <button
                ref={mobileMoreButtonRef}
                onClick={() => toggleMoreMenu(true)}
                className="p-1.5 text-slate-400 hover:text-action-indigo rounded-lg"
                aria-label="Task actions"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Subtle project badge on mobile below text */}
          {showProjectName && projects && (
            <div className="sm:hidden mt-1">
              <span className="inline-block text-[10px] font-bold text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-800/70 px-2 py-0.5 rounded uppercase tracking-wider truncate max-w-[180px]">
                {projects.find(p => p.id === task.projectId)?.name}
              </span>
            </div>
          )}
        </div>

        {/* Desktop Floating Action Bar */}
        <div className="hidden sm:flex absolute right-0 top-0.5 items-center space-x-0.5 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md rounded-lg p-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-all z-10 shadow-sm border border-slate-200/60 dark:border-slate-700/60">
          <button
            onClick={startEditing}
            className="p-1 text-slate-500 dark:text-slate-400 hover:text-action-indigo rounded transition-colors"
            title="Edit task"
            aria-label="Edit task"
          >
            <Edit2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setShowAddSubtask(!showAddSubtask)}
            className="p-1 text-slate-500 dark:text-slate-400 hover:text-action-indigo rounded transition-colors"
            title="Add subtask"
            aria-label="Add subtask"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleDeleteClick}
            className="p-1 text-slate-500 dark:text-slate-400 hover:text-red-500 rounded transition-colors"
            title="Delete task"
            aria-label="Delete task"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            ref={moreButtonRef}
            onClick={() => toggleMoreMenu(false)}
            className={`p-1 rounded transition-colors ${showMoreMenu ? 'bg-action-indigo/10 text-action-indigo' : 'text-slate-500 dark:text-slate-400 hover:text-action-indigo'}`}
            title="More actions"
            aria-label="More actions"
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
          </button>
          {subtasks.length > 0 && (
            <button
              onClick={() => setIsExpanded(!isExpanded)}
              className="p-1 text-slate-500 dark:text-slate-400 hover:text-action-indigo rounded transition-colors"
              aria-label={isExpanded ? 'Collapse subtasks' : 'Expand subtasks'}
            >
              {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Portaled More Menu (Viewport-clamped for mobile & desktop) */}
      {showMoreMenu && createPortal(
        <div
          className="fixed z-[300]"
          style={{ top: menuPosition.top, left: menuPosition.left }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="w-56 bg-white dark:bg-slate-800 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden py-1 text-slate-700 dark:text-slate-200"
          >
            {!showSnoozeSubmenu ? (
              <>
                {/* Mobile quick actions included in menu */}
                <button
                  onClick={() => { setShowMoreMenu(false); startEditing(); }}
                  className="sm:hidden w-full flex items-center space-x-3 px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                >
                  <Edit2 className="w-4 h-4 text-slate-400" />
                  <span>Edit Task</span>
                </button>
                <button
                  onClick={() => { setShowMoreMenu(false); setShowAddSubtask(true); }}
                  className="sm:hidden w-full flex items-center space-x-3 px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                >
                  <Plus className="w-4 h-4 text-slate-400" />
                  <span>Add Subtask</span>
                </button>

                <button
                  onClick={cyclePriority}
                  className="w-full flex items-center space-x-3 px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                >
                  <Flag className={`w-4 h-4 ${priorityColors[task.priority || 'low']}`} />
                  <span>Priority: <span className="capitalize font-medium">{task.priority || 'Low'}</span></span>
                </button>

                <div className="flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors">
                  <div className="relative flex-grow flex items-center space-x-3 px-4 py-2 text-sm cursor-pointer">
                    <Calendar className="w-4 h-4 text-slate-400" />
                    <span>{task.dueDate ? 'Change Due Date' : 'Set Due Date'}</span>
                    <input type="date" onChange={handleDateChange} className="absolute inset-0 opacity-0 cursor-pointer w-full h-full" />
                  </div>
                  {task.dueDate && (
                    <button
                      type="button"
                      onClick={() => {
                        onUpdate(task.id, { dueDate: null });
                        setShowMoreMenu(false);
                      }}
                      className="px-2.5 py-1 mr-2 text-[11px] font-bold text-slate-400 hover:text-red-500 rounded"
                      title="Clear due date"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <button
                  onClick={() => { setShowMoreMenu(false); setShowAttachLink(true); }}
                  className="w-full flex items-center space-x-3 px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                >
                  <Link2 className="w-4 h-4 text-slate-400" />
                  <span>Attach Link</span>
                </button>

                {!task.completed && (
                  <button
                    onClick={() => setShowSnoozeSubmenu(true)}
                    className="w-full flex items-center justify-between px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                  >
                    <div className="flex items-center space-x-3">
                      <Clock className={`w-4 h-4 ${snoozed ? 'text-amber-500' : 'text-slate-400'}`} />
                      <span>{snoozed ? 'Snooze / Wake Up' : 'Snooze / Wait'}</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                )}

                {/* Reorder Up / Down / Send to Bottom (#19) */}
                {onMoveStep && !task.completed && (canMoveUp || canMoveDown) && (
                  <>
                    <div className="h-px bg-slate-100 dark:bg-slate-700 my-1" />
                    <div className="px-3 py-1 flex items-center justify-between gap-1">
                      <button
                        disabled={!canMoveUp}
                        onClick={() => { onMoveStep(task.id, 'up'); setShowMoreMenu(false); }}
                        className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-slate-700/60 hover:bg-action-indigo/10 hover:text-action-indigo disabled:opacity-35 transition-colors"
                        title="Move Up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                        <span>Up</span>
                      </button>
                      <button
                        disabled={!canMoveDown}
                        onClick={() => { onMoveStep(task.id, 'down'); setShowMoreMenu(false); }}
                        className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-slate-700/60 hover:bg-action-indigo/10 hover:text-action-indigo disabled:opacity-35 transition-colors"
                        title="Move Down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                        <span>Down</span>
                      </button>
                      <button
                        disabled={!canMoveDown}
                        onClick={() => { onMoveStep(task.id, 'bottom'); setShowMoreMenu(false); }}
                        className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-slate-700/60 hover:bg-amber-500/10 hover:text-amber-600 disabled:opacity-35 transition-colors"
                        title="Send to Bottom"
                      >
                        <ArrowDownToLine className="w-3.5 h-3.5" />
                        <span>End</span>
                      </button>
                    </div>
                  </>
                )}

                {onMove && !task.parentId && (
                  <>
                    <div className="h-px bg-slate-100 dark:bg-slate-700 my-1" />
                    <button
                      onClick={handleMoveMenuToggle}
                      className="w-full flex items-center space-x-3 px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                    >
                      <Move className="w-4 h-4 text-slate-400" />
                      <span>Move to Project</span>
                    </button>
                  </>
                )}

                <div className="h-px bg-slate-100 dark:bg-slate-700 my-1" />
                <button
                  onClick={handleDeleteClick}
                  className="w-full flex items-center space-x-3 px-4 py-2 text-sm text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Task</span>
                </button>
              </>
            ) : (
              /* Snooze / Waiting Submenu */
              <div className="py-1">
                <button
                  onClick={() => setShowSnoozeSubmenu(false)}
                  className="w-full flex items-center space-x-2 px-3 py-1.5 text-xs font-bold text-action-indigo border-b border-slate-100 dark:border-slate-700 mb-1"
                >
                  <ChevronRight className="w-3.5 h-3.5 rotate-180" />
                  <span>Snooze / Waiting</span>
                </button>

                {snoozed && (
                  <button
                    onClick={() => handleSnoozePreset('clear')}
                    className="w-full flex items-center space-x-2.5 px-4 py-2 text-sm text-victory-green font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors"
                  >
                    <Sun className="w-4 h-4" />
                    <span>Wake Up Now</span>
                  </button>
                )}

                <button
                  onClick={() => handleSnoozePreset('2h')}
                  className="w-full flex items-center justify-between px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                >
                  <span>Later today</span>
                  <span className="text-[11px] text-slate-400">+2 hrs</span>
                </button>
                <button
                  onClick={() => handleSnoozePreset('tomorrow')}
                  className="w-full flex items-center justify-between px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                >
                  <span>Tomorrow</span>
                  <span className="text-[11px] text-slate-400">9:00 AM</span>
                </button>
                <button
                  onClick={() => handleSnoozePreset('nextweek')}
                  className="w-full flex items-center justify-between px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                >
                  <span>Next week</span>
                  <span className="text-[11px] text-slate-400">Mon 9 AM</span>
                </button>
                <button
                  onClick={() => handleSnoozePreset('waiting')}
                  className="w-full flex items-center justify-between px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                >
                  <span>Waiting on someone</span>
                  <span className="text-[11px] text-amber-500 font-semibold">Indefinite</span>
                </button>

                <form onSubmit={handleCustomSnoozeSubmit} className="px-3 pt-2 pb-1 border-t border-slate-100 dark:border-slate-700 mt-1 space-y-1.5">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Custom date &amp; time
                  </label>
                  <input
                    type="datetime-local"
                    value={customSnoozeValue}
                    onChange={(e) => setCustomSnoozeValue(e.target.value)}
                    className="w-full text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 outline-none focus:border-action-indigo"
                  />
                  <button
                    type="submit"
                    disabled={!customSnoozeValue}
                    className="w-full py-1.5 text-xs font-bold bg-action-indigo text-white rounded-md hover:bg-indigo-700 disabled:opacity-40 transition-colors"
                  >
                    Set Snooze Time
                  </button>
                </form>
              </div>
            )}
          </motion.div>
          <div className="fixed inset-0 -z-10" onClick={() => setShowMoreMenu(false)} />
        </div>,
        document.body
      )}

      {/* Portaled Move-to-Project Menu */}
      {showMoveMenu && projects && checklists && createPortal(
        <div className="fixed z-[300]" style={{ top: menuPosition.top, left: menuPosition.left }}>
          <AnimatePresence>
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 5 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 5 }}
              className="w-64 bg-white dark:bg-slate-800 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden"
            >
              <div className="p-2 bg-slate-50 dark:bg-slate-700/50 flex items-center justify-between border-b border-slate-200 dark:border-slate-700">
                <span className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest px-2">
                  {selectedMoveProject ? 'Select Section' : 'Move Task'}
                </span>
                <button
                  onClick={() => { setShowMoveMenu(false); setSelectedMoveProject(null); }}
                  className="p-1 text-slate-400 dark:text-slate-500 hover:text-red-500 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="max-h-60 overflow-y-auto custom-scrollbar">
                {!selectedMoveProject ? (
                  projects.map(p => (
                    <button
                      key={p.id}
                      onClick={() => setSelectedMoveProject(p)}
                      className="w-full flex items-center space-x-3 px-4 py-3 text-left hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors border-b last:border-0 border-slate-100 dark:border-slate-800"
                    >
                      <Hash className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                      <span className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">{p.name}</span>
                    </button>
                  ))
                ) : (
                  <>
                    <button
                      onClick={() => setSelectedMoveProject(null)}
                      className="w-full flex items-center space-x-3 px-4 py-2 text-left bg-slate-50 dark:bg-slate-900/50 text-action-indigo font-bold border-b border-slate-100 dark:border-slate-800"
                    >
                      <ChevronRight className="w-4 h-4 rotate-180" />
                      <span className="text-xs">Back to Projects</span>
                    </button>
                    {checklists.filter(c => c.projectId === selectedMoveProject.id).map(c => (
                      <button
                        key={c.id}
                        onClick={() => handleMoveSelect(c.id)}
                        className="w-full flex items-center space-x-3 px-4 py-3 text-left hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors border-b last:border-0 border-slate-100 dark:border-slate-800"
                      >
                        <ListTodo className="w-4 h-4 text-action-indigo" />
                        <span className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">{c.name}</span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
          <div className="fixed inset-0 -z-10" onClick={() => { setShowMoveMenu(false); setSelectedMoveProject(null); }} />
        </div>,
        document.body
      )}

      {/* Inline Attach Link Popover Form (#10 - clutter-free) */}
      <AnimatePresence>
        {showAttachLink && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            onSubmit={handleAttachLinkSubmit}
            className="mt-2 ml-7 p-2.5 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 overflow-hidden"
          >
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                autoFocus
                type="text"
                value={newLinkUrl}
                onChange={(e) => setNewLinkUrl(e.target.value)}
                placeholder="URL or go/link..."
                className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-action-indigo"
              />
              <input
                type="text"
                value={newLinkLabel}
                onChange={(e) => setNewLinkLabel(e.target.value)}
                placeholder="Label (optional)"
                className="sm:w-32 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-action-indigo"
              />
            </div>
            <div className="flex justify-end space-x-2">
              <button
                type="button"
                onClick={() => { setShowAttachLink(false); setNewLinkUrl(''); setNewLinkLabel(''); }}
                className="px-2.5 py-1 text-xs font-semibold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!newLinkUrl.trim()}
                className="px-3 py-1 text-xs font-bold bg-action-indigo text-white rounded-lg hover:bg-indigo-700 disabled:opacity-40"
              >
                Attach
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Inline Add Subtask Form */}
      <AnimatePresence>
        {showAddSubtask && (
          <motion.form
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            onSubmit={handleAddSubtask}
            className="mt-2 flex items-center gap-2 ml-7"
          >
            <input
              autoFocus
              type="text"
              value={newSubtaskText}
              onChange={(e) => setNewSubtaskText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setShowAddSubtask(false);
                  setNewSubtaskText('');
                }
              }}
              placeholder="New subtask... (Enter to add)"
              className="flex-grow border-b border-action-indigo bg-transparent outline-none px-2 py-1 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
            <button
              type="submit"
              disabled={!newSubtaskText.trim()}
              className="px-2.5 py-1 bg-action-indigo text-white rounded-md text-xs font-bold disabled:opacity-40"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => { setShowAddSubtask(false); setNewSubtaskText(''); }}
              className="p-1 text-slate-400 hover:text-slate-600"
              aria-label="Cancel subtask"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Nested Subtasks */}
      <AnimatePresence>
        {isExpanded && subtasks.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            {subtasks.map(subtask => (
              <TaskItem
                key={subtask.id}
                task={subtask}
                allTasks={allTasks}
                projects={projects}
                checklists={checklists}
                customLinkPrefixes={customLinkPrefixes}
                onToggle={onToggle}
                onAddSubtask={onAddSubtask}
                onEdit={onEdit}
                onUpdate={onUpdate}
                onDelete={onDelete}
                onMove={onMove}
                hideGrip={true}
              />
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      <ConfirmationDialog
        isOpen={showDeleteConfirm}
        title="Delete Task & Subtasks"
        message={`This task has ${subtasks.length} subtasks. Are you sure you want to delete the entire tree? This action cannot be undone.`}
        confirmLabel="Delete Everything"
        onConfirm={() => {
          setShowDeleteConfirm(false);
          onDelete(task.id);
        }}
        onCancel={() => setShowDeleteConfirm(false)}
        isDanger={true}
      />
    </div>
  );
};

export default TaskItem;
