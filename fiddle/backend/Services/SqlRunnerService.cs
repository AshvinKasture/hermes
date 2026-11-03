using System.Text;
using System.Text.RegularExpressions;
using Npgsql;

namespace FiddleApi.Services;

public record SqlColumn(string Name);

public record SqlStatementResult(
    int Index,
    string StatementText,
    bool IsResultSet,
    string[]? Columns,
    List<Dictionary<string, object?>>? Rows,
    int? RowCount,
    string? StatusMessage
);

public record SqlErrorDetail(
    string SqlState,
    string MessageText,
    string? Detail,
    string? Hint,
    int? Position,
    string FormattedMessage
);

public record SqlRunResult(
    bool Success,
    List<SqlStatementResult> Statements,
    SqlErrorDetail? Error,
    long ElapsedMs
);

/// <summary>
/// Executes user-submitted SQL scripts against a dedicated per-browser-session Postgres schema.
/// Each session id gets its own schema (created lazily), so a user's tables persist across runs
/// but stay isolated from other sessions. All statements in one submitted script run inside a
/// single transaction so a mid-script error rolls back cleanly.
/// </summary>
public class SqlRunnerService
{
    private const int MaxSqlChars = 50_000;
    private const int StatementTimeoutMs = 10_000;
    private static readonly TimeSpan SchemaMaxIdle = TimeSpan.FromDays(7);

    private readonly string _connectionString;
    private readonly SemaphoreSlim _metaInitLock = new(1, 1);
    private bool _metaInitialized;

    public SqlRunnerService()
    {
        var host = Environment.GetEnvironmentVariable("SQL_POSTGRES_HOST") ?? "postgres";
        var port = Environment.GetEnvironmentVariable("SQL_POSTGRES_PORT") ?? "5432";
        var db = Environment.GetEnvironmentVariable("SQL_POSTGRES_DB") ?? "fiddle_sql";
        var user = Environment.GetEnvironmentVariable("SQL_POSTGRES_USER") ?? "fiddle_sql";
        var password = Environment.GetEnvironmentVariable("SQL_POSTGRES_PASSWORD") ?? "";

        var csb = new NpgsqlConnectionStringBuilder
        {
            Host = host,
            Port = int.Parse(port),
            Database = db,
            Username = user,
            Password = password,
            Pooling = true,
            Timeout = 10,
        };
        _connectionString = csb.ConnectionString;
    }

    public static string SanitizeSessionId(string sessionId)
    {
        var cleaned = Regex.Replace(sessionId.ToLowerInvariant(), "[^a-z0-9]", "");
        if (cleaned.Length == 0) throw new ArgumentException("Invalid session id.");
        if (cleaned.Length > 40) cleaned = cleaned[..40];
        return cleaned;
    }

    private static string SchemaNameFor(string sanitizedSessionId) => $"sess_{sanitizedSessionId}";

    private async Task EnsureMetaSchemaAsync(NpgsqlConnection conn, CancellationToken ct)
    {
        if (_metaInitialized) return;
        await _metaInitLock.WaitAsync(ct);
        try
        {
            if (_metaInitialized) return;
            await using (var cmd = new NpgsqlCommand(
                "CREATE SCHEMA IF NOT EXISTS _fiddle_meta;" +
                "CREATE TABLE IF NOT EXISTS _fiddle_meta.sessions (" +
                "  schema_name text PRIMARY KEY," +
                "  last_used timestamptz NOT NULL DEFAULT now()" +
                ");", conn))
            {
                await cmd.ExecuteNonQueryAsync(ct);
            }
            _metaInitialized = true;
        }
        finally
        {
            _metaInitLock.Release();
        }
    }

