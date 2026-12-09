export interface User {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  isLocal?: boolean;
}

export interface TaskLink {
  id: string;
  url: string;
  label?: string;
}

export interface CustomLinkPrefix {
  prefix: string;      // e.g., "go/"
  baseUrl: string;     // e.g., "https://go/"
}

export interface UserPreferences {
  customLinkPrefixes: CustomLinkPrefix[];
  globalNotes: string;
  autoClearEnabled: boolean;
  autoClearHours: number;
}

export const DEFAULT_LINK_PREFIXES: CustomLinkPrefix[] = [
  { prefix: 'go/', baseUrl: 'https://go/' },
];

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  customLinkPrefixes: DEFAULT_LINK_PREFIXES,
  globalNotes: '',
  autoClearEnabled: false,
  autoClearHours: 24,
};

export interface Project {
  id: string;
  name: string;
  ownerId: string;
  createdAt: Date | null; // Firestore Timestamp converted to Date
  completed: boolean;
  progress: number;
  isInbox?: boolean;
  order?: number;
  notes?: string;
}

export interface Checklist {
  id: string;
  name: string;
  projectId: string;
  ownerId?: string;
  order: number;
}

export interface Task {
  id: string;
  text: string;
  completed: boolean;
  projectId: string;
  checklistId: string;
  parentId: string | null;
  ownerId: string;
  order: number;
  boardOrder?: number;
  createdAt: Date; // Firestore Timestamp or Date
  completedAt?: Date | null;
  dueDate?: Date | null;
  snoozedUntil?: Date | null;
  isWaiting?: boolean; // Indefinite snooze/waiting state
  priority?: 'high' | 'medium' | 'low';
  links?: TaskLink[];
}
