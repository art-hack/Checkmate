import {
  DEFAULT_USER_PREFERENCES,
  type Project,
  type Checklist,
  type Task,
  type UserPreferences
} from './types';

export const LOCAL_MODE_FLAG_KEY = 'checkmate_local_mode_active';
export const LOCAL_DB_STORAGE_KEY = 'checkmate_local_db_v1';
export const LOCAL_USER_UID = 'local-user';

export interface LocalDbSnapshot {
  version: number;
  projects: Project[];
  checklists: Checklist[];
  tasks: Task[];
  preferences: UserPreferences;
}

export const generateLocalId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
};

const hydrateDates = (snapshot: LocalDbSnapshot): LocalDbSnapshot => {
  const toDateOrNull = (val: unknown): Date | null => {
    if (!val) return null;
    const d = new Date(val as string | number | Date);
    return isNaN(d.getTime()) ? null : d;
  };

  return {
    version: snapshot.version || 1,
    projects: (snapshot.projects || []).map(p => ({
      ...p,
      createdAt: toDateOrNull(p.createdAt) || new Date(),
    })),
    checklists: snapshot.checklists || [],
    tasks: (snapshot.tasks || []).map(t => ({
      ...t,
      createdAt: toDateOrNull(t.createdAt) || new Date(),
      completedAt: toDateOrNull(t.completedAt),
      dueDate: toDateOrNull(t.dueDate),
      snoozedUntil: toDateOrNull(t.snoozedUntil),
    })),
    preferences: {
      ...DEFAULT_USER_PREFERENCES,
      ...(snapshot.preferences || {}),
      customLinkPrefixes:
        snapshot.preferences?.customLinkPrefixes?.length
          ? snapshot.preferences.customLinkPrefixes
          : DEFAULT_USER_PREFERENCES.customLinkPrefixes,
    },
  };
};

export const createInitialLocalDb = (): LocalDbSnapshot => {
  const inboxId = generateLocalId();
  const checklistId = generateLocalId();
  return {
    version: 1,
    projects: [
      {
        id: inboxId,
        name: 'Inbox',
        ownerId: LOCAL_USER_UID,
        createdAt: new Date(),
        completed: false,
        progress: 0,
        isInbox: true,
        order: 0,
        notes: '',
      },
    ],
    checklists: [
      {
        id: checklistId,
        name: 'General',
        projectId: inboxId,
        ownerId: LOCAL_USER_UID,
        order: 1,
      },
    ],
    tasks: [],
    preferences: { ...DEFAULT_USER_PREFERENCES },
  };
};

export const loadLocalDb = (): LocalDbSnapshot => {
  try {
    const raw = localStorage.getItem(LOCAL_DB_STORAGE_KEY);
    if (!raw) {
      const initial = createInitialLocalDb();
      saveLocalDb(initial);
      return initial;
    }
    const parsed = JSON.parse(raw) as LocalDbSnapshot;
    const hydrated = hydrateDates(parsed);
    // Guarantee an Inbox project exists
    if (!hydrated.projects.some(p => p.isInbox)) {
      const inboxId = generateLocalId();
      hydrated.projects.unshift({
        id: inboxId,
        name: 'Inbox',
        ownerId: LOCAL_USER_UID,
        createdAt: new Date(),
        completed: false,
        progress: 0,
        isInbox: true,
        order: 0,
        notes: '',
      });
      hydrated.checklists.push({
        id: generateLocalId(),
        name: 'General',
        projectId: inboxId,
        ownerId: LOCAL_USER_UID,
        order: 1,
      });
      saveLocalDb(hydrated);
    }
    return hydrated;
  } catch (err) {
    console.error('Failed to load local DB, initializing fresh store:', err);
    const fresh = createInitialLocalDb();
    saveLocalDb(fresh);
    return fresh;
  }
};

export const saveLocalDb = (snapshot: LocalDbSnapshot): boolean => {
  try {
    localStorage.setItem(LOCAL_DB_STORAGE_KEY, JSON.stringify(snapshot));
    return true;
  } catch (err) {
    console.error('Failed to save local DB (quota exceeded?):', err);
    return false;
  }
};

export const clearLocalDb = (): void => {
  localStorage.removeItem(LOCAL_DB_STORAGE_KEY);
};

export const hasLocalDataToMigrate = (): boolean => {
  try {
    const raw = localStorage.getItem(LOCAL_DB_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as LocalDbSnapshot;
    const nonInboxProjects = (parsed.projects || []).filter(p => !p.isInbox);
    const hasTasks = (parsed.tasks || []).length > 0;
    const hasNotes = Boolean(parsed.preferences?.globalNotes?.trim()) || (parsed.projects || []).some(p => Boolean(p.notes?.trim()));
    return nonInboxProjects.length > 0 || hasTasks || hasNotes;
  } catch {
    return false;
  }
};
