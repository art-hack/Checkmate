import {
  useState,
  useMemo,
  type FC,
  type FormEvent,
  useRef,
  useEffect,
  type ReactNode,
  type RefObject
} from 'react';
import { createPortal } from 'react-dom';
import {
  Plus,
  Edit2,
  CheckCircle2,
  CheckCheck,
  Trash2,
  Eraser,
  GripVertical,
  FolderInput,
  StickyNote,
  Upload,
  X,
  Hash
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
  horizontalListSortingStrategy,
  useSortable
} from '@dnd-kit/sortable';
import { restrictToVerticalAxis, restrictToParentElement, restrictToHorizontalAxis } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import ProgressBar from './ProgressBar';
import TaskItem from './TaskItem';
import ConfirmationDialog from './ConfirmationDialog';
import ScratchpadDrawer from './ScratchpadDrawer';
import type { Project, Checklist, Task, CustomLinkPrefix } from './types';
import type { ImportTargetOptions } from './useCheckmateData';

// --- Sub-components ---

interface SortableChecklistProps {
  checklist: Checklist;
  incompleteCount: number;
  otherProjectsCount: number;
  editingChecklistId: string | null;
  editChecklistName: string;
  inlineTaskText: { [key: string]: string };
  renderTasks: (checklistId: string, isDoneSection: boolean) => ReactNode;
  onDeleteChecklist: (id: string, name: string) => void;
  onMarkChecklistDone: (id: string, name: string) => void;
  onStartMoveChecklist: (id: string, name: string) => void;
  onAddInlineTask: (e: FormEvent, checklistId: string) => void;
  setInlineTaskText: (val: { [key: string]: string }) => void;
  setEditingChecklistId: (id: string | null) => void;
  setEditChecklistName: (name: string) => void;
  handleEditChecklistSubmit: (e?: FormEvent) => void;
  editChecklistInputRef: RefObject<HTMLInputElement | null>;
}

const SortableChecklist: FC<SortableChecklistProps> = ({
  checklist,
  incompleteCount,
  otherProjectsCount,
  editingChecklistId,
  editChecklistName,
  inlineTaskText,
  renderTasks,
  setInlineTaskText,
  setEditingChecklistId,
  setEditChecklistName,
  onDeleteChecklist,
  onMarkChecklistDone,
  onStartMoveChecklist,
  handleEditChecklistSubmit,
  editChecklistInputRef,
  onAddInlineTask
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: checklist.id });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="w-[86vw] sm:w-[360px] max-w-[380px] snap-start flex-shrink-0 glass-card rounded-2xl p-4 sm:p-5 flex flex-col h-full transition-colors relative"
    >
      <div className="flex items-center justify-between mb-4 border-b border-slate-100 dark:border-slate-800 pb-3 group flex-shrink-0">
        <div className="flex items-center flex-grow min-w-0">
          <div
            {...attributes}
            {...listeners}
            className="mr-2 cursor-grab active:cursor-grabbing text-slate-300 dark:text-slate-600 hover:text-slate-500 transition-opacity touch-none"
            aria-label="Drag to reorder checklist"
          >
            <GripVertical className="w-4 h-4" />
          </div>

          {editingChecklistId === checklist.id ? (
            <form onSubmit={handleEditChecklistSubmit} className="flex-grow min-w-0">
              <input
                ref={editChecklistInputRef}
                type="text"
                value={editChecklistName}
                onChange={(e) => setEditChecklistName(e.target.value)}
                onBlur={() => handleEditChecklistSubmit()}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditingChecklistId(null);
                }}
                className="w-full bg-transparent outline-none font-bold text-base sm:text-lg text-slate-800 dark:text-slate-100 border-b border-action-indigo"
              />
            </form>
          ) : (
            <>
              <h2
                className="text-base sm:text-lg font-bold truncate cursor-pointer text-slate-800 dark:text-slate-100 flex-grow"
                onDoubleClick={() => {
                  setEditingChecklistId(checklist.id);
                  setEditChecklistName(checklist.name);
                }}
              >
                {checklist.name}
              </h2>
              <div className="flex items-center space-x-0.5 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-all flex-shrink-0">
                {incompleteCount > 0 && (
                  <button
                    onClick={() => onMarkChecklistDone(checklist.id, checklist.name)}
                    className="text-slate-400 hover:text-victory-green p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-victory-green rounded"
                    title="Mark all tasks in this checklist as done"
                    aria-label={`Mark all done in ${checklist.name}`}
                  >
                    <CheckCheck className="w-4 h-4" />
                  </button>
                )}
                {otherProjectsCount > 0 && (
                  <button
                    onClick={() => onStartMoveChecklist(checklist.id, checklist.name)}
                    className="text-slate-400 hover:text-action-indigo p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-action-indigo rounded"
                    title="Move checklist to another project"
                    aria-label={`Move checklist ${checklist.name} to another project`}
                  >
                    <FolderInput className="w-4 h-4" />
                  </button>
                )}
                <button
                  onClick={() => {
                    setEditingChecklistId(checklist.id);
                    setEditChecklistName(checklist.name);
                  }}
                  className="text-slate-400 hover:text-action-indigo p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-action-indigo rounded"
                  title="Rename checklist"
                  aria-label="Edit checklist name"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => onDeleteChecklist(checklist.id, checklist.name)}
                  className="text-slate-400 hover:text-red-500 p-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 rounded"
                  title="Delete checklist"
                  aria-label="Delete checklist"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <form onSubmit={(e) => onAddInlineTask(e, checklist.id)} className="mb-3 flex-shrink-0">
        <div className="flex items-center bg-slate-50 dark:bg-slate-800/60 rounded-xl px-3 py-2 border border-slate-200/70 dark:border-slate-700/80 focus-within:border-action-indigo focus-within:ring-2 focus-within:ring-action-indigo/15 transition-all">
          <Plus className="w-4 h-4 text-slate-400 mr-2 flex-shrink-0" />
          <input
            type="text"
            value={inlineTaskText[checklist.id] || ''}
            onChange={(e) => setInlineTaskText({ ...inlineTaskText, [checklist.id]: e.target.value })}
            placeholder="Add task..."
            className="bg-transparent outline-none text-sm w-full text-slate-700 dark:text-slate-200 placeholder:text-slate-400"
          />
        </div>
      </form>

      <div className="space-y-1 overflow-y-auto flex-grow min-h-0 custom-scrollbar pr-0.5">
        {renderTasks(checklist.id, false)}
      </div>
    </div>
  );
};

