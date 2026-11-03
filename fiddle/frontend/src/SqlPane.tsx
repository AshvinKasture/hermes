import { useCallback, useState } from 'react'
import { sqlApi, type SqlRunResponse } from './sqlApi'

export const DEFAULT_SQL = `CREATE TABLE IF NOT EXISTS fiddle_demo (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO fiddle_demo (name) VALUES ('hello'), ('world');

SELECT * FROM fiddle_demo;
`

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function StatementResultView({ statement }: { statement: SqlRunResponse['statements'][number] }) {
  if (statement.isResultSet) {
    return (
      <div className="sql-statement-result">
        <div className="sql-statement-header">
          ✓ statement {statement.index}: {statement.rowCount} row{statement.rowCount === 1 ? '' : 's'}
        </div>
        {statement.rows && statement.rows.length > 0 ? (
          <div className="sql-table-wrap">
            <table className="sql-table">
              <thead>
                <tr>
                  {statement.columns?.map((col) => (
                    <th key={col}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {statement.rows.map((row, i) => (
                  <tr key={i}>
                    {statement.columns?.map((col) => (
                      <td key={col}>{formatCellValue(row[col])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="sql-empty-result">(0 rows)</div>
        )}
      </div>
    )
  }

  return (
    <div className="sql-statement-result">
      <div className="sql-statement-header">
        ✓ statement {statement.index}: {statement.statusMessage}
      </div>
    </div>
  )
}

export function useSqlPane(sql: string) {
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<SqlRunResponse | null>(null)
  const [elapsedMs, setElapsedMs] = useState<number | null>(null)
  const [resetting, setResetting] = useState(false)
  const [resetMessage, setResetMessage] = useState<string | null>(null)

  const run = useCallback(async () => {
    setRunning(true)
    setResult(null)
    setElapsedMs(null)
    try {
      const data = await sqlApi.run(sql)
      setResult(data)
      setElapsedMs(data.elapsedMs)
    } catch (e) {
      setResult({
        success: false,
        statements: [],
        error: {
          sqlState: '',
          messageText: e instanceof Error ? e.message : 'Request failed',
          detail: null,
          hint: null,
          position: null,
          formattedMessage: e instanceof Error ? e.message : 'Request failed',
        },
        elapsedMs: 0,
      })
    } finally {
      setRunning(false)
    }
  }, [sql])

  const reset = useCallback(async () => {
    if (!window.confirm('Reset your SQL playground schema? This permanently deletes all your tables and data.')) {
      return
    }
    setResetting(true)
    setResetMessage(null)
    try {
      await sqlApi.reset()
      setResult(null)
      setResetMessage('Schema reset.')
      setTimeout(() => setResetMessage((cur) => (cur === 'Schema reset.' ? null : cur)), 2500)
    } catch (e) {
      setResetMessage(e instanceof Error ? e.message : 'Reset failed')
    } finally {
      setResetting(false)
    }
  }, [])

  return {
    running,
    resetting,
    resetMessage,
    run,
    reset,
    render: () => (
      <div className="output-pane sql-output-pane">
        <div className="output-header">
          SQL Output
          {elapsedMs !== null && <span className="elapsed">{elapsedMs} ms</span>}
        </div>
        <div className="output-body sql-output-body">
          {!result && !running && (
            <span className="output-placeholder">Run your SQL to see results here.</span>
          )}
          {result?.statements.map((s) => <StatementResultView key={s.index} statement={s} />)}
          {result?.error && (
            <pre className="output-error sql-error-block">{result.error.formattedMessage}</pre>
          )}
        </div>
      </div>
    ),
  }
}
