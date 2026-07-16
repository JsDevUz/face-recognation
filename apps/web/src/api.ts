const API = import.meta.env.VITE_API_URL ?? 'http://localhost:3001/api';

export type FaceAction = 'TURN_LEFT' | 'TURN_RIGHT' | 'BLINK' | 'SMILE';
export interface Challenge { challengeId: string; nonce: string; actions: FaceAction[]; expiresAt: string }
export interface EvidenceStep { action: FaceAction; frames: string[] }

function normalizeAdminKey(value: string) {
  return value.trim().replace(/^ADMIN_API_KEY\s*=\s*/, '').replace(/^['"]|['"]$/g, '');
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(`${API}${path}`, { ...init, headers: { 'content-type': 'application/json', ...init.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message ?? 'Server bilan aloqa xatosi');
  return data as T;
}

export function createEmployee(employeeCode: string, displayName: string, adminKey: string) {
  return request('/auth/employees', { method: 'POST', headers: { 'x-admin-key': normalizeAdminKey(adminKey) }, body: JSON.stringify({ employeeCode, displayName }) });
}

export function createChallenge(employeeCode: string, kind: 'enroll' | 'login', adminKey?: string) {
  return request<Challenge>('/auth/challenges', { method: 'POST', headers: adminKey ? { 'x-admin-key': normalizeAdminKey(adminKey) } : {}, body: JSON.stringify({ employeeCode, kind }) });
}

export function verifyChallenge(challenge: Challenge, steps: EvidenceStep[]) {
  return request<{ ok: boolean; enrolled?: boolean; accessToken?: string; employee?: { displayName: string } }>('/auth/verify', {
    method: 'POST', body: JSON.stringify({ challengeId: challenge.challengeId, nonce: challenge.nonce, steps }),
  });
}
