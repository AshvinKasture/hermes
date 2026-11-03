using Npgsql;

namespace FiddleApi.Services;

/// <summary>
/// Lightweight daily background task that drops session schemas unused for more than 7 days.
/// Runs once shortly after startup (covers schemas that went stale while the app was down) and
/// then on a 24h timer. Best-effort: logs and swallows errors so it never takes the app down.
/// </summary>
public class SqlSchemaCleanupService : BackgroundService
{
    private static readonly TimeSpan MaxIdle = TimeSpan.FromDays(7);
    private static readonly TimeSpan Interval = TimeSpan.FromDays(1);
    private readonly ILogger<SqlSchemaCleanupService> _logger;
    private readonly string _connectionString;

    public SqlSchemaCleanupService(ILogger<SqlSchemaCleanupService> logger)
    {
        _logger = logger;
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
            Timeout = 10,
        };
        _connectionString = csb.ConnectionString;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Small delay so this doesn't race the main app's Postgres connectivity on cold start.
        try { await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken); } catch (TaskCanceledException) { return; }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await CleanupStaleSchemasAsync(stoppingToken);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "SQL schema cleanup pass failed (will retry next interval).");
            }

            try { await Task.Delay(Interval, stoppingToken); } catch (TaskCanceledException) { break; }
        }
    }

    private async Task CleanupStaleSchemasAsync(CancellationToken ct)
    {
        await using var conn = new NpgsqlConnection(_connectionString);
        await conn.OpenAsync(ct);

        await using (var ensure = new NpgsqlCommand(
            "CREATE SCHEMA IF NOT EXISTS _fiddle_meta;" +
            "CREATE TABLE IF NOT EXISTS _fiddle_meta.sessions (" +
            "  schema_name text PRIMARY KEY," +
            "  last_used timestamptz NOT NULL DEFAULT now()" +
            ");", conn))
        {
            await ensure.ExecuteNonQueryAsync(ct);
        }

        var staleSchemas = new List<string>();
        await using (var select = new NpgsqlCommand(
            "SELECT schema_name FROM _fiddle_meta.sessions WHERE last_used < now() - @maxIdle;", conn))
        {
            select.Parameters.AddWithValue("maxIdle", MaxIdle);
            await using var reader = await select.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                staleSchemas.Add(reader.GetString(0));
        }

        foreach (var schema in staleSchemas)
        {
            try
            {
                await using (var drop = new NpgsqlCommand($"DROP SCHEMA IF EXISTS \"{schema}\" CASCADE;", conn))
                    await drop.ExecuteNonQueryAsync(ct);
                await using (var delete = new NpgsqlCommand("DELETE FROM _fiddle_meta.sessions WHERE schema_name = @s;", conn))
                {
                    delete.Parameters.AddWithValue("s", schema);
                    await delete.ExecuteNonQueryAsync(ct);
                }
                _logger.LogInformation("Dropped stale SQL fiddle session schema {Schema} (idle > 7 days).", schema);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to drop stale schema {Schema}.", schema);
            }
        }
    }
}
