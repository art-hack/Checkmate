import type { FirebaseAuthManager } from './auth.js';

export type FirestoreValue =
  | { stringValue: string }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

export interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

export const toFirestoreValue = (val: unknown): FirestoreValue => {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(item => toFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
};

export const fromFirestoreValue = (val: FirestoreValue | undefined): unknown => {
  if (!val) return null;
  if ('nullValue' in val) return null;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map(v => fromFirestoreValue(v));
  }
  if ('mapValue' in val) {
    const obj: Record<string, unknown> = {};
    const fields = val.mapValue.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      obj[k] = fromFirestoreValue(v);
    }
    return obj;
  }
  return null;
};

export const decodeDocument = <T extends { id: string }>(doc: FirestoreDocument): T => {
  const id = doc.name ? doc.name.split('/').pop() || '' : '';
  const result: Record<string, unknown> = { id };
  const fields = doc.fields || {};
  for (const [key, value] of Object.entries(fields)) {
    result[key] = fromFirestoreValue(value);
  }
  return result as T;
};

export const encodeFields = (obj: Record<string, unknown>): Record<string, FirestoreValue> => {
  const fields: Record<string, FirestoreValue> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      fields[key] = toFirestoreValue(value);
    }
  }
  return fields;
};

export class FirestoreRestClient {
  private readonly auth: FirebaseAuthManager;

  constructor(auth: FirebaseAuthManager) {
    this.auth = auth;
  }

  private get baseUrl(): string {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.auth.projectId)}/databases/(default)/documents`;
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const { idToken } = await this.auth.getSession();
    const url = path.startsWith('http') ? path : `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    };

    const res = await fetch(url, { ...init, headers });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Firestore API error (${res.status}) on ${path}: ${errBody}`);
    }
    return res;
  }

  public async getUserId(): Promise<string> {
    const { userId } = await this.auth.getSession();
    return userId;
  }

  public async queryByOwner<T extends { id: string }>(collectionId: string): Promise<T[]> {
    const userId = await this.getUserId();
    const res = await this.request(':runQuery', {
      method: 'POST',
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'ownerId' },
              op: 'EQUAL',
              value: { stringValue: userId },
            },
          },
        },
      }),
    });

    const rows = (await res.json()) as Array<{ document?: FirestoreDocument }>;
    return rows
      .filter((r): r is { document: FirestoreDocument } => Boolean(r.document))
      .map(r => decodeDocument<T>(r.document));
  }

  public async getDocument<T extends { id: string }>(
    collectionId: string,
    docId: string
  ): Promise<T | null> {
    const { idToken } = await this.auth.getSession();
    const url = `${this.baseUrl}/${encodeURIComponent(collectionId)}/${encodeURIComponent(docId)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Firestore getDocument error (${res.status}): ${errBody}`);
    }
    const doc = (await res.json()) as FirestoreDocument;
    return decodeDocument<T>(doc);
  }

  public async createDocument<T extends { id: string }>(
    collectionId: string,
    data: Record<string, unknown>,
    explicitDocId?: string
  ): Promise<T> {
    const querySuffix = explicitDocId ? `?documentId=${encodeURIComponent(explicitDocId)}` : '';
    const res = await this.request(`/${encodeURIComponent(collectionId)}${querySuffix}`, {
      method: 'POST',
      body: JSON.stringify({ fields: encodeFields(data) }),
    });
    const doc = (await res.json()) as FirestoreDocument;
    return decodeDocument<T>(doc);
  }

  public async patchDocument<T extends { id: string }>(
    collectionId: string,
    docId: string,
    updates: Record<string, unknown>
  ): Promise<T> {
    const keys = Object.keys(updates).filter(k => updates[k] !== undefined);
    const params = new URLSearchParams();
    keys.forEach(k => params.append('updateMask.fieldPaths', k));
    const res = await this.request(
      `/${encodeURIComponent(collectionId)}/${encodeURIComponent(docId)}?${params.toString()}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ fields: encodeFields(updates) }),
      }
    );
    const doc = (await res.json()) as FirestoreDocument;
    return decodeDocument<T>(doc);
  }

  public async deleteDocument(collectionId: string, docId: string): Promise<void> {
    await this.request(`/${encodeURIComponent(collectionId)}/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
    });
  }
}
