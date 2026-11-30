#!/usr/bin/env node
// D-1: the uploaded directory contains only app assets – no data files of any kind (no JSON other than none, no ZIP, no CSV).
import { readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
const root = process.argv[2]; const ok = new Set(['.html', '.js', '.css', '.png', '.svg', '.webmanifest']); const bad = [];
const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (!ok.has(extname(n))) bad.push(p); } };
walk(root);
if (bad.length) { console.error('D-1 FAILED, unexpected files:', bad); process.exit(1); }
console.log('D-1 PASSED: only app asset types present');
