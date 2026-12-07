/**
 * pi-status-plus smoke test — loads the extension with a fake ExtensionAPI,
 * replays Pi events (simulated local llama stream) and prints the lines the
 * footer would render for each layout, including a too-narrow terminal.
 *
 *   node --experimental-strip-types --no-warnings dev/smoke.mjs
 *
 * It imports the real index.ts (type-stripping needs same-folder relative
 * imports without .js extensions, so the extension files are copied to dev/
 * with rewritten import paths, tested, then the copies are deleted).
 */

import http from "node:http";
import { pathToFileURL } from "node:url";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const agentDir = mkdtempSync(join(tmpdir(), "pi-status-plus-"));
process.env.PI_CODING_AGENT_DIR = agentDir;

// Minimal ANSI-stripping theme stub (fg wraps in a marker we strip on print).
const theme = {
	fg(role, text) {
		return `\u0001${role}:${text}\u0002`;
	},
};

// Strip the role markers so printed lines show raw text.
function clean(line) {
	return line.replace(/\u0001[^:]*:/g, "").replace(/\u0002/g, "");
}

const handlers = new Map();
const commands = new Map();
let footerActive = undefined; // (width) => string[] when our footer is installed

const fakePi = {
	on(event, handler) {
		if (!handlers.has(event)) handlers.set(event, []);
		handlers.get(event).push(handler);
	},
	registerCommand(name, options) {
		commands.set(name, options);
	},
};

// Stage the extension sources next to this script (strip-types resolves
// './x.ts' only within the same folder layout as the sources).
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
for (const f of ["engine.ts", "engines.ts", "footer.ts", "index.ts", "settings.ts", "types.ts"]) {
	let src = readFileSync(join(root, f), "utf8");
	for (const m of ["engine", "engines", "footer", "settings", "types"]) {
		src = src.replaceAll(`from "./${m}.js"`, `from "./${m}.ts"`);
	}

// @earendil-works packages resolve only inside pi (pi aliases them at runtime);
// standalone we rewrite the bare specifiers to absolute file URLs into the
// installed pi. The location is derived from %APPDATA% (Windows npm layout);
// set PI_PACKAGE_PATH if your pi lives somewhere else.
const PI_PKG = (process.env.PI_PACKAGE_PATH
	?? (process.env.APPDATA
		? join(process.env.APPDATA, "npm", "node_modules", "@earendil-works", "pi-coding-agent")
		: "")).replace(/\\/g, "/");
src = src.replaceAll('from "@earendil-works/pi-coding-agent"', `from "file:///${PI_PKG}/dist/index.js"`);
src = src.replaceAll('from "@earendil-works/pi-tui"', `from "file:///${PI_PKG}/node_modules/@earendil-works/pi-tui/dist/index.js"`);
	const { writeFileSync } = await import("node:fs");
	writeFileSync(join(here, f), src, "utf8");
}
const mod = await import(pathToFileURL(join(here, "index.ts")).href);
await mod.default(fakePi);

// ---------------------------------------------------------------------------
// Fake pi context: one assistant message with usage in the session
// ---------------------------------------------------------------------------

const sessionEntries = [
	{
		type: "message",
		message: {
			role: "assistant",
			usage: { input: 101, output: 584, cacheRead: 57424, cacheWrite: 0, cost: { total: 0 }, totalTokens: 58109 },
			timestamp: 0,
		},
	},
];

const ctx = {
	mode: "tui",
	ui: {
		theme,
		notify(message) {
			console.log(`  [notify] ${message}`);
		},
		setStatus(key, text) {
			console.log(`  [setStatus ${key}] ${clean(text ?? "(cleared)")}`);
		},
		setFooter(factory) {
			if (factory === undefined) {
				if (footerActive) console.log("  [setFooter uninstalled → stock footer restored]");
				else console.log("  [setFooter(undefined) — stock footer already active]");
				// pi disposes the footer it replaces (setExtensionFooter calls
				// customFooter.dispose()), so the harness has to as well.
				if (globalThis.__footerComponent?.dispose) globalThis.__footerComponent.dispose();
				globalThis.__footerComponent = undefined;
				footerActive = undefined;
				return;
			}
			console.log("  [setFooter installed]");
			globalThis.__footerFactory = factory;
			const component = factory({ requestRender: () => {} }, theme, footerData);
			globalThis.__footerComponent = component;
			footerActive = (width) => component.render(width);
		},
	},
	sessionManager: {
		getCwd: () => "D:\\Projects\\demo-agent",
		autoCompactionEnabled: true,
		getEntries: () => sessionEntries,
	},
	model: {
		id: "llama-server=http://127.0.0.1:9931/D:\\models\\Qwen3.8-Flash-Next-GGUF\\Qwen3.8-Flash-Next-UD-Q4_K_XL-00001-of-00004.gguf",
		provider: "llama-server=http://127.0.0.1:9931",
		contextWindow: 92160,
		reasoning: true,
	},
	thinkingLevel: "xhigh",
	getContextUsage: () => ({ tokens: 70300, contextWindow: 92160, percent: 76.3 }),
};

