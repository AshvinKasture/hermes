using FiddleApi.Services;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Npgsql;

namespace FiddleApi.Controllers;

public record SqlRunRequest(string Sql, string? SessionId);
public record SqlResetRequest(string? SessionId);

[ApiController]
[Route("fiddle/api/sql")]
[Authorize(AuthenticationSchemes = CookieAuthenticationDefaults.AuthenticationScheme)]
public class SqlController : ControllerBase
{
    private readonly SqlRunnerService _runner;

    public SqlController(SqlRunnerService runner)
    {
        _runner = runner;
    }

    private string? ResolveSessionId(string? bodySessionId)
    {
        if (!string.IsNullOrWhiteSpace(bodySessionId)) return bodySessionId;
        if (Request.Headers.TryGetValue("X-Sql-Session-Id", out var headerValue) && !string.IsNullOrWhiteSpace(headerValue))
            return headerValue.ToString();
        return null;
    }

    [HttpPost("run")]
    public async Task<IActionResult> Run([FromBody] SqlRunRequest request, CancellationToken ct)
    {
        var sessionId = ResolveSessionId(request.SessionId);
        if (string.IsNullOrWhiteSpace(sessionId))
            return BadRequest(new { error = "Session id is required (X-Sql-Session-Id header or sessionId body field)." });

        if (string.IsNullOrWhiteSpace(request.Sql))
            return BadRequest(new { error = "SQL is required." });

        try
        {
            var result = await _runner.RunAsync(request.Sql, sessionId, ct);
            return Ok(new
            {
                success = result.Success,
                statements = result.Statements.Select(s => new
                {
                    index = s.Index,
                    statementText = s.StatementText,
                    isResultSet = s.IsResultSet,
                    columns = s.Columns,
                    rows = s.Rows,
                    rowCount = s.RowCount,
                    statusMessage = s.StatusMessage,
                }),
                error = result.Error == null ? null : new
                {
                    sqlState = result.Error.SqlState,
                    messageText = result.Error.MessageText,
                    detail = result.Error.Detail,
                    hint = result.Error.Hint,
                    position = result.Error.Position,
                    formattedMessage = result.Error.FormattedMessage,
                },
                elapsedMs = result.ElapsedMs,
            });
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new { error = ex.Message });
        }
        catch (PostgresException ex)
        {
            return StatusCode(502, new { error = $"Database connection error: {ex.Message}" });
        }
        catch (NpgsqlException ex)
        {
            return StatusCode(502, new { error = $"Database connection error: {ex.Message}" });
        }
    }

    [HttpPost("reset")]
    public async Task<IActionResult> Reset([FromBody] SqlResetRequest request, CancellationToken ct)
    {
        var sessionId = ResolveSessionId(request.SessionId);
        if (string.IsNullOrWhiteSpace(sessionId))
            return BadRequest(new { error = "Session id is required (X-Sql-Session-Id header or sessionId body field)." });

        try
        {
            await _runner.ResetSessionAsync(sessionId, ct);
            return Ok(new { success = true });
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new { error = ex.Message });
        }
        catch (NpgsqlException ex)
        {
            return StatusCode(502, new { error = $"Database connection error: {ex.Message}" });
        }
    }
}
