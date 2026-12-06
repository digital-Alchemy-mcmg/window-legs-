import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const root = new URL('../', import.meta.url).pathname;
const output = resolve(root, process.env.RECEIPT_PATH ?? 'receipts/runtime/latest.json');
const timestamp = new Date().toISOString();
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const verificationOutcome = process.env.VERIFICATION_OUTCOME ?? 'unknown';
const persistentReceiptUrl = process.env.PERSISTENT_RECEIPT_URL ?? null;
const disposition = verificationOutcome === 'success' ? 'PASS' : verificationOutcome === 'failure' ? 'FAIL' : 'BLOCKED';

const receipt = {
  inspection_id: `MARA-CUSTODIAL-${timestamp.replace(/[-:.TZ]/g, '').slice(0, 14)}`,
  timestamp_utc: timestamp,
  commit_sha: commit,
  scheduler: {
    provider: 'GitHub Actions',
    cadence: '17 */6 * * *',
    event: process.env.GITHUB_EVENT_NAME ?? 'local',
    run_id: process.env.GITHUB_RUN_ID ?? null,
    run_attempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
    run_url: process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : null,
  },
  checks: [
    { name: 'baseline integrity and recoverability', outcome: verificationOutcome },
    { name: 'repository structure and governance', outcome: verificationOutcome },
    { name: 'dependency installation and type validation', outcome: verificationOutcome },
    { name: 'unit tests and production build', outcome: verificationOutcome },
    { name: 'provenance and secret exposure controls', outcome: verificationOutcome },
  ],
  evidence: ['npm ci', 'npm run verify', 'provenance/baseline/de7740c2.manifest.json'],
  violations: disposition === 'FAIL' ? ['One or more required automated checks failed; inspect the linked run.'] : [],
  actions: ['Executed the MARA custodial verification corridor and emitted this immutable run receipt.'],
  blockers: disposition === 'BLOCKED' ? ['The inspection runner did not provide a conclusive verification outcome.'] : [],
  persistent_receipt_url: persistentReceiptUrl,
  operator_acknowledgment_required: disposition !== 'PASS',
  disposition,
};

mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(receipt, null, 2));

