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
const A3_SCRIPT_PATH = path.resolve(MARA_A_DIR, 'a3/a3_evidence_processor.py');
const COMMON_SCRIPT_PATH = path.resolve(MARA_A_DIR, 'common.py');
const MANIFEST_PATH = path.resolve(ROOT_DIR, 'INTEGRATION_MANIFEST.json');
const RUNTIME_A_STORE_ROOT = path.resolve(ROOT_DIR, '.mara_runtime/a_store');

const EXPECTED_A1_SHA256 = 'e77cf5153e32c6f703b3cc162f2011fb32e0df132cbe34de1ff1723dd0313d30';
const EXPECTED_A3_SHA256 = '31f425394060cd7ed4731c56729efbbebd31a1057fe33ca8dba6ae5eb580f503';
const EXPECTED_COMMON_SHA256 = '3a48436ba0197d8a159b3d4ba9e2cc53b4d869cf527dd030c954f39a9fee1939';
const DECLARED_RUNTIME = 'Python 3.12.x standard library';

function resolveConfiguredPythonExecutable(): string | null {
  const candidates = [
    process.env.MARA_PYTHON_312_BIN,
    '/usr/local/bin/python3.12',
    '/opt/python3.12/bin/python3.12',
    '/usr/bin/python3.12',
  ].filter((p): p is string => typeof p === 'string' && p.trim().length > 0);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

interface PythonRuntimeProbe {
  configuredExecutable: string | null;
  sysExecutable: string | null;
  pythonVersion: string | null;
  versionInfo: [number, number, number] | null;
  compatible: boolean;
  error: string | null;
}

const PYTHON_RUNTIME_PROBE_SCRIPT = `
import json, sys
vi = [int(sys.version_info.major), int(sys.version_info.minor), int(sys.version_info.micro)]
print(json.dumps({
    "sysExecutable": sys.executable,
    "versionInfo": vi,
    "pythonVersion": f"Python {vi[0]}.{vi[1]}.{vi[2]}",
    "compatible": (vi[0] == 3 and vi[1] == 12),
}, ensure_ascii=False))
`;

async function probePythonRuntime(): Promise<PythonRuntimeProbe> {
  const configuredExecutable = resolveConfiguredPythonExecutable();
  if (!configuredExecutable) {
    return {
      configuredExecutable: null,
      sysExecutable: null,
      pythonVersion: null,
      versionInfo: null,
      compatible: false,
      error: 'Configured Python 3.12 interpreter was not found (/usr/local/bin/python3.12, /opt/python3.12/bin/python3.12).',
    };
  }

  try {
    const { stdout } = await execFileAsync(configuredExecutable, ['-I', '-B', '-c', PYTHON_RUNTIME_PROBE_SCRIPT]);
    const parsed = JSON.parse(stdout.trim()) as {
      sysExecutable?: string;
      versionInfo?: [number, number, number];
      pythonVersion?: string;
      compatible?: boolean;
    };
    const versionInfo =
      Array.isArray(parsed.versionInfo) && parsed.versionInfo.length >= 3
        ? ([Number(parsed.versionInfo[0]), Number(parsed.versionInfo[1]), Number(parsed.versionInfo[2])] as [
            number,
            number,
            number,
          ])
        : null;
    const compatible = Boolean(versionInfo && versionInfo[0] === 3 && versionInfo[1] === 12);
    const sysExecutable = typeof parsed.sysExecutable === 'string' ? parsed.sysExecutable : configuredExecutable;
    const pythonVersion =
      typeof parsed.pythonVersion === 'string'
        ? parsed.pythonVersion
        : versionInfo
        ? `Python ${versionInfo[0]}.${versionInfo[1]}.${versionInfo[2]}`
        : null;

    return {
      configuredExecutable,
      sysExecutable,
      pythonVersion,
      versionInfo,
      compatible,
      error: compatible
        ? null
        : `Incompatible Python runtime: expected Python 3.12.x, got ${pythonVersion ?? 'unknown'} (${sysExecutable})`,
    };
  } catch (err) {
    return {
      configuredExecutable,
      sysExecutable: null,
      pythonVersion: null,
      versionInfo: null,
      compatible: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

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

const PYTHON_BRIDGE_SCRIPT = `
import json
import sys
from pathlib import Path

if sys.version_info[:2] != (3, 12):
    raise RuntimeError(
        f"Incompatible Python runtime: expected Python 3.12.x, got {sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro} ({sys.executable})"
    )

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

function runPythonA1(
  pythonExecutable: string,
  payload: {
    search_params: unknown;
    disk_id?: string;
    cartridge_id?: string;
    payload_id?: string;
    assigned_agent_id?: string | null;
  }
): Promise<{
  ok: boolean;
  disk?: Record<string, unknown>;
  errorType?: string;
  message?: string;
}> {
  return new Promise((resolve, reject) => {
    const proc = spawn(pythonExecutable, ['-I', '-B', '-c', PYTHON_BRIDGE_SCRIPT], {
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

const PYTHON_A3_STATUS_SCRIPT = `
import json
import sys

vi = [int(sys.version_info.major), int(sys.version_info.minor), int(sys.version_info.micro)]
if (vi[0], vi[1]) != (3, 12):
    print(json.dumps({
        "ok": False,
        "runtimeCompatible": False,
        "runtimeError": f"Incompatible Python runtime: expected Python 3.12.x, got Python {vi[0]}.{vi[1]}.{vi[2]} ({sys.executable})",
        "sysExecutable": sys.executable,
        "pythonVersion": f"Python {vi[0]}.{vi[1]}.{vi[2]}",
        "pythonVersionInfo": vi,
        "defaultScoutNamespaceUuidAvailable": False,
        "defaultScoutNamespaceUuid": None,
        "exportsVerified": False,
    }, ensure_ascii=False))
    sys.exit(0)

req = json.loads(sys.stdin.read())
mara_a_dir = req["mara_a_dir"]
if mara_a_dir not in sys.path:
    sys.path.insert(0, mara_a_dir)

from common import DEFAULT_SCOUT_NAMESPACE_UUID
from a3.a3_evidence_processor import (
    ScoutArtifactStore,
    adapt_manual_submission_to_prepared_intake,
    process_a3,
)

print(json.dumps({
    "ok": True,
    "runtimeCompatible": True,
    "runtimeError": None,
    "sysExecutable": sys.executable,
    "defaultScoutNamespaceUuidAvailable": bool(DEFAULT_SCOUT_NAMESPACE_UUID),
    "defaultScoutNamespaceUuid": DEFAULT_SCOUT_NAMESPACE_UUID,
    "pythonVersion": f"Python {vi[0]}.{vi[1]}.{vi[2]}",
    "pythonVersionInfo": vi,
    "exportsVerified": all([
        callable(adapt_manual_submission_to_prepared_intake),
        callable(process_a3),
        ScoutArtifactStore is not None,
    ]),
}, ensure_ascii=False))
`;

const PYTHON_A3_MANUAL_BRIDGE_SCRIPT = `
import json
import sys
from pathlib import Path

vi = [int(sys.version_info.major), int(sys.version_info.minor), int(sys.version_info.micro)]
if (vi[0], vi[1]) != (3, 12):
    print(json.dumps({
        "ok": False,
        "errorType": "IncompatiblePythonRuntime",
        "message": f"Incompatible Python runtime: expected Python 3.12.x, got Python {vi[0]}.{vi[1]}.{vi[2]} ({sys.executable})",
    }, ensure_ascii=False))
    sys.exit(0)

req = json.loads(sys.stdin.read())
mara_a_dir = req["mara_a_dir"]
if mara_a_dir not in sys.path:
    sys.path.insert(0, mara_a_dir)

from common import DEFAULT_SCOUT_NAMESPACE_UUID
from a3.a3_evidence_processor import (
    A3ProcessingError,
    MissingNamespaceError,
    ScoutArtifactStore,
    UnauthorizedWriterError,
    adapt_manual_submission_to_prepared_intake,
    process_a3,
)

try:
    store_path = Path(req["store_dir"]).resolve()
    store = ScoutArtifactStore(store_path)

    prior_a3_ref = req.get("prior_a3_ref")
    if prior_a3_ref is not None:
        prior_receipt = store.get_artifact(prior_a3_ref)
        intake_ref = req.get("intake_ref") or prior_receipt["a2_intake_ref"]
    else:
        intake_ref = adapt_manual_submission_to_prepared_intake(
            store,
            raw_posting=req.get("raw_posting"),
            submission_id=req.get("submission_id"),
            run_id=req.get("run_id"),
            company=req.get("company"),
            title=req.get("title"),
            source_url=req.get("source_url"),
            location=req.get("location"),
            pay=req.get("pay"),
        )

    operation_id = req.get("operation_id")
    if not isinstance(operation_id, str) or not operation_id.strip():
        raise A3ProcessingError("operation_id is required")

    a3_result = process_a3(
        store,
        intake_ref,
        namespace_uuid=DEFAULT_SCOUT_NAMESPACE_UUID,
        operation_id=operation_id,
        prior_a3_ref=prior_a3_ref,
        producer_actor_id="operator-manual-ingress",
    )

    intake = store.get_artifact(intake_ref)
    raw_submission = store.get_artifact(intake["raw_submission_ref"])
    sidecar_lookup = store.resolve_sidecar_url(a3_result["sidecar_url"])
    sidecar = sidecar_lookup["data"]
    envelope = store.get_artifact(a3_result["envelope_ref"])

    print(json.dumps({
        "ok": True,
        "runtime": {
            "sysExecutable": sys.executable,
            "versionInfo": vi,
            "pythonVersion": f"Python {vi[0]}.{vi[1]}.{vi[2]}",
        },
        "store_dir": req["store_dir_rel"],
        "intake_ref": intake_ref,
        "intake": intake,
        "raw_submission": raw_submission,
        "a3_result": a3_result,
        "sidecar": sidecar,
        "envelope": envelope,
    }, ensure_ascii=False))
except (A3ProcessingError, UnauthorizedWriterError, MissingNamespaceError) as exc:
    print(json.dumps({
        "ok": False,
        "errorType": type(exc).__name__,
        "message": str(exc),
    }, ensure_ascii=False))
except Exception as exc:
    print(json.dumps({
        "ok": False,
        "errorType": type(exc).__name__,
        "message": str(exc),
    }, ensure_ascii=False))
`;

function resolveSafeStoreDir(requestedStoreDir?: unknown): { absPath: string; relPath: string } {
  fs.mkdirSync(RUNTIME_A_STORE_ROOT, { recursive: true });
  if (typeof requestedStoreDir === 'string' && requestedStoreDir.trim().length > 0) {
    const candidate = path.resolve(ROOT_DIR, requestedStoreDir.trim());
    if (!candidate.startsWith(RUNTIME_A_STORE_ROOT + path.sep)) {
      throw new Error('store_dir must reside inside .mara_runtime/a_store');
    }
    return {
      absPath: candidate,
      relPath: path.relative(ROOT_DIR, candidate),
    };
  }
  const slug = `manual-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const absPath = path.join(RUNTIME_A_STORE_ROOT, slug);
  return {
    absPath,
    relPath: path.relative(ROOT_DIR, absPath),
  };
}

function validateStoreRefPath(ref: unknown, storeAbsPath: string, label: string): Record<string, unknown> | null {
  if (ref === null || ref === undefined) return null;
  if (typeof ref !== 'object' || Array.isArray(ref)) {
    throw new Error(`${label} must be an artifact reference object`);
  }
  const refObj = ref as Record<string, unknown>;
  if (typeof refObj.path !== 'string' || !refObj.path.trim()) {
    throw new Error(`${label}.path must be a non-empty string`);
  }
  const resolved = path.resolve(ROOT_DIR, refObj.path);
  if (!resolved.startsWith(storeAbsPath + path.sep)) {
    throw new Error(`${label}.path must reside inside the active ScoutArtifactStore directory`);
  }
  return refObj;
}

function runPythonJson(
  pythonExecutable: string,
  script: string,
  stdinPayload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const proc = spawn(pythonExecutable, ['-I', '-B', '-c', script], {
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
        resolve(JSON.parse(stdout.trim()) as Record<string, unknown>);
      } catch (err) {
        reject(new Error(`Invalid JSON from A3 Python process: ${err instanceof Error ? err.message : String(err)}`));
      }
    });

    proc.stdin.write(JSON.stringify(stdinPayload));
    proc.stdin.end();
  });
}

