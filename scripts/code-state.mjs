#!/usr/bin/env node
// Prints a short, stable fingerprint of the project's code: HEAD plus every uncommitted change,
// ignoring the docs folder (task files and logs change during verification). Two equal
// fingerprints mean no code changed between two gate runs, so a deterministic gate need not rerun.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { loadProject } from './lib/tasks.mjs';

const git = (dir, args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });

export function codeState(projectDir) {
  const dir = path.resolve(projectDir);
  const docs = loadProject(dir)?.paths?.docs ?? 'docs';
  const exclude = [`:(exclude)${docs}`, ':(exclude).orchestra'];
  const hash = crypto.createHash('sha256');
  hash.update(git(dir, ['rev-parse', 'HEAD']));
  hash.update(git(dir, ['diff', 'HEAD', '--binary', '--', '.', ...exclude]));
  for (const f of git(dir, ['ls-files', '--others', '--exclude-standard', '--', '.', ...exclude]).split('\n').filter(Boolean).sort()) {
    hash.update(f);
    hash.update(fs.readFileSync(path.join(dir, f)));
  }
  return hash.digest('hex').slice(0, 12);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const i = process.argv.indexOf('--project');
  try {
    console.log(codeState(i === -1 ? '.' : process.argv[i + 1]));
  } catch (e) {
    console.error(`code-state: ${e.message.split('\n')[0]} (needs a git repository with at least one commit)`);
    process.exit(1);
  }
}
