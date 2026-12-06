import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import express from 'express';

const execFileAsync = promisify(execFile);
const PORT = 3000;
const ROOT_DIR = process.cwd();
const MARA_A_DIR = path.resolve(ROOT_DIR, 'Mara/A');
const A1_SCRIPT_PATH = path.resolve(MARA_A_DIR, 'a1/a1_scout_compile.py');
const COMMON_SCRIPT_PATH = path.resolve(MARA_A_DIR, 'common.py');
const MANIFEST_PATH = path.resolve(ROOT_DIR, 'INTEGRATION_MANIFEST.json');

const EXPECTED_A1_SHA256 = 'e77cf5153e32c6f703b3cc162f2011fb32e0df132cbe34de1ff1723dd0313d30';
const EXPECTED_COMMON_SHA256 = '3a48436ba0197d8a159b3d4ba9e2cc53b4d869cf527dd030c954f39a9fee1939';

function canonicalSort(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalSort(item));
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = canonicalSort(record[key]);
    }
    return sorted;
  }
  return value;
}

function computeDiskSha256(disk: Record<string, unknown>): string {
  const unsigned: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(disk)) {
    if (key !== 'disk_sha256') {
      unsigned[key] = val;
    }
  }
  const compact = JSON.stringify(canonicalSort(unsigned));
  return crypto.createHash('sha256').update(compact, 'utf8').digest('hex');
}

