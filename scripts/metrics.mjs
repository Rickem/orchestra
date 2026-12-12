#!/usr/bin/env node
// Measures where orchestra runs spend their time, from one project's Claude Code session transcripts.
// Read-only. Agent run time excludes idle gaps between follow-ups, but includes commands waiting for approval.
// Main-session time is split into Claude working, the work waiting on you, and commands stuck on a prompt.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { claudeHome } from './doctor.mjs';
import { loadProject } from './lib/tasks.mjs';
import { findSecrets } from './lib/secrets.mjs';

const CHECK_RE = /\b(test|tests|test:\w+|lint|typecheck|tsc|build|vitest|jest|pytest|playwright|eslint|phpunit|rspec)\b/;
// Commands that finish in seconds. When one of them "takes" ten minutes, it was waiting for an approval.
const QUICK_RE = /^(rm|cat|grep|sed|echo|ls|cp|mv|mkdir|touch|head|tail|find|wc|git (status|diff|log|add|show))\b/;

const DOC_RE = /\.(md|mdx|txt|rst)$/i;
const TEST_RE = /(^|[\\/])(tests?|__tests__|specs?)[\\/]|[._-](test|spec)\.[a-z0-9]+$|(^|[\\/])test_[^\\/]*$/i;

const splitLines = (s) => (typeof s === 'string' && s ? s.replace(/\r?\n$/, '').split(/\r?\n/) : []);

// Lines in `after` not in `before`, and the reverse. Counts lines, ignores order: close to a real diff for small edits.
function lineDiff(before, after) {
  const left = new Map();
  for (const l of splitLines(before)) left.set(l, (left.get(l) ?? 0) + 1);
  let added = 0;
  for (const l of splitLines(after)) { const n = left.get(l); if (n) left.set(l, n - 1); else added++; }
  return { added, removed: [...left.values()].reduce((a, n) => a + n, 0) };
}

// Lines one successful Edit, MultiEdit or Write added and removed, from its input: subagent transcripts
// keep no patch. A Write over a file this run did not write before has no known old content; every line
// counts as added and the overwrite is counted. Docs (task files, logs) are left out; tests apart from code.
function countLines(name, input, resultText, lines, written) {
  const file = String(input?.file_path ?? '').replace(/\\/g, '/');
  if (!file || DOC_RE.test(file) || !/successfully|Applied \d+ edit/.test(resultText)) return;
  const edits = name === 'MultiEdit' ? input.edits ?? [] : name === 'Edit' ? [input] : [];
  let d = { added: 0, removed: 0 };
  for (const e of edits) { const x = lineDiff(e?.old_string, e?.new_string); d.added += x.added; d.removed += x.removed; }
  if (name === 'Write') {
    if (written.has(file)) d = lineDiff(written.get(file), input.content);
    else {
      d.added = splitLines(input.content).length;
      if (/updated successfully/.test(resultText)) lines.overwrites++;
    }
    written.set(file, input.content);
  }
  const kind = TEST_RE.test(file) ? 'test' : 'code';
  lines[`${kind}Added`] += d.added;
  lines[`${kind}Removed`] += d.removed;
}

const median = (v) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor((v.length - 1) / 2)] : 0);
const p90 = (v) => (v.length ? [...v].sort((a, b) => a - b)[Math.max(0, Math.ceil(v.length * 0.9) - 1)] : 0);
const nonEmptyLines = (s) => s.split(/\r?\n/).filter((l) => l.trim()).length;
const words = (s) => s.split(/\s+/).filter(Boolean).length;

export function transcriptDirs(projectDir, home = claudeHome()) {
  const key = path.resolve(projectDir).replace(/[^A-Za-z0-9]/g, '-');
  const base = path.join(home, 'projects');
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base)
    .filter((n) => n === key || n.startsWith(`${key}--claude-worktrees-`))
    .map((n) => path.join(base, n));
}

function readJsonl(file) {
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* a truncated last line is normal while a session runs */ }
  }
  return out;
}

// The leading command of a shell line, without `cd x &&` and `VAR=value` prefixes.
function leadingCommand(cmd) {
  return cmd.trim().replace(/^(cd\s+\S+\s*(&&|;)\s*|[A-Za-z_]+=\S*\s*(&&|;)?\s*)+/, '');
}

