#!/usr/bin/env node
// Measures where orchestra runs spend their time, from one project's Claude Code session transcripts.
// Read-only. Run time excludes idle gaps between follow-ups, but includes commands waiting for approval.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { claudeHome } from './doctor.mjs';
import { loadProject } from './lib/tasks.mjs';
import { findSecrets } from './lib/secrets.mjs';

const CHECK_RE = /\b(test|tests|test:\w+|lint|typecheck|tsc|build|vitest|jest|pytest|playwright|eslint|phpunit|rspec)\b/;
// Commands that finish in seconds. When one of them "takes" ten minutes, it was waiting for an approval.
const QUICK_RE = /^(rm|cat|grep|sed|echo|ls|cp|mv|mkdir|touch|head|tail|find|wc|git (status|diff|log|add|show))\b/;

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
  const run = { seconds: 0, tools: 0, toolSeconds: 0, checks: 0, stalls: [], report: '' };
  let lastText = '';
  let prev = null;
  for (const e of entries) {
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
        pending.set(b.id, { t, name: b.name, cmd });
      }
      if (b.type === 'tool_result' && pending.has(b.tool_use_id)) {
        const call = pending.get(b.tool_use_id);
        pending.delete(b.tool_use_id);
        const seconds = (t - call.t) / 1000;
        run.toolSeconds += seconds;
        if (seconds >= stallSeconds) {
          const lead = leadingCommand(call.cmd);
          const result = typeof b.content === 'string' ? b.content
            : Array.isArray(b.content) ? b.content.map((x) => x?.text ?? '').join('\n') : '';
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
  const dirs = transcriptDirs(projectDir, home);
  for (const dir of dirs) {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (name.endsWith('.jsonl')) {
        let last = null;
        for (const e of readJsonl(full)) {
          if (since && e.timestamp && e.timestamp < since) continue;
          if (e.type === 'assistant' && Array.isArray(e.message?.content))
            for (const b of e.message.content) if (b.type === 'text' && b.text?.trim()) last = b.text;
          if (isHumanMessage(e) && last) { replies.push(words(last)); last = null; }
        }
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
    };
  }).sort((a, b) => b.totalMinutes - a.totalMinutes);
  const stalls = [...byAgent.entries()].flatMap(([agent, runs]) => runs.flatMap((r) => r.stalls.map((s) => ({ agent, ...s }))))
    .sort((a, b) => b.seconds - a.seconds);
  return {
    transcriptDirs: dirs.length, since,
    agents,
    replies: { count: replies.length, medianWords: median(replies), p90Words: p90(replies), maxWords: replies.length ? Math.max(...replies) : 0 },
    stalls: { approvalWaitMinutes: stalls.filter((s) => s.cause === 'approval wait').reduce((a, s) => a + s.seconds / 60, 0), top: stalls.slice(0, 5) },
  };
}

const m = (x) => `${Math.round(x)}m`;

export function format(r) {
  if (!r.transcriptDirs) return 'No session transcripts found for this project.';
  const lines = [`Agent runs${r.since ? ` since ${r.since}` : ''} (minutes; approval waits count)`,
    'agent | runs | median | p90 | total | stuck | checks/run | tools/run | report lines p90'];
  for (const a of r.agents)
    lines.push(`${a.agent} | ${a.runs} | ${m(a.medianMinutes)} | ${m(a.p90Minutes)} | ${m(a.totalMinutes)} | ${m(a.stuckMinutes)} (${a.stuckCount}) | ${a.checksPerRun} | ${a.toolsPerRun} | ${a.reportLinesP90}`);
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