const footerData = {
	getGitBranch: () => null,
	getExtensionStatuses: () => new Map([["mcp", "\u001b[36m🔌 MCP: 5 servers enabled (2 disabled)\u001b[0m"]]),
	onBranchChange: () => () => {},
};

async function fire(event, ...args) {
	for (const handler of handlers.get(event) ?? []) await handler(...args);
}

async function simulateTurn(deltaCount, deltaDelayMs) {
	await fire("session_start", {}, ctx);
	if (!footerActive) throw new Error("footer was not installed for a non-stock layout");
	const component = { render: (width) => footerActive(width) };
	const t0 = 1000;
	await fire("message_start", { message: { role: "assistant", timestamp: Date.now() - 3500 } }, ctx);
	await fire("message_update", { assistantMessageEvent: { type: "thinking_start" } }, ctx);
	for (let i = 0; i < deltaCount; i++) {
		await new Promise((resolve) => setTimeout(resolve, deltaDelayMs));
		await fire("message_update", { assistantMessageEvent: { type: "thinking_delta", delta: "x" } }, ctx);
	}
	const usage = { input: 300, output: deltaCount, cacheRead: 57424, cacheWrite: 0, cost: { total: 0.001 }, totalTokens: 58000 };
	await fire("message_end", { message: { role: "assistant", usage, stopReason: "stop" } }, ctx);
	await fire("turn_end", {}, ctx);
	return component;
}

console.log("\n=== turn 1: 120 deltas at ~20 ms (fast TG) ===");
const component = await simulateTurn(120, 20);
console.log("\n--- layout two-line-a (default) ---");
for (const line of component.render(160)) console.log(`|${clean(line)}|`);
console.log("--- layout two-line-b ---");
commands.get("status-plus").handler("layout two-line-b", ctx);
await new Promise((resolve) => setTimeout(resolve, 20));
for (const line of component.render(160)) console.log(`|${clean(line)}|`);
console.log("--- layout one-line ---");
commands.get("status-plus").handler("layout one-line", ctx);
await new Promise((resolve) => setTimeout(resolve, 20));
for (const line of component.render(200)) console.log(`|${clean(line)}|`);
console.log("--- layout keep-line... removed; stock test ---");
commands.get("status-plus").handler("layout stock", ctx);
await new Promise((resolve) => setTimeout(resolve, 20));
console.log("  footerActive after stock:", footerActive === undefined ? "uninstalled (stock footer active)" : "STILL INSTALLED (BUG)");
console.log("  switching back to two-line-a...");
commands.get("status-plus").handler("layout two-line-a", ctx);
await new Promise((resolve) => setTimeout(resolve, 20));
console.log("  footerActive after switch back:", footerActive !== undefined ? "re-installed (no /reload needed)" : "NOT INSTALLED (BUG)");
for (const line of footerActive(100)) console.log(`|${clean(line)}|`);
console.log("--- layout status-line ---");
commands.get("status-plus").handler("layout status-line", ctx);
await new Promise((resolve) => setTimeout(resolve, 20));
for (const line of component.render(160)) console.log(`|${clean(line)}|`);
console.log("--- narrow terminal (80 cols), back to two-line-a ---");
commands.get("status-plus").handler("layout two-line-a", ctx);
await new Promise((resolve) => setTimeout(resolve, 20));
for (const line of component.render(80)) console.log(`|${clean(line)}|`);
console.log("--- very narrow (46 cols) ---");
for (const line of component.render(46)) console.log(`|${clean(line)}|`);

