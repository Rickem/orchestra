#!/usr/bin/env node
// Measures where orchestra runs spend their time, from one project's Claude Code session transcripts.
// Read-only. Agent run time excludes idle gaps between follow-ups, but includes commands waiting for approval.
// Main-session time is split into Claude working, the work waiting on you, and commands stuck on a prompt.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { claudeHome } from './doctor.mjs';
import { loadProject } from './lib/tasks.mjs';
import { findSecrets } from './lib/secrets.mjs';

const CHECK_RE = /\b(test|tests|test:\w+|lint|typecheck|tsc|build|vitest|jest|pytest|playwright|eslint|phpunit|rspec)\b/;
// Commands that finish in seconds. When one of them "takes" ten minutes, it was waiting for an approval.
const QUICK_RE = /^(rm|cat|grep|sed|echo|ls|cp|mv|mkdir|touch|head|tail|find|wc|git (status|diff|log|add|show))\b/;

// Tools that finish in seconds: a long wait on one of them, with the computer awake, was a permission prompt.
const QUICK_TOOLS = /^(Read|Edit|MultiEdit|Write|NotebookEdit|Glob|Grep)$/;
// Your messages that only say go on: "yes", "commit and push", "start T-044 too", "fix the three open Mediums".
const GO_AHEAD_RE = /^(yes|yep|ok|okay|sure|go|go ahead|continue|proceed|do it|approved?|push|commit|merge|fix|start)\b/i;
const GO_AHEAD_MAX_WORDS = 7;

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

// The turns of a transcript in time order. Other entries (attachments, queue and request records) are over half the
// bytes and sit between a reply and your next message, which would hide the wait; some entries are written late.
function readTurns(file) {
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.includes('"user"') && !line.includes('"assistant"')) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; /* a truncated last line is normal while a session runs */ }
    if (e.timestamp && (e.type === 'user' || e.type === 'assistant')) out.push(e);
  }
  return out.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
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

// Milliseconds of [from, to] the computer slept. `sleeps` is sorted and has no overlaps (mergeSleeps).
function asleep(from, to, sleeps) {
  let total = 0;
  for (const [a, b] of sleeps) total += Math.max(0, Math.min(to, b) - Math.max(from, a));
  return total;
}

function mergeSleeps(sleeps) {
  const out = [];
  for (const [a, b] of [...sleeps].sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

// Lines of `sleep|wake` ISO times, as readSleeps prints them.
export function parseSleepEvents(text) {
  return text.split(/\r?\n/).map((l) => l.trim().split('|').map((x) => Date.parse(x)))
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a);
}

// Sleep periods from the Windows event log; null when they cannot be read (other systems, or a failed query).
function readSleeps() {
  if (process.platform !== 'win32') return null;
  const script = "$ErrorActionPreference='Stop'; try { Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-Power-Troubleshooter';Id=1} | ForEach-Object { $d=@{}; ([xml]$_.ToXml()).Event.EventData.Data | ForEach-Object { $d[$_.Name]=$_.'#text' }; $d.SleepTime + '|' + $d.WakeTime } } catch { if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') { exit 1 } }";
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 30000, windowsHide: true });
  return r.status === 0 ? parseSleepEvents(r.stdout) : null;
}

// Fix rounds per task, from the review log's headings that name a date and a task.
export function reviewRounds(text, since = null) {
  const rounds = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = /^#{2,4}\s+(\d{4}-\d{2}-\d{2})\b.*?\b(T-\d+)\b(.*)$/.exec(line);
    if (!m || (since && m[1] < since.slice(0, 10))) continue;
    if (!rounds.has(m[2])) rounds.set(m[2], { numbered: new Set(), other: 0 });
    const task = rounds.get(m[2]);
    const n = /fix round (\d+)/i.exec(m[3]);
    if (n) task.numbered.add(n[1]);
    else if (/fix(es)? round|re-review/i.test(m[3])) task.other++;
  }
  if (!rounds.size) return null;
  // Numbered rounds may have a second heading for their re-review; older logs have no numbers.
  for (const [id, x] of rounds) rounds.set(id, x.numbered.size || x.other);
  const [maxTask, max] = [...rounds].reduce((a, b) => (b[1] > a[1] ? b : a));
  return { tasks: rounds.size, fixRounds: [...rounds.values()].reduce((a, n) => a + n, 0), max, maxTask };
}

