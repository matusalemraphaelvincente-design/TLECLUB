
export interface SessionUser {
  uid: string;
  username: string;
  displayName: string;
  authVersion: number;
}

export interface AuthSession {
  user: SessionUser | null;
  profile: Record<string, unknown> | null;
}

interface AuthApiResponse {
  error?: string;
  message?: string;
}

async function postAuthRequest(path: string, body?: Record<string, string>): Promise<AuthApiResponse> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error(
      'The local authentication server is unavailable. Start the app using the server task.',
    );
  }
  const result = (await response.json()) as AuthApiResponse;
  if (!response.ok) throw new Error(result.error || 'The authentication request failed.');
  return result;
}

export async function getAuthSession(): Promise<AuthSession> {
  return (await postAuthRequest('/api/auth/session')) as AuthSession;
}

export async function signInWithUsername(username: string, password: string): Promise<void> {
  await postAuthRequest('/api/auth/login', { username, password });
}

export async function registerWithUsername(username: string, password: string): Promise<void> {
  await postAuthRequest('/api/auth/register', { username, password });
}

export async function resetMemberPassword(username: string, password: string): Promise<string | undefined> {
  const result = await postAuthRequest('/api/admin/reset-password', { username, password });
  return result.message;
}

export async function logOut(): Promise<void> {
  await postAuthRequest('/api/auth/logout');
  window.dispatchEvent(new Event('luminaries-session-change'));
}

