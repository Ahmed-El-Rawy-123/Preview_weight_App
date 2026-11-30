#!/usr/bin/env node
// F-1: the preview composition may differ from the approved candidate ONLY in the allow-listed flavour files.
// usage: node check-tree.mjs <app-dir> <candidate-sha> <preview-sha>
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const [app, cand, prev] = process.argv.slice(2);
if (!/^[0-9a-f]{40}$/.test(cand ?? '') || !/^[0-9a-f]{40}$/.test(prev ?? '')) { console.error('full 40-character SHAs required'); process.exit(2); }
const git = (...a) => execFileSync('git', ['-C', app, ...a], { encoding: 'utf8' }).trim();
const allow = JSON.parse(readFileSync(new URL('./allowlist.json', import.meta.url))).files.sort();
git('merge-base', '--is-ancestor', cand, prev);                       // throws if the candidate is not the base
const parents = git('rev-list', `${cand}..${prev}`).split('\n').filter(Boolean);
const changed = git('diff', '--name-only', cand, prev).split('\n').filter(Boolean).sort();
const extra = changed.filter((f) => !allow.includes(f)), missing = allow.filter((f) => !changed.includes(f));
console.log(JSON.stringify({ candidate: cand, preview: prev, commitsOnTop: parents.length, changed, extra, missing }, null, 1));
if (parents.length !== 1 || extra.length || missing.length) { console.error('F-1 FAILED'); process.exit(1); }
console.log('F-1 PASSED');