// True when every command in the chain is one that finishes in seconds (heredoc bodies ignored).
function allQuick(cmd) {
  const first = cmd.split('<<')[0];
  return first.split(/&&|\|\||;|\|/).map((s) => s.trim()).filter(Boolean)
    .every((s) => /^(export|cd|[A-Za-z_]+=)/.test(s) || QUICK_RE.test(s));
}

// Seconds a call spent waiting before it ran, when the result says how long it actually ran.
function waitBeforeRun(seconds, resultText) {
  if (/Command running in background with ID/.test(resultText)) return seconds;
  const moved = /moved to the background[^\n]*?after running for (\d+)s/.exec(resultText);
  return moved ? Math.max(0, seconds - Number(moved[1])) : null;
}

export function analyseRun(entries, { stallSeconds = 600, checkCommands = [] } = {}) {
  const pending = new Map();
  const times = [];
  const run = { seconds: 0, tools: 0, toolSeconds: 0, checks: 0, stalls: [], report: '', questions: 0, questionSeconds: 0,
    lines: { codeAdded: 0, codeRemoved: 0, testAdded: 0, testRemoved: 0, overwrites: 0 } };
  const written = new Map();
  let lastText = '';
  let prev = null;
  for (const e of entries) {
    // No timestamp: not a turn, e.g. the `api-request-blob` copy of each request, which repeats its tool calls.
    if (!e.timestamp) continue;
    const t = Date.parse(e.timestamp);
    times.push(t);
    // A long gap with no tool call pending is the agent sitting finished before a follow-up; not run time.
    if (prev !== null && (pending.size || t - prev < stallSeconds * 1000)) run.seconds += (t - prev) / 1000;
    prev = t;
    const content = e.message?.content;
    if (!Array.isArray(content)) continue;
    for (const b of content) {
      if (b.type === 'text' && e.type === 'assistant' && b.text?.trim()) lastText = b.text;
      if (b.type === 'tool_use') {
        run.tools++;
        if (b.name === 'SubagentHandback') run.report = String(b.input?.message ?? '');
        const cmd = typeof b.input?.command === 'string' ? b.input.command : '';
        if (cmd && (CHECK_RE.test(cmd) || checkCommands.some((c) => cmd.includes(c)))) run.checks++;
        pending.set(b.id, { t, name: b.name, cmd, input: b.input });
      }
      if (b.type === 'tool_result' && pending.has(b.tool_use_id)) {
        const call = pending.get(b.tool_use_id);
        pending.delete(b.tool_use_id);
        const result = typeof b.content === 'string' ? b.content
          : Array.isArray(b.content) ? b.content.map((x) => x?.text ?? '').join('\n') : '';
        if (/^(Edit|MultiEdit|Write)$/.test(call.name)) countLines(call.name, call.input, result, run.lines, written);
        const seconds = (t - call.t) / 1000;
        run.toolSeconds += seconds;
        // A question waits on the user by design: counted as a question, not as a stuck command.
        if (call.name === 'AskUserQuestion') { run.questions++; run.questionSeconds += seconds; continue; }
        if (seconds >= stallSeconds) {
          const lead = leadingCommand(call.cmd);
          const wait = waitBeforeRun(seconds, result);
          const cause = (wait !== null ? wait >= stallSeconds : call.cmd && allQuick(call.cmd)) ? 'approval wait' : 'slow command';
          const shown = findSecrets(call.cmd).length ? '<contains a secret; not shown>' : (lead || call.name).replace(/\s+/g, ' ').slice(0, 70);
          run.stalls.push({ seconds, tool: call.name, cause, command: shown });
        }
      }
    }
  }
  run.start = times.length ? new Date(Math.min(...times)).toISOString() : null;
  if (!run.report) run.report = lastText;
  return run;
}

