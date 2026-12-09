export interface CheckmateAuthConfig {
  apiKey: string;
  projectId: string;
  refreshToken: string;
  readOnly: boolean;
}

interface TokenCache {
  idToken: string;
  userId: string;
  expiresAtMs: number;
}

interface SecureTokenResponse {
  id_token: string;
  user_id: string;
  expires_in: string;
  refresh_token?: string;
}

export class FirebaseAuthManager {
  private readonly config: CheckmateAuthConfig;
  private cache: TokenCache | null = null;

  constructor(config: CheckmateAuthConfig) {
    this.config = config;
  }

  public get projectId(): string {
    return this.config.projectId;
  }

  public get readOnly(): boolean {
    return this.config.readOnly;
  }

  public async getSession(): Promise<{ idToken: string; userId: string }> {
    const now = Date.now();
    // Refresh 2 minutes prior to expiry
    if (this.cache && this.cache.expiresAtMs - 120_000 > now) {
      return { idToken: this.cache.idToken, userId: this.cache.userId };
    }

    const url = `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(this.config.apiKey)}`;
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: this.config.refreshToken,
    });

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(
        `CheckMate authentication failed (${response.status}). Your refresh token may have expired or been revoked — copy a fresh config from CheckMate Settings -> AI & MCP Sync. Details: ${errText}`
      );
    }

    const data = (await response.json()) as SecureTokenResponse;
    const expiresInSec = parseInt(data.expires_in, 10) || 3600;

    this.cache = {
      idToken: data.id_token,
      userId: data.user_id,
      expiresAtMs: now + expiresInSec * 1000,
    };

    return { idToken: this.cache.idToken, userId: this.cache.userId };
  }
}

export const loadAuthConfigFromEnv = (): CheckmateAuthConfig => {
  const apiKey = process.env.CHECKMATE_FIREBASE_API_KEY?.trim() || '';
  const projectId = process.env.CHECKMATE_FIREBASE_PROJECT_ID?.trim() || '';
  const refreshToken = process.env.CHECKMATE_REFRESH_TOKEN?.trim() || '';
  const readOnly = (process.env.CHECKMATE_READ_ONLY || '').toLowerCase() === 'true';

  if (!apiKey || !projectId || !refreshToken) {
    throw new Error(
      'Missing required environment variables. Please set CHECKMATE_FIREBASE_API_KEY, CHECKMATE_FIREBASE_PROJECT_ID, and CHECKMATE_REFRESH_TOKEN (copy the ready-made config from CheckMate Settings -> AI & MCP Sync).'
    );
  }

  return { apiKey, projectId, refreshToken, readOnly };
};
