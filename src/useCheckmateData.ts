import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  onSnapshot,
  query,
  where,
  getDocs,
  addDoc,
  updateDoc,
  setDoc,
  doc,
  writeBatch,
  orderBy,
  Timestamp,
  type WriteBatch
} from 'firebase/firestore';
import {
  db,
  projectsCol,
  checklistsCol,
  tasksCol,
  userSettingsCol,
  serverTimestamp
} from './firebase';
import {
  DEFAULT_USER_PREFERENCES,
  type Project,
  type Checklist,
  type Task,
  type User,
  type UserPreferences
} from './types';
import {
  loadLocalDb,
  saveLocalDb,
  clearLocalDb,
  createInitialLocalDb,
  generateLocalId,
  LOCAL_USER_UID,
  type LocalDbSnapshot
} from './localStorageDb';

export type ImportTargetOptions =
  | { mode: 'new'; projectName: string }
  | { mode: 'existing'; projectId: string; checklistId: string };

// Helper to convert Firestore data to our app types
const mapDoc = <T>(snap: { id: string; data: () => Record<string, unknown> }): T => {
  const data = snap.data();
  Object.keys(data).forEach(key => {
    if (data[key] instanceof Timestamp) {
      data[key] = (data[key] as Timestamp).toDate();
    }
  });
  return { id: snap.id, ...data } as T;
};

const initializeUserInbox = async (uid: string) => {
  try {
    const inboxRef = await addDoc(projectsCol, {
      name: 'Inbox',
      ownerId: uid,
      createdAt: serverTimestamp(),
      completed: false,
      progress: 0,
      isInbox: true,
      order: 0,
      notes: ''
    });

    await addDoc(checklistsCol, {
      name: 'General',
      projectId: inboxRef.id,
      ownerId: uid,
      order: 1
    });
  } catch (err) {
    console.error("Inbox Init Error:", err);
  }
};

// Chunked batch helper to never exceed Firestore's 500-op batch limit
const commitInChunks = async (
  operations: ((batch: WriteBatch) => void)[],
  chunkSize = 400
) => {
  for (let i = 0; i < operations.length; i += chunkSize) {
    const batch = writeBatch(db);
    const slice = operations.slice(i, i + chunkSize);
    slice.forEach(op => op(batch));
    await batch.commit();
  }
};

// Sort projects consistently (order asc if set, fallback createdAt desc)
const sortProjects = (list: Project[]): Project[] => {
  return [...list].sort((a, b) => {
    if (a.isInbox && !b.isInbox) return -1;
    if (!a.isInbox && b.isInbox) return 1;
    const hasOrderA = typeof a.order === 'number';
    const hasOrderB = typeof b.order === 'number';
    if (hasOrderA && hasOrderB && a.order !== b.order) {
      return (a.order as number) - (b.order as number);
    }
    if (hasOrderA && !hasOrderB) return -1;
    if (!hasOrderA && hasOrderB) return 1;
    const timeA = a.createdAt instanceof Date ? a.createdAt.getTime() : 0;
    const timeB = b.createdAt instanceof Date ? b.createdAt.getTime() : 0;
    return timeB - timeA;
  });
};