// Main-session time: a gap of up to 5 minutes is Claude working; a gap of up to an hour that ends at your
// message or at your answer to a question is the work waiting on you; longer gaps are you away and not counted.
// Commands stuck on a permission prompt are reported as stalls, apart from both.
const BUSY_GAP = 5 * 60e3;
const AWAY_GAP = 60 * 60e3;
function analyseMain(entries, opts) {
  const run = analyseRun(entries, opts);
  const questionIds = new Set();
  let busy = 0, waiting = 0, messages = 0, prev = null;
  // Resumed and compacted sessions write entries out of time order.
  const timed = entries.filter((e) => e.timestamp).sort((x, y) => Date.parse(x.timestamp) - Date.parse(y.timestamp));
  for (const e of timed) {
    const t = Date.parse(e.timestamp);
    const content = Array.isArray(e.message?.content) ? e.message.content : [];
    for (const b of content) if (b.type === 'tool_use' && b.name === 'AskUserQuestion') questionIds.add(b.id);
    const human = isHumanMessage(e);
    if (human) messages++;
    if (prev !== null) {
      const gap = t - prev;
      const answered = human || content.some((b) => b.type === 'tool_result' && questionIds.has(b.tool_use_id));
      if (gap <= BUSY_GAP) busy += gap;
      else if (gap <= AWAY_GAP && answered) waiting += gap;
    }
    prev = t;
  }
  return { busy, waiting, messages, questions: run.questions, questionSeconds: run.questionSeconds, stalls: run.stalls };
}

// Your messages are plain text; tool results, notifications and command wrappers are not.
function isHumanMessage(e) {
  if (e.type !== 'user' || e.isMeta || e.isSidechain) return false;
  const c = e.message?.content;
  const text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b.type === 'text').map((b) => b.text).join(' ') : '';
  return text.trim() !== '' && !text.trimStart().startsWith('<');
}

export function measure(projectDir, { home = claudeHome(), since = null, stallMinutes = 10 } = {}) {
  const gates = loadProject(projectDir)?.gates ?? {};
  const checkCommands = Object.values(gates).map((g) => g?.command).filter((c) => c && c !== 'manual');
  const opts = { stallSeconds: stallMinutes * 60, checkCommands };
  const byAgent = new Map();
  const replies = [];
  const main = { busyMinutes: 0, waitingMinutes: 0, questions: 0, questionMinutes: 0, messages: 0 };
  const mainStalls = [];
  const dirs = transcriptDirs(projectDir, home);
  for (const dir of dirs) {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (name.endsWith('.jsonl')) {
        let last = null;
        const kept = [];
        for (const e of readJsonl(full)) {
          if (since && e.timestamp && e.timestamp < since) continue;
          kept.push(e);
          if (e.type === 'assistant' && Array.isArray(e.message?.content))
            for (const b of e.message.content) if (b.type === 'text' && b.text?.trim()) last = b.text;
          if (isHumanMessage(e) && last) { replies.push(words(last)); last = null; }
        }
        const s = analyseMain(kept, opts);
        main.busyMinutes += s.busy / 60e3;
        main.waitingMinutes += s.waiting / 60e3;
        main.questions += s.questions;
        main.questionMinutes += s.questionSeconds / 60;
        main.messages += s.messages;
        mainStalls.push(...s.stalls.map((x) => ({ agent: 'main session', ...x })));
      }
      const sub = path.join(full, 'subagents');
      if (!fs.existsSync(sub) || !fs.statSync(sub).isDirectory()) continue;
      for (const f of fs.readdirSync(sub).filter((x) => x.endsWith('.meta.json'))) {
        let meta;
        try { meta = JSON.parse(fs.readFileSync(path.join(sub, f), 'utf8')); } catch { continue; }
        const log = path.join(sub, f.replace(/\.meta\.json$/, '.jsonl'));
        if (!meta.agentType || !fs.existsSync(log)) continue;
        const run = analyseRun(readJsonl(log), opts);
        if (!run.seconds || (since && run.start < since)) continue;
        if (!byAgent.has(meta.agentType)) byAgent.set(meta.agentType, []);
        byAgent.get(meta.agentType).push(run);
      }
    }
  }
  const agents = [...byAgent.entries()].map(([agent, runs]) => {
    const minutes = runs.map((r) => r.seconds / 60);
    const stalls = runs.flatMap((r) => r.stalls);
    const reportLines = runs.map((r) => nonEmptyLines(r.report));
    return {
      agent, runs: runs.length,
      medianMinutes: median(minutes), p90Minutes: p90(minutes), totalMinutes: minutes.reduce((a, b) => a + b, 0),
      stuckMinutes: stalls.reduce((a, s) => a + s.seconds / 60, 0), stuckCount: stalls.length,
      checksPerRun: median(runs.map((r) => r.checks)), toolsPerRun: median(runs.map((r) => r.tools)),
      modelShare: median(runs.map((r) => 1 - Math.min(1, r.toolSeconds / r.seconds))),
      reportLinesP90: p90(reportLines), reportLinesMax: Math.max(...reportLines),
      linesPerRun: Object.fromEntries(Object.keys(runs[0].lines).map((k) => [k, median(runs.map((r) => r.lines[k]))])),
      overwrites: runs.reduce((a, r) => a + r.lines.overwrites, 0),
    };
  }).sort((a, b) => b.totalMinutes - a.totalMinutes);
  const stalls = [...byAgent.entries()].flatMap(([agent, runs]) => runs.flatMap((r) => r.stalls.map((s) => ({ agent, ...s }))))
    .concat(mainStalls).sort((a, b) => b.seconds - a.seconds);
  for (const k of ['busyMinutes', 'waitingMinutes', 'questionMinutes']) main[k] = Math.round(main[k]);
  return {
    transcriptDirs: dirs.length, since,
    agents, main,
    replies: { count: replies.length, medianWords: median(replies), p90Words: p90(replies), maxWords: replies.length ? Math.max(...replies) : 0 },
    stalls: { approvalWaitMinutes: stalls.filter((s) => s.cause === 'approval wait').reduce((a, s) => a + s.seconds / 60, 0), top: stalls.slice(0, 5) },
  };
}