const A4_SCRIPT_PATH = path.resolve(MARA_A_DIR, 'a4/a4_integrity_freeze.py');
const EXPECTED_A4_SHA256 = 'fffffe5b4e09a346f64163541c578011b5455f68dc90a19d27ebba0cba36f6e8';

const PYTHON_A4_BRIDGE_SCRIPT = `
import json, re, sys
from pathlib import Path

if sys.version_info[:2] != (3, 12):
    print(json.dumps({"ok": False, "status": "RUNTIME_UNAVAILABLE"}))
    raise SystemExit(0)

req = json.load(sys.stdin)
sys.path.insert(0, req["mara_a_dir"])
from common import canonical_json_sha256, utc_now_iso
from a3.a3_evidence_processor import ScoutArtifactStore
from a4.a4_integrity_freeze import verify_and_freeze

root = Path(req["store_dir"])

def confined(target, base):
    target = Path(target)
    if not target.resolve().is_relative_to(base) or target.absolute() != target.resolve():
        raise ValueError("Artifact path is outside the permitted local store")
    return target

class ConfinedStore(ScoutArtifactStore):
    def get_artifact(self, ref):
        area = root / "artifacts"
        confined(ref["path"], area)
        data = super().get_artifact(ref)
        if canonical_json_sha256(data, exclude_top_key="artifact_sha256") != ref.get("sha256"):
            raise ValueError("Persisted artifact SHA-256 mismatch")
        return data

    def put_artifact(self, artifact_id, data):
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,256}", artifact_id):
            raise ValueError("Invalid frozen artifact identifier")
        confined(root / "artifacts" / (artifact_id + ".json"), root / "artifacts")
        return super().put_artifact(artifact_id, data)

    def resolve_sidecar_url(self, url, now_utc=None):
        if not isinstance(url, str) or not re.fullmatch(r"sidecar://SC-[A-Za-z0-9_-]+", url):
            raise ValueError("Invalid sidecar reference")
        name = url.split("://", 1)[1] + ".json"
        for folder in ("sidecars_active", "sidecars_archive"):
            confined(root / folder / name, root / folder)
        return super().resolve_sidecar_url(url, now_utc)

try:
    for folder in ("artifacts", "ledger", "sidecars_active", "sidecars_archive"):
        confined(root / folder, root)
    store = ConfinedStore(root)
    intake = store.get_artifact(req["intake_ref"])
    if intake.get("ingress_mode") != "OPERATOR_SUPPLIED_TEXT":
        raise ValueError("A4 requires OPERATOR_SUPPLIED_TEXT intake")
    prior = req["a3_result"]
    receipt = store.get_artifact(prior["a3_receipt_ref"])
    if receipt != prior["a3_receipt"] or receipt.get("a2_intake_ref") != req["intake_ref"]:
        raise ValueError("A3 receipt does not match its persisted approved input")
    envelope = store.get_artifact(prior["envelope_ref"])
    envelope_snapshot = {**envelope, "receipt_refs": []}
    if (envelope.get("receipt_refs") != [prior["a3_receipt_ref"]]
            or canonical_json_sha256(envelope_snapshot) != receipt.get("envelope_snapshot_sha256")):
        raise ValueError("A3 envelope does not match its committed receipt")
    result = verify_and_freeze(store, req.get("a1_disk"), req["intake_ref"], prior)
    if result["status"] == "READY_FOR_A5":
        sub = store.get_artifact(result["a4_submission_ref"])
        frozen = store.get_artifact(sub["frozen_envelope_ref"])
        sidecar = store.resolve_sidecar_url(sub["sidecar_url"])["data"]
        print(json.dumps({"ok": True, "a4_result": result, "frozen_envelope": frozen, "sidecar": sidecar, "store_dir": req["store_dir_rel"]}, ensure_ascii=False))
    else:
        print(json.dumps({"ok": False, "status": "BLOCKED", "a4_result": result}, ensure_ascii=False))
except (ValueError, OSError, KeyError, TypeError, AttributeError) as exc:
    result = {"status": "BLOCKED", "a4_submission_ref": None, "blocked_receipt": {
        "stage": "A4", "status": "BLOCKED", "failed_checks": [str(exc)], "timestamp": utc_now_iso()
    }}
    print(json.dumps({"ok": False, "status": "BLOCKED", "a4_result": result}, ensure_ascii=False))
`;

