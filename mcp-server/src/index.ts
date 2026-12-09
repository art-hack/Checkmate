#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { FirebaseAuthManager, loadAuthConfigFromEnv } from './auth.js';
import { FirestoreRestClient } from './firestore.js';

interface ProjectDoc {
  id: string;
  name: string;
  ownerId: string;
  createdAt?: string | null;
  completed?: boolean;
  progress?: number;
  isInbox?: boolean;
  order?: number;
  notes?: string;
}

interface ChecklistDoc {
  id: string;
  name: string;
  projectId: string;
  ownerId: string;
  order?: number;
}

interface TaskLink {
  id: string;
  url: string;
  label?: string;
}

interface TaskDoc {
  id: string;
  text: string;
  completed: boolean;
  projectId: string;
  checklistId: string;
  parentId: string | null;
  ownerId: string;
  order?: number;
  boardOrder?: number;
  createdAt?: string | null;
  completedAt?: string | null;
  dueDate?: string | null;
  snoozedUntil?: string | null;
  isWaiting?: boolean;
  priority?: 'high' | 'medium' | 'low';
  links?: TaskLink[];
}

interface UserSettingsDoc {
  id: string;
  globalNotes?: string;
  customLinkPrefixes?: Array<{ prefix: string; baseUrl: string }>;
  autoClearEnabled?: boolean;
  autoClearHours?: number;
}

const isSnoozed = (task: TaskDoc, now = new Date()): boolean => {
  if (task.completed) return false;
  if (task.isWaiting) return true;
  if (task.snoozedUntil) {
    const dt = new Date(task.snoozedUntil);
    if (!isNaN(dt.getTime()) && dt.getTime() > now.getTime()) return true;
  }
  return false;
};

const sanitizeLinkUrl = (url: string): string => {
  const trimmed = url.trim();
  const schemeMatch = trimmed.match(/^([a-z][a-z0-9+.-]*):/i);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https' && scheme !== 'mailto') {
      throw new Error(`Unsafe link URL scheme "${scheme}:". Only http:, https:, and mailto: are allowed.`);
    }
    return trimmed;
  }
  return `https://${trimmed}`;
};

const sortProjects = (list: ProjectDoc[]): ProjectDoc[] => {
  return [...list].sort((a, b) => {
    if (a.isInbox && !b.isInbox) return -1;
    if (!a.isInbox && b.isInbox) return 1;
    const hasA = typeof a.order === 'number';
    const hasB = typeof b.order === 'number';
    if (hasA && hasB && a.order !== b.order) return (a.order as number) - (b.order as number);
    if (hasA && !hasB) return -1;
    if (!hasA && hasB) return 1;
    const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tB - tA;
  });
};

const jsonResult = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
});