    private async Task<string> EnsureSessionSchemaAsync(NpgsqlConnection conn, string sessionId, CancellationToken ct)
    {
        var sanitized = SanitizeSessionId(sessionId);
        var schema = SchemaNameFor(sanitized);

        await EnsureMetaSchemaAsync(conn, ct);

        await using (var cmd = new NpgsqlCommand($"CREATE SCHEMA IF NOT EXISTS \"{schema}\";", conn))
        {
            await cmd.ExecuteNonQueryAsync(ct);
        }

        await using (var cmd = new NpgsqlCommand(
            "INSERT INTO _fiddle_meta.sessions (schema_name, last_used) VALUES (@s, now()) " +
            "ON CONFLICT (schema_name) DO UPDATE SET last_used = now();", conn))
        {
            cmd.Parameters.AddWithValue("s", schema);
            await cmd.ExecuteNonQueryAsync(ct);
        }

        return schema;
    }

    public async Task ResetSessionAsync(string sessionId, CancellationToken ct)
    {
        var sanitized = SanitizeSessionId(sessionId);
        var schema = SchemaNameFor(sanitized);

        await using var conn = new NpgsqlConnection(_connectionString);
        await conn.OpenAsync(ct);

        await using (var cmd = new NpgsqlCommand($"DROP SCHEMA IF EXISTS \"{schema}\" CASCADE;", conn))
        {
            await cmd.ExecuteNonQueryAsync(ct);
        }

        await EnsureSessionSchemaAsync(conn, sessionId, ct);
    }

    public async Task<SqlRunResult> RunAsync(string sql, string sessionId, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(sql))
            throw new ArgumentException("SQL is required.");
        if (sql.Length > MaxSqlChars)
            throw new ArgumentException($"SQL too large (max {MaxSqlChars:N0} characters).");

        var started = DateTime.UtcNow;
        var statements = SplitStatements(sql);
        var results = new List<SqlStatementResult>();

        await using var conn = new NpgsqlConnection(_connectionString);
        await conn.OpenAsync(ct);

        var schema = await EnsureSessionSchemaAsync(conn, sessionId, ct);

        await using var tx = await conn.BeginTransactionAsync(ct);

        try
        {
            await using (var setTimeout = new NpgsqlCommand($"SET statement_timeout = '{StatementTimeoutMs}ms';", conn, tx))
                await setTimeout.ExecuteNonQueryAsync(ct);
            await using (var setPath = new NpgsqlCommand($"SET search_path = \"{schema}\", public;", conn, tx))
                await setPath.ExecuteNonQueryAsync(ct);

            for (int i = 0; i < statements.Count; i++)
            {
                var stmtText = statements[i];
                if (string.IsNullOrWhiteSpace(stmtText)) continue;

                try
                {
                    await using var cmd = new NpgsqlCommand(stmtText, conn, tx);
                    await using var reader = await cmd.ExecuteReaderAsync(ct);

                    if (reader.FieldCount > 0)
                    {
                        var columns = new string[reader.FieldCount];
                        for (int c = 0; c < reader.FieldCount; c++) columns[c] = reader.GetName(c);

                        var rows = new List<Dictionary<string, object?>>();
                        while (await reader.ReadAsync(ct))
                        {
                            var row = new Dictionary<string, object?>();
                            for (int c = 0; c < reader.FieldCount; c++)
                            {
                                var value = reader.IsDBNull(c) ? null : reader.GetValue(c);
                                row[columns[c]] = value;
                            }
                            rows.Add(row);
                        }
                        await reader.CloseAsync();

                        results.Add(new SqlStatementResult(
                            Index: i + 1,
                            StatementText: stmtText,
                            IsResultSet: true,
                            Columns: columns,
                            Rows: rows,
                            RowCount: rows.Count,
                            StatusMessage: null
                        ));
                    }
                    else
                    {
                        var recordsAffected = reader.RecordsAffected;
                        await reader.CloseAsync();
                        var statusMessage = BuildStatusMessage(stmtText, recordsAffected);
                        results.Add(new SqlStatementResult(
                            Index: i + 1,
                            StatementText: stmtText,
                            IsResultSet: false,
                            Columns: null,
                            Rows: null,
                            RowCount: null,
                            StatusMessage: statusMessage
                        ));
                    }
                }
                catch (PostgresException pex)
                {
                    try { await tx.RollbackAsync(ct); } catch { /* best effort */ }
                    var errorDetail = BuildErrorDetail(pex, stmtText);
                    return new SqlRunResult(
                        Success: false,
                        Statements: results,
                        Error: errorDetail,
                        ElapsedMs: (long)(DateTime.UtcNow - started).TotalMilliseconds
                    );
                }
            }

            await tx.CommitAsync(ct);
        }
        catch (PostgresException pex)
        {
            try { await tx.RollbackAsync(ct); } catch { /* best effort */ }
            return new SqlRunResult(
                Success: false,
                Statements: results,
                Error: BuildErrorDetail(pex, sql),
                ElapsedMs: (long)(DateTime.UtcNow - started).TotalMilliseconds
            );
        }