// --- Main Component ---

interface ProjectViewProps {
  project: Project;
  checklists: Checklist[];
  tasks: Task[];
  allProjects: Project[];
  allChecklists: Checklist[];
  customLinkPrefixes: CustomLinkPrefix[];
  onToggleTask: (taskId: string) => void;
  onAddSubtask: (parentId: string, text: string) => void;
  onEditTask: (taskId: string, newText: string) => void;
  onUpdateTask: (taskId: string, updates: Partial<Task>) => void;
  onDeleteTask: (taskId: string) => void;
  onMoveTask: (taskId: string, newProjectId: string, newChecklistId: string) => void;
  onAddChecklist: (name: string) => void;
  onEditChecklist: (checklistId: string, newName: string) => void;
  onDeleteChecklist: (checklistId: string) => void;
  onMoveChecklist: (checklistId: string, targetProjectId: string) => void;
  onMarkAllDone: (projectId: string, checklistId?: string) => void;
  onRenameProject: (projectId: string, newName: string) => void;
  onUpdateProjectNotes: (projectId: string, notes: string) => void;
  onImportRawText: (text: string, target: ImportTargetOptions) => Promise<string | undefined>;
  onAddTask: (text: string, projectId: string, checklistId: string) => void;
  onReorderTasks: (projectId: string, checklistId: string, parentId: string | null, newTasks: Task[]) => void;
  onReorderChecklists: (projectId: string, newChecklists: Checklist[]) => void;
  onClearDoneTasks: (projectId: string) => void;
}