console.log("\n=== refresh throttle check ===");
await fire("session_start", {}, ctx);
commands.get("status-plus").handler("layout two-line-a", ctx);
await new Promise((resolve) => setTimeout(resolve, 20));
await fire("message_start", { message: { role: "assistant", timestamp: Date.now() } }, ctx);
await fire("message_update", { assistantMessageEvent: { type: "thinking_start" } }, ctx);
await fire("message_update", { assistantMessageEvent: { type: "thinking_delta", delta: "x" } }, ctx);
const r1 = footerActive(120).join("|");
await new Promise((resolve) => setTimeout(resolve, 100));
await fire("message_update", { assistantMessageEvent: { type: "thinking_delta", delta: "x" } }, ctx);
const r2 = footerActive(120).join("|");
console.log("render identical within 500ms:", r1 === r2 ? "PASS" : `FAIL\n  r1=${clean(r1)}\n  r2=${clean(r2)}`);
await new Promise((resolve) => setTimeout(resolve, 600));
await fire("message_update", { assistantMessageEvent: { type: "thinking_delta", delta: "x" } }, ctx);
const r3 = footerActive(120).join("|");
console.log("render changed after 600ms:", r3 !== r1 ? "PASS" : "FAIL");
await fire("message_end", { message: { role: "assistant", usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: { total: 0 }, totalTokens: 5 } } }, ctx);
await fire("turn_end", {}, ctx);
// 200 columns: TG and PP both stay on the bar now, and this fake's very long
// model filename would otherwise truncate the line before the token pair.
const r4 = footerActive(200).join("|");
console.log("frozen values right after end:", clean(r4).includes("5 tok in") ? "PASS" : `FAIL: ${clean(r4)}`);
console.log(
	"kept averages stay on the bar, dim:",
	/\u0001dim:TG/.test(r4) && /\u0001dim:PP/.test(r4) ? "PASS" : `FAIL: ${r4}`,
);