async function getA4Status() {
  const runtime = await probePythonRuntime();
  const sourceIntegrity = [
    [A4_SCRIPT_PATH, EXPECTED_A4_SHA256],
    [A3_SCRIPT_PATH, EXPECTED_A3_SHA256],
    [COMMON_SCRIPT_PATH, EXPECTED_COMMON_SHA256],
  ].map(([file, expected]) => {
    const sha256 = fileSha256(file);
    return { path: path.relative(ROOT_DIR, file), sha256, matched: sha256 === expected };
  });
  return {
    ok: runtime.compatible && sourceIntegrity.every((s) => s.matched),
    pythonExecutable: runtime.sysExecutable,
    pythonVersion: runtime.pythonVersion,
    runtimeCompatible: runtime.compatible,
    runtimeError: runtime.error,
    sourceIntegrity,
    upstreamChamber: { A3: 'Required (OPERATOR_SUPPLIED_TEXT)' },
    downstreamChamber: { A5: 'Not connected' },
  };
}

const UPSTAIRS_REPO = 'digital-Alchemy-mcmg/mara-upstairs-store';
const UPSTAIRS_BRIDGE = `import runpy
runpy.run_path('Mara/A/upstairs_store.py', run_name='__main__')`;
const pendingSidecars = new Map<string, { uri: string; content: string; expiresAt: number }>();

