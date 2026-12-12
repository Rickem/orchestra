#!/usr/bin/env node
// Reports prerequisites, installed upstreams versus the integration manifest, and project
// configuration issues. Checks presence and version files only; it runs no upstream skill.
// --upstream also reads each upstream's latest release (network, read-only): its package registry when the
// manifest names one in releaseSource, otherwise its release tags with `git ls-remote`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync, execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadTasks, checkTasks } from './lib/tasks.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const sh = (cmd) => { try { return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }).toString().trim(); } catch { return null; } };

export function claudeHome() {
  return process.env.ORCHESTRA_CLAUDE_HOME || process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

function locateUpstream(u, home) {
  if (u.locate.type === 'plugin') {
    const installed = readJson(path.join(home, 'plugins', 'installed_plugins.json'))?.plugins ?? {};
    const key = Object.keys(installed).find((k) => k.split('@')[0] === u.locate.key);
    const entry = key ? installed[key][0] : null;
    if (!entry || !fs.existsSync(entry.installPath)) return null;
    const enabled = readJson(path.join(home, 'settings.json'))?.enabledPlugins?.[key];
    return {
      version: entry.version, enabled: enabled !== false && enabled !== undefined,
      has: (c) => fs.existsSync(c.kind === 'agent' ? path.join(entry.installPath, 'agents', `${c.name}.md`) : path.join(entry.installPath, 'skills', c.name, 'SKILL.md')),
    };
  }
  const dir = path.join(home, 'skills', u.locate.dir);
  if (!fs.existsSync(dir)) return null;
  const vf = path.join(dir, u.locate.versionFile);
  return {
    version: fs.existsSync(vf) ? fs.readFileSync(vf, 'utf8').trim() : 'unknown', enabled: true,
    has: (c) => fs.existsSync(path.join(home, 'skills', c.name, 'SKILL.md')) || fs.existsSync(path.join(dir, c.name, 'SKILL.md')),
  };
}

// Gate commands that a background agent can run without a permission prompt. An agent waiting
// on a prompt nobody sees was the largest single cost in the 0.2.0 baseline (METRICS_BASELINE.md).
export function unapprovedGates(dir, config, home = claudeHome()) {
  const settings = [path.join(dir, '.claude', 'settings.json'), path.join(dir, '.claude', 'settings.local.json'), path.join(home, 'settings.json')]
    .map(readJson).filter(Boolean);
  if (settings.some((s) => s.permissions?.defaultMode === 'bypassPermissions')) return [];
  const rules = settings.flatMap((s) => s.permissions?.allow ?? [])
    .map((r) => /^Bash\((.*)\)$/.exec(r)?.[1]).filter((r) => r !== undefined);
  const allowed = (cmd) => rules.some((r) => {
    if (r === '' || r === '*') return true;
    const prefix = r.replace(/(:\*|\s\*|\*)$/, '');
    return prefix !== r ? cmd.startsWith(prefix) : cmd === r;
  });
  // Claude Code approves a chain only if every part is approved, so each part needs its own rule.
  // shortcut: splits on operators without parsing quotes; parse properly if a gate quotes `&&`, `;` or `|`.
  const parts = (cmd) => cmd.split(/&&|\|\||;|\|/).map((s) => s.trim()).filter(Boolean);
  return Object.entries(config.gates ?? {})
    .filter(([, g]) => g?.command && g.command !== 'manual')
    .map(([name, g]) => ({ name, command: g.command, parts: parts(g.command).filter((p) => !allowed(p)) }))
    .filter((g) => g.parts.length);
}

// The highest plain release tag (v1.2.3 or 1.2.3.4; pre-releases and other tags ignored) and how far it is
// from the pinned version. Below 1.0 a minor step may break things, so it counts as major.
export function compareRelease(pinned, tags) {
  const parse = (v) => v.replace(/^v/, '').split('.').map(Number);
  const cmp = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d; } return 0; };
  const releases = tags.filter((t) => /^v?\d+(\.\d+)+$/.test(t)).map(parse).sort(cmp);
  if (!releases.length) return null;
  const latest = releases.at(-1);
  const pin = parse(pinned);
  const change = cmp(latest, pin) <= 0 ? 'none'
    : latest[0] !== pin[0] || (pin[0] === 0 && latest[1] !== pin[1]) ? 'major'
    : latest[1] !== pin[1] ? 'minor' : 'patch';
  return { latest: latest.join('.'), change };
}