// ---------------------------------------------------------------------------
// The engine is working while pi is idle: compaction, session summary, another
// client. No message_start was fired here, so nothing in the extension's own
// timing is running - the engine reader is the only thing that can show numbers.
// ---------------------------------------------------------------------------
console.log("\n=== engine busy while pi is idle ===");
const engineState = { state: "generating", tok_s: 44, prefill: 0, generated: 900 };
// What /slots says about the current prompt. `done` equal to `total` is what a
// warm session looks like: the cached prefix already counts as read.
const slotReport = { total: 1200, done: 900 };
// When true the server answers /slots in llama.cpp's shape, whose field names are
// different from basalt's for the same facts.
let slotsInLlamaCppShape = false;
// When true the slot counters advance on every poll, which is what a working server
// does; the rate has to come from how fast they move.
let slotsAdvance = false;
let llamaProcessed = 60200;
let llamaDecoded = 0;
const fakeEngine = http.createServer((req, res) => {
	if (req.url === "/health") {
		res.writeHead(200, { "Content-Type": "application/json" });
		res.end(JSON.stringify({ status: "ok", service: "basalt" }));
		return;
	}
	if (req.url === "/slots") {
		res.writeHead(200, { "Content-Type": "application/json" });
		if (slotsInLlamaCppShape) {
			// llama.cpp: total prompt, the cached part, what it processed, and the
			// written-token count inside next_token. No state field at all.
			if (slotsAdvance) {
				if (engineState.state === "reading") llamaProcessed = Math.min(llamaProcessed + 40, 200400);
				else llamaDecoded += 6;
			}
			res.end(JSON.stringify([{
				id: 0, is_processing: true, n_ctx: 250112,
				n_prompt_tokens: 200400, n_prompt_tokens_cache: 0, n_prompt_tokens_processed: llamaProcessed,
				next_token: [{ has_next_token: true, n_decoded: llamaDecoded }],
			}]));
			return;
		}
		// Prefill progress, which /metrics does not carry: tokens read of prompt total.
		res.end(JSON.stringify([{ id: 0, is_processing: true, state: "decoding", prompt_tokens: slotReport.total, prefill_done: slotReport.done, generated: 500, tok_s: 46 }]));
		return;
	}
	if (req.url === "/metrics") {
		if (slotsInLlamaCppShape) {
			// llama.cpp answers 501 unless it was started with --metrics. That is the
			// normal case, and the rates have to work anyway.
			res.writeHead(501);
			res.end("metrics disabled");
			return;
		}
		engineState.generated += 5; // steady decode, so the average can be checked
		res.writeHead(200, { "Content-Type": "application/json" });
		res.end(
			JSON.stringify({
				engine: "basalt",
				live: {
					state: engineState.state,
					tok_s: engineState.tok_s,
					prefill_tok_s_mean: engineState.prefill,
					prompt_tokens: 1200,
					generated: engineState.generated,
					elapsed_s: 20,
				},
				requests: [],
			}),
		);
		return;
	}
	res.writeHead(404);
	res.end();
});
await new Promise((resolve) => fakeEngine.listen(0, "127.0.0.1", resolve));
const enginePort = fakeEngine.address().port;
commands.get("status-plus").handler(`engineUrl http://127.0.0.1:${enginePort}`, ctx);
commands.get("status-plus").handler("enginePollMs 100", ctx);
commands.get("status-plus").handler("showPp on", ctx);
// The model has to point at the engine for its numbers to be used; this is the
// local model case (see the cloud case further down).
ctx.model.baseUrl = `http://127.0.0.1:${enginePort}/v1`;
await new Promise((resolve) => setTimeout(resolve, 1200));
const decodeRaw = footerActive(160).join(" | ");
console.log("  decoding, pi idle:", clean(decodeRaw));
console.log("  TG shown with no pi request:", /TG \d/.test(decodeRaw) ? "PASS" : "FAIL");
console.log("  live TG is white:", /\u0001dim:TG/.test(decodeRaw) ? "FAIL" : "PASS");
// The count of tokens written so far, which matters only while the engine is
// answering something pi did not ask for. The slot reports 500 generated.
console.log(
	"  TG carries the generated count:",
	/TG [\d.]+ t\/s, 500 tok/.test(clean(decodeRaw)) ? "PASS" : `FAIL: ${clean(decodeRaw)}`,
);
commands.get("status-plus").handler("showTgTokens off", ctx);
await new Promise((resolve) => setTimeout(resolve, 400));
console.log(
	"  the generated count is optional:",
	!/tok\b/.test(clean(footerActive(160).join(" | ")).split("\u26a1").pop() ?? "")
		? "PASS"
		: `FAIL: ${clean(footerActive(160).join(" | "))}`,
);
commands.get("status-plus").handler("showTgTokens on", ctx);
await new Promise((resolve) => setTimeout(resolve, 400));

engineState.state = "reading"; // prompt being read: a PP exists, a TG does not yet
engineState.tok_s = null;
engineState.prefill = 412;
await new Promise((resolve) => setTimeout(resolve, 900));
const prefillRaw = footerActive(160).join(" | ");
console.log("  prefilling, pi idle:", clean(prefillRaw));
console.log(
	"  live PP white, last TG kept but dim:",
	/PP \d/.test(prefillRaw) && !/\u0001dim:PP/.test(prefillRaw) && /\u0001dim:TG/.test(prefillRaw)
		? "PASS"
		: "FAIL",
);

// A model served by a different host must never show this engine's numbers: a cloud
// turn has nothing to do with the local server, and the old code showed its rate.
const localBaseUrl = ctx.model.baseUrl;
ctx.model.baseUrl = "https://openrouter.ai/api/v1";
engineState.state = "generating";
engineState.tok_s = 44;
await new Promise((resolve) => setTimeout(resolve, 700));
const cloudLine = clean(footerActive(200).join(" | "));
console.log("  cloud model, engine busy:", cloudLine);
console.log(
	"  a cloud model ignores the engine's rates:",
	!/TG 4[0-9]/.test(cloudLine) && !/PP 4[0-9][0-9]/.test(cloudLine) ? "PASS" : `FAIL: ${cloudLine}`,
);
ctx.model.baseUrl = localBaseUrl;