function fileSha256(filePath: string): string | null {
  if (!fs.existsSync(filePath)) return null;
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function getPythonVersion(): Promise<string | null> {
  try {
    const { stdout, stderr } = await execFileAsync('/usr/bin/python3', ['--version']);
    const combined = `${stdout}${stderr}`.trim();
    return combined || null;
  } catch {
    return null;
  }
}

const PYTHON_BRIDGE_SCRIPT = `
import json
import sys
from pathlib import Path

req = json.loads(sys.stdin.read())
mara_a_dir = req["mara_a_dir"]
if mara_a_dir not in sys.path:
    sys.path.insert(0, mara_a_dir)

from a1.a1_scout_compile import A1CompilationError, compile_certified_a1_disk

try:
    disk = compile_certified_a1_disk(
        search_params=req.get("search_params"),
        disk_id=req.get("disk_id") or "DISK-RUN1",
        cartridge_id=req.get("cartridge_id") or "CART-RUN1",
        payload_id=req.get("payload_id") or "PAY-RUN1",
        assigned_agent_id=req.get("assigned_agent_id"),
    )
    print(json.dumps({"ok": True, "disk": disk}, ensure_ascii=False))
except A1CompilationError as exc:
    print(json.dumps({"ok": False, "errorType": "A1CompilationError", "message": str(exc)}, ensure_ascii=False))
except Exception as exc:
    print(json.dumps({"ok": False, "errorType": type(exc).__name__, "message": str(exc)}, ensure_ascii=False))
`;

function runPythonA1(payload: {
  search_params: unknown;
  disk_id?: string;
  cartridge_id?: string;
  payload_id?: string;
  assigned_agent_id?: string | null;
}): Promise<{
  ok: boolean;
  disk?: Record<string, unknown>;
  errorType?: string;
  message?: string;
}> {
  return new Promise((resolve, reject) => {
    const proc = spawn('/usr/bin/python3', ['-I', '-B', '-c', PYTHON_BRIDGE_SCRIPT], {
      cwd: ROOT_DIR,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    proc.on('error', (err) => {
      reject(err);
    });
    proc.on('close', (code) => {
      if (!stdout.trim()) {
        reject(new Error(stderr.trim() || `Python exited with code ${code ?? 'unknown'}`));
        return;
      }
      try {
        const parsed = JSON.parse(stdout.trim()) as {
          ok: boolean;
          disk?: Record<string, unknown>;
          errorType?: string;
          message?: string;
        };
        resolve(parsed);
      } catch (err) {
        reject(new Error(`Invalid JSON from A1 Python process: ${err instanceof Error ? err.message : String(err)}`));
      }
    });

    proc.stdin.write(
      JSON.stringify({
        mara_a_dir: MARA_A_DIR,
        search_params: payload.search_params,
        disk_id: payload.disk_id,
        cartridge_id: payload.cartridge_id,
        payload_id: payload.payload_id,
        assigned_agent_id: payload.assigned_agent_id ?? null,
      })
    );
    proc.stdin.end();
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/chambers/a1/status', async (_req, res) => {
    const pythonVersion = await getPythonVersion();
    const a1Sha = fileSha256(A1_SCRIPT_PATH);
    const commonSha = fileSha256(COMMON_SCRIPT_PATH);

    res.json({
      modulePresent: fs.existsSync(A1_SCRIPT_PATH) && fs.existsSync(COMMON_SCRIPT_PATH),
      manifestPresent: fs.existsSync(MANIFEST_PATH),
      pythonExecutable: pythonVersion ? '/usr/bin/python3' : null,
      pythonVersion,
      declaredRuntime: 'Python 3.12.x standard library',
      sourceIntegrity: {
        a1ScriptSha256: a1Sha,
        a1ScriptMatched: a1Sha === EXPECTED_A1_SHA256,
        commonScriptSha256: commonSha,
        commonScriptMatched: commonSha === EXPECTED_COMMON_SHA256,
      },
    });
  });

  app.post('/api/chambers/a1/compile', async (req, res) => {
    const a1Sha = fileSha256(A1_SCRIPT_PATH);
    const commonSha = fileSha256(COMMON_SCRIPT_PATH);
    const pythonVersion = await getPythonVersion();

    if (!fs.existsSync(A1_SCRIPT_PATH) || !fs.existsSync(COMMON_SCRIPT_PATH)) {
      res.status(503).json({
        ok: false,
        errorType: 'MissingModuleSource',
        message: 'Reconstructed A1 Python files were not found on disk.',
        runtime: { pythonVersion, declaredRuntime: 'Python 3.12.x standard library' },
      });
      return;
    }

    if (a1Sha !== EXPECTED_A1_SHA256 || commonSha !== EXPECTED_COMMON_SHA256) {
      res.status(500).json({
        ok: false,
        errorType: 'SourceIntegrityMismatch',
        message: 'A1 Python source SHA-256 mismatch against INTEGRATION_MANIFEST.json.',
        runtime: { pythonVersion, declaredRuntime: 'Python 3.12.x standard library', a1Sha, commonSha },
      });
      return;
    }

    if (!pythonVersion) {
      res.status(503).json({
        ok: false,
        errorType: 'RuntimeUnavailable',
        message: 'Python interpreter (/usr/bin/python3) is unavailable.',
        runtime: { pythonVersion: null, declaredRuntime: 'Python 3.12.x standard library' },
      });
      return;
    }

    const body = (req.body ?? {}) as {
      search_params?: unknown;
      disk_id?: string;
      cartridge_id?: string;
      payload_id?: string;
      assigned_agent_id?: string | null;
    };

    try {
      const outcome = await runPythonA1({
        search_params: body.search_params,
        disk_id: body.disk_id,
        cartridge_id: body.cartridge_id,
        payload_id: body.payload_id,
        assigned_agent_id: body.assigned_agent_id ?? null,
      });

      if (!outcome.ok || !outcome.disk) {
        res.status(400).json({
          ok: false,
          errorType: outcome.errorType ?? 'A1CompilationError',
          message: outcome.message ?? 'A1 compilation failed.',
          runtime: {
            pythonExecutable: '/usr/bin/python3',
            pythonVersion,
            declaredRuntime: 'Python 3.12.x standard library',
            a1ScriptMatched: true,
            commonScriptMatched: true,
          },
        });
        return;
      }

      const recomputedDigest = computeDiskSha256(outcome.disk);
      const digestVerified = recomputedDigest === outcome.disk.disk_sha256;

      res.json({
        ok: true,
        disk: outcome.disk,
        runtime: {
          pythonExecutable: '/usr/bin/python3',
          pythonVersion,
          declaredRuntime: 'Python 3.12.x standard library',
          a1ScriptSha256: a1Sha,
          commonScriptSha256: commonSha,
          a1ScriptMatched: true,
          commonScriptMatched: true,
          digestVerified,
        },
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        errorType: 'PythonExecutionError',
        message: err instanceof Error ? err.message : String(err),
        runtime: {
          pythonExecutable: '/usr/bin/python3',
          pythonVersion,
          declaredRuntime: 'Python 3.12.x standard library',
        },
      });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MARA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