export function analyseRun(entries, { stallSeconds = 600, checkCommands = [], sleeps = [] } = {}) {
  const pending = new Map();
  const times = [];
  const run = { seconds: 0, tools: 0, toolSeconds: 0, checks: 0, stalls: [], report: '', questions: 0, questionSeconds: 0, sleepSeconds: 0,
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
    if (prev !== null && (pending.size || t - prev < stallSeconds * 1000)) run.seconds += (t - prev - asleep(prev, t, sleeps)) / 1000;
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
        const slept = asleep(call.t, t, sleeps) / 1000;
        const seconds = (t - call.t) / 1000 - slept;
        run.sleepSeconds += slept;
        run.toolSeconds += seconds;
        // A question waits on the user by design: counted as a question, not as a stuck command.
        if (call.name === 'AskUserQuestion') { run.questions++; run.questionSeconds += seconds; continue; }
        if (seconds >= stallSeconds) {
          const lead = leadingCommand(call.cmd);
          const wait = waitBeforeRun(seconds, result);
          const cause = (wait !== null ? wait >= stallSeconds : call.cmd ? allQuick(call.cmd) : QUICK_TOOLS.test(call.name)) ? 'approval wait' : 'slow command';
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
  const sleeps = opts.sleeps ?? [];
  let busy = 0, waiting = 0, messages = 0, goAheads = 0, prev = null;
  // Resumed and compacted sessions write entries out of time order.
  const timed = entries.filter((e) => e.timestamp).sort((x, y) => Date.parse(x.timestamp) - Date.parse(y.timestamp));
  for (const e of timed) {
    const t = Date.parse(e.timestamp);
    const content = Array.isArray(e.message?.content) ? e.message.content : [];
    for (const b of content) if (b.type === 'tool_use' && b.name === 'AskUserQuestion') questionIds.add(b.id);
    const human = isHumanMessage(e);
    if (human) { messages++; if (isGoAhead(humanText(e))) goAheads++; }
    if (prev !== null) {
      const gap = t - prev;
      const answered = human || content.some((b) => b.type === 'tool_result' && questionIds.has(b.tool_use_id));
      const awake = gap - asleep(prev, t, sleeps);
      if (awake <= BUSY_GAP) busy += awake;
      else if (awake <= AWAY_GAP && answered) waiting += awake;
    }
    prev = t;
  }
  return { busy, waiting, messages, goAheads, sleepSeconds: run.sleepSeconds, questions: run.questions, questionSeconds: run.questionSeconds, stalls: run.stalls };
}

// Your messages are plain text; tool results, notifications and command wrappers are not.
function isHumanMessage(e) {
  if (e.type !== 'user' || e.isMeta || e.isSidechain || e.isCompactSummary) return false;
  const text = humanText(e).trim();
  return text !== '' && !text.startsWith('<') && !/^(This session is being continued from a previous|\[Request interrupted)/.test(text);
}

function humanText(e) {
  const c = e.message?.content;
  return typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b.type === 'text').map((b) => b.text).join(' ') : '';
}

function isGoAhead(text) {
  return words(text) <= GO_AHEAD_MAX_WORDS && GO_AHEAD_RE.test(text.trim());
}

// `sleeps`: periods [start, end] in ms the computer slept, or null when unknown.
export function measure(projectDir, { home = claudeHome(), since = null, stallMinutes = 10, sleeps = [] } = {}) {
  const gates = loadProject(projectDir)?.gates ?? {};
  const checkCommands = Object.values(gates).map((g) => g?.command).filter((c) => c && c !== 'manual');
  const opts = { stallSeconds: stallMinutes * 60, checkCommands, sleeps: mergeSleeps(sleeps ?? []) };
  const byAgent = new Map();
  const replies = [];
  const main = { busyMinutes: 0, waitingMinutes: 0, questions: 0, questionMinutes: 0, messages: 0, goAheads: 0, sleepMinutes: 0 };
  // A resumed session starts with a copy of the earlier one's entries, same uuids: count each entry once.
  const seen = new Set();
  const mainStalls = [];
  const dirs = transcriptDirs(projectDir, home);
  // Not written since `since`: nothing in it can count. Saves reading hundreds of MB.
  const stale = (file) => since && fs.statSync(file).mtimeMs < Date.parse(since);
  for (const dir of dirs) {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (name.endsWith('.jsonl') && !stale(full)) {
        let last = null;
        const kept = [];
        for (const e of readTurns(full)) {
          if (since && e.timestamp && e.timestamp < since) continue;
          if (e.uuid) { if (seen.has(e.uuid)) continue; seen.add(e.uuid); }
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
        main.goAheads += s.goAheads;
        main.sleepMinutes += s.sleepSeconds / 60;
        mainStalls.push(...s.stalls.map((x) => ({ agent: 'main session', ...x })));
      }
      const sub = path.join(full, 'subagents');
      if (!fs.existsSync(sub) || !fs.statSync(sub).isDirectory()) continue;
      for (const f of fs.readdirSync(sub).filter((x) => x.endsWith('.meta.json'))) {
        let meta;
        try { meta = JSON.parse(fs.readFileSync(path.join(sub, f), 'utf8')); } catch { continue; }
        const log = path.join(sub, f.replace(/\.meta\.json$/, '.jsonl'));
        if (!meta.agentType || !fs.existsSync(log) || stale(log)) continue;
        const run = analyseRun(readTurns(log), opts);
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
  for (const k of ['busyMinutes', 'waitingMinutes', 'questionMinutes', 'sleepMinutes']) main[k] = Math.round(main[k]);
  const reviewLog = path.join(projectDir, loadProject(projectDir)?.paths?.docs ?? 'docs', 'quality', 'REVIEW_LOG.md');
  return {
    transcriptDirs: dirs.length, since, sleepMeasured: sleeps !== null,
    reviews: fs.existsSync(reviewLog) ? reviewRounds(fs.readFileSync(reviewLog, 'utf8'), since) : null,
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
  lines.push(`Main session: busy ${m(q.busyMinutes)}, waiting on you ${m(q.waitingMinutes)} (${q.questions} question${q.questions === 1 ? '' : 's'} open ${m(q.questionMinutes)}; ${q.messages} message${q.messages === 1 ? '' : 's'} from you, ${q.goAheads} only a go-ahead)`);
  if (!r.sleepMeasured) lines.push('Sleep not measured on this system: time the computer slept counts as run or stuck time.');
  else if (q.sleepMinutes) lines.push(`Asleep during calls: ${m(q.sleepMinutes)}, left out of every figure`);
  if (r.reviews) lines.push(`Fix rounds: ${r.reviews.fixRounds} over ${r.reviews.tasks} reviewed task${r.reviews.tasks === 1 ? '' : 's'}, most ${r.reviews.max} (${r.reviews.maxTask})`);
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
  const result = measure(project, { since: arg('--since'), stallMinutes: Number(arg('--stall-minutes') ?? 10), sleeps: readSleeps() });
  console.log(argv.includes('--json') ? JSON.stringify(result, null, 2) : format(result));
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main(process.argv.slice(2)));