// The same facts in llama.cpp's field names must produce the same bar: that server
// names them n_prompt_tokens / n_prompt_tokens_processed / next_token[].n_decoded.
slotsInLlamaCppShape = true;
engineState.state = "reading";
await new Promise((resolve) => setTimeout(resolve, 900));
const llamaLine = clean(footerActive(200).join(" | "));
console.log("  llama.cpp slot shape:", llamaLine);
console.log(
	"  llama.cpp progress is read too:",
	// no percentage any more; the pair is followed by the time left (200.4k total >= 10k)
	/60\.2k\/200\.4k, (\d+:\d\d min|\d+ sec)/.test(llamaLine) && !/30\.0%/.test(llamaLine)
		? "PASS"
		: `FAIL: ${llamaLine}`,
);
// The same server, but with /metrics disabled (501) and counters that advance: the
// rate has to come from the slot counters alone. This is llama.cpp's normal setup.
slotsAdvance = true;
engineState.state = "reading";
await new Promise((resolve) => setTimeout(resolve, 900));
const llamaPpLine = clean(footerActive(200).join(" | "));
console.log("  llama.cpp without --metrics, reading:", llamaPpLine);
console.log(
	"  a prefill rate from the slot counters:",
	/PP \d+ t\/s/.test(llamaPpLine) ? "PASS" : `FAIL: ${llamaPpLine}`,
);
engineState.state = "generating";
await new Promise((resolve) => setTimeout(resolve, 900));
const llamaTgLine = clean(footerActive(200).join(" | "));
console.log("  llama.cpp without --metrics, writing:", llamaTgLine);
console.log(
	"  a decode rate from the slot counters:",
	/TG \d+\.\d t\/s/.test(llamaTgLine) ? "PASS" : `FAIL: ${llamaTgLine}`,
);
slotsAdvance = false;
slotsInLlamaCppShape = false;
engineState.state = "reading";
await new Promise((resolve) => setTimeout(resolve, 700));

// The context item is always the conversation - current size of the whole window -
// even here, and the engine's read progress rides with the PP rate.
const ppLine = clean(prefillRaw);
console.log(
	"  read progress rides with PP, context stays pi's:",
	// PP pair with no percentage; 1.2k total is under the 10k floor so no time-left either.
	// The context item keeps its own percentage - that is the conversation, not the read.
	/PP [\d.]+ t\/s, 900\/1\.2k/.test(ppLine) && !/75\.0%/.test(ppLine) && /70\.3k\/92\.2k, 76\.3%/.test(ppLine)
		? "PASS"
		: `FAIL: ${ppLine}`,
);
commands.get("status-plus").handler("showPpTokens off", ctx);
await new Promise((resolve) => setTimeout(resolve, 400));
// With the option off the PP item stands alone, and nothing else on the line
// repeats those figures.
const ppOffLine = clean(footerActive(200).join(" | "));
console.log(
	"  prompt progress is optional:",
	/PP [\d.]+ t\/s(?!\d)/.test(ppOffLine) && !/900\/1\.2k/.test(ppOffLine) ? "PASS" : `FAIL: ${ppOffLine}`,
);
commands.get("status-plus").handler("showPpTokens on", ctx);

// The reported bug, end to end: a warm session where the slot counts the cached
// prefix as already read, so the counter sits on the whole prompt from the first
// poll. The bar must show the rate alone, not "227.3k/227.3k, 100.0%".
engineState.state = "reading";
engineState.tok_s = null;
slotReport.done = slotReport.total;
await new Promise((resolve) => setTimeout(resolve, 900));
const lyingLine = clean(footerActive(220).join(" | "));
console.log("  warm prefill, counter at the total:", lyingLine);
console.log(
	"  lying progress suppressed:",
	!/100\.0%/.test(lyingLine) && /PP \d+ t\/s(?!\d)/.test(lyingLine) && !/\d\/1\.2k/.test(lyingLine)
		? "PASS"
		: "FAIL",
);
slotReport.done = 900;
engineState.state = "idle";

// The reported bug: once the prompt had been read, the slot still held its prompt
// size, so the pair became "227.3k/227.3k, 100.0%" and stayed there. Idle now.
engineState.state = "idle";
engineState.tok_s = null;
await new Promise((resolve) => setTimeout(resolve, 900));
const idleRaw = clean(footerActive(200).join(" | "));
console.log("  prefill over, engine idle:", idleRaw);
console.log(
	"  after prefill: speed only, no stale figures:",
	!/100\.0%/.test(idleRaw) && !/tok, /.test(idleRaw) && /PP \d+ t\/s/.test(idleRaw) && !/tok\b.*\d+k?\/\d/.test(idleRaw)
		? "PASS"
		: "FAIL",
);