const ProjectView: FC<ProjectViewProps> = ({
  project,
  checklists,
  tasks,
  allProjects,
  allChecklists,
  customLinkPrefixes,
  onToggleTask,
  onAddSubtask,
  onEditTask,
  onUpdateTask,
  onDeleteTask,
  onMoveTask,
  onAddChecklist,
  onEditChecklist,
  onDeleteChecklist,
  onMoveChecklist,
  onMarkAllDone,
  onRenameProject,
  onUpdateProjectNotes,
  onImportRawText,
  onAddTask,
  onReorderTasks,
  onReorderChecklists,
  onClearDoneTasks
}) => {
  const [globalDone, setGlobalDone] = useState(false);
  const [newChecklistName, setNewChecklistName] = useState('');
  const [editingChecklistId, setEditingChecklistId] = useState<string | null>(null);
  const [editChecklistName, setEditChecklistName] = useState('');
  const [inlineTaskText, setInlineTaskText] = useState<{ [key: string]: string }>({});

  // Project inline rename (#6)
  const [isRenamingProject, setIsRenamingProject] = useState(false);
  const [projectNameDraft, setProjectNameDraft] = useState(project.name);

  // Project Scratchpad (#2)
  const [isNotesOpen, setIsNotesOpen] = useState(false);

  // Quick Bulk Import into current project (#3)
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [bulkImportText, setBulkImportText] = useState('');
  const [bulkImportChecklistId, setBulkImportChecklistId] = useState('');
  const [isImporting, setIsImporting] = useState(false);

  // Dialog states
  const [checklistToDelete, setChecklistToDelete] = useState<{ id: string; name: string } | null>(null);
  const [checklistToMove, setChecklistToMove] = useState<{ id: string; name: string } | null>(null);
  const [markAllTarget, setMarkAllTarget] = useState<{ checklistId?: string; label: string } | null>(null);
  const [showClearDoneConfirm, setShowClearDoneConfirm] = useState(false);

  const editChecklistInputRef = useRef<HTMLInputElement>(null);
  const projectRenameInputRef = useRef<HTMLInputElement>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  useEffect(() => {
    setProjectNameDraft(project.name);
    setIsRenamingProject(false);
  }, [project.id, project.name]);

  useEffect(() => {
    if (checklists.length > 0 && !checklists.some(c => c.id === bulkImportChecklistId)) {
      setBulkImportChecklistId(checklists[0].id);
    }
  }, [checklists, bulkImportChecklistId]);

  useEffect(() => {
    if (editingChecklistId) {
      editChecklistInputRef.current?.focus();
    }
  }, [editingChecklistId]);

  useEffect(() => {
    if (isRenamingProject) {
      projectRenameInputRef.current?.focus();
      projectRenameInputRef.current?.select();
    }
  }, [isRenamingProject]);

  const progress = useMemo(() => {
    if (tasks.length === 0) return 0;
    const completed = tasks.filter(t => t.completed).length;
    return (completed / tasks.length) * 100;
  }, [tasks]);

  const completedTasksCount = useMemo(
    () => tasks.filter(t => t.completed && !t.parentId).length,
    [tasks]
  );

  const incompleteTasksCount = useMemo(
    () => tasks.filter(t => !t.completed).length,
    [tasks]
  );

  const otherProjects = useMemo(
    () => allProjects.filter(p => p.id !== project.id),
    [allProjects, project.id]
  );

  const handleRenameProjectSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    if (projectNameDraft.trim() && projectNameDraft.trim() !== project.name) {
      onRenameProject(project.id, projectNameDraft.trim());
    }
    setIsRenamingProject(false);
  };

  const handleAddChecklist = (e: FormEvent) => {
    e.preventDefault();
    if (newChecklistName.trim()) {
      onAddChecklist(newChecklistName.trim());
      setNewChecklistName('');
    }
  };

  const handleEditChecklistSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    if (editingChecklistId && editChecklistName.trim()) {
      onEditChecklist(editingChecklistId, editChecklistName.trim());
    }
    setEditingChecklistId(null);
  };

  const handleAddInlineTask = (e: FormEvent, checklistId: string) => {
    e.preventDefault();
    const text = inlineTaskText[checklistId];
    if (text?.trim()) {
      onAddTask(text.trim(), project.id, checklistId);
      setInlineTaskText({ ...inlineTaskText, [checklistId]: '' });
    }
  };

  const handleBulkImportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!bulkImportText.trim() || !bulkImportChecklistId) return;
    setIsImporting(true);
    try {
      await onImportRawText(bulkImportText, {
        mode: 'existing',
        projectId: project.id,
        checklistId: bulkImportChecklistId
      });
      setBulkImportText('');
      setIsBulkImportOpen(false);
    } finally {
      setIsImporting(false);
    }
  };

  const handleTaskDragEnd = (event: DragEndEvent, checklistId: string, parentId: string | null) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const filteredTasks = tasks
        .filter(t => t.checklistId === checklistId && t.parentId === parentId && !t.completed)
        .sort((a, b) => a.order - b.order);
      const oldIndex = filteredTasks.findIndex(t => t.id === active.id);
      const newIndex = filteredTasks.findIndex(t => t.id === over.id);
      if (oldIndex !== -1 && newIndex !== -1) {
        const newTasks = arrayMove(filteredTasks, oldIndex, newIndex);
        onReorderTasks(project.id, checklistId, parentId, newTasks);
      }
    }
  };

  const handleChecklistTaskStep = (checklistId: string, taskId: string, direction: 'up' | 'down' | 'bottom') => {
    const ordered = tasks
      .filter(t => t.checklistId === checklistId && !t.parentId && !t.completed)
      .sort((a, b) => a.order - b.order);
    const idx = ordered.findIndex(t => t.id === taskId);
    if (idx === -1) return;

    let targetIdx = idx;
    if (direction === 'up' && idx > 0) targetIdx = idx - 1;
    else if (direction === 'down' && idx < ordered.length - 1) targetIdx = idx + 1;
    else if (direction === 'bottom' && idx < ordered.length - 1) targetIdx = ordered.length - 1;

    if (targetIdx !== idx) {
      onReorderTasks(project.id, checklistId, null, arrayMove(ordered, idx, targetIdx));
    }
  };

  const handleChecklistDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = checklists.findIndex(c => c.id === active.id);
      const newIndex = checklists.findIndex(c => c.id === over.id);
      if (oldIndex !== -1 && newIndex !== -1) {
        onReorderChecklists(project.id, arrayMove(checklists, oldIndex, newIndex));
      }
    }
  };

  const renderTasks = (checklistId: string, isDoneSection: boolean) => {
    const filteredTasks = tasks
      .filter(t => t.checklistId === checklistId && !t.parentId && (isDoneSection ? t.completed : !t.completed))
      .sort((a, b) => a.order - b.order);

    if (isDoneSection) {
      return filteredTasks.map(task => (
        <TaskItem
          key={task.id}
          task={task}
          allTasks={tasks}
          projects={allProjects}
          checklists={allChecklists}
          customLinkPrefixes={customLinkPrefixes}
          onToggle={onToggleTask}
          onAddSubtask={onAddSubtask}
          onEdit={onEditTask}
          onUpdate={onUpdateTask}
          onDelete={onDeleteTask}
          onMove={onMoveTask}
          hideGrip={true}
        />
      ));
    }

    return (
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={(e) => handleTaskDragEnd(e, checklistId, null)}
        modifiers={[restrictToVerticalAxis, restrictToParentElement]}
      >
        <SortableContext
          items={filteredTasks.map(t => t.id)}
          strategy={verticalListSortingStrategy}
        >
          {filteredTasks.map((task, idx) => (
            <TaskItem
              key={task.id}
              task={task}
              allTasks={tasks}
              projects={allProjects}
              checklists={allChecklists}
              customLinkPrefixes={customLinkPrefixes}
              onToggle={onToggleTask}
              onAddSubtask={onAddSubtask}
              onEdit={onEditTask}
              onUpdate={onUpdateTask}
              onDelete={onDeleteTask}
              onMove={onMoveTask}
              onMoveStep={(id, dir) => handleChecklistTaskStep(checklistId, id, dir)}
              canMoveUp={idx > 0}
              canMoveDown={idx < filteredTasks.length - 1}
            />
          ))}
        </SortableContext>
      </DndContext>
    );
  };

  const hasNotes = Boolean(project.notes?.trim());

  return (
    <div className="h-full flex flex-col space-y-5">
      {/* Header */}
      <div className="flex-shrink-0 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 flex-grow group">
            {isRenamingProject ? (
              <form onSubmit={handleRenameProjectSubmit} className="flex-grow max-w-lg">
                <input
                  ref={projectRenameInputRef}
                  type="text"
                  value={projectNameDraft}
                  onChange={(e) => setProjectNameDraft(e.target.value)}
                  onBlur={() => handleRenameProjectSubmit()}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setProjectNameDraft(project.name);
                      setIsRenamingProject(false);
                    }
                  }}
                  className="w-full text-2xl sm:text-3xl font-bold bg-transparent border-b-2 border-action-indigo outline-none text-slate-900 dark:text-white"
                />
              </form>
            ) : (
              <>
                <h1
                  onDoubleClick={() => !project.isInbox && setIsRenamingProject(true)}
                  className={`text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white truncate ${!project.isInbox ? 'cursor-pointer' : ''}`}
                  title={!project.isInbox ? 'Double-click to rename project' : undefined}
                >
                  {project.name}
                </h1>
                {!project.isInbox && (
                  <button
                    onClick={() => setIsRenamingProject(true)}
                    className="p-1.5 text-slate-400 hover:text-action-indigo rounded-lg sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all flex-shrink-0"
                    title="Rename project"
                    aria-label="Rename project"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              onClick={() => setIsNotesOpen(true)}
              className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                hasNotes
                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-action-indigo hover:text-action-indigo'
              }`}
              title="Open project scratchpad notes"
            >
              <StickyNote className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Notes</span>
              {hasNotes && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
            </button>

            {checklists.length > 0 && (
              <button
                onClick={() => setIsBulkImportOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-action-indigo hover:text-action-indigo transition-all"
                title="Bulk import tasks into this project"
              >
                <Upload className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Import</span>
              </button>
            )}
          </div>
        </div>

        <ProgressBar progress={progress} />
      </div>

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setGlobalDone(!globalDone)}
            className={`px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-bold transition-all flex items-center space-x-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-action-indigo ${
              globalDone
                ? 'bg-victory-green text-white shadow-md shadow-emerald-200 dark:shadow-none'
                : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-300/80 dark:hover:bg-slate-700'
            }`}
            aria-label={globalDone ? "Hide completed tasks" : "Show completed tasks"}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{globalDone ? 'Hide Done' : `Show Done (${completedTasksCount})`}</span>
          </button>

          {incompleteTasksCount > 0 && (
            <button
              onClick={() => setMarkAllTarget({ label: `all tasks in "${project.name}"` })}
              className="px-3 py-1.5 rounded-full text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-victory-green hover:text-victory-green transition-all flex items-center space-x-1.5"
              title="Mark all tasks in this project as done"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark All Done</span>
            </button>
          )}
        </div>

        <form onSubmit={handleAddChecklist} className="flex items-center space-x-2 w-full sm:w-auto">
          <input
            type="text"
            value={newChecklistName}
            onChange={(e) => setNewChecklistName(e.target.value)}
            placeholder="New checklist..."
            className="flex-grow sm:w-44 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 bg-white dark:bg-slate-900 text-sm outline-none focus:border-action-indigo transition-colors"
          />
          <button
            type="submit"
            className="p-2 bg-action-indigo text-white rounded-xl hover:bg-indigo-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-action-indigo"
            aria-label="Add new checklist"
          >
            <Plus className="w-4 h-4" />
          </button>
        </form>
      </div>

      {/* Scrollable Workspace */}
      <div className="flex-grow flex flex-col min-h-0 space-y-8 overflow-y-auto pr-1 custom-scrollbar">
        {/* Active Section */}
        <section>
          <div className="flex items-center space-x-2 mb-3">
            <div className="w-2 h-2 rounded-full bg-action-indigo animate-pulse" />
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Active Checklists</h3>
          </div>

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleChecklistDragEnd}
            modifiers={[restrictToHorizontalAxis, restrictToParentElement]}
          >
            <div className="flex space-x-4 sm:space-x-6 pb-4 overflow-x-auto snap-x snap-mandatory sm:snap-none min-h-[380px] custom-scrollbar">
              <SortableContext
                items={checklists.map(c => c.id)}
                strategy={horizontalListSortingStrategy}
              >
                {checklists.map(checklist => {
                  const incompleteCount = tasks.filter(
                    t => t.checklistId === checklist.id && !t.completed
                  ).length;

                  return (
                    <SortableChecklist
                      key={checklist.id}
                      checklist={checklist}
                      incompleteCount={incompleteCount}
                      otherProjectsCount={otherProjects.length}
                      editingChecklistId={editingChecklistId}
                      editChecklistName={editChecklistName}
                      inlineTaskText={inlineTaskText}
                      renderTasks={renderTasks}
                      onDeleteChecklist={(id, name) => setChecklistToDelete({ id, name })}
                      onMarkChecklistDone={(id, name) =>
                        setMarkAllTarget({ checklistId: id, label: `all tasks in "${name}"` })
                      }
                      onStartMoveChecklist={(id, name) => setChecklistToMove({ id, name })}
                      onAddInlineTask={handleAddInlineTask}
                      setInlineTaskText={setInlineTaskText}
                      setEditingChecklistId={setEditingChecklistId}
                      setEditChecklistName={setEditChecklistName}
                      handleEditChecklistSubmit={handleEditChecklistSubmit}
                      editChecklistInputRef={editChecklistInputRef}
                    />
                  );
                })}
              </SortableContext>
            </div>
          </DndContext>
        </section>

        {/* Done Section (#15 fixed: clean contrast, no stacked opacity/grayscale) */}
        {globalDone && (
          <section className="pt-6 border-t-2 border-slate-200/70 dark:border-slate-800/70">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div className="flex items-center space-x-2">
                <CheckCircle2 className="w-5 h-5 text-victory-green" />
                <h3 className="text-lg font-bold text-victory-green">Mission Accomplished</h3>
                <span className="text-xs bg-emerald-100 dark:bg-emerald-900/40 text-victory-green px-2 py-0.5 rounded-full font-bold">
                  {completedTasksCount} items
                </span>
              </div>

              {completedTasksCount > 0 && (
                <button
                  onClick={() => setShowClearDoneConfirm(true)}
                  className="flex items-center space-x-2 text-xs font-bold text-slate-500 hover:text-red-500 transition-colors uppercase tracking-wider bg-slate-100 dark:bg-slate-800 px-3 py-1.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                  aria-label="Clear all completed tasks"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>Clear All Done</span>
                </button>
              )}
            </div>

            {completedTasksCount === 0 ? (
              <p className="text-sm text-slate-400 italic pb-6">No completed tasks in this project yet.</p>
            ) : (
              <div className="flex space-x-4 sm:space-x-6 pb-8 overflow-x-auto custom-scrollbar">
                {checklists.map(checklist => {
                  const completedTasks = tasks
                    .filter(t => t.checklistId === checklist.id && t.completed && !t.parentId)
                    .sort((a, b) => a.order - b.order);
                  if (completedTasks.length === 0) return null;

                  return (
                    <div
                      key={`done-${checklist.id}`}
                      className="w-[86vw] sm:w-[360px] flex-shrink-0 bg-white/80 dark:bg-slate-900/70 rounded-2xl p-4 border border-dashed border-slate-300 dark:border-slate-700 h-fit transition-colors"
                    >
                      <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase mb-3 px-2 flex items-center justify-between">
                        <span>From: {checklist.name}</span>
                        <span>{completedTasks.length}</span>
                      </h4>
                      <div className="space-y-1">
                        {completedTasks.map(task => (
                          <TaskItem
                            key={task.id}
                            task={task}
                            allTasks={tasks}
                            projects={allProjects}
                            checklists={allChecklists}
                            customLinkPrefixes={customLinkPrefixes}
                            onToggle={onToggleTask}
                            onAddSubtask={onAddSubtask}
                            onEdit={onEditTask}
                            onUpdate={onUpdateTask}
                            onDelete={onDeleteTask}
                            onMove={onMoveTask}
                            hideGrip={true}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}

                {/* Orphaned Tasks (Safety fallback) */}
                {(() => {
                  const checklistIds = new Set(checklists.map(c => c.id));
                  const orphanedTasks = tasks.filter(t => t.completed && !t.parentId && !checklistIds.has(t.checklistId));
                  if (orphanedTasks.length === 0) return null;

                  return (
                    <div
                      key="done-orphaned"
                      className="w-[86vw] sm:w-[360px] flex-shrink-0 bg-white/80 dark:bg-slate-900/70 rounded-2xl p-4 border border-dashed border-slate-300 dark:border-slate-700 h-fit transition-colors"
                    >
                      <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase mb-3 px-2">
                        From: Uncategorized
                      </h4>
                      <div className="space-y-1">
                        {orphanedTasks.map(task => (
                          <TaskItem
                            key={task.id}
                            task={task}
                            allTasks={tasks}
                            projects={allProjects}
                            checklists={allChecklists}
                            customLinkPrefixes={customLinkPrefixes}
                            onToggle={onToggleTask}
                            onAddSubtask={onAddSubtask}
                            onEdit={onEditTask}
                            onUpdate={onUpdateTask}
                            onDelete={onDeleteTask}
                            onMove={onMoveTask}
                            hideGrip={true}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Project Scratchpad Notes Drawer (#2) */}
      <ScratchpadDrawer
        isOpen={isNotesOpen}
        onClose={() => setIsNotesOpen(false)}
        title={`${project.name} — Notes`}
        subtitle="Project scratchpad"
        value={project.notes || ''}
        onSave={(notes) => onUpdateProjectNotes(project.id, notes)}
      />

      {/* Move Checklist Modal (#5) */}
      {checklistToMove && createPortal(
        <div className="fixed inset-0 z-[500] flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">Move Checklist</h3>
                <p className="text-xs text-slate-500 truncate">Move &ldquo;{checklistToMove.name}&rdquo; &amp; its tasks to:</p>
              </div>
              <button
                onClick={() => setChecklistToMove(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto custom-scrollbar divide-y divide-slate-100 dark:divide-slate-800">
              {otherProjects.map(p => (
                <button
                  key={p.id}
                  onClick={() => {
                    onMoveChecklist(checklistToMove.id, p.id);
                    setChecklistToMove(null);
                  }}
                  className="w-full flex items-center space-x-3 px-5 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  <Hash className="w-4 h-4 text-action-indigo flex-shrink-0" />
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">{p.name}</span>
                </button>
              ))}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Quick Bulk Import into Current Project Modal (#3) */}
      {isBulkImportOpen && createPortal(
        <div className="fixed inset-0 z-[500] flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm">
          <form
            onSubmit={handleBulkImportSubmit}
            className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Upload className="w-4 h-4 text-action-indigo" />
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                  Bulk Import into {project.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkImportOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  Target Checklist
                </label>
                <select
                  value={bulkImportChecklistId}
                  onChange={(e) => setBulkImportChecklistId(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm outline-none focus:border-action-indigo"
                >
                  {checklists.map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  Tasks (one per line)
                </label>
                <textarea
                  autoFocus
                  value={bulkImportText}
                  onChange={(e) => setBulkImportText(e.target.value)}
                  placeholder="Review spec go/spec-doc&#10;Write tests&#10;Deploy release"
                  className="w-full h-36 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-sm outline-none focus:border-action-indigo resize-none"
                />
              </div>
              <div className="flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setIsBulkImportOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isImporting || !bulkImportText.trim()}
                  className="px-4 py-2 bg-action-indigo text-white text-xs font-bold rounded-xl hover:bg-indigo-700 disabled:opacity-50"
                >
                  {isImporting ? 'Importing...' : 'Import Tasks'}
                </button>
              </div>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* Confirmation Dialogs */}
      <ConfirmationDialog
        isOpen={!!checklistToDelete}
        title="Delete Checklist"
        message={`Are you sure you want to delete "${checklistToDelete?.name}"? All tasks within this column will be permanently removed.`}
        confirmLabel="Delete Checklist"
        onConfirm={() => {
          if (checklistToDelete) onDeleteChecklist(checklistToDelete.id);
          setChecklistToDelete(null);
        }}
        onCancel={() => setChecklistToDelete(null)}
        isDanger={true}
      />

      <ConfirmationDialog
        isOpen={!!markAllTarget}
        title="Mark All as Done"
        message={`Mark ${markAllTarget?.label} (including subtasks) as completed?`}
        confirmLabel="Mark All Done"
        onConfirm={() => {
          if (markAllTarget) onMarkAllDone(project.id, markAllTarget.checklistId);
          setMarkAllTarget(null);
        }}
        onCancel={() => setMarkAllTarget(null)}
        isDanger={false}
      />

      <ConfirmationDialog
        isOpen={showClearDoneConfirm}
        title="Clear Completed Tasks"
        message="Are you sure you want to permanently remove all completed tasks from this project? This action cannot be undone."
        confirmLabel="Clear All Done"
        onConfirm={() => {
          onClearDoneTasks(project.id);
          setShowClearDoneConfirm(false);
        }}
        onCancel={() => setShowClearDoneConfirm(false)}
        isDanger={true}
      />
    </div>
  );
};

export default ProjectView;
