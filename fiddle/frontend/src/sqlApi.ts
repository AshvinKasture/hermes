const SQL_SESSION_ID_KEY = 'fiddle-sql-session-id'

export function getOrCreateSqlSessionId(): string {
  let id = localStorage.getItem(SQL_SESSION_ID_KEY)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(SQL_SESSION_ID_KEY, id)
  }
  return id
}

export interface SqlStatementResult {
  index: number
  statementText: string
  isResultSet: boolean
  columns: string[] | null
  rows: Array<Record<string, unknown>> | null
  rowCount: number | null
  statusMessage: string | null
}

export interface SqlErrorDetail {
  sqlState: string
  messageText: string
  detail: string | null
  hint: string | null
  position: number | null
  formattedMessage: string
}

export interface SqlRunResponse {
  success: boolean
  statements: SqlStatementResult[]
  error: SqlErrorDetail | null
  elapsedMs: number
}

async function parseJsonOrThrow(res: Response): Promise<any> {
  if (res.status === 401) {
    window.location.href = '/fiddle/api/auth/login'
    throw new Error('Not authenticated')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`)
  }
  return data
}

export const sqlApi = {
  async run(sql: string): Promise<SqlRunResponse> {
    const sessionId = getOrCreateSqlSessionId()
    const res = await fetch('/fiddle/api/sql/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sql-Session-Id': sessionId },
      body: JSON.stringify({ sql, sessionId }),
    })
    return parseJsonOrThrow(res)
  },

  async reset(): Promise<{ success: boolean }> {
    const sessionId = getOrCreateSqlSessionId()
    const res = await fetch('/fiddle/api/sql/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sql-Session-Id': sessionId },
      body: JSON.stringify({ sessionId }),
    })
    return parseJsonOrThrow(res)
  },
}