async function main() {
  const config = loadAuthConfigFromEnv();
  const auth = new FirebaseAuthManager(config);
  const db = new FirestoreRestClient(auth);

  const assertWritable = () => {
    if (auth.readOnly) {
      throw new Error(
        'CheckMate MCP server is running in read-only mode (CHECKMATE_READ_ONLY=true). Disable read-only mode in your MCP configuration to allow write actions.'
      );
    }
  };

  const loadWorkspace = async () => {
    const userId = await db.getUserId();
    const [projects, checklists, tasks, settings] = await Promise.all([
      db.queryByOwner<ProjectDoc>('projects'),
      db.queryByOwner<ChecklistDoc>('checklists'),
      db.queryByOwner<TaskDoc>('tasks'),
      db.getDocument<UserSettingsDoc>('userSettings', userId),
    ]);
    return {
      userId,
      projects: sortProjects(projects),
      checklists: [...checklists].sort((a, b) => (a.order || 0) - (b.order || 0)),
      tasks: [...tasks].sort((a, b) => (a.order || 0) - (b.order || 0)),
      settings,
    };
  };

  const server = new McpServer({
    name: 'checkmate-mcp',
    version: '1.0.0',
  });

  // --- Resource: Live Board Markdown Snapshot ---
  server.resource('board-overview', 'checkmate://board', async () => {
    const { projects, tasks, settings } = await loadWorkspace();
    const projectMap = new Map(projects.map(p => [p.id, p.name]));
    const now = new Date();
    const rootIncomplete = tasks.filter(t => !t.parentId && !t.completed);
    const upNext = rootIncomplete.filter(t => !isSnoozed(t, now));
    const snoozed = rootIncomplete.filter(t => isSnoozed(t, now));

    const lines: string[] = [
      '# CheckMate Board Overview',
      '',
      `## Up Next (${upNext.length})`,
      ...(upNext.length
        ? upNext.map(t => {
            const proj = projectMap.get(t.projectId) || 'Unknown';
            const prio = t.priority && t.priority !== 'low' ? ` [${t.priority.toUpperCase()}]` : '';
            const due = t.dueDate ? ` (due ${t.dueDate.slice(0, 10)})` : '';
            return `- [${t.id}] ${t.text}${prio}${due} — *${proj}*`;
          })
        : ['_All caught up!_']),
      '',
      `## Snoozed & Waiting (${snoozed.length})`,
      ...(snoozed.length
        ? snoozed.map(t => {
            const until = t.isWaiting ? 'Waiting' : `until ${t.snoozedUntil}`;
            return `- [${t.id}] ${t.text} (${until})`;
          })
        : ['_None_']),
      '',
      '## Global Scratchpad',
      settings?.globalNotes?.trim() || '_Empty_',
    ];

    return {
      contents: [
        {
          uri: 'checkmate://board',
          mimeType: 'text/markdown',
          text: lines.join('\n'),
        },
      ],
    };
  });

  // --- READ TOOLS ---

  server.tool(
    'get_board',
    'Get the unified CheckMate Board: Up Next tasks, Snoozed & Waiting tasks, recently completed tasks, and global scratchpad.',
    {
      includeCompleted: z.boolean().optional().describe('Include recently completed tasks (default: true, up to 25)'),
    },
    async ({ includeCompleted = true }) => {
      const { projects, tasks, settings } = await loadWorkspace();
      const projectMap = new Map(projects.map(p => [p.id, p.name]));
      const now = new Date();

      const enrich = (t: TaskDoc) => ({
        id: t.id,
        text: t.text,
        projectId: t.projectId,
        projectName: projectMap.get(t.projectId) || null,
        checklistId: t.checklistId,
        priority: t.priority || 'low',
        dueDate: t.dueDate || null,
        snoozedUntil: t.snoozedUntil || null,
        isWaiting: Boolean(t.isWaiting),
        links: t.links || [],
        completed: t.completed,
        completedAt: t.completedAt || null,
        subtaskCount: tasks.filter(st => st.parentId === t.id).length,
      });

      const rootTasks = tasks.filter(t => !t.parentId);
      const incomplete = rootTasks.filter(t => !t.completed);
      const upNext = incomplete
        .filter(t => !isSnoozed(t, now))
        .sort((a, b) => (a.boardOrder ?? Number.MAX_SAFE_INTEGER) - (b.boardOrder ?? Number.MAX_SAFE_INTEGER))
        .map(enrich);

      const snoozedAndWaiting = incomplete.filter(t => isSnoozed(t, now)).map(enrich);
      const recentlyCompleted = includeCompleted
        ? rootTasks
            .filter(t => t.completed)
            .sort((a, b) => new Date(b.completedAt || 0).getTime() - new Date(a.completedAt || 0).getTime())
            .slice(0, 25)
            .map(enrich)
        : [];

      return jsonResult({
        upNext,
        snoozedAndWaiting,
        recentlyCompleted,
        globalScratchpad: settings?.globalNotes || '',
      });
    }
  );

  server.tool(
    'list_projects',
    'List all CheckMate projects with progress percentages, task counts, and checklist summaries.',
    {},
    async () => {
      const { projects, checklists, tasks } = await loadWorkspace();
      const result = projects.map(p => {
        const pTasks = tasks.filter(t => t.projectId === p.id);
        const doneCount = pTasks.filter(t => t.completed).length;
        const pChecklists = checklists
          .filter(c => c.projectId === p.id)
          .map(c => ({ id: c.id, name: c.name, order: c.order || 0 }));

        return {
          id: p.id,
          name: p.name,
          isInbox: Boolean(p.isInbox),
          totalTasks: pTasks.length,
          completedTasks: doneCount,
          progressPercent: pTasks.length === 0 ? 0 : Math.round((doneCount / pTasks.length) * 100),
          hasNotes: Boolean(p.notes?.trim()),
          checklists: pChecklists,
        };
      });
      return jsonResult({ projects: result });
    }
  );

  server.tool(
    'get_project',
    'Get a full CheckMate project including its notes, checklists, and nested task trees.',
    {
      projectId: z.string().optional().describe('Exact project ID'),
      projectName: z.string().optional().describe('Case-insensitive project name (used if projectId is omitted)'),
      includeCompleted: z.boolean().optional().describe('Include completed tasks (default: true)'),
    },
    async ({ projectId, projectName, includeCompleted = true }) => {
      const { projects, checklists, tasks } = await loadWorkspace();
      const project = projectId
        ? projects.find(p => p.id === projectId)
        : projectName
          ? projects.find(p => p.name.toLowerCase() === projectName.trim().toLowerCase())
          : undefined;

      if (!project) {
        throw new Error('Project not found. Call list_projects to see available projects.');
      }

      const pChecklists = checklists.filter(c => c.projectId === project.id);
      const pTasks = tasks.filter(t => t.projectId === project.id && (includeCompleted || !t.completed));

      const buildTree = (checklistId: string, parentId: string | null): unknown[] => {
        return pTasks
          .filter(t => t.checklistId === checklistId && (t.parentId || null) === parentId)
          .sort((a, b) => (a.order || 0) - (b.order || 0))
          .map(t => ({
            id: t.id,
            text: t.text,
            completed: t.completed,
            priority: t.priority || 'low',
            dueDate: t.dueDate || null,
            snoozedUntil: t.snoozedUntil || null,
            isWaiting: Boolean(t.isWaiting),
            links: t.links || [],
            subtasks: buildTree(checklistId, t.id),
          }));
      };

      return jsonResult({
        id: project.id,
        name: project.name,
        isInbox: Boolean(project.isInbox),
        notes: project.notes || '',
        checklists: pChecklists.map(c => ({
          id: c.id,
          name: c.name,
          tasks: buildTree(c.id, null),
        })),
      });
    }
  );

  server.tool(
    'search_tasks',
    'Search tasks across all CheckMate projects by text, status, or priority.',
    {
      query: z.string().optional().describe('Case-insensitive substring to match in task text'),
      status: z.enum(['active', 'completed', 'snoozed', 'all']).optional().describe('Filter by task state (default: active)'),
      priority: z.enum(['high', 'medium', 'low']).optional().describe('Filter by priority'),
    },
    async ({ query, status = 'active', priority }) => {
      const { projects, checklists, tasks } = await loadWorkspace();
      const projectMap = new Map(projects.map(p => [p.id, p.name]));
      const checklistMap = new Map(checklists.map(c => [c.id, c.name]));
      const now = new Date();
      const needle = query?.trim().toLowerCase();

      const matched = tasks.filter(t => {
        if (needle && !t.text.toLowerCase().includes(needle)) return false;
        if (priority && (t.priority || 'low') !== priority) return false;
        if (status === 'active') return !t.completed && !isSnoozed(t, now);
        if (status === 'completed') return t.completed;
        if (status === 'snoozed') return !t.completed && isSnoozed(t, now);
        return true;
      });

      return jsonResult({
        count: matched.length,
        tasks: matched.map(t => ({
          id: t.id,
          text: t.text,
          completed: t.completed,
          priority: t.priority || 'low',
          dueDate: t.dueDate || null,
          snoozedUntil: t.snoozedUntil || null,
          isWaiting: Boolean(t.isWaiting),
          parentId: t.parentId || null,
          projectId: t.projectId,
          projectName: projectMap.get(t.projectId) || null,
          checklistId: t.checklistId,
          checklistName: checklistMap.get(t.checklistId) || null,
          links: t.links || [],
        })),
      });
    }
  );

  server.tool(
    'get_scratchpad',
    'Read the global Board scratchpad notes or a specific project scratchpad.',
    {
      projectId: z.string().optional().describe('Omit to read the global Board scratchpad'),
    },
    async ({ projectId }) => {
      const { projects, settings } = await loadWorkspace();
      if (!projectId) {
        return jsonResult({ scope: 'global', notes: settings?.globalNotes || '' });
      }
      const project = projects.find(p => p.id === projectId);
      if (!project) throw new Error(`Project "${projectId}" not found.`);
      return jsonResult({ scope: 'project', projectId: project.id, projectName: project.name, notes: project.notes || '' });
    }
  );

  // --- WRITE TOOLS ---

  server.tool(
    'create_project',
    'Create a new CheckMate project with a default checklist.',
    {
      name: z.string().min(1).max(200).describe('Project name'),
      defaultChecklistName: z.string().min(1).max(200).optional().describe('Name of initial checklist (default: "General")'),
      notes: z.string().max(50000).optional().describe('Optional initial scratchpad notes'),
    },
    async ({ name, defaultChecklistName = 'General', notes = '' }) => {
      assertWritable();
      const { userId, projects } = await loadWorkspace();
      const nonInbox = projects.filter(p => !p.isInbox);
      const maxOrder = nonInbox.length > 0 ? Math.max(...nonInbox.map(p => p.order || 0)) : 0;

      const project = await db.createDocument<ProjectDoc>('projects', {
        name: name.trim(),
        ownerId: userId,
        createdAt: new Date(),
        completed: false,
        progress: 0,
        order: maxOrder + 1,
        notes,
      });

      const checklist = await db.createDocument<ChecklistDoc>('checklists', {
        name: defaultChecklistName.trim(),
        projectId: project.id,
        ownerId: userId,
        order: 1,
      });

      return jsonResult({ project, defaultChecklist: checklist });
    }
  );

  server.tool(
    'create_checklist',
    'Add a new checklist column to an existing project.',
    {
      projectId: z.string().min(1).describe('Target project ID'),
      name: z.string().min(1).max(200).describe('Checklist column name'),
    },
    async ({ projectId, name }) => {
      assertWritable();
      const { userId, projects, checklists } = await loadWorkspace();
      if (!projects.some(p => p.id === projectId)) {
        throw new Error(`Project "${projectId}" not found.`);
      }
      const existing = checklists.filter(c => c.projectId === projectId);
      const maxOrder = existing.length > 0 ? Math.max(...existing.map(c => c.order || 0)) : 0;

      const checklist = await db.createDocument<ChecklistDoc>('checklists', {
        name: name.trim(),
        projectId,
        ownerId: userId,
        order: maxOrder + 1,
      });
      return jsonResult({ checklist });
    }
  );

  server.tool(
    'create_task',
    'Create a task or subtask in CheckMate. Defaults to Inbox if neither projectId nor parentId is specified.',
    {
      text: z.string().min(1).max(2000).describe('Task text (supports Markdown links like [Label](url) and go/ links)'),
      projectId: z.string().optional().describe('Target project ID (defaults to Inbox)'),
      checklistId: z.string().optional().describe('Target checklist ID (defaults to first checklist in project)'),
      parentId: z.string().optional().describe('Parent task ID to create this as a nested subtask'),
      priority: z.enum(['high', 'medium', 'low']).optional().describe('Optional task priority'),
      dueDate: z.string().optional().describe('Optional ISO date string (e.g., 2026-12-20)'),
      links: z
        .array(
          z.object({
            url: z.string().min(1),
            label: z.string().optional(),
          })
        )
        .optional()
        .describe('Optional attached link chips'),
    },
    async ({ text, projectId, checklistId, parentId, priority, dueDate, links }) => {
      assertWritable();
      const { userId, projects, checklists, tasks } = await loadWorkspace();

      let targetProjectId = projectId;
      let targetChecklistId = checklistId;
      const targetParentId = parentId || null;

      if (targetParentId) {
        const parentTask = tasks.find(t => t.id === targetParentId);
        if (!parentTask) throw new Error(`Parent task "${targetParentId}" not found.`);
        targetProjectId = parentTask.projectId;
        targetChecklistId = parentTask.checklistId;
      } else {
        const project = targetProjectId
          ? projects.find(p => p.id === targetProjectId)
          : projects.find(p => p.isInbox) || projects[0];
        if (!project) throw new Error('No target project found.');
        targetProjectId = project.id;

        const pChecklists = checklists.filter(c => c.projectId === targetProjectId);
        const checklist = targetChecklistId
          ? pChecklists.find(c => c.id === targetChecklistId)
          : pChecklists[0];
        if (!checklist) throw new Error(`No checklist found in project "${project.name}".`);
        targetChecklistId = checklist.id;
      }

      const siblings = tasks.filter(
        t =>
          t.projectId === targetProjectId &&
          t.checklistId === targetChecklistId &&
          (t.parentId || null) === targetParentId
      );
      const maxOrder = siblings.length > 0 ? Math.max(...siblings.map(t => t.order || 0)) : 0;

      const rootActive = tasks.filter(t => !t.parentId && !t.completed);
      const minBoardOrder =
        rootActive.length > 0
          ? Math.min(...rootActive.map(t => (typeof t.boardOrder === 'number' ? t.boardOrder : 0)))
          : 1;

      const payload: Record<string, unknown> = {
        text: text.trim(),
        completed: false,
        projectId: targetProjectId,
        checklistId: targetChecklistId,
        parentId: targetParentId,
        ownerId: userId,
        order: maxOrder + 1,
        createdAt: new Date(),
      };

      if (!targetParentId) payload.boardOrder = minBoardOrder - 1;
      if (priority) payload.priority = priority;
      if (dueDate) {
        const parsed = new Date(dueDate);
        if (isNaN(parsed.getTime())) throw new Error(`Invalid dueDate "${dueDate}". Use ISO format like 2026-12-20.`);
        payload.dueDate = parsed;
      }
      if (links && links.length > 0) {
        payload.links = links.map((l, idx) => ({
          id: `${Date.now().toString(36)}_${idx}`,
          url: sanitizeLinkUrl(l.url),
          ...(l.label ? { label: l.label.trim() } : {}),
        }));
      }

      const created = await db.createDocument<TaskDoc>('tasks', payload);
      return jsonResult({ task: created });
    }
  );

  server.tool(
    'bulk_import_tasks',
    'Add multiple root tasks at once into an existing project/checklist.',
    {
      projectId: z.string().min(1).describe('Target project ID'),
      checklistId: z.string().optional().describe('Target checklist ID (defaults to first checklist in project)'),
      tasks: z.array(z.string().min(1).max(2000)).min(1).max(100).describe('List of task titles to add'),
    },
    async ({ projectId, checklistId, tasks: lines }) => {
      assertWritable();
      const { userId, projects, checklists, tasks } = await loadWorkspace();
      const project = projects.find(p => p.id === projectId);
      if (!project) throw new Error(`Project "${projectId}" not found.`);

      const pChecklists = checklists.filter(c => c.projectId === projectId);
      const checklist = checklistId ? pChecklists.find(c => c.id === checklistId) : pChecklists[0];
      if (!checklist) throw new Error(`No checklist found in project "${project.name}".`);

      const siblings = tasks.filter(t => t.projectId === projectId && t.checklistId === checklist.id && !t.parentId);
      const baseOrder = siblings.length > 0 ? Math.max(...siblings.map(t => t.order || 0)) : 0;

      const created: TaskDoc[] = [];
      for (let i = 0; i < lines.length; i++) {
        const doc = await db.createDocument<TaskDoc>('tasks', {
          text: lines[i].trim(),
          completed: false,
          projectId,
          checklistId: checklist.id,
          parentId: null,
          ownerId: userId,
          order: baseOrder + i + 1,
          createdAt: new Date(),
        });
        created.push(doc);
      }

      return jsonResult({ importedCount: created.length, projectId, checklistId: checklist.id, tasks: created });
    }
  );

  server.tool(
    'update_task',
    'Update a task text, priority, dueDate, completion status, or attached links.',
    {
      taskId: z.string().min(1).describe('Task ID to update'),
      text: z.string().min(1).max(2000).optional(),
      priority: z.enum(['high', 'medium', 'low']).optional(),
      dueDate: z.string().nullable().optional().describe('ISO date string or null to clear'),
      completed: z.boolean().optional(),
      links: z
        .array(z.object({ url: z.string().min(1), label: z.string().optional() }))
        .optional()
        .describe('Replaces attached links if provided'),
    },
    async ({ taskId, text, priority, dueDate, completed, links }) => {
      assertWritable();
      const updates: Record<string, unknown> = {};
      if (text !== undefined) updates.text = text.trim();
      if (priority !== undefined) updates.priority = priority;
      if (dueDate !== undefined) {
        if (dueDate === null) {
          updates.dueDate = null;
        } else {
          const parsed = new Date(dueDate);
          if (isNaN(parsed.getTime())) throw new Error(`Invalid dueDate "${dueDate}".`);
          updates.dueDate = parsed;
        }
      }
      if (completed !== undefined) {
        updates.completed = completed;
        updates.completedAt = completed ? new Date() : null;
        if (completed) {
          updates.snoozedUntil = null;
          updates.isWaiting = false;
        }
      }
      if (links !== undefined) {
        updates.links = links.map((l, idx) => ({
          id: `${Date.now().toString(36)}_${idx}`,
          url: sanitizeLinkUrl(l.url),
          ...(l.label ? { label: l.label.trim() } : {}),
        }));
      }

      if (Object.keys(updates).length === 0) {
        throw new Error('Provide at least one field to update.');
      }

      const updated = await db.patchDocument<TaskDoc>('tasks', taskId, updates);
      return jsonResult({ task: updated });
    }
  );

  server.tool(
    'complete_task',
    'Mark a CheckMate task as completed or incomplete.',
    {
      taskId: z.string().min(1),
      completed: z.boolean().optional().describe('Set true to complete, false to reopen (default: true)'),
    },
    async ({ taskId, completed = true }) => {
      assertWritable();
      const updated = await db.patchDocument<TaskDoc>('tasks', taskId, {
        completed,
        completedAt: completed ? new Date() : null,
        ...(completed ? { snoozedUntil: null, isWaiting: false } : {}),
      });
      return jsonResult({ task: updated });
    }
  );

  server.tool(
    'snooze_task',
    'Snooze a task (with a preset or ISO timestamp), mark it as Waiting on someone, or wake it up.',
    {
      taskId: z.string().min(1),
      mode: z.enum(['2h', 'tomorrow', 'next_week', 'waiting', 'custom', 'wake']),
      until: z.string().optional().describe('Required when mode is "custom": ISO date-time string'),
    },
    async ({ taskId, mode, until }) => {
      assertWritable();
      let updates: Record<string, unknown>;

      if (mode === 'wake') {
        updates = { snoozedUntil: null, isWaiting: false };
      } else if (mode === 'waiting') {
        updates = { snoozedUntil: null, isWaiting: true };
      } else if (mode === 'custom') {
        if (!until) throw new Error('Parameter "until" is required when mode is "custom".');
        const dt = new Date(until);
        if (isNaN(dt.getTime())) throw new Error(`Invalid timestamp "${until}".`);
        updates = { snoozedUntil: dt, isWaiting: false };
      } else {
        const target = new Date();
        if (mode === '2h') {
          target.setHours(target.getHours() + 2);
        } else if (mode === 'tomorrow') {
          target.setDate(target.getDate() + 1);
          target.setHours(9, 0, 0, 0);
        } else if (mode === 'next_week') {
          const day = target.getDay();
          const daysUntilMonday = (8 - day) % 7 || 7;
          target.setDate(target.getDate() + daysUntilMonday);
          target.setHours(9, 0, 0, 0);
        }
        updates = { snoozedUntil: target, isWaiting: false };
      }

      const updated = await db.patchDocument<TaskDoc>('tasks', taskId, updates);
      return jsonResult({ task: updated });
    }
  );

  server.tool(
    'move_task',
    'Move a root task (along with all its subtasks) to another project and checklist.',
    {
      taskId: z.string().min(1),
      targetProjectId: z.string().min(1),
      targetChecklistId: z.string().optional().describe('Defaults to first checklist of target project'),
    },
    async ({ taskId, targetProjectId, targetChecklistId }) => {
      assertWritable();
      const { projects, checklists, tasks } = await loadWorkspace();
      const task = tasks.find(t => t.id === taskId);
      if (!task) throw new Error(`Task "${taskId}" not found.`);
      if (!projects.some(p => p.id === targetProjectId)) {
        throw new Error(`Target project "${targetProjectId}" not found.`);
      }
      const pChecklists = checklists.filter(c => c.projectId === targetProjectId);
      const checklist = targetChecklistId ? pChecklists.find(c => c.id === targetChecklistId) : pChecklists[0];
      if (!checklist) throw new Error('No checklist found in target project.');

      const collectDescendants = (parentId: string): string[] => {
        const children = tasks.filter(t => t.parentId === parentId);
        return children.reduce<string[]>((acc, child) => [...acc, child.id, ...collectDescendants(child.id)], []);
      };

      const idsToMove = [taskId, ...collectDescendants(taskId)];
      for (const id of idsToMove) {
        await db.patchDocument('tasks', id, {
          projectId: targetProjectId,
          checklistId: checklist.id,
        });
      }

      return jsonResult({ movedTaskIds: idsToMove, targetProjectId, targetChecklistId: checklist.id });
    }
  );

  server.tool(
    'delete_task',
    'Permanently delete a task and any nested subtasks.',
    {
      taskId: z.string().min(1),
    },
    async ({ taskId }) => {
      assertWritable();
      const { tasks } = await loadWorkspace();
      if (!tasks.some(t => t.id === taskId)) throw new Error(`Task "${taskId}" not found.`);

      const collectDescendants = (parentId: string): string[] => {
        const children = tasks.filter(t => t.parentId === parentId);
        return children.reduce<string[]>((acc, child) => [...acc, child.id, ...collectDescendants(child.id)], []);
      };

      const ids = [taskId, ...collectDescendants(taskId)];
      for (const id of ids) {
        await db.deleteDocument('tasks', id);
      }

      return jsonResult({ deletedTaskIds: ids });
    }
  );

  server.tool(
    'update_notes',
    'Update either the global Board scratchpad or a specific project scratchpad notes.',
    {
      notes: z.string().max(50000).describe('New markdown/plain text notes content'),
      projectId: z.string().optional().describe('Project ID to update; omit to update global Board scratchpad'),
    },
    async ({ notes, projectId }) => {
      assertWritable();
      const userId = await db.getUserId();
      if (!projectId) {
        await db.patchDocument('userSettings', userId, { globalNotes: notes });
        return jsonResult({ scope: 'global', updated: true, length: notes.length });
      }
      await db.patchDocument('projects', projectId, { notes });
      return jsonResult({ scope: 'project', projectId, updated: true, length: notes.length });
    }
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(err => {
  console.error('CheckMate MCP Server Fatal Error:', err);
  process.exit(1);
});