function lsRemoteTags(repository) {
  const out = sh(`git ls-remote --tags --refs "${repository}"`);
  return out === null ? null : out.split('\n').map((l) => l.replace(/^.*refs\/tags\//, '').trim()).filter(Boolean);
}

// The latest published version on PyPI. Node's fetch runs in a child process so the doctor stays synchronous.
function pypiVersions(pkg) {
  if (!/^[A-Za-z0-9._-]+$/.test(pkg)) return null;
  const script = `fetch('https://pypi.org/pypi/${pkg}/json').then((r) => r.json()).then((j) => console.log(j.info.version)).catch(() => process.exit(1))`;
  try { return [execFileSync(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }).toString().trim()]; } catch { return null; }
}

// Latest release of each upstream. A repository can keep a stale tag numbered above its real releases
// (graphify's v1.0.0 predates 0.9.x and was never published), so a registry, where the manifest names one
// in `releaseSource`, wins over tags. Reads only; never installs or updates.
export function upstreamReleases(manifest, readers = {}) {
  const read = { tags: lsRemoteTags, pypi: pypiVersions, ...readers };
  return (manifest?.upstreams ?? []).map((u) => {
    const check = `${u.id} release`;
    const pypi = u.releaseSource?.type === 'pypi';
    const versions = pypi ? read.pypi(u.releaseSource.package) : read.tags(u.repository);
    const r = versions && compareRelease(u.version, versions);
    if (!r) return { level: 'info', check, detail: `could not read releases from ${pypi ? `PyPI package ${u.releaseSource.package}` : u.repository}` };
    if (r.change === 'none') return { level: 'ok', check, detail: `v${u.version} is the latest release` };
    const major = r.change === 'major';
    return { level: major ? 'warn' : 'info', check,
      detail: major ? `major release v${r.latest} available, factory tested with v${u.version}` : `v${r.latest} available (${r.change}), factory tested with v${u.version}`,
      fix: `${major ? 'Read its migration notes first. ' : ''}Follow docs/integrations/UPDATE_GUIDE.md in the factory repository; nothing was installed.` };
  });
}

export function diagnose({ project, skipCommands = false, upstream = false } = {}) {
  const out = [];
  const add = (level, check, detail, fix) => out.push({ level, check, detail, ...(fix ? { fix } : {}) });
  const manifest = readJson(path.join(ROOT, 'integrations', 'manifest.json'));
  const home = claudeHome();

  const major = Number(process.versions.node.split('.')[0]);
  add(major >= 18 ? 'ok' : 'fail', 'node', `v${process.versions.node}`, major >= 18 ? undefined : 'Install Node.js 18 or newer.');
  if (!skipCommands) {
    const git = sh('git --version');
    add(git ? 'ok' : 'fail', 'git', git ?? 'not found', git ? undefined : 'Install Git.');
    const cc = sh('claude --version');
    const tested = manifest?.claudeCode?.testedVersion;
    if (!cc) add('warn', 'claude code', 'CLI not found on PATH', 'Install Claude Code or add it to PATH.');
    else add(cc.startsWith(tested) ? 'ok' : 'info', 'claude code', `${cc} (factory tested with ${tested})`);
    const bun = sh('bun --version');
    add(bun ? 'ok' : 'info', 'bun', bun ?? 'not found (needed only for gstack browser skills)');
  }

  if (!manifest) add('fail', 'manifest', 'integrations/manifest.json missing or invalid', 'Restore the file from the factory repository.');
  for (const u of manifest?.upstreams ?? []) {
    const found = locateUpstream(u, home);
    const optional = u.necessity === 'optional';
    if (!found) {
      add(optional ? 'info' : 'warn', u.id, `not installed (${u.necessity})`, `${u.installMethod}. Until then orchestra uses the fallbacks in standards/upstream-routing.md.`);
      continue;
    }
    if (!found.enabled) add('warn', u.id, 'installed but not enabled', `Enable the ${u.id} plugin.`);
    add(found.version === u.version ? 'ok' : 'warn', u.id,
      found.version === u.version ? `v${found.version}` : `installed v${found.version}, factory tested with v${u.version}`,
      found.version === u.version ? undefined : 'Follow docs/integrations/UPDATE_GUIDE.md, then update the manifest.');
    const missing = u.components.filter((c) => !found.has(c)).map((c) => `${c.kind} ${c.name}`);
    if (missing.length) add('warn', `${u.id} components`, `missing: ${missing.join(', ')}`, 'Upstream may have renamed or removed them; check UPDATE_GUIDE.md.');
    if (u.id === 'graphify' && !skipCommands) {
      // graphify prints this itself when the CLI on PATH is older than the installed skill.
      const m = /skill is from graphify ([\d.]+), but the package is ([\d.]+)/.exec(sh('graphify --help 2>&1') ?? '');
      if (m) add('warn', 'graphify cli', `CLI on PATH is v${m[2]}, skill is v${m[1]}; the skill's build fails on the older CLI`, 'Run: uv tool upgrade graphifyy (or pip install -U graphifyy), closing anything that is using it first.');
    }
  }

  if (upstream) out.push(...upstreamReleases(manifest));

  if (project) {
    const dir = path.resolve(project);
    const file = path.join(dir, '.orchestra', 'project.json');
    const config = readJson(file);
    if (!fs.existsSync(file)) add('fail', 'project config', `${file} not found`, 'Run /orchestra:init.');
    else if (!config) add('fail', 'project config', 'project.json is not valid JSON', 'Fix the syntax.');
    else {
      add('ok', 'project config', config.name ?? path.basename(dir));
      for (const [name, g] of Object.entries(config.gates ?? {}))
        if (g.required && !g.command) add('warn', `gate ${name}`, 'required but has no command', `Set gates.${name}.command in .orchestra/project.json.`);
      if (!config.stack?.language) add('info', 'stack', 'language not set', 'Record the stack with /orchestra:architecture.');
      const unapproved = unapprovedGates(dir, config, home);
      if (unapproved.length) add('warn', 'agent permissions', `gate commands that prompt for approval: ${unapproved.map((g) => g.command).join(', ')}; a background agent waits on the prompt`,
        `With the user's approval, add ${[...new Set(unapproved.flatMap((g) => g.parts))].map((p) => `"Bash(${p} *)"`).join(', ')} to permissions.allow in .claude/settings.json (applies once the folder is trusted).`);
      const tasks = loadTasks(dir, config);
      const problems = checkTasks(tasks);
      const errors = problems.filter((p) => p.level === 'error');
      add(errors.length ? 'fail' : 'ok', 'tasks', `${tasks.length} task(s), ${errors.length} error(s), ${problems.length - errors.length} warning(s)`,
        errors.length ? 'Run the board with --check for details.' : undefined);
      const claudeMd = path.join(dir, 'CLAUDE.md');
      const md = fs.existsSync(claudeMd) ? fs.readFileSync(claudeMd, 'utf8').replace(/\r\n/g, '\n') : '';
      const block = fs.readFileSync(path.join(ROOT, 'templates', 'project', 'CLAUDE.block.md'), 'utf8').replace(/\r\n/g, '\n').trim();
      if (!md.includes('<!-- orchestra:start -->')) add('info', 'CLAUDE.md', 'no orchestra block', 'Optional: rerun init with --claude-md.');
      else if (!md.includes(block)) add('info', 'CLAUDE.md', 'orchestra block differs from this factory version', "With the user's approval, rerun init with --claude-md --force CLAUDE.md; it replaces the block only.");
    }
  }
  return out;
}

function main(argv) {
  const i = argv.indexOf('--project');
  const results = diagnose({ project: i === -1 ? undefined : argv[i + 1], upstream: argv.includes('--upstream') });
  if (argv.includes('--json')) console.log(JSON.stringify(results, null, 2));
  else {
    for (const r of results) {
      console.log(`${r.level.toUpperCase().padEnd(5)} ${r.check}: ${r.detail}`);
      if (r.fix) console.log(`      fix: ${r.fix}`);
    }
    const n = (l) => results.filter((r) => r.level === l).length;
    console.log(`\n${n('ok')} ok, ${n('info')} info, ${n('warn')} warn, ${n('fail')} fail. Presence and versions only; upstream behaviour is not tested.${argv.includes('--upstream') ? '' : ' Add --upstream to compare with the latest releases.'}`);
  }
  return results.some((r) => r.level === 'fail') ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main(process.argv.slice(2)));
