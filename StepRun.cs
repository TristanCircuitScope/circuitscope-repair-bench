using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc;

namespace RepairBench;

public sealed class StepRun(Store store, Actions actions, Obs obs, Bot bot, Live live, ILogger<StepRun> log) : IHostedService
{
    readonly SemaphoreSlim _turn = new(1, 1);

    public Task StartAsync(CancellationToken ct) { store.Moved += Moved; return Task.CompletedTask; }
    public Task StopAsync(CancellationToken ct) { store.Moved -= Moved; return Task.CompletedTask; }

    void Moved(long id, string from, string to)
    {
        if (store.ActiveId != id || store.StepOf(to) is not { Do: { } todo } step || (bool?)todo["on"] != true) return;
        _ = Task.Run(async () =>
        {
            await Task.Delay(200);
            await _turn.WaitAsync();
            try { if (store.ActiveId == id && store.RepairRow(id)?.Status == to) await Go(todo, step.Show); }
            catch (Exception e) { log.LogError(e, "Step actions failed"); }
            finally { _turn.Release(); }
        });
    }

    public async Task<string?> Go(JsonObject todo, string show = "")
    {
        var bad = new List<string>();
        bool On(string k) => (bool?)todo[k] == true;
        var away = actions.Banner == "brb";
        if (store.ActiveId is long id && (string?)todo["timer"] is "start" or "stop") { store.Timer(store.ActiveId!.Value, (string)todo["timer"]!, 0); actions.Push(); }
        if (!away && (string?)todo["bench"] is { Length: > 0 } bench)
        {
            if (!actions.Bench(bench)) bad.Add("That bench layout no longer exists.");
            else if (show != "" && actions.Banner != (show == "bar" ? "" : show)) actions.Show(show == "bar" ? "" : show);
        }
        if (!away && (string?)todo["scene"] is { Length: > 0 } scene)
            try { await obs.Scene(scene); await Task.Delay(400); }
            catch (Exception e) when (e is ObsError or System.Net.WebSockets.WebSocketException) { bad.Add("The OBS scene did not change. " + e.Message); }
        if (On("shot") && !away) await actions.Do("shot");
        if (On("clip")) await actions.Do("clip");
        if (On("chapter")) await actions.Do("chapter");
        if ((string?)todo["say"] is { Length: > 0 } say)
        {
            var got = await bot.Say(bot.Fill(say, ""), "", "chat");
            if (got != "") bad.Add(got);
        }
        if (bad.Count == 0) return null;
        var text = string.Join(" ", bad);
        live.Send("say", new JsonObject { ["text"] = text, ["bad"] = true });
        return text;
    }
}

[ApiController]
public sealed class StepRunController(StepRun run, Store store) : ControllerBase
{
    [HttpPost("api/steps/try")]
    public async Task<IActionResult> Try([FromBody] JsonObject todo) => store.ActiveId == null ? new JsonResult(new { ok = false, error = "Open a repair first." }) { StatusCode = 400 } : await run.Go(Store.CleanDo(todo) ?? new JsonObject()) is string e ? new JsonResult(new { ok = false, error = e }) { StatusCode = 400 } : new JsonResult(new { ok = true });
}