const m = (x) => `${Math.round(x)}m`;

export function format(r) {
  if (!r.transcriptDirs) return 'No session transcripts found for this project.';
  const lines = [`Agent runs${r.since ? ` since ${r.since}` : ''} (minutes; approval waits count)`,
    'agent | runs | median | p90 | total | stuck | checks/run | tools/run | report lines p90 | code lines/run | test lines/run'];
  for (const a of r.agents) {
    const l = a.linesPerRun;
    lines.push(`${a.agent} | ${a.runs} | ${m(a.medianMinutes)} | ${m(a.p90Minutes)} | ${m(a.totalMinutes)} | ${m(a.stuckMinutes)} (${a.stuckCount}) | ${a.checksPerRun} | ${a.toolsPerRun} | ${a.reportLinesP90} | +${l.codeAdded}/-${l.codeRemoved} | +${l.testAdded}/-${l.testRemoved}`);
  }
  const overwrites = r.agents.reduce((a, x) => a + x.overwrites, 0);
  if (r.agents.length) lines.push(`Lines: median added/removed per run, docs left out.${overwrites ? ` ${overwrites} whole-file overwrite${overwrites > 1 ? 's' : ''} of a file the run had not written count every line as added.` : ''}`);
  const q = r.main;
  lines.push(`Main session: busy ${m(q.busyMinutes)}, waiting on you ${m(q.waitingMinutes)} (${q.questions} question${q.questions === 1 ? '' : 's'} open ${m(q.questionMinutes)}; ${q.messages} message${q.messages === 1 ? '' : 's'} from you)`);
  lines.push(`Replies to you: ${r.replies.count}, median ${r.replies.medianWords} words, p90 ${r.replies.p90Words}, max ${r.replies.maxWords}`);
  if (r.stalls.top.length) {
    lines.push(`Stuck commands (${m(r.stalls.approvalWaitMinutes)} waiting for approval):`);
    for (const s of r.stalls.top) lines.push(`  ${m(s.seconds / 60)} ${s.agent} ${s.cause}: ${s.command}`);
  }
  return lines.join('\n');
}

function main(argv) {
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
  const project = arg('--project') ?? '.';
  const result = measure(project, { since: arg('--since'), stallMinutes: Number(arg('--stall-minutes') ?? 10) });
  console.log(argv.includes('--json') ? JSON.stringify(result, null, 2) : format(result));
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main(process.argv.slice(2)));