// Each speed leads with a bolt, so no bullet is added in front of it.
commands.get("status-plus").handler("showIcon on", ctx);
await new Promise((resolve) => setTimeout(resolve, 400));
const boltLine = clean(footerActive(220).join(" | "));
console.log("  with bolts:", boltLine);
console.log("  no bullet before the bolt:", /• \u26a1/.test(boltLine) ? "FAIL" : "PASS");
commands.get("status-plus").handler("showIcon off", ctx);
await new Promise((resolve) => setTimeout(resolve, 400));
console.log(
	"  bullet returns when the icon is off:",
	/• \u26a1|• TG/.test(clean(footerActive(220).join(" | "))) ? "PASS" : "FAIL",
);
commands.get("status-plus").handler("showIcon on", ctx);

// The reported disappearing status bar. pi-subagents binds extensions onto each
// child agent session it runs, and pi gives such a session no UI context: the same
// session_start and session_shutdown arrive with mode "print" and a stub ui. If the
// bar adopts one of those, its own session is no longer the one it draws from, and
// the child's shutdown leaves the mounted footer with nothing to read - an invisible
// status line that never comes back.
const childCtx = {
	mode: "print",
	ui: { theme, notify: () => {}, setStatus: () => {}, setFooter: () => {} },
	model: { id: "child", contextWindow: 8192, reasoning: false },
	thinkingLevel: "off",
	getContextUsage: () => ({ tokens: 100, contextWindow: 8192, percent: 1 }),
};
await fire("session_start", {}, childCtx);
const duringChild = footerActive ? clean(footerActive(220).join(" | ")) : "(no footer)";
console.log("  during a child agent session:", duringChild);
console.log(
	"  the bar ignores a child session's start:",
	footerActive !== undefined && /\d[\d.]*k\/92\.2k/.test(duringChild) ? "PASS" : "FAIL",
);
await fire("session_shutdown", { reason: "quit" }, childCtx);
const afterChild = footerActive ? clean(footerActive(220).join(" | ")) : "(no footer)";
console.log(
	"  the bar survives a child session's shutdown:",
	footerActive !== undefined && /\d[\d.]*k\/92\.2k/.test(afterChild) ? "PASS" : "FAIL",
);

// A frame that throws must still leave a line on the screen: a footer that renders
// no rows is a status bar that is not there, and nothing in pi puts it back.
const realUsage = ctx.getContextUsage;
ctx.getContextUsage = () => { throw new Error("session gone"); };
await new Promise((resolve) => setTimeout(resolve, 300));
const threwLine = footerActive ? footerActive(200) : [];
console.log("  a frame that throws:", JSON.stringify(threwLine));
console.log(
	"  a throwing frame still draws a line:",
	Array.isArray(threwLine) && threwLine.length > 0 && (threwLine[0] ?? "").length > 0 ? "PASS" : "FAIL",
);
ctx.getContextUsage = realUsage;
await new Promise((resolve) => setTimeout(resolve, 400));

// The self-healing path: pi clears an extension footer when it resets extension UI
// (a session switch, a reload) and nothing re-installs it. Simulate that removal and
// check the extension notices and puts the bar back on its own.
engineState.state = "generating";
engineState.tok_s = 44;
await new Promise((resolve) => setTimeout(resolve, 1500)); // a frame has been requested
ctx.ui.setFooter(undefined); // what pi's resetExtensionUI() does
globalThis.__removedFooter = footerActive;
footerActive = undefined;
await new Promise((resolve) => setTimeout(resolve, 2500)); // the extension should notice
console.log(
	"  a footer pi removed is put back:",
	footerActive !== undefined && clean(footerActive(220).join(" | ")).length > 20 ? "PASS" : "FAIL",
);

fakeEngine.close();
commands.get("status-plus").handler("engineUrl off", ctx);

console.log("\n=== settings summary ===");
commands.get("status-plus").handler("status", ctx);

console.log("\n=== session_shutdown cleanup ===");
await fire("session_shutdown", {}, ctx);

rmSync(agentDir, { recursive: true, force: true });
for (const f of ["engine.ts", "engines.ts", "footer.ts", "index.ts", "settings.ts", "types.ts"]) {
	rmSync(join(here, f), { force: true });
}
console.log("\nsmoke OK");
