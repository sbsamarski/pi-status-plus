# pi-status-plus

A complete replacement for the status bar of the [pi coding agent](https://github.com/earendil-works/pi-coding-agent) — built for honest, readable token and speed statistics, whether you run local llama.cpp servers or online models.

Pi's built-in bar is fixed, and it has three habits this extension does away with: it shows only a percentage where you might want the actual token count, it stretches your local model's *full file path* across the screen, and if you want generation speeds you have to bolt on a separate extension that squeezes one more number into a crowded line.

This extension replaces the whole bar with something you control:

- **Five layouts** — from a single minimal line to two information-dense rows
- **Generation (TG) and prefill (PP) speeds**, plus **time to first token (TTFT)**
- **Real token counts** — the context line reads `213.0k/1.0M, 20.3%`, not just a percentage
- **Speeds read from the engine itself** — basalt, strata, llama.cpp and ik_llama.cpp are asked for
  their own decode/prefill rate over the request they just served, so the bar agrees with the engine
  console instead of re-timing the stream
- **A working folder you can hide** (or tuck into the corner instead of its own full-width line)
- **A one-command switch back to the stock bar** — and back again, live, no reload

One command drives everything: `/status-plus`. Every choice is saved and remembered.

---

## Contents

- [What it looks like](#what-it-looks-like)
- [The five layouts](#the-five-layouts)
- [Installation](#installation)
- [Understanding the speeds](#understanding-the-speeds)
- [Configuration](#configuration)
- [Where the numbers come from](#where-the-numbers-come-from)
- [Checking your installation](#checking-your-installation-optional)
- [FAQ](#faq)
- [Development](#development)

---

## What it looks like

The default layout, **two-line-a**:

```
↑1.2M, ↓192k, R43.0M, CH98.5% • 213.0k/1.0M, 20.3%, auto • ⚡ TG 32.4 t/s ⚡ PP 86 t/s, 180.0k/213.0k, 6:23 min • 120 tok in 4 s • TTFT 3.50 s • Qwen3.8-Flash-Next-UD-Q4_K_XL-00001-of-00004.gguf • xhigh
D:\Projects\demo-agent • 🔌 MCP: 4 servers enabled (5 disabled)
```

Line by line, here is what you are looking at.

**Line 1 — session accounting:**

- `↑1.2M` — prompt tokens sent to the model so far
- `↓192k` — tokens received back
- `R43.0M` — prompt tokens served from the provider's prompt cache instead of re-processed (with a warm llama.cpp KV-cache this is huge — by design)
- `CH98.5%` — cache hit rate of the most recent call; optional with `showCacheHit`
- `213.0k/1.0M, 20.3%` — the conversation's current footprint: tokens the server holds, context window, percentage
- `auto` — pi's own indicator that automatic context compaction is on (hideable)

**Line 1 — the speed segment** (marked by a lightning bolt so your eye finds it instantly):

- `TG 32.4 t/s` — token generation speed, while the engine writes (and for as long as the engine is the one working: an autocompaction, a session summary, another client on the same server)
- `PP 85.7 t/s` — prefill (prompt processing) speed, shown while the prompt is being read — the moment there is a PP and no TG yet, only the PP is shown
- `PP 86 t/s` — the prefill rate as a whole number. It is a bulk read rate that moves by several tokens per second, so a decimal place would only be noise; the decode rate keeps its decimal because there it is news.
- `PP …, 180.0k/213.0k, 6:23 min` — **only while the prompt is being read**: the tokens read so far and the total prompt, in the same shape as the context figure on the line, followed by the **time left** — the tokens still to read divided by the rate the engine is reading them at, written `6:23 min` once it reaches a minute and `34 sec` below that. From the engine's own counters (basalt and strata report `prefill_done` of `prompt_tokens` on `/slots`), not an estimate. There is no percentage: for a read this size the useful companion is how long is left, not a fraction. The time figure appears only once the total reaches 10k tokens, because below that the read is over in seconds and an estimate is noise. On a cold 100k+ prompt this is the only moving number for a minute or more.
- after the read, `PP 86 t/s` alone. No token figure follows it: a slot keeps reporting the prompt size it finished with, so anything taken from it afterwards is the prompt against itself, and a finished prefill's real news is its average rate — which is exactly what stays, in grey.
- `⚡` before each speed — the two rates are separate instruments, so each carries its own marker instead of sharing one bullet. Optional with `showIcon`.
- `showPpTokens` switches the prompt progress off altogether; when the engine reports no counter (llama.cpp today) it is absent and the speed still shows.

**The progress is only shown when the counter is really counting.** A slot counts the tokens it took from the cache as already read, so on a warm session the counter starts at the whole prompt — `227.3k/227.3k, 100.0%` from the first instant, which measures nothing. The bar therefore refuses the figures in two cases: when the read reports itself complete before it has meaningfully started, and when the progress number lands on what the conversation already holds (within a small tolerance), because the prompt of a live session is that session plus a little, so a counter sitting there is the cached total rather than a position inside the read. The one case where the second test fires on real data is the last moment of a cold load of the whole session — and that read is over a heartbeat later, so nothing useful is lost.

**The context figure is always the conversation** — what the server holds, of the whole window: `253.7k/458.8k, 55.3%`. It does not change hands during a compaction or a reload, because a progress figure belongs with the rate it measures, where the bar can say what kind of progress it is.

**During an answer that is not pi's, `TG` carries the count of tokens written so far.**

```
⚡ TG 31.7 t/s, 6.2k tok        a compaction summary, another client: how much is written
⚡ PP 412 t/s, 60.2k/200.4k, 5:40 min   and a read always shows the pair and its time left
```

The count has no total beside it on purpose. A prefill always knows how many tokens it has to load, so `PP` gets `read/total, time-left`. A generation can stop at any moment, so the only total the engine can offer is the `max_tokens` the request happened to be given — a limit, not progress, and a number that would mean something different on every request. It appears only while that foreign answer is actually being written: during pi's own message the `112 tok in 2 s` pair already says it, and a grey kept rate carries no count at all. `showTgTokens` switches it off.

**No bullet in front of the bolts.** Each speed already leads with an icon, so the bar puts a plain space between the context figure and the first speed — an icon and a bullet in front of the same word is one separator too many. Turn `showIcon` off and the bullet comes back, because then something has to divide the two groups.

**A cloud prefill speed is a lower bound, not a measurement.** For a model the local engine never
sees, the two things known are how long pi waited for the first token and how many prompt tokens the
provider reported as new (`usage.input`, which excludes what the provider's cache already held). The
server keeps its queueing, cache reading and scheduling out of reach — no OpenAI-compatible response
reports a prefill duration — so the ratio means *"at least this fast"* and can sit a long way under
the truth when the route was busy. A call that added only a handful of new tokens is not reported at
all: 40 tokens over a second and a half of round trip is the network, not a speed, and the last
figure with enough prompt behind it stays on the bar instead. `/status-plus engine` names which of
the methods above produced the number on screen.

**A server with several slots shows the sum of the slots.** With `--parallel N` the server does N
whole reads and N generations at once, and the engine's own aggregate numbers cannot express that:
llama.cpp's metrics counters add the tokens of every slot *and* every slot's busy seconds, so their
ratio is one slot's speed no matter how many slots run. So while more than one slot is working, the
bar adds the slots up: two slots reading at 571 t/s each read as `PP 1142 t/s`, and the written-token
count and the prompt progress pair are sums too. That is the figure that answers the only question
several slots raise - is the machine busy - and it is deliberate that no attempt is made to show one
line per agent, which the bar has no room for and you did not ask for.

An **idle slot is not counted**. llama.cpp keeps answering with the counters of the task a slot last
finished, so an idle slot's stale numbers would be added to the sum and read as work in progress.
`/status-plus engine` says `2 slots busy - the rates are their sum` when this mode is active, and the
speed basis names it as well.

One thing to keep straight when you go to several slots: `--parallel N` splits the KV window, so each
slot holds `n_ctx / N`. The context percentage on the bar and pi's own compaction threshold both
trust the `contextWindow` you put in `models.json`, so that number must be the **per-slot** one. If it
keeps the whole-server figure, the bar will look calm at 60 % while the server is about to refuse the
prompt.

**The engine's numbers are used only for models that the engine serves.** The rates come from the
server this extension polls, so a model pointed somewhere else - an OpenRouter model, say - must not
show them: its request never reaches that server, and an earlier local request's figures would be
presented as this turn's. The model knows where it points, so the bar compares its base URL host and
port with `engineUrl`; a different endpoint means pi's own timing, and nothing else. When a server
cannot be told apart (no base URL), the old behaviour is kept.

**Two servers, two sets of names.** basalt reports prompt progress as `prefill_done` of
`prompt_tokens`; llama.cpp reports `n_prompt_tokens_processed` plus `n_prompt_tokens_cache` of
`n_prompt_tokens`, and puts the written-token count in `next_token[0].n_decoded`. Both are read, so
the progress and the count work with either server.

**Rates need no `--metrics`** — and each kind of engine is measured its own way, because the kinds
do not publish the same things.

| what the engine gives | how the prefill speed is obtained |
|---|---|
| a prefill mean (basalt, Strata) | the engine's own mean, used as it stands |
| metrics counters (llama.cpp, ik_llama.cpp started with `--metrics`) | prompt tokens over prompt seconds, both measured since this activity began — divided by the **engine's** seconds, not by our polling interval |
| slot counters only (the same servers without `--metrics`) | tokens read since this read began, over the seconds since we first saw the slot working |
| nothing (a model the engine never sees) | pi's own timing, see the next paragraph |

A prefill speed is never a difference between two polls. llama.cpp adds one whole batch to
`n_prompt_tokens_processed` when that batch finishes (`stats.n_prompt_processed += n_tokens_out` in
`tools/server/server-context.cpp`) and publishes no timing at all on `/slots`, so one batch against a
500 ms poll reads as a huge speed in one poll and nothing in the next six: a steady engine was
shown as 100 to 1500 t/s. Every method in the table is an average of the whole activity, which is
also the definition the finished number uses. Once the read is over the numerator is final, so the
figure stops being recomputed — dividing a finished read by a clock that keeps running would show
the prefill speed sinking through the whole generation that follows.

Decode is the exception in method, not in spirit: a server hands out generated tokens one at a time,
so the bar averages the engine's own write counter over `tgWindowMs`. Samples from before the first
token are left out, or a window that straddles the end of a long read reports a decode speed several
times too low.

**A frame that throws still draws a line.** A footer that renders no rows is a status bar that is not
there, and pi never puts one back. If a draw fails, the bar repeats the last frame it managed; if
there is none, it draws the model and its window instead of nothing.

**White means "now", grey means "the average it left behind".** Each rate is white while that activity is
happening, and stays on the bar in grey (the same colour as the token totals at the start of the line)
when it stops — so your decode speed does not disappear when the answer finishes, and your prefill speed
does not disappear when the prompt has been read. Grey is the total average of the last thing that ran:
the engine's own average over that whole request. When the activity starts again the number goes white.
A rate that has never been measured at all is simply absent — there is no `TG 0.0` placeholder.
- `120 tok in 4 s` — the finished response, summarised
- `TTFT 3.50 s` — the wait before the first character appeared

The order is deliberate: you watch the two speeds live, the pair summarises the finished response, and TTFT explains the wait you already felt.

**Line 1 — the model.** Local llama.cpp models are identified by pi with their entire file path (`llama-server=http://…/D:\models\…\Qwen3.8-Flash-Next.gguf`) — enough to eat half a screen. By default this extension shows only the file name, followed by the thinking level (`xhigh` above). Online identifiers like `glm-flash-latest` are shown as-is. One command brings the full path back.

**Line 2 — the leftovers.** The working folder pi was started from, and the MCP summary borrowed from the MCP adapter's own status line — so neither is lost even though this extension owns the whole footer.

And nothing here is set in stone: every element can be kept, moved, or removed.

---

## The five layouts

Switch with `/status-plus layout <name>`. Changes apply immediately (no restart, no reload) and persist.

- **`two-line-a`** *(default)* — everything on two rows: stats + speeds + model on line 1, working folder + MCP on line 2. The layout to pick if you want it all visible.
- **`one-line`** — the minimum footprint: a single line with stats, speeds, model, thinking level, and the working folder. No MCP summary.
- **`two-line-b`** — closest to pi's own design: stats on the left with model/thinking right-aligned like the stock bar (but with the better token format), speeds + MCP + folder on line 2.
- **`status-line`** — pi's stock footer untouched; this extension appends one plain line with speeds and stats after the MCP info, where the older token-speed extensions lived. (Disable any separate token-speed extension first.)
- **`stock`** — the extension steps aside completely and pi's original bar returns, byte for byte. It keeps measuring quietly in the background, so switching back is instant and the values are current. Handy for comparing, screenshots, or just some days.

---

## Installation

A source extension: pi loads it from a folder, nothing to compile.

1. Find pi's extensions folder — inside pi's agent directory, next to your settings and sessions: `~/.pi/agent/extensions/` (on Windows: the `.pi\agent\extensions\` folder inside your user profile). Create it if needed.
2. Copy or clone the repository there:
   ```
   cd ~/.pi/agent/extensions
   git clone https://github.com/sbsamarski/pi-status-plus.git
   ```
3. Restart pi (or `/reload`). The new bar appears immediately in the default layout.

That is genuinely all — no `npm install`, no build step, no local `node_modules`. Pi's module loader hands every `@earendil-works` import to pi's own bundled modules, so the extension has nothing to install and nothing to break on a pi update.

Tested against pi 0.87.x on Windows; nothing Windows-specific inside. Built and exercised with llama.cpp, ik_llama.cpp, and OpenRouter-style providers — it reads only standard pi events and provider usage reports, so any provider pi supports works.

---

## Understanding the speeds

Token speeds are easy to measure *wrong*, and most confusion comes from three honest but different questions getting mixed into one number: how fast is the model writing *right now*, how fast did it write *on average*, and *why did I wait so long* before anything appeared?

Every response has three moments:

```
request sent (t0) ──► first token ──► end
        └── TTFT wait ──┘└─ generation ─┘
```

The wait before the first token (network, queue, and the prefill — the server reading your prompt) is **TTFT**. The speed of reading the prompt is **PP**. The speed of writing the response is **TG**.

- **Where each number comes from** — with `speedSource engine` (the default) TG, PP, TTFT and the pair
  are taken from the engine's own report of the request it just served. When no engine can be read —
  wrong port, llama-server started without `--metrics`, offline provider — the same slots are filled from
  pi's own timing. `/status-plus engine` names the source, the URL and the engine, and
  `/status-plus showSpeedSource on` puts a short marker (`⚡ basalt • …` or `⚡ measured • …`) at the
  front of the speed segment for people who want it visible on the bar.
- **The engine reader is not tied to a session.** It watches a server, so it keeps polling across a session replacement or reload — which is what a compaction with a handoff does. The reader is also re-armed at the start of every turn, so no sequence of session events can leave it stopped while the engine is working. And "is the engine busy" is decided from two independent places, the live block of `/metrics` and the slot state on `/slots`, because a request that pi did not send (a summary request made directly by another extension) is sometimes visible in only one of them.
- **When the bar has numbers** — whenever the engine is working, not only while pi streams a reply here.
  That includes an autocompaction, a session-title or summary request, a session being re-read at
  startup, a model still loading, and a completely different client using the same server: the bar asks
  for a redraw itself while the engine reports itself busy, so PP keeps refreshing during a long prefill
  instead of appearing only in flashes. When the engine is idle the last response's averages stay on the
  bar and nothing is redrawn.
- **How smooth the live number is** — `tgWindowMs` is the averaging window, and it applies to both
  sources. An engine's instantaneous rate is jumpy by nature: it is re-measured over a short recent span,
  and a chunk boundary or a rejected speculative draft moves it. So while the engine generates, the bar
  averages its readings over the last `tgWindowMs` — from the engine's own output-token counter when it
  has one (tokens counted inside the window ÷ the window's span, which *is* the average of the last five
  seconds), otherwise from the time-weighted mean of the instantaneous readings. `/status-plus engine`
  prints the averaged number and the instantaneous one side by side, so you can see the difference.
  The window needs at least a few poll intervals to average anything: keep it at 1000 ms or more with the
  default 250 ms polling, and below 250 ms the bar shows the instantaneous rate and says so.
- **TG** — two styles, your choice with `tgMode` (they matter when the number is `measured`; with engine
  numbers the engine decides):
  - `window` — "how fast right now": tokens from the last little while (1 s default, tunable 100 ms–60 s) over the time they actually took. Behaves like llama.cpp's live console rate.
  - `final` — "how fast overall": the finished response's output tokens over generation time. The honest average.
- **PP** — measured once per response: *new* (non-cached) prompt tokens over the prefill wait. With a warm cache it can look absurdly high — correctly so, because those tokens were never re-read.
- **The "N tok in S s" pair** — the finished response, over generation time: first token to end. Its implied rate equals llama.cpp's "eval rate" and the per-response stamps from tools like pi-stamp-plus. There is one time base on purpose: dividing output tokens by the whole request (prefill wait included) reports a speed for a period in which no tokens were written, and the figure moves with prompt size instead of with writing speed, so that option is gone.
- **Alignment** — `alignModes match` (default) keeps the TG and the pair on that same span: the window average while the engine writes, the whole-generation average when it stops. With it on, the t/s you see is *always* exactly `N ÷ S` — no exceptions.

**How the live and the finished numbers differ, precisely.**

| | What it is | Where it comes from |
| --- | --- | --- |
| live, white | the average of the last `tgWindowMs` | the engine's own output-token counter over that window (tokens counted ÷ window span); PP is the engine's own prefill mean, which is already the exact average of this prompt so far. While the window is still filling — the first `tgWindowMs` of a request, since the engine's token counter restarts — the bar shows the engine's own recent rate instead: dividing by a window that is not full yet makes the number climb from the first burst to the true rate, which reads as flickering |
| kept, grey | the exact start-to-end average of the last thing that ran | the engine's finished-request record: `decode_tok_s`, and fresh prompt tokens ÷ prompt time |

The finished number is never a window average. Once prefill ends, its average stops moving — the seconds after it ended are not part of it, so averaging across them would print a wrong figure, not a smoother one. The live average, on the other hand, is deliberately a window: it must react when the engine's speed changes mid-response.

**One honest caveat about live counting.** While a response streams, pi delivers text as a series of events, and not every provider sends exactly one token per event — some pack several tokens into one chunk. The frozen numbers are always exact (they come from the provider's usage report). The live number starts as an estimate and gets smarter: at each response's end the extension measures how many real tokens each event carried, and weights the next response's live counting with that learned ratio. For strict per-token streamers like llama.cpp the ratio is 1.0 and changes nothing.

Small honesty note: while a tool runs (file read, shell command) no tokens are being generated, so the timers pause instead of decaying toward zero. Tool-call arguments *are* model output and are counted by default.

---

## Configuration

One command, one settings file. Type `/status-plus` for an interactive menu of every setting with its current value. Every change is written to the settings file the moment you make it — there is nothing to confirm or apply, and `Escape` closes the menu. Or use direct commands (case-insensitive):

```
/status-plus layout two-line-b        switch the layout
/status-plus showTtft off             hide the time-to-first-token
/status-plus tgwindow 5000            set the live TG window to 5 seconds
/status-plus engine                   what the engine reader sees right now
/status-plus engineUrl http://127.0.0.1:8080   read a different server ("off" for none)
/status-plus speedSource measured     stop reading the engine
/status-plus status                   print every current setting
```

Settings persist in `~/.pi/agent/pi-status-plus.json`; a documented example ships as `config-example.json`.

| Setting | Values (default first) | What it controls |
| --- | --- | --- |
| `layout` | `two-line-a`, `one-line`, `two-line-b`, `status-line`, `stock` | The overall shape of the bar |
| `modelDisplay` | `filename`, `full` | Local models by file name only, or full provider-and-path identifier |
| `tokenSource` | `provider`, `estimate` | Which token count to trust: the provider's usage report, or the extension's own running count (see [Token source](#token-source-provider-or-estimate)) |
| `speedSource` | `engine`, `measured` | Read speeds from the inference engine, or time pi's stream here |
| `engineUrl` | `http://127.0.0.1:9931` | Where to read engine speeds from (`off` stops trying) |
| `enginePollMs` | `250` (100–5000) | How often to poll the engine while it is busy |
| `showSpeedSource` | `on` / `off` (default `off`) | Put the engine name or `measured` at the start of the speed segment; `/status-plus engine` reports it either way |
| `tgMode` | `window`, `final` | Live TG formula (only matters when `alignModes` is `off`) |
| `alignModes` | `match`, `off` | Force the displayed TG to agree with the displayed pair |
| `tgWindowMs` | `1000` (100–60000) | Averaging window for the live TG and PP, from the engine or measured — longer is smoother, slower to react. Use ≥ 1000 with the default polling |
| `refreshMs` | `500` (100–10000) | How often the numbers refresh; end-of-response values always appear immediately |
| `showStats` / `showTtft` / `showPp` | `on` / `off` | Show the pair / TTFT / prefill speed |
| `showCacheHit` | `on` / `off` | The `CH98.5%` cache-hit item in the stats part |
| `showPpTokens` | `on` / `off` | The prompt's progress (`tokens read/total, %`) beside PP, shown while the prompt is being read |
| `showTgTokens` | `on` / `off` | Tokens written so far (`6.2k tok`) beside TG, shown while the engine answers something that is not pi's message |
| `showAuto` | `on` / `off` | The auto-compact indicator in the context display |
| `showCwd` | `on` / `off` | The working folder (in the position the layout gives it) |
| `showMcp` | `on` / `off` | The MCP summary |
| `showIcon` / `showSpeedLabels` | `on` / `off` | The lightning bolt / the `TG`-`PP` labels |
| `hideStatusLine` | `on` / `off` | Keep the extension's own status line out of pi's status area when the footer shows everything |
| `countToolCalls` | `on` / `off` | Tool-call arguments (model output too) count toward TG |
| `pauseDuringTools` | `on` / `off` | Pause timers during non-generation tools |

Three design choices, explained:

- The **working folder** hides entirely because pi gives it a full-width line by default, which many people find wasteful — here it tucks into a corner instead.
- The **MCP summary** is *read* from the MCP adapter's status line, not recomputed — the extension never talks to your MCP servers, and if the adapter is absent the segment politely disappears.
- The **model name** is shortened only for local models whose identifier is a file path; online identifiers carry no path, so they are left alone.

---

### Token source: `provider` or `estimate`

Pi gets a token report back with every response: how many input tokens the server read, how many output
tokens it wrote. That is `provider` — the exact number, and the right choice for any provider that fills
the report in. `estimate` ignores the report and uses what the extension counted itself as the text
arrived, which is what you want when the report cannot be trusted: some local servers report only part of
what they processed, and a report may arrive only at the very end, which leaves the counters blank during
a long response. The practical difference is small for the speed numbers and visible for the token totals:
with `estimate` a response's `N tok` is the extension's count of what reached pi, which is usually a
little lower than the server's own figure when a server counts tokens that a stream does not deliver one
by one (a speculative-decoding engine, for instance, counts accepted draft tokens).

**Only the session with a terminal owns the bar.** An extension that runs child
agent sessions in its own process — `pi-subagents` does this — binds every extension
onto each child, and pi gives such a child no UI context. The same `session_start`
and `session_shutdown` therefore arrive with `mode: "print"` and a stub `ui`. Events
that are not from a `tui` session are ignored: adopting one aims the bar at a session
with no terminal, and the child's shutdown then leaves the mounted footer of the real
session with nothing to read, which is a status bar that disappears and never comes
back.

**The bar cannot go blank, and it comes back if it is removed.** A draw that finds
nothing to read repeats the last frame it managed instead of returning no lines, and
a context torn down mid-draw is caught for the same reason. Separately, the repaint
timer watches for a frame it asked pi to draw and never got — a mounted component is
always asked — and re-installs the footer, because pi clears an extension footer when
it resets extension UI (a session switch, a reload) and nothing puts it back. When
that happens you get one warning saying so.

## Where the numbers come from

Two sources, and the bar always tells you which one it used.

**The engine (default).** A local server knows exactly how long its own decode loop ran, and that is the
number its console prints. pi only sees the finished stream, so an extension that times chunk arrivals is
measuring something else: chunks arrive in batches, pi's own work sits between them, and an engine with
speculative decoding counts accepted draft tokens that never cross the socket one by one. So the bar
asks the server, at `engineUrl`:

| Engine | What is read |
| --- | --- |
| **basalt**, **strata** | `GET /metrics` (JSON): `live.tok_s` and `live.prefill_tok_s_mean` while it works, then the finished entry in `requests[]` — `decode_tok_s`, `ttft_s`, `prompt_ms`, `prompt_tokens`, `reused`, `output_tokens`, `duration_s`. `GET /health` gives the name (`"service": "basalt"`). |
| **llama.cpp**, **ik_llama.cpp** | `GET /metrics` (Prometheus, needs the server started with `--metrics`). The counters are cumulative, so a request's speed is the delta of the two samples taken at its start and end: `tokens_predicted_total ÷ tokens_predicted_seconds_total`, prefill the same way. That is the engine's own eval rate, not a stopwatch. |
| **anything else** | Name is probed from `/health` and `/props`. If no speed can be read, the bar falls back and says `measured`. |

The finished request is matched to pi's message by start time **and** by the output-token count pi was
reported — the engine and pi agree on that number, since pi's usage comes from the same response. That
matters because pi's own session-title and compaction calls are extra entries in the same list.

**pi's own timing (fallback, and what `speedSource measured` forces).** Derived from events pi itself
sees: request start, each arriving piece of text, and the response end with the provider's usage report.

- The same moments are measured as you would with a stopwatch, and the running tally is reconciled against the provider's token report at every response end.
- **The frozen numbers after a response are exact by construction.** The live numbers are estimates that converge, as described above.
- For llama.cpp / ik_llama.cpp users: the frozen TG matches the server's eval rate, and PP reflects genuinely *new* prompt tokens — which is why it can legitimately exceed the server's cold-prefill numbers once your context warms up.

---

## Checking your installation (optional)

Two small self-tests run outside pi — no model, no running pi needed:

```
node --experimental-strip-types --no-warnings dev/smoke.mjs
node --experimental-strip-types --no-warnings dev/unit.mjs
```

They locate your installed pi on their own (from `%APPDATA%` on Windows; elsewhere set `PI_PACKAGE_PATH` to the pi package folder).

For a full strict type check, uncomment the `paths` block at the bottom of `tsconfig.json` and point it at your pi install, then:

```
node "%APPDATA%\npm\node_modules\typescript\bin\tsc" -p tsconfig.json
```

Until then the type check reports the pi imports as unresolved — expected, and harmless: pi injects its own modules at load time. Both tests need Node 22.6+ (native TypeScript stripping) and clean up after themselves.

---

## FAQ

- **The speed segment is empty — is it broken?**
  Usually it means nothing has been measured yet. PP appears while the prompt is being read (which is the
  whole first moments of a long session at startup), TG appears while the engine writes, and the pair and
  TTFT describe the response. Afterwards the last values stay on the bar. If the bar stays empty the
  whole time, run `/status-plus engine`: it prints the URL it reads, whether that engine answered, and
  what it calls itself — a wrong port is the usual answer, and `showPp` must be on to see PP at all.

- **PP only appeared for a moment, and nothing appeared during compaction or at startup.**
  Fixed: those are exactly the cases where the engine works while pi streams nothing here. The bar now
  follows the engine's own activity — including compaction, session summaries and other clients on the
  same server — and asks the terminal for a redraw while the engine is busy.

- **The live TG jumps around even though I set a long `tgWindowMs`.**
  Two things to check. `tgWindowMs` below about four poll intervals has nothing to average — the default
  polling of 250 ms needs roughly 1000 ms or more. And `/status-plus engine` now prints `averaged over
  5.0 s (instant 61.0)`: if the two are the same, the window is being ignored because of the first point;
  if only the averaged one moves, everything is working and the remaining movement is the engine's real
  speed changing. Note that a long window also means a slow reaction: after a 5 s window the number lags
  the present by a couple of seconds by design. The finished response's number is never affected — it is
  the engine's average over the whole response.

- **My TG never matched the engine console. Fixed?**
  Yes, that is what `speedSource engine` is for. Run `/status-plus engine` and it answers three things:
  which URL it reads, whether the engine answered and what it calls itself, and the engine's own numbers
  for the last request it served. If the bar starts with `measured` instead of your engine's name, that
  command tells you why — usually the port (`/status-plus engineUrl http://127.0.0.1:8080`) or a
  llama-server started without `--metrics`, which has no counters to read.

- **Why is my live TG different from the frozen TG of the same response?**
  They answer different questions. Live is the average of the last `tgWindowMs` — it has to move, or it would be useless as feedback while a response runs. Frozen is the exact average over the whole generation, from the engine's own record of that request, and it equals the pair's implied rate to the digit and matches the server console's eval rate.

- **PP kept changing for a couple of seconds after the prompt had been read.**
  It no longer does. That was a window average being applied to a finished activity: the window still held prefill samples while newer samples of a different phase (decode) diluted them, so the figure drifted for as long as the window was longer than the prefill. A finished prefill now shows the engine's own start-to-end average and stops moving the moment the prefill stops.

- **Does it work with ik_llama.cpp? OpenRouter? Anthropic?**
  It reads only what pi sees, so any provider works. The speed semantics were designed and verified against llama.cpp, ik_llama.cpp, and OpenRouter-style endpoints.

- **Can I run it alongside the older token-speed extension?**
  With the footer layouts: yes, but pointlessly — the same line twice. With `status-line`: no, disable the other one first.

- **Pi updated and the bar still works — why?**
  Pi injects its own modules into extensions at load time; there are no dependencies to break. Only the optional type check cares where pi is installed.

---

## Development

A handful of small files, one job each:

- `index.ts` — wires pi's events and commands to everything else
- `engine.ts` — measures and computes all speeds from those events
- `engines.ts` — reads the speeds the inference engine itself measured (basalt, strata, llama.cpp)
- `footer.ts` — turns numbers into the lines you see
- `settings.ts` — owns the configuration file
- `types.ts` — shared shapes

The `dev/` folder holds the two self-tests: fake pi, simulated streams with known token counts, printed assertions — so a change to the math verifies in seconds without a model running.

Ideas, bug reports, and pull requests are welcome at the issue tracker.

---

## License

[MIT](LICENSE) — do whatever you like, no warranty, credit appreciated but not required.
> **Note on `tsconfig.json`:** it exists only for optional type-checking on the maintainer's machine
> (its `paths` entries point at the maintainer's global pi install). It is never used at runtime and
> does not affect loading, running, or installing this extension on another computer.
