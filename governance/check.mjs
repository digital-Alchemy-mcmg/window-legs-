import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('../', import.meta.url).pathname;
const baseline = JSON.parse(readFileSync(join(root, 'provenance/baseline/de7740c2.manifest.json'), 'utf8'));
const failures = [];

function fail(rule, detail) {
  failures.push({ rule, detail });
}

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

function walk(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

try {
  const resolved = git('rev-parse', `${baseline.reference}^{}`);
  if (resolved !== baseline.commit) fail('BASELINE_REFERENCE', `${baseline.reference} resolves to ${resolved}`);
} catch (error) {
  fail('BASELINE_REFERENCE', `protected baseline reference is missing: ${error.message}`);
}

for (const [path, expected] of Object.entries(baseline.files)) {
  try {
    const content = execFileSync('git', ['show', `${baseline.commit}:${path}`], { cwd: root });
    const actual = sha256(content);
    if (actual !== expected) fail('BASELINE_HASH', `${path}: expected ${expected}, got ${actual}`);
  } catch (error) {
    fail('BASELINE_HASH', `${path}: unavailable from baseline commit (${error.message})`);
  }
}

const archivePath = join(root, baseline.archive.repository_path);
if (!existsSync(archivePath)) {
  fail('BASELINE_RECOVERY', `missing durable archive ${baseline.archive.repository_path}`);
} else {
  const archiveHash = sha256(readFileSync(archivePath));
  if (archiveHash !== baseline.archive.sha256) {
    fail('BASELINE_RECOVERY', `archive hash mismatch: expected ${baseline.archive.sha256}, got ${archiveHash}`);
  }
}

const required = [
  'src', 'modules', 'contracts', 'tests', 'governance', 'provenance', 'receipts', 'deployment',
  '.github/workflows', 'AGENTS.md', 'governance/MARA-GOV-001.md',
  'provenance/baseline/de7740c2.manifest.json', 'provenance/modules/TEMPLATE.json',
  'governance/hosted-controls.json', 'package-lock.json',
];
for (const path of required) {
  if (!existsSync(join(root, path))) fail('REPOSITORY_STRUCTURE', `missing ${path}`);
}

const moduleRecords = walk(join(root, 'provenance/modules')).filter((path) => path.endsWith('.json') && !path.endsWith('TEMPLATE.json'));
for (const path of moduleRecords) {
  let record;
  try { record = JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) { fail('MODULE_PROVENANCE', `${relative(root, path)} invalid JSON: ${error.message}`); continue; }
  const requiredFields = ['module_id', 'origin_repository', 'origin_commit', 'original_files', 'dependencies', 'runtime_requirements', 'input_contract', 'output_contract', 'test_references', 'verification_receipts', 'destination_chamber', 'integration_modifications', 'status'];
  const missing = requiredFields.filter((field) => record[field] === null || record[field] === undefined || (Array.isArray(record[field]) && record[field].length === 0));
  if (missing.length) fail('MODULE_PROVENANCE', `${relative(root, path)} missing ${missing.join(', ')}`);
}

let changedSource = [];
try {
  changedSource = git('diff', '--name-only', baseline.commit, '--', 'src').split('\n').filter(Boolean);
} catch (error) {
  fail('ARCHITECTURAL_CHANGE', `cannot compare source to baseline: ${error.message}`);
}
if (changedSource.length) {
  const authorizations = walk(join(root, 'governance/authorizations')).filter((path) => path.endsWith('.json'));
  if (!authorizations.length) fail('ARCHITECTURAL_CHANGE', `source changed without machine-readable SXV8 authorization: ${changedSource.join(', ')}`);
}

const tracked = git('ls-files').split('\n').filter(Boolean);
const secretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /AIza[0-9A-Za-z_-]{30,}/,
  /gh[pousr]_[0-9A-Za-z]{30,}/,
  /(?:api[_-]?key|secret|password)\s*[:=]\s*["'][^"']{8,}["']/i,
];
for (const path of tracked) {
  if (path === '.env.example' || !existsSync(join(root, path)) || statSync(join(root, path)).size > 1_000_000) continue;
  const content = readFileSync(join(root, path), 'utf8');
  if (secretPatterns.some((pattern) => pattern.test(content))) fail('SECRET_EXPOSURE', `possible credential in ${path}`);
}

const result = {
  check: 'MARA repository governance',
  baseline: baseline.commit,
  disposition: failures.length ? 'FAIL' : 'PASS',
  failures,
};
console.log(JSON.stringify(result, null, 2));
process.exitCode = failures.length ? 1 : 0;