function tokenPresent() {
  return Boolean(process.env.MARA_UPSTAIRS_TOKEN?.trim());
}

function stageA3ForCheckIn(outcome: Record<string, unknown>, storeDir: string): string | null {
  const result = outcome.a3_result as { sidecar_url?: unknown } | undefined;
  const uri = result?.sidecar_url;
  if (typeof uri !== 'string' || !/^sidecar:\/\/SC-[A-Za-z0-9-]{1,100}$/.test(uri)) return null;
  try {
    const sidecarDir = path.join(storeDir, 'sidecars_active');
    const localFile = path.join(sidecarDir, uri.slice('sidecar://'.length) + '.json');
    const resolved = fs.realpathSync(localFile);
    if (resolved !== localFile || !fs.statSync(resolved).isFile() || fs.statSync(resolved).size > 1_000_000) return null;
    const bytes = fs.readFileSync(resolved);
    const sidecar = outcome.sidecar as { expires_at_utc?: string } | undefined;
    const expiresAt = Date.parse(sidecar?.expires_at_utc ?? '');
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;
    for (const [key, entry] of pendingSidecars) if (entry.expiresAt <= Date.now()) pendingSidecars.delete(key);
    if (pendingSidecars.size >= 64) pendingSidecars.delete(pendingSidecars.keys().next().value!);
    const checkInKey = crypto.randomUUID();
    pendingSidecars.set(checkInKey, { uri, content: bytes.toString('base64'), expiresAt });
    return checkInKey;
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/chambers/a1/status', async (_req, res) => {
    const runtimeProbe = await probePythonRuntime();
    const a1Sha = fileSha256(A1_SCRIPT_PATH);
    const commonSha = fileSha256(COMMON_SCRIPT_PATH);

    res.json({
      modulePresent: fs.existsSync(A1_SCRIPT_PATH) && fs.existsSync(COMMON_SCRIPT_PATH),
      manifestPresent: fs.existsSync(MANIFEST_PATH),
      pythonExecutable: runtimeProbe.sysExecutable,
      pythonVersion: runtimeProbe.pythonVersion,
      pythonVersionInfo: runtimeProbe.versionInfo,
      runtimeCompatible: runtimeProbe.compatible,
      runtimeError: runtimeProbe.error,
      declaredRuntime: DECLARED_RUNTIME,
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
    const runtimeProbe = await probePythonRuntime();

    if (!fs.existsSync(A1_SCRIPT_PATH) || !fs.existsSync(COMMON_SCRIPT_PATH)) {
      res.status(503).json({
        ok: false,
        errorType: 'MissingModuleSource',
        message: 'Reconstructed A1 Python files were not found on disk.',
        runtime: { pythonVersion: runtimeProbe.pythonVersion, declaredRuntime: DECLARED_RUNTIME },
      });
      return;
    }

    if (a1Sha !== EXPECTED_A1_SHA256 || commonSha !== EXPECTED_COMMON_SHA256) {
      res.status(500).json({
        ok: false,
        errorType: 'SourceIntegrityMismatch',
        message: 'A1 Python source SHA-256 mismatch against INTEGRATION_MANIFEST.json.',
        runtime: { pythonVersion: runtimeProbe.pythonVersion, declaredRuntime: DECLARED_RUNTIME, a1Sha, commonSha },
      });
      return;
    }

    if (!runtimeProbe.compatible || !runtimeProbe.configuredExecutable) {
      res.status(503).json({
        ok: false,
        errorType: runtimeProbe.pythonVersion ? 'IncompatiblePythonRuntime' : 'RuntimeUnavailable',
        message: runtimeProbe.error ?? 'Python 3.12 interpreter is unavailable.',
        runtime: {
          pythonExecutable: runtimeProbe.sysExecutable,
          pythonVersion: runtimeProbe.pythonVersion,
          pythonVersionInfo: runtimeProbe.versionInfo,
          declaredRuntime: DECLARED_RUNTIME,
        },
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
      const outcome = await runPythonA1(runtimeProbe.configuredExecutable, {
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
            pythonExecutable: runtimeProbe.sysExecutable,
            pythonVersion: runtimeProbe.pythonVersion,
            pythonVersionInfo: runtimeProbe.versionInfo,
            declaredRuntime: DECLARED_RUNTIME,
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
          pythonExecutable: runtimeProbe.sysExecutable,
          pythonVersion: runtimeProbe.pythonVersion,
          pythonVersionInfo: runtimeProbe.versionInfo,
          declaredRuntime: DECLARED_RUNTIME,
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
          pythonExecutable: runtimeProbe.sysExecutable,
          pythonVersion: runtimeProbe.pythonVersion,
          pythonVersionInfo: runtimeProbe.versionInfo,
          declaredRuntime: DECLARED_RUNTIME,
        },
      });
    }
  });

  app.get('/api/chambers/a3/status', async (_req, res) => {
    const runtimeProbe = await probePythonRuntime();
    const a3Sha = fileSha256(A3_SCRIPT_PATH);
    const commonSha = fileSha256(COMMON_SCRIPT_PATH);
    const modulePresent = fs.existsSync(A3_SCRIPT_PATH) && fs.existsSync(COMMON_SCRIPT_PATH);
    const a3ScriptMatched = a3Sha === EXPECTED_A3_SHA256;
    const commonScriptMatched = commonSha === EXPECTED_COMMON_SHA256;

    let defaultScoutNamespaceUuidAvailable = false;
    let defaultScoutNamespaceUuid: string | null = null;
    let exportsVerified = false;
    let pythonExecutable: string | null = runtimeProbe.sysExecutable;
    let pythonVersion: string | null = runtimeProbe.pythonVersion;
    let pythonVersionInfo: [number, number, number] | null = runtimeProbe.versionInfo;
    let runtimeCompatible = runtimeProbe.compatible;
    let runtimeError: string | null = runtimeProbe.error;

    if (modulePresent && a3ScriptMatched && commonScriptMatched && runtimeProbe.configuredExecutable) {
      try {
        const probe = await runPythonJson(runtimeProbe.configuredExecutable, PYTHON_A3_STATUS_SCRIPT, {
          mara_a_dir: MARA_A_DIR,
        });
        if (typeof probe.sysExecutable === 'string') {
          pythonExecutable = probe.sysExecutable;
        }
        if (typeof probe.pythonVersion === 'string') {
          pythonVersion = probe.pythonVersion;
        }
        if (Array.isArray(probe.pythonVersionInfo) && probe.pythonVersionInfo.length >= 3) {
          pythonVersionInfo = [
            Number(probe.pythonVersionInfo[0]),
            Number(probe.pythonVersionInfo[1]),
            Number(probe.pythonVersionInfo[2]),
          ];
        }
        runtimeCompatible = Boolean(probe.runtimeCompatible);
        runtimeError = typeof probe.runtimeError === 'string' ? probe.runtimeError : null;
        defaultScoutNamespaceUuidAvailable = Boolean(probe.defaultScoutNamespaceUuidAvailable);
        defaultScoutNamespaceUuid =
          typeof probe.defaultScoutNamespaceUuid === 'string'
            ? probe.defaultScoutNamespaceUuid
            : null;
        exportsVerified = Boolean(probe.exportsVerified);
      } catch (err) {
        defaultScoutNamespaceUuidAvailable = false;
        exportsVerified = false;
        runtimeCompatible = false;
        runtimeError = err instanceof Error ? err.message : String(err);
      }
    }

    const ok =
      modulePresent &&
      a3ScriptMatched &&
      commonScriptMatched &&
      runtimeCompatible &&
      Boolean(pythonExecutable) &&
      Boolean(pythonVersion) &&
      defaultScoutNamespaceUuidAvailable &&
      exportsVerified;

    res.json({
      ok,
      modulePresent,
      pythonExecutable,
      pythonVersion,
      pythonVersionInfo,
      runtimeCompatible,
      runtimeError,
      declaredRuntime: DECLARED_RUNTIME,
      defaultScoutNamespaceUuidAvailable,
      defaultScoutNamespaceUuid,
      sourceIntegrity: {
        a3ScriptPath: 'Mara/A/a3/a3_evidence_processor.py',
        a3ScriptSha256: a3Sha,
        a3ScriptMatched,
        commonScriptPath: 'Mara/A/common.py',
        commonScriptSha256: commonSha,
        commonScriptMatched,
      },
      upstreamChambers: {
        A1: 'Disconnected (Manual Ingress)',
        A2: 'Disconnected (Manual Ingress)',
      },
      downstreamChamber: {
        A4: 'Integrity freeze requires approved A3 and verified A4 preflight',
      },
    });
  });

  app.get('/api/upstairs/status', (_req, res) => {
    const present = tokenPresent();
    res.set('Cache-Control', 'no-store').json({ storeRepo: UPSTAIRS_REPO,
      sharedStatus: present ? 'NOT_VERIFIED' : 'UNAVAILABLE',
      errorCode: present ? null : 'UPSTAIRS_DISCONNECTED', tokenPresent: present });
  });

  app.post('/api/chambers/a3/checkin-upstairs', async (req, res) => {
    const failure = { ok: false, errorCode: 'UPSTAIRS_DISCONNECTED', sharedStatus: 'UNAVAILABLE',
      checkedInShared: false, readBackVerified: false, storeRepo: UPSTAIRS_REPO };
    res.set('Cache-Control', 'no-store');
    if (!req.is('application/json')) {
      res.status(415).json(failure);
      return;
    }
    const runtime = await probePythonRuntime();
    if (!runtime.compatible || !runtime.configuredExecutable) {
      res.status(503).json({ ...failure, errorType: 'IncompatiblePythonRuntime' });
      return;
    }
    const runtimeInfo = { pythonExecutable: runtime.sysExecutable, pythonVersion: runtime.pythonVersion };
    const key = req.body?.checkInKey;
    const staged = typeof key === 'string' ? pendingSidecars.get(key) : undefined;
    if (!staged || staged.expiresAt <= Date.now()) {
      res.status(tokenPresent() ? 409 : 503).json({ ...failure, runtime: runtimeInfo });
      return;
    }
    // Consume before dispatch: an approval capability can never upload twice.
    pendingSidecars.delete(key);
    try {
      const receipt = await runPythonJson(runtime.configuredExecutable, UPSTAIRS_BRIDGE, {
        sidecarUri: staged.uri, content: staged.content,
      });
      if (receipt.ok === true && receipt.checkedInShared === true && receipt.readBackVerified === true &&
          receipt.sharedLibraryPersisted === true) {
        res.json({ ...receipt, runtime: runtimeInfo });
      } else if (receipt.errorCode === 'READBACK_MISMATCH') {
        res.status(409).json({ ...failure, errorCode: 'READBACK_MISMATCH', runtime: runtimeInfo });
      } else {
        res.status(503).json({ ...failure, runtime: runtimeInfo });
      }
    } catch {
      res.status(503).json({ ...failure, runtime: runtimeInfo });
    }
  });

  app.post('/api/chambers/a3/manual-submit', async (req, res) => {
    const a3Sha = fileSha256(A3_SCRIPT_PATH);
    const commonSha = fileSha256(COMMON_SCRIPT_PATH);
    const runtimeProbe = await probePythonRuntime();

    if (!fs.existsSync(A3_SCRIPT_PATH) || !fs.existsSync(COMMON_SCRIPT_PATH)) {
      res.status(503).json({
        ok: false,
        errorType: 'MissingModuleSource',
        message: 'Reconstructed A3 Python files were not found on disk.',
      });
      return;
    }

    if (a3Sha !== EXPECTED_A3_SHA256 || commonSha !== EXPECTED_COMMON_SHA256) {
      res.status(500).json({
        ok: false,
        errorType: 'SourceIntegrityMismatch',
        message: 'A3 or common Python source SHA-256 mismatch.',
      });
      return;
    }

    if (!runtimeProbe.compatible || !runtimeProbe.configuredExecutable) {
      res.status(503).json({
        ok: false,
        errorType: runtimeProbe.pythonVersion ? 'IncompatiblePythonRuntime' : 'RuntimeUnavailable',
        message: runtimeProbe.error ?? 'Python 3.12 interpreter is unavailable.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      raw_posting?: unknown;
      company?: unknown;
      title?: unknown;
      location?: unknown;
      pay?: unknown;
      source_url?: unknown;
      run_id?: unknown;
      submission_id?: unknown;
      operation_id?: unknown;
      prior_a3_ref?: unknown;
      intake_ref?: unknown;
      store_dir?: unknown;
    };

    let resolvedStore: { absPath: string; relPath: string };
    let priorA3Ref: Record<string, unknown> | null = null;
    let intakeRef: Record<string, unknown> | null = null;

    try {
      resolvedStore = resolveSafeStoreDir(body.store_dir);
      priorA3Ref = validateStoreRefPath(body.prior_a3_ref, resolvedStore.absPath, 'prior_a3_ref');
      intakeRef = validateStoreRefPath(body.intake_ref, resolvedStore.absPath, 'intake_ref');
    } catch (err) {
      res.status(400).json({
        ok: false,
        errorType: 'A3ProcessingError',
        message: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    const operationId =
      typeof body.operation_id === 'string' && body.operation_id.trim().length > 0
        ? body.operation_id.trim()
        : `OP-MAN-${crypto.randomUUID().slice(0, 8)}`;

    try {
      const outcome = await runPythonJson(
        runtimeProbe.configuredExecutable,
        PYTHON_A3_MANUAL_BRIDGE_SCRIPT,
        {
          mara_a_dir: MARA_A_DIR,
          store_dir: resolvedStore.absPath,
          store_dir_rel: resolvedStore.relPath,
          raw_posting: body.raw_posting ?? null,
          company: body.company ?? null,
          title: body.title ?? null,
          location: body.location ?? null,
          pay: body.pay ?? null,
          source_url: body.source_url ?? null,
          run_id: body.run_id ?? null,
          submission_id: body.submission_id ?? null,
          operation_id: operationId,
          prior_a3_ref: priorA3Ref,
          intake_ref: intakeRef,
        }
      );

      if (!outcome.ok) {
        const statusCode =
          outcome.errorType === 'IncompatiblePythonRuntime' ? 503 : 400;
        res.status(statusCode).json({
          ok: false,
          errorType: typeof outcome.errorType === 'string' ? outcome.errorType : 'A3ProcessingError',
          message: typeof outcome.message === 'string' ? outcome.message : 'A3 manual submission failed.',
        });
        return;
      }

      res.json({ ...outcome, checkInKey: stageA3ForCheckIn(outcome, resolvedStore.absPath) });
    } catch (err) {
      res.status(500).json({
        ok: false,
        errorType: 'PythonExecutionError',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.get('/api/chambers/a4/status', async (_req, res) => {
    const status = await getA4Status();
    res.status(status.ok ? 200 : 503).json(status);
  });

  app.post('/api/chambers/a4/freeze', async (req, res) => {
    const body = req.body ?? {};
    const isRecord = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x);
    if (typeof body.store_dir !== 'string' || !body.store_dir.trim() ||
        !isRecord(body.intake_ref) || !isRecord(body.a3_result)) {
      res.status(400).json({ ok: false, message: 'store_dir, intake_ref and a3_result are required.' });
      return;
    }
    let store: { absPath: string; relPath: string };
    try {
      store = resolveSafeStoreDir(body.store_dir);
      if (!fs.statSync(store.absPath).isDirectory() || fs.realpathSync(store.absPath) !== store.absPath) {
        throw new Error('A4 requires a persisted, non-symlink local Scout store.');
      }
    } catch {
      res.status(400).json({ ok: false, message: 'A4 requires an existing local Scout store.' });
      return;
    }
    const status = await getA4Status();
    if (!status.ok || !status.pythonExecutable) {
      res.status(503).json({ ...status, ok: false, message: 'A4 source or Python 3.12 verification unavailable.' });
      return;
    }
    try {
      const outcome = await runPythonJson(status.pythonExecutable, PYTHON_A4_BRIDGE_SCRIPT, {
        mara_a_dir: MARA_A_DIR, store_dir: store.absPath, store_dir_rel: store.relPath,
        intake_ref: body.intake_ref, a3_result: body.a3_result, a1_disk: body.a1_disk ?? null,
      });
      res.status(outcome.ok ? 200 : outcome.status === 'RUNTIME_UNAVAILABLE' ? 503 : 409).json(outcome);
    } catch {
      res.status(500).json({ ok: false, message: 'A4 Python bridge failed without a verification receipt.' });
    }
  });

  const a5Pins = [
    ['Mara/A/a5/a5_independent_disposition.py', '6f3d6af02b87885a304e1e1c27e6ee355e2d0cbde134cd8b460d2f84cd536e76'],
    ['Mara/A/a5/Before_Gate/before_gate.py', 'b43212e4fb34b206d8d0ef538c4c038f345f6c5dbcbcd859549da178c0ba9ce4'],
    ['Mara/A/a4/a4_integrity_freeze.py', EXPECTED_A4_SHA256],
    ['Mara/A/a3/a3_evidence_processor.py', EXPECTED_A3_SHA256],
    ['Mara/A/common.py', EXPECTED_COMMON_SHA256],
    ['Mara/A/upstairs_store.py', 'ff43be7d4e61a098af304a982d469f61155e81c829cbebaad5d35baa49c6b400'],
  ];
  const fixtureReview = process.env.MARA_A5_SYNTHETIC_REVIEW === '1';
  async function a5Status() {
    const runtime = await probePythonRuntime();
    const sourceIntegrity = a5Pins.map(([file, expected]) => {
      const sha256 = fileSha256(path.resolve(ROOT_DIR, file));
      return { path: file, sha256, matched: sha256 === expected };
    });
    return { ok: runtime.compatible && sourceIntegrity.every((item) => item.matched),
      pythonExecutable: runtime.sysExecutable, pythonVersion: runtime.pythonVersion, runtimeCompatible: runtime.compatible,
      sourceIntegrity, fixtureReview, reviewerIdentity: 'NOT_CONNECTED', downstreamChamber: { B1: 'Not connected' } };
  }
  app.get('/api/chambers/a5/status', async (_req, res) => {
    const status = await a5Status();
    res.status(status.ok ? 200 : 503).json(status);
  });
  for (const action of ['prepare', 'dispose'] as const) {
    app.post('/api/chambers/a5/' + action, async (req, res) => {
      const body = req.body ?? {};
      const isRecord = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x);
      if (typeof body.store_dir !== 'string' || !body.store_dir.trim() || !isRecord(body.a4_submission_ref) ||
          (action === 'dispose' && (!isRecord(body.inspection_request_ref) ||
            typeof body.reviewer_actor_id !== 'string' || !body.reviewer_actor_id.trim() ||
            !Array.isArray(body.decisions) || !body.decisions.every(isRecord)))) {
        res.status(400).json({ ok: false, errors: ['Missing or invalid A5 input.'] }); return;
      }
      if (action === 'dispose' && body.promote_to_b === true &&
          (typeof body.candidate_id !== 'string' || !body.candidate_id.trim() ||
            !Array.isArray(body.requirements_taxonomy) || !body.requirements_taxonomy.length || !body.requirements_taxonomy.every(isRecord))) {
        res.status(400).json({ ok: false, errors: ['Local promotion requires operator-supplied candidate ID and taxonomy.'] }); return;
      }
      let store: { absPath: string; relPath: string };
      try {
        store = resolveSafeStoreDir(body.store_dir);
        if (!fs.statSync(store.absPath).isDirectory() || fs.realpathSync(store.absPath) !== store.absPath) throw new Error();
      } catch {
        res.status(400).json({ ok: false, errors: ['A5 requires an existing non-symlink Scout store.'] }); return;
      }
      const status = await a5Status();
      if (!status.ok || !status.pythonExecutable) { res.status(503).json({ ...status, errors: ['A5 runtime or pinned source unavailable.'] }); return; }
      if (action === 'dispose' && !fixtureReview) {
        res.status(409).json({ ok: false, status: 'BLOCKED', errors: ['Authenticated A5 reviewer identity is not connected.'] }); return;
      }
      try {
        const out = await runPythonJson(status.pythonExecutable, "import runpy; runpy.run_path('Mara/A/a5_bridge.py', run_name='__main__')", {
          action, store_dir: store.absPath, a4_submission_ref: body.a4_submission_ref,
          inspection_request_ref: body.inspection_request_ref, reviewer_actor_id: body.reviewer_actor_id?.trim(),
          authenticated: fixtureReview && body.authenticated === true, decisions: body.decisions,
          promote_to_b: body.promote_to_b === true, requirements_taxonomy: body.requirements_taxonomy, candidate_id: body.candidate_id,
        });
        res.status(out.ok ? 200 : out.status === 'RUNTIME_UNAVAILABLE' ? 503 : 409).json({ ...out,
          independentReviewerVerified: false, reviewerAuthMode: 'SYNTHETIC_SELF_ASSERTED_LOCAL_ONLY' });
      } catch {
        res.status(500).json({ ok: false, errors: ['A5 Python bridge failed without a verification receipt.'] });
      }
    });
  }
  // Local fixture approvals can never authorize an external write.
  app.post('/api/chambers/a5/checkin-upstairs', (_req, res) => {
    res.status(503).json({ ok: false, errorCode: 'UPSTAIRS_DISCONNECTED', sharedStatus: 'UNAVAILABLE',
      checkedInShared: false, readBackVerified: false, storeRepo: UPSTAIRS_REPO,
      independentReviewerVerified: false, reviewerAuthMode: 'SYNTHETIC_SELF_ASSERTED_LOCAL_ONLY' });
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
