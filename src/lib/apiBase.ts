let inMemoryAdminSessionToken: string | null = null;

export function setAdminSessionToken(token: string | null): void {
  inMemoryAdminSessionToken = token;
}

export function getAdminSessionToken(): string | null {
  return inMemoryAdminSessionToken;
}

export function getApiBaseUrl(): string {
  const metaEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const envUrl = metaEnv?.VITE_API_BASE_URL?.trim();
  if (!envUrl) return '';
  return envUrl.replace(/\/+$/, '');
}

export function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}