        return new SqlRunResult(
            Success: true,
            Statements: results,
            Error: null,
            ElapsedMs: (long)(DateTime.UtcNow - started).TotalMilliseconds
        );
    }

    private static string BuildStatusMessage(string stmtText, int rowsAffected)
    {
        var trimmed = stmtText.TrimStart();
        var firstWord = Regex.Match(trimmed, @"^(\w+)").Value.ToUpperInvariant();
        return firstWord switch
        {
            "CREATE" => BuildCreateMessage(trimmed),
            "DROP" => BuildDropMessage(trimmed),
            "ALTER" => "ALTER TABLE",
            "INSERT" => $"INSERT 0 {rowsAffected}",
            "UPDATE" => $"UPDATE {rowsAffected}",
            "DELETE" => $"DELETE {rowsAffected}",
            "TRUNCATE" => "TRUNCATE TABLE",
            _ => rowsAffected >= 0 ? $"OK ({rowsAffected} rows affected)" : "OK",
        };
    }

    private static string BuildCreateMessage(string trimmed)
    {
        var m = Regex.Match(trimmed, @"^CREATE\s+(TABLE|INDEX|VIEW|SCHEMA|SEQUENCE|FUNCTION|TYPE|UNIQUE\s+INDEX)", RegexOptions.IgnoreCase);
        return m.Success ? m.Groups[1].Value.ToUpperInvariant().Replace("  ", " ") : "CREATE";
    }

    private static string BuildDropMessage(string trimmed)
    {
        var m = Regex.Match(trimmed, @"^DROP\s+(TABLE|INDEX|VIEW|SCHEMA|SEQUENCE|FUNCTION|TYPE)", RegexOptions.IgnoreCase);
        return m.Success ? $"DROP {m.Groups[1].Value.ToUpperInvariant()}" : "DROP";
    }

    /// <summary>
    /// Builds a psql-style formatted error message using Npgsql's PostgresException fields,
    /// reconstructing the "LINE n / caret under error position" presentation that psql itself
    /// prints, using PostgresException.Position (1-based character offset into the query string).
    /// </summary>
    private static SqlErrorDetail BuildErrorDetail(PostgresException pex, string statementText)
    {
        var sb = new StringBuilder();
        sb.Append("ERROR:  ").Append(pex.MessageText);

        if (pex.Position > 0 && pex.Position <= statementText.Length + 1)
        {
            var (lineNumber, lineText, caretCol) = LocatePosition(statementText, pex.Position);
            sb.Append('\n').Append($"LINE {lineNumber}: ").Append(lineText);
            sb.Append('\n').Append(new string(' ', $"LINE {lineNumber}: ".Length + caretCol - 1)).Append('^');
        }

        if (!string.IsNullOrEmpty(pex.Detail))
            sb.Append('\n').Append("DETAIL:  ").Append(pex.Detail);
        if (!string.IsNullOrEmpty(pex.Hint))
            sb.Append('\n').Append("HINT:  ").Append(pex.Hint);

        return new SqlErrorDetail(
            SqlState: pex.SqlState ?? "",
            MessageText: pex.MessageText,
            Detail: pex.Detail,
            Hint: pex.Hint,
            Position: pex.Position > 0 ? pex.Position : null,
            FormattedMessage: sb.ToString()
        );
    }

    /// <summary>
    /// Converts a 1-based character offset into the overall statement text into (line number,
    /// text of that line, 1-based column within that line) - mirroring how psql prints
    /// "LINE n: ..." with a caret under the offending token.
    /// </summary>
    private static (int lineNumber, string lineText, int column) LocatePosition(string text, int position)
    {
        var offset = position - 1; // Npgsql Position is 1-based
        offset = Math.Clamp(offset, 0, Math.Max(0, text.Length - 1));

        var lines = text.Split('\n');
        int consumed = 0;
        for (int i = 0; i < lines.Length; i++)
        {
            var lineLenWithNewline = lines[i].Length + 1;
            if (offset < consumed + lineLenWithNewline || i == lines.Length - 1)
            {
                var col = offset - consumed + 1;
                return (i + 1, lines[i], Math.Max(1, col));
            }
            consumed += lineLenWithNewline;
        }
        return (1, text, 1);
    }

    /// <summary>
    /// Splits a SQL script on top-level semicolons, ignoring semicolons inside single/double-quoted
    /// strings, dollar-quoted strings ($$...$$), and line/block comments. Not a full SQL parser but
    /// handles the common cases a playground user will actually type.
    /// </summary>
    private static List<string> SplitStatements(string sql)
    {
        var statements = new List<string>();
        var current = new StringBuilder();
        int i = 0;
        int n = sql.Length;

        while (i < n)
        {
            char c = sql[i];

            // line comment
            if (c == '-' && i + 1 < n && sql[i + 1] == '-')
            {
                int end = sql.IndexOf('\n', i);
                if (end < 0) end = n;
                current.Append(sql, i, end - i);
                i = end;
                continue;
            }
            // block comment
            if (c == '/' && i + 1 < n && sql[i + 1] == '*')
            {
                int end = sql.IndexOf("*/", i + 2, StringComparison.Ordinal);
                if (end < 0) end = n - 2;
                current.Append(sql, i, end + 2 - i);
                i = end + 2;
                continue;
            }
            // single-quoted string
            if (c == '\'')
            {
                int end = FindStringEnd(sql, i, '\'');
                current.Append(sql, i, end - i);
                i = end;
                continue;
            }
            // double-quoted identifier
            if (c == '"')
            {
                int end = FindStringEnd(sql, i, '"');
                current.Append(sql, i, end - i);
                i = end;
                continue;
            }
            // dollar-quoted string ($$ ... $$ or $tag$ ... $tag$)
            if (c == '$')
            {
                var tagMatch = Regex.Match(sql[i..], @"^\$(\w*)\$");
                if (tagMatch.Success)
                {
                    var tag = tagMatch.Value;
                    int closeIdx = sql.IndexOf(tag, i + tag.Length, StringComparison.Ordinal);
                    if (closeIdx < 0) closeIdx = n - tag.Length;
                    int end = closeIdx + tag.Length;
                    current.Append(sql, i, end - i);
                    i = end;
                    continue;
                }
            }
            if (c == ';')
            {
                statements.Add(current.ToString());
                current.Clear();
                i++;
                continue;
            }
            current.Append(c);
            i++;
        }
        if (current.ToString().Trim().Length > 0)
            statements.Add(current.ToString());

        return statements;
    }

    private static int FindStringEnd(string sql, int start, char quoteChar)
    {
        int i = start + 1;
        while (i < sql.Length)
        {
            if (sql[i] == quoteChar)
            {
                if (i + 1 < sql.Length && sql[i + 1] == quoteChar) { i += 2; continue; } // escaped quote
                return i + 1;
            }
            i++;
        }
        return sql.Length;
    }
}