export const useCheckmateData = (user: User | null) => {
  const [localSnapshot, setLocalSnapshot] = useState<LocalDbSnapshot>(() => loadLocalDb());
  const [cloudProjects, setCloudProjects] = useState<Project[]>([]);
  const [cloudChecklists, setCloudChecklists] = useState<Checklist[]>([]);
  const [cloudTasks, setCloudTasks] = useState<Task[]>([]);
  const [cloudPreferences, setCloudPreferences] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);
  const [loadedCloudUid, setLoadedCloudUid] = useState<string | null>(null);

  const isLocal = Boolean(user?.isLocal);
  const inboxInitInFlightRef = useRef<string | null>(null);

  const commitLocal = useCallback((updater: (prev: LocalDbSnapshot) => LocalDbSnapshot) => {
    setLocalSnapshot(prev => {
      const next = updater(prev);
      saveLocalDb(next);
      return next;
    });
  }, []);

  // Subscribe to Cloud Firestore ONLY when signed into a cloud user
  useEffect(() => {
    if (!user || user.isLocal) {
      return;
    }

    const qProjects = query(projectsCol, where("ownerId", "==", user.uid), orderBy("createdAt", "desc"));
    const qChecklists = query(checklistsCol, where("ownerId", "==", user.uid), orderBy("order", "asc"));
    const qTasks = query(tasksCol, where("ownerId", "==", user.uid), orderBy("order", "asc"));
    const settingsDocRef = doc(userSettingsCol, user.uid);

    const unsubProjects = onSnapshot(
      qProjects,
      (snapshot) => {
        const projectsData = snapshot.docs.map(d => mapDoc<Project>(d));
        setCloudProjects(sortProjects(projectsData));

        const hasInbox = projectsData.some(p => p.isInbox);
        if (!hasInbox && !snapshot.metadata.fromCache && inboxInitInFlightRef.current !== user.uid) {
          inboxInitInFlightRef.current = user.uid;
          initializeUserInbox(user.uid).finally(() => {
            if (inboxInitInFlightRef.current === user.uid) {
              inboxInitInFlightRef.current = null;
            }
          });
        }
      },
      (err) => console.error("Projects Listener Error:", err)
    );

    const unsubChecklists = onSnapshot(
      qChecklists,
      (snapshot) => {
        setCloudChecklists(snapshot.docs.map(d => mapDoc<Checklist>(d)));
      },
      (err) => console.error("Checklists Listener Error:", err)
    );

    const unsubTasks = onSnapshot(
      qTasks,
      (snapshot) => {
        setCloudTasks(snapshot.docs.map(d => mapDoc<Task>(d)));
        setLoadedCloudUid(user.uid);
      },
      (err) => {
        console.error("Tasks Listener Error:", err);
        setLoadedCloudUid(user.uid);
      }
    );

    const unsubSettings = onSnapshot(
      settingsDocRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data() as Partial<UserPreferences>;
          setCloudPreferences({
            ...DEFAULT_USER_PREFERENCES,
            ...data,
            customLinkPrefixes:
              data.customLinkPrefixes !== undefined
                ? data.customLinkPrefixes
                : DEFAULT_USER_PREFERENCES.customLinkPrefixes,
          });
        } else {
          const legacyAutoClear = localStorage.getItem(`autoclear_enabled_${user.uid}`) === 'true';
          const legacyHours = parseInt(localStorage.getItem(`autoclear_hours_${user.uid}`) || '24', 10) || 24;
          setCloudPreferences({
            ...DEFAULT_USER_PREFERENCES,
            autoClearEnabled: legacyAutoClear,
            autoClearHours: legacyHours,
          });
        }
      },
      (err) => console.error("Settings Listener Error:", err)
    );

    return () => {
      unsubProjects();
      unsubChecklists();
      unsubTasks();
      unsubSettings();
    };
  }, [user]);

  const projects = useMemo(() => {
    if (!user) return [];
    return isLocal ? sortProjects(localSnapshot.projects) : cloudProjects;
  }, [user, isLocal, localSnapshot.projects, cloudProjects]);

  const checklists = useMemo(() => {
    if (!user) return [];
    return isLocal ? [...localSnapshot.checklists].sort((a, b) => a.order - b.order) : cloudChecklists;
  }, [user, isLocal, localSnapshot.checklists, cloudChecklists]);

  const tasks = useMemo(() => {
    if (!user) return [];
    return isLocal ? [...localSnapshot.tasks].sort((a, b) => a.order - b.order) : cloudTasks;
  }, [user, isLocal, localSnapshot.tasks, cloudTasks]);

  const preferences = useMemo(() => {
    if (!user) return DEFAULT_USER_PREFERENCES;
    return isLocal ? localSnapshot.preferences : cloudPreferences;
  }, [user, isLocal, localSnapshot.preferences, cloudPreferences]);

  const loading = Boolean(user && !user.isLocal && loadedCloudUid !== user.uid);

  const handleUpdatePreferences = useCallback(async (updates: Partial<UserPreferences>) => {
    if (!user) return;
    if (isLocal) {
      commitLocal(prev => ({
        ...prev,
        preferences: { ...prev.preferences, ...updates }
      }));
      return;
    }

    const merged = { ...cloudPreferences, ...updates };
    setCloudPreferences(merged);
    await setDoc(doc(userSettingsCol, user.uid), merged, { merge: true });
  }, [user, isLocal, commitLocal, cloudPreferences]);

  const handleAddTask = async (text: string, projectId: string, checklistId: string) => {
    if (!user) return;
    const siblingTasks = tasks.filter(t => t.projectId === projectId && t.checklistId === checklistId && !t.parentId);
    const maxOrder = siblingTasks.length > 0 ? Math.max(...siblingTasks.map(t => t.order || 0)) : 0;
    const rootTasks = tasks.filter(t => !t.parentId && !t.completed);
    const minBoardOrder = rootTasks.length > 0
      ? Math.min(...rootTasks.map(t => (typeof t.boardOrder === 'number' ? t.boardOrder : 0)))
      : 1;

    if (isLocal) {
      commitLocal(prev => ({
        ...prev,
        tasks: [
          ...prev.tasks,
          {
            id: generateLocalId(),
            text,
            completed: false,
            projectId,
            checklistId,
            parentId: null,
            ownerId: LOCAL_USER_UID,
            order: maxOrder + 1,
            boardOrder: minBoardOrder - 1,
            createdAt: new Date(),
          }
        ]
      }));
      return;
    }

    await addDoc(tasksCol, {
      text,
      completed: false,
      projectId,
      checklistId,
      parentId: null,
      ownerId: user.uid,
      order: maxOrder + 1,
      boardOrder: minBoardOrder - 1,
      createdAt: serverTimestamp()
    });
  };

  const handleToggleTask = async (taskId: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    const isNowCompleted = !task.completed;

    if (isLocal) {
      commitLocal(prev => ({
        ...prev,
        tasks: prev.tasks.map(t =>
          t.id === taskId
            ? {
                ...t,
                completed: isNowCompleted,
                completedAt: isNowCompleted ? new Date() : null,
                ...(isNowCompleted ? { snoozedUntil: null, isWaiting: false } : {})
              }
            : t
        )
      }));
      return;
    }

    await updateDoc(doc(db, "tasks", taskId), {
      completed: isNowCompleted,
      completedAt: isNowCompleted ? serverTimestamp() : null,
      ...(isNowCompleted ? { snoozedUntil: null, isWaiting: false } : {})
    });
  };

  const handleAutoClear = useCallback(async (hours: number) => {
    if (!user || hours <= 0) return;
    const now = new Date();
    const toDelete = tasks.filter(t => {
      if (!t.completed || !t.completedAt) return false;
      const completedDate = new Date(t.completedAt);
      const diffHours = (now.getTime() - completedDate.getTime()) / (1000 * 60 * 60);
      return diffHours >= hours;
    });

    if (toDelete.length === 0) return;

    if (isLocal) {
      const deleteSet = new Set(toDelete.map(t => t.id));
      commitLocal(prev => ({
        ...prev,
        tasks: prev.tasks.filter(t => !deleteSet.has(t.id))
      }));
      return;
    }

    await commitInChunks(
      toDelete.map(t => (batch: WriteBatch) => batch.delete(doc(db, "tasks", t.id)))
    );
  }, [user, tasks, isLocal, commitLocal]);

  const handleEditTask = async (taskId: string, newText: string) => {
    if (isLocal) {
      commitLocal(prev => ({
        ...prev,
        tasks: prev.tasks.map(t => (t.id === taskId ? { ...t, text: newText } : t))
      }));
      return;
    }

    await updateDoc(doc(db, "tasks", taskId), { text: newText });
  };

  const handleUpdateTask = async (taskId: string, updates: Partial<Task>) => {
    if (isLocal) {
      commitLocal(prev => ({
        ...prev,
        tasks: prev.tasks.map(t => (t.id === taskId ? { ...t, ...updates } : t))
      }));
      return;
    }

    await updateDoc(doc(db, "tasks", taskId), updates as Record<string, unknown>);
  };

  const handleMoveTask = async (taskId: string, newProjectId: string, newChecklistId: string) => {
    if (!user) return;
    const findDescendantIds = (parentId: string): string[] => {
      const children = tasks.filter(t => t.parentId === parentId);
      return children.reduce((acc, child) => [...acc, child.id, ...findDescendantIds(child.id)], [] as string[]);
    };
    const idsToMove = [taskId, ...findDescendantIds(taskId)];

    if (isLocal) {
      const moveSet = new Set(idsToMove);
      commitLocal(prev => ({
        ...prev,
        tasks: prev.tasks.map(t =>
          moveSet.has(t.id) ? { ...t, projectId: newProjectId, checklistId: newChecklistId } : t
        )
      }));
      return;
    }

    await commitInChunks(
      idsToMove.map(id => (batch: WriteBatch) =>
        batch.update(doc(db, "tasks", id), {
          projectId: newProjectId,
          checklistId: newChecklistId
        })
      )
    );
  };

  const handleReorderTasks = async (_projectId: string, _checklistId: string, _parentId: string | null, newOrderedTasks: Task[]) => {
    if (isLocal) {
      const orderMap = new Map(newOrderedTasks.map((t, idx) => [t.id, idx + 1]));
      commitLocal(prev => ({
        ...prev,
        tasks: prev.tasks.map(t => (orderMap.has(t.id) ? { ...t, order: orderMap.get(t.id)! } : t))
      }));
      return;
    }

    await commitInChunks(
      newOrderedTasks.map((task, index) => (batch: WriteBatch) =>
        batch.update(doc(db, "tasks", task.id), { order: index + 1 })
      )
    );
  };

  const handleReorderBoardTasks = async (newOrderedTasks: Task[]) => {
    if (isLocal) {
      const orderMap = new Map(newOrderedTasks.map((t, idx) => [t.id, idx + 1]));
      commitLocal(prev => ({
        ...prev,
        tasks: prev.tasks.map(t => (orderMap.has(t.id) ? { ...t, boardOrder: orderMap.get(t.id)! } : t))
      }));
      return;
    }

    await commitInChunks(
      newOrderedTasks.map((task, index) => (batch: WriteBatch) =>
        batch.update(doc(db, "tasks", task.id), { boardOrder: index + 1 })
      )
    );
  };

  const handleReorderChecklists = async (_projectId: string, newOrderedChecklists: Checklist[]) => {
    if (isLocal) {
      const orderMap = new Map(newOrderedChecklists.map((c, idx) => [c.id, idx + 1]));
      commitLocal(prev => ({
        ...prev,
        checklists: prev.checklists.map(c => (orderMap.has(c.id) ? { ...c, order: orderMap.get(c.id)! } : c))
      }));
      return;
    }

    await commitInChunks(
      newOrderedChecklists.map((checklist, index) => (batch: WriteBatch) =>
        batch.update(doc(db, "checklists", checklist.id), { order: index + 1 })
      )
    );
  };

  const handleReorderProjects = async (newOrderedProjects: Project[]) => {
    if (isLocal) {
      const orderMap = new Map(newOrderedProjects.map((p, idx) => [p.id, idx + 1]));
      commitLocal(prev => ({
        ...prev,
        projects: prev.projects.map(p => (orderMap.has(p.id) ? { ...p, order: orderMap.get(p.id)! } : p))
      }));
      return;
    }

    await commitInChunks(
      newOrderedProjects.map((project, index) => (batch: WriteBatch) =>
        batch.update(doc(db, "projects", project.id), { order: index + 1 })
      )
    );
  };

  const handleMoveChecklist = async (checklistId: string, targetProjectId: string) => {
    if (!user) return;
    const checklist = checklists.find(c => c.id === checklistId);
    if (!checklist || checklist.projectId === targetProjectId) return;

    const targetChecklists = checklists.filter(c => c.projectId === targetProjectId);
    const maxOrder = targetChecklists.length > 0 ? Math.max(...targetChecklists.map(c => c.order || 0)) : 0;
    const checklistTasks = tasks.filter(t => t.checklistId === checklistId);

    if (isLocal) {
      commitLocal(prev => ({
        ...prev,
        checklists: prev.checklists.map(c =>
          c.id === checklistId ? { ...c, projectId: targetProjectId, order: maxOrder + 1 } : c
        ),
        tasks: prev.tasks.map(t =>
          t.checklistId === checklistId ? { ...t, projectId: targetProjectId } : t
        )
      }));
      return;
    }

    const ops: ((batch: WriteBatch) => void)[] = [
      (batch) => batch.update(doc(db, "checklists", checklistId), {
        projectId: targetProjectId,
        order: maxOrder + 1
      }),
      ...checklistTasks.map(t => (batch: WriteBatch) =>
        batch.update(doc(db, "tasks", t.id), { projectId: targetProjectId })
      )
    ];
    await commitInChunks(ops);
  };

  const handleMarkAllDone = async (projectId: string, checklistId?: string) => {
    if (!user) return;
    const targetTasks = tasks.filter(
      t =>
        t.projectId === projectId &&
        (!checklistId || t.checklistId === checklistId) &&
        !t.completed
    );
    if (targetTasks.length === 0) return;

    if (isLocal) {
      const targetIds = new Set(targetTasks.map(t => t.id));
      const now = new Date();
      commitLocal(prev => ({
        ...prev,
        tasks: prev.tasks.map(t =>
          targetIds.has(t.id)
            ? { ...t, completed: true, completedAt: now, snoozedUntil: null, isWaiting: false }
            : t
        )
      }));
      return;
    }

    await commitInChunks(
      targetTasks.map(t => (batch: WriteBatch) =>
        batch.update(doc(db, "tasks", t.id), {
          completed: true,
          completedAt: serverTimestamp(),
          snoozedUntil: null,
          isWaiting: false
        })
      )
    );
  };

  const handleDeleteTask = async (taskId: string) => {
    const findDescendantIds = (parentId: string): string[] => {
      const children = tasks.filter(t => t.parentId === parentId);
      return children.reduce((acc, child) => [...acc, child.id, ...findDescendantIds(child.id)], [] as string[]);
    };
    const idsToDelete = [taskId, ...findDescendantIds(taskId)];

    if (isLocal) {
      const deleteSet = new Set(idsToDelete);
      commitLocal(prev => ({
        ...prev,
        tasks: prev.tasks.filter(t => !deleteSet.has(t.id))
      }));
      return;
    }

    await commitInChunks(
      idsToDelete.map(id => (batch: WriteBatch) => batch.delete(doc(db, "tasks", id)))
    );
  };

  const handleAddSubtask = async (parentId: string, text: string) => {
    if (!user) return;
    const parentTask = tasks.find(t => t.id === parentId);
    if (!parentTask) return;
    const siblingTasks = tasks.filter(t => t.parentId === parentId);
    const maxOrder = siblingTasks.length > 0 ? Math.max(...siblingTasks.map(t => t.order || 0)) : 0;

    if (isLocal) {
      commitLocal(prev => ({
        ...prev,
        tasks: [
          ...prev.tasks,
          {
            id: generateLocalId(),
            text,
            completed: false,
            projectId: parentTask.projectId,
            checklistId: parentTask.checklistId,
            parentId,
            ownerId: LOCAL_USER_UID,
            order: maxOrder + 1,
            createdAt: new Date(),
          }
        ]
      }));
      return;
    }

    await addDoc(tasksCol, {
      text,
      completed: false,
      projectId: parentTask.projectId,
      checklistId: parentTask.checklistId,
      parentId,
      ownerId: user.uid,
      order: maxOrder + 1,
      createdAt: serverTimestamp()
    });
  };

  const handleAddProject = async (name: string) => {
    if (!user) return "";
    const nonInbox = projects.filter(p => !p.isInbox);
    const maxOrder = nonInbox.length > 0 ? Math.max(...nonInbox.map(p => p.order || 0)) : 0;

    if (isLocal) {
      const newProjectId = generateLocalId();
      const newChecklistId = generateLocalId();
      commitLocal(prev => ({
        ...prev,
        projects: [
          ...prev.projects,
          {
            id: newProjectId,
            name,
            ownerId: LOCAL_USER_UID,
            createdAt: new Date(),
            completed: false,
            progress: 0,
            order: maxOrder + 1,
            notes: '',
          }
        ],
        checklists: [
          ...prev.checklists,
          {
            id: newChecklistId,
            name: 'General',
            projectId: newProjectId,
            ownerId: LOCAL_USER_UID,
            order: 1,
          }
        ]
      }));
      return newProjectId;
    }

    const docRef = await addDoc(projectsCol, {
      name,
      ownerId: user.uid,
      createdAt: serverTimestamp(),
      completed: false,
      progress: 0,
      order: maxOrder + 1,
      notes: ''
    });
    await addDoc(checklistsCol, {
      name: 'General',
      projectId: docRef.id,
      ownerId: user.uid,
      order: 1
    });
    return docRef.id;
  };

  const handleRenameProject = async (projectId: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const project = projects.find(p => p.id === projectId);
    if (!project || project.isInbox) return;

    if (isLocal) {
      commitLocal(prev => ({
        ...prev,
        projects: prev.projects.map(p => (p.id === projectId ? { ...p, name: trimmed } : p))
      }));
      return;
    }

    await updateDoc(doc(db, "projects", projectId), { name: trimmed });
  };

  const handleUpdateProjectNotes = async (projectId: string, notes: string) => {
    if (!user) return;
    if (isLocal) {
      commitLocal(prev => ({
        ...prev,
        projects: prev.projects.map(p => (p.id === projectId ? { ...p, notes } : p))
      }));
      return;
    }

    await updateDoc(doc(db, "projects", projectId), { notes });
  };

  const handleDeleteProject = async (projectId: string) => {
    const project = projects.find(p => p.id === projectId);
    if (!project || project.isInbox) return;

    if (isLocal) {
      commitLocal(prev => ({
        ...prev,
        projects: prev.projects.filter(p => p.id !== projectId),
        checklists: prev.checklists.filter(c => c.projectId !== projectId),
        tasks: prev.tasks.filter(t => t.projectId !== projectId)
      }));
      return;
    }

    const ops: ((batch: WriteBatch) => void)[] = [
      (batch) => batch.delete(doc(db, "projects", projectId)),
      ...checklists.filter(c => c.projectId === projectId).map(c => (batch: WriteBatch) => batch.delete(doc(db, "checklists", c.id))),
      ...tasks.filter(t => t.projectId === projectId).map(t => (batch: WriteBatch) => batch.delete(doc(db, "tasks", t.id)))
    ];
    await commitInChunks(ops);
  };

  const handleDuplicateProject = async (projectId: string, newName: string, copyTasks: boolean) => {
    if (!user) return "";
    const sourceProject = projects.find(p => p.id === projectId);
    if (!sourceProject) return "";

    const nonInbox = projects.filter(p => !p.isInbox);
    const maxOrder = nonInbox.length > 0 ? Math.max(...nonInbox.map(p => p.order || 0)) : 0;
    const sourceChecklists = checklists.filter(c => c.projectId === projectId);
    const sourceTasks = copyTasks ? tasks.filter(t => t.projectId === projectId) : [];

    if (isLocal) {
      const newProjectId = generateLocalId();
      const checklistIdMap: Record<string, string> = {};
      const newChecklists: Checklist[] = sourceChecklists.map(c => {
        const newId = generateLocalId();
        checklistIdMap[c.id] = newId;
        return {
          id: newId,
          name: c.name,
          projectId: newProjectId,
          ownerId: LOCAL_USER_UID,
          order: c.order
        };
      });

      const taskIdMap: Record<string, string> = {};
      sourceTasks.forEach(t => {
        taskIdMap[t.id] = generateLocalId();
      });
      const newTasks: Task[] = sourceTasks.map(t => ({
        ...t,
        id: taskIdMap[t.id],
        completed: false,
        completedAt: null,
        projectId: newProjectId,
        checklistId: checklistIdMap[t.checklistId] || "",
        parentId: t.parentId ? taskIdMap[t.parentId] || null : null,
        ownerId: LOCAL_USER_UID,
        createdAt: new Date(),
      }));

      commitLocal(prev => ({
        ...prev,
        projects: [
          ...prev.projects,
          {
            id: newProjectId,
            name: newName,
            ownerId: LOCAL_USER_UID,
            createdAt: new Date(),
            completed: false,
            progress: 0,
            order: maxOrder + 1,
            notes: sourceProject.notes || ''
          }
        ],
        checklists: [...prev.checklists, ...newChecklists],
        tasks: [...prev.tasks, ...newTasks]
      }));
      return newProjectId;
    }

    // Atomic/batched duplication in Firestore
    const newProjectRef = doc(projectsCol);
    const newProjectId = newProjectRef.id;
    const ops: ((batch: WriteBatch) => void)[] = [];

    ops.push(batch =>
      batch.set(newProjectRef, {
        name: newName,
        ownerId: user.uid,
        createdAt: serverTimestamp(),
        completed: false,
        progress: 0,
        order: maxOrder + 1,
        notes: sourceProject.notes || ''
      })
    );

    const checklistIdMap: Record<string, string> = {};
    sourceChecklists.forEach(c => {
      const newChecklistRef = doc(checklistsCol);
      checklistIdMap[c.id] = newChecklistRef.id;
      ops.push(batch =>
        batch.set(newChecklistRef, {
          name: c.name,
          projectId: newProjectId,
          ownerId: user.uid,
          order: c.order
        })
      );
    });

    if (copyTasks) {
      const taskIdMap: Record<string, string> = {};
      sourceTasks.forEach(t => {
        taskIdMap[t.id] = doc(tasksCol).id;
      });
      sourceTasks.forEach(t => {
        const newTaskRef = doc(db, "tasks", taskIdMap[t.id]);
        ops.push(batch =>
          batch.set(newTaskRef, {
            text: t.text,
            completed: false,
            projectId: newProjectId,
            checklistId: checklistIdMap[t.checklistId] || "",
            parentId: t.parentId ? taskIdMap[t.parentId] || null : null,
            ownerId: user.uid,
            order: t.order,
            priority: t.priority || 'low',
            ...(t.links ? { links: t.links } : {}),
            createdAt: serverTimestamp()
          })
        );
      });
    }

    await commitInChunks(ops);
    return newProjectId;
  };

  const handleDeleteChecklist = async (checklistId: string) => {
    if (isLocal) {
      commitLocal(prev => ({
        ...prev,
        checklists: prev.checklists.filter(c => c.id !== checklistId),
        tasks: prev.tasks.filter(t => t.checklistId !== checklistId)
      }));
      return;
    }

    const ops: ((batch: WriteBatch) => void)[] = [
      (batch) => batch.delete(doc(db, "checklists", checklistId)),
      ...tasks.filter(t => t.checklistId === checklistId).map(t => (batch: WriteBatch) => batch.delete(doc(db, "tasks", t.id)))
    ];
    await commitInChunks(ops);
  };

  const handleEditChecklist = async (id: string, name: string) => {
    if (isLocal) {
      commitLocal(prev => ({
        ...prev,
        checklists: prev.checklists.map(c => (c.id === id ? { ...c, name } : c))
      }));
      return;
    }

    await updateDoc(doc(db, "checklists", id), { name });
  };

  const handleClearDoneTasks = async (projectId: string) => {
    const doneTasks = tasks.filter(t => t.projectId === projectId && t.completed);
    if (doneTasks.length === 0) return;

    if (isLocal) {
      const doneSet = new Set(doneTasks.map(t => t.id));
      commitLocal(prev => ({
        ...prev,
        tasks: prev.tasks.filter(t => !doneSet.has(t.id))
      }));
      return;
    }

    await commitInChunks(
      doneTasks.map(t => (batch: WriteBatch) => batch.delete(doc(db, "tasks", t.id)))
    );
  };

  const handleDeleteAccountData = async () => {
    if (!user) return;
    if (isLocal) {
      const fresh = createInitialLocalDb();
      saveLocalDb(fresh);
      setLocalSnapshot(fresh);
      return;
    }

    const ops: ((batch: WriteBatch) => void)[] = [
      ...projects.map(p => (batch: WriteBatch) => batch.delete(doc(db, "projects", p.id))),
      ...checklists.map(c => (batch: WriteBatch) => batch.delete(doc(db, "checklists", c.id))),
      ...tasks.map(t => (batch: WriteBatch) => batch.delete(doc(db, "tasks", t.id))),
      (batch) => batch.delete(doc(userSettingsCol, user.uid))
    ];
    await commitInChunks(ops);
  };

  const onAddChecklist = async (name: string, projectId: string) => {
    if (!user) return;
    const projectChecklists = checklists.filter(c => c.projectId === projectId);
    const maxOrder = projectChecklists.length > 0 ? Math.max(...projectChecklists.map(c => c.order || 0)) : 0;

    if (isLocal) {
      commitLocal(prev => ({
        ...prev,
        checklists: [
          ...prev.checklists,
          {
            id: generateLocalId(),
            name,
            projectId,
            ownerId: LOCAL_USER_UID,
            order: maxOrder + 1
          }
        ]
      }));
      return;
    }

    await addDoc(checklistsCol, {
      name,
      projectId,
      ownerId: user.uid,
      order: maxOrder + 1
    });
  };

  const handleInitializeSampleData = async () => {
    if (!user) return "";

    const checklistData = [
      { name: '📖 Opening Theory', order: 1 },
      { name: '🧩 Tactical Drills', order: 2 },
      { name: '🏆 Tournament Prep', order: 3 }
    ];
    const tacticalTasks = [
      'Solve 50 puzzles on Lichess',
      'Analyze 3 classic Tal games',
      'Practice endgame patterns',
      'Watch GothamChess recap'
    ];

    if (isLocal) {
      const projectId = generateLocalId();
      const cIds = checklistData.map(() => generateLocalId());
      const t1Id = generateLocalId();
      const nonInbox = projects.filter(p => !p.isInbox);
      const maxOrder = nonInbox.length > 0 ? Math.max(...nonInbox.map(p => p.order || 0)) : 0;

      commitLocal(prev => ({
        ...prev,
        projects: [
          ...prev.projects,
          {
            id: projectId,
            name: '♟️ Strategy: Grandmaster Path',
            ownerId: LOCAL_USER_UID,
            createdAt: new Date(),
            completed: false,
            progress: 0,
            order: maxOrder + 1,
            notes: '### Strategy Notes\nFocus on deep calculation and clean endgames.'
          }
        ],
        checklists: [
          ...prev.checklists,
          ...checklistData.map((c, idx) => ({
            id: cIds[idx],
            name: c.name,
            projectId,
            ownerId: LOCAL_USER_UID,
            order: c.order
          }))
        ],
        tasks: [
          ...prev.tasks,
          {
            id: t1Id,
            text: 'Master the Sicilian Defense',
            completed: false,
            projectId,
            checklistId: cIds[0],
            parentId: null,
            ownerId: LOCAL_USER_UID,
            order: 1,
            createdAt: new Date(),
            priority: 'high'
          },
          {
            id: generateLocalId(),
            text: 'Study the Najdorf Variation',
            completed: false,
            projectId,
            checklistId: cIds[0],
            parentId: t1Id,
            ownerId: LOCAL_USER_UID,
            order: 1,
            createdAt: new Date()
          },
          {
            id: generateLocalId(),
            text: "Review Queen's Gambit lines",
            completed: false,
            projectId,
            checklistId: cIds[0],
            parentId: null,
            ownerId: LOCAL_USER_UID,
            order: 2,
            createdAt: new Date()
          },
          ...tacticalTasks.map((txt, i) => ({
            id: generateLocalId(),
            text: txt,
            completed: false,
            projectId,
            checklistId: cIds[1],
            parentId: null,
            ownerId: LOCAL_USER_UID,
            order: i + 1,
            createdAt: new Date(),
            priority: (i === 0 ? 'high' : 'medium') as 'high' | 'medium'
          })),
          {
            id: generateLocalId(),
            text: 'Check tournament registration',
            completed: false,
            projectId,
            checklistId: cIds[2],
            parentId: null,
            ownerId: LOCAL_USER_UID,
            order: 1,
            createdAt: new Date(),
            dueDate: new Date(Date.now() + 86400000 * 3)
          }
        ]
      }));
      return projectId;
    }

    const nonInbox = projects.filter(p => !p.isInbox);
    const maxOrder = nonInbox.length > 0 ? Math.max(...nonInbox.map(p => p.order || 0)) : 0;

    const projectRef = doc(projectsCol);
    const projectId = projectRef.id;
    const ops: ((batch: WriteBatch) => void)[] = [];

    ops.push(batch =>
      batch.set(projectRef, {
        name: '♟️ Strategy: Grandmaster Path',
        ownerId: user.uid,
        createdAt: serverTimestamp(),
        completed: false,
        progress: 0,
        order: maxOrder + 1,
        notes: '### Strategy Notes\nFocus on deep calculation and clean endgames.'
      })
    );

    const checklistIds: string[] = [];
    checklistData.forEach(c => {
      const cRef = doc(checklistsCol);
      checklistIds.push(cRef.id);
      ops.push(batch =>
        batch.set(cRef, {
          name: c.name,
          projectId,
          ownerId: user.uid,
          order: c.order
        })
      );
    });

    const t1Ref = doc(tasksCol);
    ops.push(batch =>
      batch.set(t1Ref, {
        text: 'Master the Sicilian Defense',
        completed: false,
        projectId,
        checklistId: checklistIds[0],
        parentId: null,
        ownerId: user.uid,
        order: 1,
        createdAt: serverTimestamp(),
        priority: 'high'
      })
    );

    ops.push(batch =>
      batch.set(doc(tasksCol), {
        text: 'Study the Najdorf Variation',
        completed: false,
        projectId,
        checklistId: checklistIds[0],
        parentId: t1Ref.id,
        ownerId: user.uid,
        order: 1,
        createdAt: serverTimestamp()
      })
    );

    ops.push(batch =>
      batch.set(doc(tasksCol), {
        text: "Review Queen's Gambit lines",
        completed: false,
        projectId,
        checklistId: checklistIds[0],
        parentId: null,
        ownerId: user.uid,
        order: 2,
        createdAt: serverTimestamp()
      })
    );

    tacticalTasks.forEach((txt, i) => {
      ops.push(batch =>
        batch.set(doc(tasksCol), {
          text: txt,
          completed: false,
          projectId,
          checklistId: checklistIds[1],
          parentId: null,
          ownerId: user.uid,
          order: i + 1,
          createdAt: serverTimestamp(),
          priority: i === 0 ? 'high' : 'medium'
        })
      );
    });

    ops.push(batch =>
      batch.set(doc(tasksCol), {
        text: 'Check tournament registration',
        completed: false,
        projectId,
        checklistId: checklistIds[2],
        parentId: null,
        ownerId: user.uid,
        order: 1,
        createdAt: serverTimestamp(),
        dueDate: new Date(Date.now() + 86400000 * 3)
      })
    );

    await commitInChunks(ops);
    return projectId;
  };

  const handleImportRawText = async (text: string, target: ImportTargetOptions) => {
    if (!user || !text.trim()) return undefined;
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) return undefined;

    if (target.mode === 'existing') {
      const siblingTasks = tasks.filter(
        t => t.projectId === target.projectId && t.checklistId === target.checklistId && !t.parentId
      );
      const baseOrder = siblingTasks.length > 0 ? Math.max(...siblingTasks.map(t => t.order || 0)) : 0;

      if (isLocal) {
        const newTasks: Task[] = lines.map((line, idx) => ({
          id: generateLocalId(),
          text: line,
          completed: false,
          projectId: target.projectId,
          checklistId: target.checklistId,
          parentId: null,
          ownerId: LOCAL_USER_UID,
          order: baseOrder + idx + 1,
          createdAt: new Date()
        }));
        commitLocal(prev => ({
          ...prev,
          tasks: [...prev.tasks, ...newTasks]
        }));
        return target.projectId;
      }

      await commitInChunks(
        lines.map((line, idx) => (batch: WriteBatch) => {
          const tRef = doc(tasksCol);
          batch.set(tRef, {
            text: line,
            completed: false,
            projectId: target.projectId,
            checklistId: target.checklistId,
            parentId: null,
            ownerId: user.uid,
            order: baseOrder + idx + 1,
            createdAt: serverTimestamp()
          });
        })
      );
      return target.projectId;
    }

    // Mode: 'new' project
    const projectName = target.projectName.trim() || 'Bulk Import';
    const nonInbox = projects.filter(p => !p.isInbox);
    const maxProjectOrder = nonInbox.length > 0 ? Math.max(...nonInbox.map(p => p.order || 0)) : 0;

    if (isLocal) {
      const newProjectId = generateLocalId();
      const newChecklistId = generateLocalId();
      const newTasks: Task[] = lines.map((line, idx) => ({
        id: generateLocalId(),
        text: line,
        completed: false,
        projectId: newProjectId,
        checklistId: newChecklistId,
        parentId: null,
        ownerId: LOCAL_USER_UID,
        order: idx + 1,
        createdAt: new Date()
      }));
      commitLocal(prev => ({
        ...prev,
        projects: [
          ...prev.projects,
          {
            id: newProjectId,
            name: projectName,
            ownerId: LOCAL_USER_UID,
            createdAt: new Date(),
            completed: false,
            progress: 0,
            order: maxProjectOrder + 1,
            notes: ''
          }
        ],
        checklists: [
          ...prev.checklists,
          {
            id: newChecklistId,
            name: 'Imported Tasks',
            projectId: newProjectId,
            ownerId: LOCAL_USER_UID,
            order: 1
          }
        ],
        tasks: [...prev.tasks, ...newTasks]
      }));
      return newProjectId;
    }

    const projectRef = doc(projectsCol);
    const checklistRef = doc(checklistsCol);
    const ops: ((batch: WriteBatch) => void)[] = [
      batch =>
        batch.set(projectRef, {
          name: projectName,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          completed: false,
          progress: 0,
          order: maxProjectOrder + 1,
          notes: ''
        }),
      batch =>
        batch.set(checklistRef, {
          name: 'Imported Tasks',
          projectId: projectRef.id,
          ownerId: user.uid,
          order: 1
        }),
      ...lines.map((line, idx) => (batch: WriteBatch) => {
        batch.set(doc(tasksCol), {
          text: line,
          completed: false,
          projectId: projectRef.id,
          checklistId: checklistRef.id,
          parentId: null,
          ownerId: user.uid,
          order: idx + 1,
          createdAt: serverTimestamp()
        });
      })
    ];
    await commitInChunks(ops);
    return projectRef.id;
  };

  // Migrate Local-Only DB -> Cloud Firestore for newly authenticated uid
  const handleMigrateLocalToCloud = async (cloudUid: string) => {
    const localSnap = loadLocalDb();
    const ops: ((batch: WriteBatch) => void)[] = [];

    // Check if the cloud account already has an Inbox project (single-field query avoids composite index requirement)
    const existingProjectsSnap = await getDocs(
      query(projectsCol, where("ownerId", "==", cloudUid))
    );
    const cloudHasInbox = existingProjectsSnap.docs.some(d => d.data().isInbox === true);

    const projectIdMap: Record<string, string> = {};
    const checklistIdMap: Record<string, string> = {};
    const taskIdMap: Record<string, string> = {};

    localSnap.projects.forEach((p, idx) => {
      const localTasksForProject = localSnap.tasks.filter(t => t.projectId === p.id);
      // Skip empty local Inbox if cloud already has an Inbox
      if (p.isInbox && cloudHasInbox && localTasksForProject.length === 0 && !p.notes?.trim()) {
        return;
      }

      const pRef = doc(projectsCol);
      projectIdMap[p.id] = pRef.id;
      const shouldKeepInboxFlag = Boolean(p.isInbox) && !cloudHasInbox;

      ops.push(batch =>
        batch.set(pRef, {
          name: p.isInbox && cloudHasInbox ? 'Local Inbox (Migrated)' : p.name,
          ownerId: cloudUid,
          createdAt: p.createdAt instanceof Date ? Timestamp.fromDate(p.createdAt) : serverTimestamp(),
          completed: Boolean(p.completed),
          progress: p.progress || 0,
          isInbox: shouldKeepInboxFlag,
          order: typeof p.order === 'number' ? p.order : idx + 1,
          notes: p.notes || ''
        })
      );
    });

    localSnap.checklists.forEach(c => {
      const mappedProjectId = projectIdMap[c.projectId];
      if (!mappedProjectId) return;
      const cRef = doc(checklistsCol);
      checklistIdMap[c.id] = cRef.id;
      ops.push(batch =>
        batch.set(cRef, {
          name: c.name,
          projectId: mappedProjectId,
          ownerId: cloudUid,
          order: c.order || 1
        })
      );
    });

    localSnap.tasks.forEach(t => {
      taskIdMap[t.id] = doc(tasksCol).id;
    });

    localSnap.tasks.forEach(t => {
      const mappedProjectId = projectIdMap[t.projectId];
      const mappedChecklistId = checklistIdMap[t.checklistId];
      if (!mappedProjectId || !mappedChecklistId) return;
      const tRef = doc(db, "tasks", taskIdMap[t.id]);
      ops.push(batch =>
        batch.set(tRef, {
          text: t.text,
          completed: Boolean(t.completed),
          projectId: mappedProjectId,
          checklistId: mappedChecklistId,
          parentId: t.parentId ? taskIdMap[t.parentId] || null : null,
          ownerId: cloudUid,
          order: t.order || 1,
          ...(typeof t.boardOrder === 'number' ? { boardOrder: t.boardOrder } : {}),
          createdAt: t.createdAt instanceof Date ? Timestamp.fromDate(t.createdAt) : serverTimestamp(),
          completedAt: t.completedAt instanceof Date ? Timestamp.fromDate(t.completedAt) : null,
          dueDate: t.dueDate instanceof Date ? Timestamp.fromDate(t.dueDate) : null,
          snoozedUntil: t.snoozedUntil instanceof Date ? Timestamp.fromDate(t.snoozedUntil) : null,
          isWaiting: Boolean(t.isWaiting),
          ...(t.priority ? { priority: t.priority } : {}),
          ...(t.links && t.links.length > 0 ? { links: t.links } : {})
        })
      );
    });

    ops.push(batch =>
      batch.set(doc(userSettingsCol, cloudUid), localSnap.preferences, { merge: true })
    );

    await commitInChunks(ops);
    clearLocalDb();
    setLocalSnapshot(createInitialLocalDb());
  };

  // Migrate Cloud Firestore -> Local-Only DB and permanently wipe server data
  const handleMigrateCloudToLocal = async (): Promise<boolean> => {
    if (!user || isLocal) return false;

    // 1. Write complete snapshot to localStorage first & verify persistence
    const snapshot: LocalDbSnapshot = {
      version: 1,
      projects: projects.map(p => ({ ...p, ownerId: LOCAL_USER_UID })),
      checklists: checklists.map(c => ({ ...c, ownerId: LOCAL_USER_UID })),
      tasks: tasks.map(t => ({ ...t, ownerId: LOCAL_USER_UID })),
      preferences: { ...preferences }
    };

    const saved = saveLocalDb(snapshot);
    if (!saved) {
      throw new Error('Could not save data to local browser storage. Cloud data was NOT deleted.');
    }
    setLocalSnapshot(snapshot);

    // 2. Delete all user data from Firestore in chunks
    const ops: ((batch: WriteBatch) => void)[] = [
      ...projects.map(p => (batch: WriteBatch) => batch.delete(doc(db, "projects", p.id))),
      ...checklists.map(c => (batch: WriteBatch) => batch.delete(doc(db, "checklists", c.id))),
      ...tasks.map(t => (batch: WriteBatch) => batch.delete(doc(db, "tasks", t.id))),
      (batch) => batch.delete(doc(userSettingsCol, user.uid))
    ];

    await commitInChunks(ops);
    return true;
  };

  return {
    projects,
    checklists,
    tasks,
    preferences,
    loading,
    handleUpdatePreferences,
    handleAddTask,
    handleToggleTask,
    handleEditTask,
    handleUpdateTask,
    handleMoveTask,
    handleReorderTasks,
    handleReorderBoardTasks,
    handleReorderChecklists,
    handleReorderProjects,
    handleMoveChecklist,
    handleMarkAllDone,
    handleDeleteTask,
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
  };
};
