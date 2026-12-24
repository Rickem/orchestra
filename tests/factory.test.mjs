import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter, loadTasks, checkTasks } from '../scripts/lib/tasks.mjs';
import { isSecretFile, findSecrets } from '../scripts/lib/secrets.mjs';
import { init, detect } from '../scripts/init-project.mjs';
import { renderBoard, summary } from '../scripts/board.mjs';
import { diagnose, unapprovedGates, compareRelease, upstreamReleases } from '../scripts/doctor.mjs';
import { validate, contractProblems } from '../scripts/validate-factory.mjs';
import { measure, format, parseSleepEvents, reviewRounds } from '../scripts/metrics.mjs';
import { codeState } from '../scripts/code-state.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'orchestra-test-'));
const task = (fields, log = '') =>
  `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.join(', ')}]` : v}`).join('\n')}\n---\n\n## Objective\n\nx\n\n## Verification log\n\n${log}\n`;
function project(tasks) {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, '.orchestra'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.orchestra/project.json'), JSON.stringify({ name: 'demo', protectedPaths: ['migrations/**', 'infra/'], hooks: { guard: true } }));
  fs.mkdirSync(path.join(dir, 'docs/development/tasks'), { recursive: true });
  for (const [name, text] of Object.entries(tasks)) fs.writeFileSync(path.join(dir, 'docs/development/tasks', name), text);
  return dir;
}
// Built at runtime so this file contains no secret-shaped literal.
const FAKE_AWS = 'AKIA' + 'ABCDEFGHIJKLMNOP';
const FAKE_PASSWORD_LINE = 'pass' + 'word = "' + 'hunter2hunter2hunter2' + '"';

test('frontmatter parses scalars and lists', () => {
  const { data, body } = parseFrontmatter('---\nid: T-001\ndepends_on: [T-000, T-002]\nfiles: []\n---\nbody');
  assert.deepEqual(data, { id: 'T-001', depends_on: ['T-000', 'T-002'], files: [] });
  assert.equal(body, 'body');
  assert.equal(parseFrontmatter('no frontmatter').data, null);
});

test('tasks load with their last verification line', () => {
  const dir = project({ 'T-001-a.md': task({ id: 'T-001', title: 'A', status: 'verified', owner: 'x' }, '2026-01-01 | test | ran: npm test | pass | 3 tests\n2026-01-02 | acceptance | ran: manual | pass | ok') });
  const [t] = loadTasks(dir);
  assert.equal(t.id, 'T-001');
  assert.match(t.lastVerification, /acceptance/);
});

test('task checks catch bad status, unknown dependency, duplicate id and shared files', () => {
  const dir = project({
    'T-001.md': task({ id: 'T-001', title: 'A', status: 'in-progress', owner: 'a', files: ['src/a.js'] }),
    'T-002.md': task({ id: 'T-002', title: 'B', status: 'in-review', owner: 'b', files: ['src/a.js'], depends_on: ['T-999'] }),
    'T-003.md': task({ id: 'T-003', title: 'C', status: 'done', owner: 'c' }),
    'T-004.md': task({ id: 'T-001', title: 'D', status: 'not-started' }),
  });
  const messages = checkTasks(loadTasks(dir)).map((p) => p.message).join('\n');
  assert.match(messages, /unknown status "done"/);
  assert.match(messages, /depends on unknown task T-999/);
  assert.match(messages, /duplicate id/);
  assert.match(messages, /shares files with active task T-002/);
  assert.ok(summary(dir).errors > 0);
});

test('a clean task set has no problems', () => {
  const dir = project({
    'T-001.md': task({ id: 'T-001', title: 'A', status: 'accepted', owner: 'a', files: ['src/a.js'] }),
    'T-002.md': task({ id: 'T-002', title: 'B', status: 'in-progress', owner: 'b', files: ['src/b.js'], depends_on: ['T-001'] }),
  });
  assert.deepEqual(checkTasks(loadTasks(dir)), []);
});

test('board renders every status column and escapes HTML', () => {
  const dir = project({ 'T-001.md': task({ id: 'T-001', title: '<script>alert(1)</script>', status: 'blocked', owner: 'a' }) });
  const html = renderBoard(dir);
  for (const s of ['not-started', 'in-progress', 'blocked', 'implemented-unverified', 'in-review', 'verified', 'accepted']) assert.ok(html.includes(`data-status="${s}"`));
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('board CLI writes the HTML file and does not modify tasks', () => {
  const dir = project({ 'T-001.md': task({ id: 'T-001', title: 'A', status: 'verified', owner: 'a' }) });
  const before = fs.readFileSync(path.join(dir, 'docs/development/tasks/T-001.md'), 'utf8');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/board.mjs'), '--project', dir], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(dir, '.orchestra/board.html')));
  assert.equal(fs.readFileSync(path.join(dir, 'docs/development/tasks/T-001.md'), 'utf8'), before);
});

test('init detects a Node project and reads env names only from example files', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'shop', scripts: { test: 'vitest', lint: 'eslint .', build: 'next build' }, dependencies: { next: '1', react: '1', tailwindcss: '1' }, devDependencies: { typescript: '5' } }));
  fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), '');
  fs.writeFileSync(path.join(dir, '.env.example'), 'DATABASE_URL=\nAPI_TOKEN=changeme\n');
  fs.writeFileSync(path.join(dir, '.env'), 'REAL_ONLY_NAME=' + 'x'.repeat(20) + '\n');
  const d = detect(dir);
  assert.equal(d.language, 'TypeScript');
  assert.equal(d.packageManager, 'pnpm');
  assert.deepEqual(d.frameworks, ['Next.js', 'React']);
  assert.equal(d.ui.styling, 'Tailwind CSS');
  assert.deepEqual(d.commands, { test: 'pnpm test', lint: 'pnpm run lint', typecheck: null, build: 'pnpm run build' });
  assert.deepEqual(d.envVars, ['DATABASE_URL', 'API_TOKEN']);
});

test('init dry run writes nothing', () => {
  const dir = tmp();
  const r = init({ target: dir, dryRun: true, claudeMd: true });
  assert.ok(r.created.includes('.orchestra/project.json'));
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('init creates files, preserves existing ones and is idempotent', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'docs/product'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs/product/PRD.md'), 'MINE');
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# Existing rules\n');
  const first = init({ target: dir, claudeMd: true });
  assert.ok(first.skipped.includes('docs/product/PRD.md'));
  assert.equal(fs.readFileSync(path.join(dir, 'docs/product/PRD.md'), 'utf8'), 'MINE');
  const claude = fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');
  assert.ok(claude.startsWith('# Existing rules\n') && claude.includes('<!-- orchestra:start -->'));
  const config = JSON.parse(fs.readFileSync(path.join(dir, '.orchestra/project.json'), 'utf8'));
  assert.equal(config.gates.test.required, true);
  assert.equal(config.orchestra, JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin/plugin.json'), 'utf8')).version);
  assert.ok(!fs.readFileSync(path.join(dir, 'docs/product/DISCOVERY.md'), 'utf8').includes('{{'));

  const second = init({ target: dir, claudeMd: true });
  assert.deepEqual(second.created, []);
  assert.deepEqual(second.appended, []);
  assert.equal(fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'), claude);

  const forced = init({ target: dir, force: ['docs/product/PRD.md'] });
  assert.deepEqual(forced.created, ['docs/product/PRD.md']);
});

test('init replaces only the orchestra block in CLAUDE.md when forced', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# Mine\n\n<!-- orchestra:start -->\nold rules\n<!-- orchestra:end -->\n\n## After\n');
  const skipped = init({ target: dir, claudeMd: true, components: [] });
  assert.ok(skipped.skipped.some((s) => s.startsWith('CLAUDE.md')));
  assert.match(fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'), /old rules/);
  const r = init({ target: dir, claudeMd: true, components: [], force: ['CLAUDE.md'] });
  assert.deepEqual(r.updated, ['CLAUDE.md (orchestra block)']);
  const text = fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');
  assert.doesNotMatch(text, /old rules/);
  assert.match(text, /^# Mine\n/);
  assert.match(text, /🔴 Urgent:/);
  assert.match(text, /## After\n$/);
  assert.equal(text.match(/orchestra:start/g).length, 1);
});

test('init installs only the selected components and rejects unknown ones', () => {
  const dir = tmp();
  init({ target: dir, components: ['quality'] });
  assert.ok(fs.existsSync(path.join(dir, 'docs/quality/REVIEW_LOG.md')));
  assert.ok(!fs.existsSync(path.join(dir, 'docs/product')));
  assert.throws(() => init({ target: dir, components: ['nope'] }), /unknown component/);
});

test('secret helpers', () => {
  for (const f of ['.env', '.env.production', 'server.pem', 'id_rsa', 'credentials.json']) assert.ok(isSecretFile(f), f);
  for (const f of ['.env.example', 'environment.ts', 'keyboard.js', 'README.md']) assert.ok(!isSecretFile(f), f);
  assert.deepEqual(findSecrets(`const k = "${FAKE_AWS}"`), ['AWS access key id']);
  assert.deepEqual(findSecrets(FAKE_PASSWORD_LINE), ['hard-coded credential']);
  assert.deepEqual(findSecrets('const password = process.env.PASSWORD'), []);
});

function guard(input, env = {}) {
  return spawnSync(process.execPath, [path.join(ROOT, 'hooks/scripts/guard.mjs')], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', env: { ...process.env, ...env } });
}

test('guard blocks secrets files and secret content in every mode and stays quiet otherwise', () => {
  const dir = project({});
  const run = (tool_input, permission_mode) => {
    const r = guard({ tool_name: 'Write', cwd: dir, permission_mode, tool_input });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
  };
  assert.equal(run({ file_path: path.join(dir, 'src/app.js'), content: 'console.log(1)' }, 'auto'), null);
  assert.equal(run({ file_path: path.join(dir, '.env.example'), content: 'A=' }, 'auto'), null);

  for (const mode of [undefined, 'default', 'plan', 'acceptEdits', 'auto', 'bypassPermissions', 'dontAsk']) {
    const a = run({ file_path: path.join(dir, '.env'), content: 'A=1' }, mode);
    assert.equal(a.permissionDecision, 'deny', String(mode));
    assert.match(a.permissionDecisionReason, /secrets file.*tell the user/);
  }
  const b = run({ file_path: path.join(dir, 'src/config.js'), content: `key = "${FAKE_AWS}"` }, 'default');
  assert.equal(b.permissionDecision, 'deny');
  assert.match(b.permissionDecisionReason, /AWS access key id/);
  assert.ok(!b.permissionDecisionReason.includes(FAKE_AWS), 'must not echo the secret');
  assert.match(run({ file_path: path.join(dir, 'a.js'), edits: [{ new_string: FAKE_PASSWORD_LINE }] }, 'default').permissionDecisionReason, /hard-coded credential/);
});

test('guard is inactive outside orchestra projects, when disabled, and fails loudly on bad input', () => {
  const outside = tmp();
  assert.equal(guard({ cwd: outside, tool_input: { file_path: path.join(outside, '.env'), content: 'A=1' } }).stdout, '');

  const dir = project({});
  const input = { cwd: dir, tool_input: { file_path: path.join(dir, '.env'), content: 'A=1' } };
  assert.equal(guard(input, { ORCHESTRA_HOOKS: 'off' }).stdout, '');
  fs.writeFileSync(path.join(dir, '.orchestra/project.json'), JSON.stringify({ hooks: { guard: false } }));
  assert.equal(guard(input).stdout, '');

  const bad = guard('not json');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /No check was made/);
});

test('guard asks for protected paths only where a prompt exists, and finds the project from the file path', () => {
  const dir = project({});
  const run = (permission_mode, file = path.join(dir, 'migrations/001/up.sql'), cwd = dir) => {
    const r = guard({ tool_name: 'Write', cwd, permission_mode, tool_input: { file_path: file, content: 'x' } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
  };
  for (const mode of [undefined, 'default', 'plan']) {
    const out = run(mode);
    assert.equal(out.permissionDecision, 'ask', String(mode));
    assert.match(out.permissionDecisionReason, /protected path "migrations\/\*\*"/);
  }
  for (const mode of ['acceptEdits', 'auto', 'bypassPermissions', 'dontAsk']) {
    const out = run(mode);
    assert.equal(out.permissionDecision, 'deny', mode);
    assert.match(out.permissionDecisionReason, /default permission mode/);
  }
  assert.match(run('default', 'infra/main.tf').permissionDecisionReason, /protected path "infra\/"/);
  // Session directory outside the project: the target file still decides.
  assert.equal(run('auto', path.join(dir, 'migrations/x.sql'), tmp()).permissionDecision, 'deny');

  fs.writeFileSync(path.join(dir, '.orchestra/project.json'), JSON.stringify({ protectedPaths: ['migrations/**'], hooks: { unattended: 'ask' } }));
  assert.equal(run('auto').permissionDecision, 'ask');
  // The opt-out never applies to secrets.
  assert.equal(run('auto', path.join(dir, '.env')).permissionDecision, 'deny');
});

test('doctor reports missing upstreams as warnings and a missing project config as a failure', () => {
  const home = tmp();
  process.env.ORCHESTRA_CLAUDE_HOME = home;
  try {
    const r = diagnose({ skipCommands: true, project: tmp() });
    assert.equal(r.find((x) => x.check === 'ecc').level, 'warn');
    assert.equal(r.find((x) => x.check === 'graphify').level, 'info');
    assert.equal(r.find((x) => x.check === 'project config').level, 'fail');

    fs.mkdirSync(path.join(home, 'skills/gstack'), { recursive: true });
    fs.writeFileSync(path.join(home, 'skills/gstack/VERSION'), '0.0.1\n');
    const g = diagnose({ skipCommands: true }).filter((x) => x.check.startsWith('gstack'));
    assert.match(g[0].detail, /installed v0\.0\.1, factory tested with/);
    assert.match(g[1].detail, /missing: skill office-hours/);
  } finally {
    delete process.env.ORCHESTRA_CLAUDE_HOME;
  }
});

test('doctor passes on a freshly initialised project', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: { test: 'node --test' } }));
  init({ target: dir, claudeMd: true });
  const r = diagnose({ skipCommands: true, project: dir }).filter((x) => ['project config', 'tasks'].includes(x.check));
  assert.deepEqual(r.map((x) => x.level), ['ok', 'ok']);
});

test('doctor lists gate commands that would make a background agent wait for approval', () => {
  const home = tmp();
  const dir = tmp();
  const config = { gates: { test: { command: 'pnpm test' }, lint: { command: 'pnpm lint' }, build: { command: 'pnpm build' }, codeReview: { command: 'manual' } } };
  assert.deepEqual(unapprovedGates(dir, config, home).map((g) => g.name), ['test', 'lint', 'build']);
  fs.mkdirSync(path.join(dir, '.claude'));
  fs.writeFileSync(path.join(dir, '.claude/settings.json'), JSON.stringify({ permissions: { allow: ['Bash(pnpm test:*)', 'Bash(pnpm lint)', 'Read'] } }));
  assert.deepEqual(unapprovedGates(dir, config, home).map((g) => g.name), ['build']);
  fs.writeFileSync(path.join(home, 'settings.json'), JSON.stringify({ permissions: { defaultMode: 'bypassPermissions' } }));
  assert.deepEqual(unapprovedGates(dir, config, home), []);
});

test('doctor checks each part of a chained gate command and suggests one rule per part', () => {
  const home = tmp();
  const dir = tmp();
  const chain = 'pnpm -r test && pnpm --filter api test:integration';
  const config = { gates: { test: { command: chain } } };
  fs.mkdirSync(path.join(dir, '.claude'));
  const allow = (...rules) => fs.writeFileSync(path.join(dir, '.claude/settings.json'), JSON.stringify({ permissions: { allow: rules } }));
  // Claude Code approves a chain only if every part is approved, so a rule for the first part is not enough.
  allow('Bash(pnpm -r test *)');
  assert.deepEqual(unapprovedGates(dir, config, home), [{ name: 'test', command: chain, parts: ['pnpm --filter api test:integration'] }]);
  allow('Bash(pnpm -r test *)', 'Bash(pnpm --filter api test:integration *)');
  assert.deepEqual(unapprovedGates(dir, config, home), []);

  allow();
  fs.mkdirSync(path.join(dir, '.orchestra'));
  fs.writeFileSync(path.join(dir, '.orchestra/project.json'), JSON.stringify({ name: 'x', gates: config.gates }));
  const saved = process.env.ORCHESTRA_CLAUDE_HOME;
  process.env.ORCHESTRA_CLAUDE_HOME = home;
  let w;
  try { w = diagnose({ skipCommands: true, project: dir }).find((x) => x.check === 'agent permissions'); }
  finally { if (saved === undefined) delete process.env.ORCHESTRA_CLAUDE_HOME; else process.env.ORCHESTRA_CLAUDE_HOME = saved; }
  assert.match(w.fix, /"Bash\(pnpm -r test \*\)", "Bash\(pnpm --filter api test:integration \*\)"/);
  assert.ok(!w.fix.includes('&&'), w.fix);
});

test('code state ignores docs and changes with any code change, committed or not', () => {
  const dir = tmp();
  const g = (...a) => spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...a], { cwd: dir });
  g('init', '-q');
  fs.mkdirSync(path.join(dir, 'src'));
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'src/a.js'), 'a');
  fs.writeFileSync(path.join(dir, 'docs/T-001.md'), 'log');
  g('add', '.'); g('commit', '-qm', 'x');
  const s0 = codeState(dir);
  assert.match(s0, /^[0-9a-f]{12}$/);
  fs.writeFileSync(path.join(dir, 'docs/T-001.md'), 'log\n2026-01-01 | test | pass');
  assert.equal(codeState(dir), s0);
  fs.writeFileSync(path.join(dir, 'src/a.js'), 'b');
  const s1 = codeState(dir);
  assert.notEqual(s1, s0);
  fs.writeFileSync(path.join(dir, 'src/new.js'), 'n');
  assert.notEqual(codeState(dir), s1);
});

test('doctor compares a pinned version with the latest release tag', () => {
  const tags = ['v7.0.1', 'v7.0.2', 'v7.1.0', 'v7.1.0-rc.1', 'latest'];
  assert.deepEqual(compareRelease('7.0.2', tags), { latest: '7.1.0', change: 'minor' });
  assert.deepEqual(compareRelease('7.1.0', tags), { latest: '7.1.0', change: 'none' });
  assert.deepEqual(compareRelease('2.2.3', ['v2.2.3', 'v2.2.10', 'v2.10.0', 'v3.0.0']), { latest: '3.0.0', change: 'major' });
  assert.deepEqual(compareRelease('1.102.1.0', ['v1.109.3.0', 'v1.110.3.0']), { latest: '1.110.3.0', change: 'minor' });
  assert.deepEqual(compareRelease('1.110.3.0', ['v1.110.3.1']), { latest: '1.110.3.1', change: 'patch' });
  // Below 1.0, a minor step may break things: treated as major.
  assert.deepEqual(compareRelease('0.9.114', ['v0.9.129']), { latest: '0.9.129', change: 'patch' });
  assert.deepEqual(compareRelease('0.9.114', ['v0.9.129', 'v1.0.0']), { latest: '1.0.0', change: 'major' });
  assert.deepEqual(compareRelease('0.9.114', ['v0.10.0']), { latest: '0.10.0', change: 'major' });
  assert.equal(compareRelease('1.0.0', ['nightly']), null);
});

test('doctor --upstream reports each upstream against its latest release, without installing anything', () => {
  const manifest = { upstreams: [
    { id: 'a', version: '2.2.3', repository: 'https://example.test/a.git' },
    { id: 'b', version: '7.0.2', repository: 'https://example.test/b.git' },
    { id: 'c', version: '0.9.114', repository: 'https://example.test/c.git' },
    { id: 'd', version: '1.0.0', repository: 'https://example.test/d.git' },
  ] };
  const tags = { a: ['v2.2.3'], b: ['v7.0.2', 'v7.1.0'], c: ['v0.9.129', 'v1.0.0'], d: null };
  const asked = [];
  const r = upstreamReleases(manifest, { tags: (repo) => { asked.push(repo); return tags[repo.match(/\/(\w)\.git$/)[1]]; } });
  assert.deepEqual(asked, manifest.upstreams.map((u) => u.repository));
  assert.deepEqual(r.map((x) => [x.level, x.check]), [['ok', 'a release'], ['info', 'b release'], ['warn', 'c release'], ['info', 'd release']]);
  assert.equal(r[0].detail, 'v2.2.3 is the latest release');
  assert.match(r[1].detail, /^v7\.1\.0 available \(minor\), factory tested with v7\.0\.2$/);
  assert.match(r[2].detail, /^major release v1\.0\.0 available, factory tested with v0\.9\.114$/);
  assert.match(r[2].fix, /UPDATE_GUIDE\.md/);
  assert.match(r[3].detail, /could not read releases from https:\/\/example\.test\/d\.git/);
});

test('doctor --upstream reads a package registry instead of tags when the manifest names one', () => {
  // graphify's repository keeps a stale v1.0.0 tag from before 0.9.x; PyPI's latest is the real release.
  const manifest = { upstreams: [{ id: 'graphify', version: '0.9.114', repository: 'https://example.test/g.git', releaseSource: { type: 'pypi', package: 'graphifyy' } }] };
  const asked = [];
  const readers = { tags: () => { throw new Error('tags must not be read'); }, pypi: (pkg) => { asked.push(pkg); return ['0.9.129']; } };
  const [r] = upstreamReleases(manifest, readers);
  assert.deepEqual(asked, ['graphifyy']);
  assert.deepEqual([r.level, r.detail], ['info', 'v0.9.129 available (patch), factory tested with v0.9.114']);
  const [none] = upstreamReleases(manifest, { pypi: () => null });
  assert.match(none.detail, /could not read releases from PyPI package graphifyy/);
});

test('metrics measures run time, approval waits, checks, idle gaps and report length', () => {
  const home = tmp();
  const proj = tmp();
  const key = path.resolve(proj).replace(/[^A-Za-z0-9]/g, '-');
  const sess = path.join(home, 'projects', key, 's1');
  fs.mkdirSync(path.join(sess, 'subagents'), { recursive: true });
  const at = (min) => new Date(Date.UTC(2026, 0, 1, 0, min)).toISOString();
  const use = (min, id, name, input) => ({ type: 'assistant', timestamp: at(min), message: { content: [{ type: 'tool_use', id, name, input }] } });
  const res = (min, id, text = 'ok') => ({ type: 'user', timestamp: at(min), message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
  const run = [
    use(0, 'a', 'Bash', { command: 'npm test' }), res(1, 'a'),
    use(2, 'b', 'Bash', { command: 'rm -rf dist && cat src/x.js' }), res(42, 'b'),
    use(43, 'c', 'SubagentHandback', { message: 'T-001 done\nTest: pass' }), res(43, 'c'),
    // Idle for a day, then a follow-up of one minute.
    { type: 'user', timestamp: at(60 * 24), message: { content: 'follow-up' } }, use(60 * 24 + 1, 'd', 'Read', { file_path: 'x' }), res(60 * 24 + 1, 'd'),
  ];
  // Claude Code also logs each request as an untimed `api-request-blob` that repeats its tool calls; a call counts once.
  run.splice(1, 0, { type: 'api-request-blob', message: { content: [{ type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'npm test' } }] } });
  fs.writeFileSync(path.join(sess, 'subagents/agent-1.jsonl'), run.map((e) => JSON.stringify(e)).join('\n'));
  fs.writeFileSync(path.join(sess, 'subagents/agent-1.meta.json'), JSON.stringify({ agentType: 'orchestra:implementer' }));
  const main = [
    { type: 'user', timestamp: at(0), message: { content: 'build it' } },
    { type: 'assistant', timestamp: at(1), message: { content: [{ type: 'text', text: 'one two three' }] } },
    { type: 'user', timestamp: at(2), message: { content: 'next' } },
  ];
  fs.writeFileSync(path.join(home, 'projects', key, 's1.jsonl'), main.map((e) => JSON.stringify(e)).join('\n'));

  const r = measure(proj, { home });
  const a = r.agents[0];
  assert.equal(a.agent, 'orchestra:implementer');
  assert.equal(Math.round(a.totalMinutes), 44);
  assert.equal(Math.round(a.stuckMinutes), 40);
  assert.equal(r.stalls.top[0].cause, 'approval wait');
  assert.equal(a.checksPerRun, 1);
  assert.equal(a.toolsPerRun, 4);
  assert.equal(a.reportLinesMax, 2);
  assert.equal(r.replies.medianWords, 3);
  assert.match(format(r), /orchestra:implementer \| 1 \| 44m/);
  assert.equal(format(measure(tmp(), { home })), 'No session transcripts found for this project.');
});

test('metrics counts lines each run added and removed, code apart from tests, docs left out', () => {
  const home = tmp();
  const proj = tmp();
  const key = path.resolve(proj).replace(/[^A-Za-z0-9]/g, '-');
  const sub = path.join(home, 'projects', key, 's1', 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  const at = (min) => new Date(Date.UTC(2026, 0, 1, 0, min)).toISOString();
  // Subagent transcripts keep only the tool inputs and a result text, so the diff comes from those.
  const use = (min, id, name, input) => ({ type: 'assistant', timestamp: at(min), message: { content: [{ type: 'tool_use', id, name, input }] } });
  const res = (min, id, text) => ({ type: 'user', timestamp: at(min), message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
  const run = [
    use(0, 'a', 'Edit', { file_path: 'C:\\p\\src\\slug.js', old_string: 'keep\nold', new_string: 'keep\nnew\nmore' }),
    res(1, 'a', 'The file C:\\p\\src\\slug.js has been updated successfully.'),
    use(2, 'b', 'Write', { file_path: '/p/test/slug.test.js', content: 'a\nb\nc\n' }), res(3, 'b', 'File created successfully at: /p/test/slug.test.js'),
    // Rewritten by the same run: diffed against what it wrote before.
    use(4, 'c', 'Write', { file_path: '/p/test/slug.test.js', content: 'a\nb\nd\n' }), res(5, 'c', 'The file /p/test/slug.test.js has been updated successfully.'),
    // Overwrite of a file this run never wrote: every line counts as added, and the overwrite is reported.
    use(6, 'd', 'Write', { file_path: '/p/src/cli.js', content: 'x\ny' }), res(7, 'd', 'The file /p/src/cli.js has been updated successfully.'),
    use(8, 'e', 'Write', { file_path: '/p/docs/development/tasks/T-001.md', content: 'status: done\nlog' }), res(9, 'e', 'File created successfully at: /p/docs/development/tasks/T-001.md'),
    use(10, 'f', 'Edit', { file_path: '/p/src/slug.js', old_string: 'gone', new_string: 'never' }), res(11, 'f', '<tool_use_error>String to replace not found in file.</tool_use_error>'),
    use(12, 'g', 'MultiEdit', { file_path: '/p/src/a_test.go', edits: [{ old_string: 'p', new_string: 'q' }, { old_string: '', new_string: 'r' }] }), res(13, 'g', 'Applied 2 edits to /p/src/a_test.go'),
  ];
  fs.writeFileSync(path.join(sub, 'agent-1.jsonl'), run.map((e) => JSON.stringify(e)).join('\n'));
  fs.writeFileSync(path.join(sub, 'agent-1.meta.json'), JSON.stringify({ agentType: 'orchestra:implementer' }));

  const r = measure(proj, { home });
  assert.deepEqual(r.agents[0].linesPerRun, { codeAdded: 4, codeRemoved: 1, testAdded: 6, testRemoved: 2, overwrites: 1 });
  assert.match(format(r), /\| \+4\/-1 \| \+6\/-2$/m);
  assert.match(format(r), /1 whole-file overwrite/);
});

test('metrics splits main-session time into busy, waiting on you and stuck', () => {
  const home = tmp();
  const proj = tmp();
  const key = path.resolve(proj).replace(/[^A-Za-z0-9]/g, '-');
  fs.mkdirSync(path.join(home, 'projects', key), { recursive: true });
  const at = (min) => new Date(Date.UTC(2026, 0, 1, 0, min)).toISOString();
  const say = (min, text) => ({ type: 'assistant', timestamp: at(min), message: { content: [{ type: 'text', text }] } });
  const you = (min, text) => ({ type: 'user', timestamp: at(min), message: { content: text } });
  const use = (min, id, name, input) => ({ type: 'assistant', timestamp: at(min), message: { content: [{ type: 'tool_use', id, name, input }] } });
  const res = (min, id) => ({ type: 'user', timestamp: at(min), message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
  const main = [
    you(0, 'build it'), say(1, 'planning'),
    // A question open for 20 minutes: waiting on you, not a stuck command.
    use(3, 'q', 'AskUserQuestion', { questions: [] }), res(23, 'q'),
    // A quick chain that sat 10 hours on a permission prompt.
    use(24, 'b', 'Bash', { command: 'rm -rf dist && cat x' }), res(624, 'b'),
    say(625, 'done'),
    you(645, 'next'),
    // Away for a day: neither busy nor waiting.
    you(645 + 60 * 24, 'again'), say(646 + 60 * 24, 'ok'),
  ];
  fs.writeFileSync(path.join(home, 'projects', key, 's1.jsonl'), main.map((e) => JSON.stringify(e)).join('\n'));

  const r = measure(proj, { home });
  assert.deepEqual(r.main, { busyMinutes: 6, waitingMinutes: 40, questions: 1, questionMinutes: 20, messages: 3, goAheads: 0, sleepMinutes: 0 });
  assert.equal(r.stalls.top.length, 1);
  assert.deepEqual([r.stalls.top[0].agent, r.stalls.top[0].cause, Math.round(r.stalls.top[0].seconds / 60)], ['main session', 'approval wait', 600]);
  assert.match(format(r), /^Main session: busy 6m, waiting on you 40m \(1 question open 20m; 3 messages from you, 0 only a go-ahead\)$/m);
  assert.equal(measure(proj, { home, since: at(700) }).main.messages, 1);
});

test('metrics leaves out sleep, counts go-aheads and does not count a resumed session twice', () => {
  const home = tmp();
  const proj = tmp();
  const key = path.resolve(proj).replace(/[^A-Za-z0-9]/g, '-');
  const dir = path.join(home, 'projects', key);
  fs.mkdirSync(dir, { recursive: true });
  const ms = (min) => Date.UTC(2026, 0, 1, 0, min);
  const at = (min) => new Date(ms(min)).toISOString();
  const say = (min, text) => ({ uuid: `s${min}`, type: 'assistant', timestamp: at(min), message: { content: [{ type: 'text', text }] } });
  const you = (min, text) => ({ uuid: `y${min}`, type: 'user', timestamp: at(min), message: { content: text } });
  const use = (min, id, name, input) => ({ uuid: `u${id}`, type: 'assistant', timestamp: at(min), message: { content: [{ type: 'tool_use', id, name, input }] } });
  const res = (min, id) => ({ uuid: `r${id}`, type: 'user', timestamp: at(min), message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
  const first = [
    you(0, 'build it'),
    // The computer slept through this edit: 2 minutes awake, not a 402-minute stall.
    use(1, 'e', 'Edit', { file_path: 'a.js' }), res(403, 'e'),
    // This one sat 30 minutes with the computer awake: only a permission prompt explains it.
    use(404, 'w', 'Write', { file_path: 'b.js' }), res(434, 'w'),
    say(435, 'commit?'), you(436, 'Commit and push'), say(437, 'next?'), you(438, 'Start T-044 too'),
    say(439, 'done'), you(440, 'Start over with a different layout for the page'),
  ];
  const write = (name, entries) => fs.writeFileSync(path.join(dir, name), entries.map((e) => JSON.stringify(e)).join('\n'));
  write('s1.jsonl', first);
  // Resuming a session copies its entries, same uuids, into a new file.
  write('s2.jsonl', [...first, say(441, 'ok'), you(442, 'yes')]);

  const r = measure(proj, { home, sleeps: [[ms(2), ms(300)], [ms(290), ms(402)]] });
  assert.equal(r.main.messages, 5);
  assert.equal(r.main.goAheads, 3);
  assert.equal(r.main.sleepMinutes, 400);
  assert.deepEqual(r.stalls.top.map((s) => [s.tool, s.cause, Math.round(s.seconds / 60)]), [['Write', 'approval wait', 30]]);
  assert.match(format(r), /5 messages from you, 3 only a go-ahead/);
  assert.match(format(r), /Asleep during calls: 400m, left out/);
  assert.match(format(measure(proj, { home, sleeps: null })), /Sleep not measured/);
});

test('metrics ignores bookkeeping entries and survives entries written out of time order', () => {
  const home = tmp();
  const proj = tmp();
  const dir = path.join(home, 'projects', path.resolve(proj).replace(/[^A-Za-z0-9]/g, '-'));
  const sub = path.join(dir, 's1', 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  const ms = (min) => Date.UTC(2026, 0, 1, 0, min);
  const e = (type, min, content, more = {}) => ({ type, timestamp: new Date(ms(min)).toISOString(), message: { content }, ...more });
  const save = (file, entries) => fs.writeFileSync(file, entries.map((x) => JSON.stringify(x)).join('\n'));
  save(path.join(dir, 's1.jsonl'), [
    e('assistant', 0, [{ type: 'text', text: 'commit?' }]),
    // Claude Code writes these just before your message; they must not hide the 20-minute wait.
    { type: 'queue-operation', timestamp: new Date(ms(20)).toISOString() }, { type: 'attachment', timestamp: new Date(ms(20)).toISOString() },
    e('user', 20, 'yes'),
    e('assistant', 21, [{ type: 'text', text: 'done' }]),
    e('user', 50, 'This session is being continued from a previous conversation.', { isCompactSummary: true }),
  ]);
  save(path.join(sub, 'agent-1.jsonl'), [
    e('assistant', 0, [{ type: 'tool_use', id: 'a', name: 'Read', input: {} }]),
    e('user', 1, [{ type: 'tool_result', tool_use_id: 'a', content: 'ok' }]),
    e('assistant', 500, [{ type: 'text', text: 'late' }]), e('assistant', 2, [{ type: 'text', text: 'early' }]), e('user', 501, 'more'),
  ]);
  fs.writeFileSync(path.join(sub, 'agent-1.meta.json'), JSON.stringify({ agentType: 'orchestra:implementer' }));
  const r = measure(proj, { home, sleeps: [[ms(10), ms(499)]] });
  assert.equal(r.agents[0].totalMinutes, 3);
  const awake = measure(proj, { home });
  assert.equal(awake.main.waitingMinutes, 20);
  // Asleep for part of the wait: only the awake part counts.
  assert.equal(measure(proj, { home, sleeps: [[ms(5), ms(12)]] }).main.waitingMinutes, 13);
  assert.equal(awake.main.messages, 1);
});

test('metrics reads sleep periods from Windows power events', () => {
  assert.deepEqual(parseSleepEvents('2026-12-21T07:00:37.6259902Z|2026-12-21T14:19:17.1982603Z\r\nbad|line\r\n'),
    [[Date.parse('2026-12-21T07:00:37.625Z'), Date.parse('2026-12-21T14:19:17.198Z')]]);
});

test('metrics counts review fix rounds per task from the review log', () => {
  const log = [
    '## 2026-12-10 — T-001 — code — reviewer', '## 2026-12-10 — T-001 — fix round 1', '## 2026-12-10 — T-001 — fix round 1, design re-review', '## 2026-12-10 — T-001 — design re-review',
    '### 2026-12-18 — T-002 code review', '### 2026-12-18 — T-002 fix round and re-review', 'T-002 fix round, in the text',
    '### 2026-12-19 — T-002 design re-review', '## 2026-12-20 — T-003 — code — reviewer',
  ].join('\r\n');
  assert.deepEqual(reviewRounds(log), { tasks: 3, fixRounds: 3, max: 2, maxTask: 'T-002' });
  assert.deepEqual(reviewRounds(log, '2026-12-19T00:00:00Z'), { tasks: 2, fixRounds: 1, max: 1, maxTask: 'T-002' });
  assert.equal(reviewRounds(''), null);
});

test('copied rule blocks must match in every file', () => {
  const block = (body) => `intro\n<!-- contract:shell -->\n${body}\n<!-- /contract:shell -->\n`;
  const same = block('- one call');
  assert.deepEqual(contractProblems([{ file: 'a.md', text: same }, { file: 'b.md', text: same.replace(/\n/g, '\r\n') }]), []);
  assert.deepEqual(contractProblems([{ file: 'a.md', text: same }, { file: 'b.md', text: block('- one call, no pipes') }]),
    ['contract shell: b.md differs from a.md; edit every copy the same way']);
  assert.match(contractProblems([{ file: 'a.md', text: same }])[0], /^contract shell has one copy \(a\.md\)/);
  assert.match(contractProblems([{ file: 'a.md', text: '<!-- contract:shell -->\nx' }, { file: 'b.md', text: same }])[0], /^a\.md: contract shell is not closed$/);
});

test('the factory repository passes its own validation', () => {
  const failed = validate().filter((r) => !r.ok);
  assert.deepEqual(failed, []);
});
