import type { DraftUpdate, PublicGame, SaveSummary } from '../shared/api.ts'
import type { CorePublicProfessor } from '../shared/core.ts'
import type { LabEntry } from '../shared/play.ts'

export class RequestError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

async function request<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api' + url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  }).catch(() => { throw new Error('暫時無法連線到本機服務。') })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new RequestError(data?.message ?? '暫時無法連線到本機服務。', response.status)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export const api = {
  coreProfessor: () => request<CorePublicProfessor>('/core/professor'),
  list: () => request<SaveSummary[]>('/games'),
  create: (game_id: string, entry?: PublicGame['entry']) => request<PublicGame>('/games', 'POST', { game_id, entry }),
  get: (id: string) => request<PublicGame>('/games/' + id),
  remove: (id: string) => request<void>('/games/' + id, 'DELETE'),
  save: (id: string, draft: DraftUpdate) => request<PublicGame>('/games/' + id + '/draft', 'PUT', draft),
  generate: (id: string, revision: number, request_id: string) =>
    request<PublicGame>('/games/' + id + '/generate', 'POST', { revision, request_id }),
  lab: (id: string, revision: number) => request<PublicGame>('/games/' + id + '/lab', 'POST', { revision }),
  labs: (id: string) => request<LabEntry[]>('/games/' + id + '/labs'),
  forum: (id: string, revision: number, professor_id: string) =>
    request<PublicGame>('/games/' + id + '/forum', 'POST', { revision, professor_id }),
  select: (id: string, revision: number, request_id: string, professor_id: string) =>
    request<PublicGame>('/games/' + id + '/select', 'POST', { revision, request_id, professor_id }),
  turn: (id: string, revision: number, request_id: string, text: string, evidence_ids: string[]) =>
    request<PublicGame>('/games/' + id + '/turn', 'POST', { revision, request_id, text, evidence_ids }),
  retry: (id: string, revision: number, request_id: string) =>
    request<PublicGame>('/games/' + id + '/retry', 'POST', { revision, request_id }),
}
