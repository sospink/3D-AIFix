/**
 * Verify preserved V9 chain evidence and object hashes after a backend refactor.
 * Never requests/retries evidence or submits a chain transaction. The existing
 * verify endpoint updates local verification metadata after read-only chain IO.
 * Usage: node backend/tests/integration/backend_preservation.mjs <acceptance-report>...
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';

const root = new URL('../../../', import.meta.url);
const env = { ...parseEnv(await readFile(new URL('.env.local', root), 'utf8')), ...process.env };
const baseline = JSON.parse(await readFile(new URL(
  '.run/backend-refactor/public-contract-baseline.json', root), 'utf8'));
const path = Object.keys(baseline).find(key => key.endsWith('/evidence'));
assert.ok(path, 'Capture existing confirmed evidence before the refactor');
const cookies = new Map();
let csrf;

async function request(route, body, binary = false) {
  const headers = { Cookie: [...cookies].map(([k,v]) => `${k}=${v}`).join('; ') };
  if (body) {
    headers[csrf.headerName] = csrf.token;
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(`${env.WORKER_API_URL || 'http://127.0.0.1:8080'}${route}`, {
    method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
  });
  for (const raw of response.headers.getSetCookie()) {
    const value = raw.split(';', 1)[0], at = value.indexOf('=');
    cookies.set(value.slice(0, at), value.slice(at + 1));
  }
  assert.ok([200, 204].includes(response.status), `${route}: HTTP ${response.status}`);
  if (response.status === 204) return null;
  if (binary) return createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
  return (await response.json()).data;
}

csrf = await request('/api/v1/auth/csrf');
const login = await fetch(`${env.WORKER_API_URL || 'http://127.0.0.1:8080'}/api/v1/auth/login`, {
  method: 'POST',
  headers: {
    Cookie: [...cookies].map(([k,v]) => `${k}=${v}`).join('; '),
    [csrf.headerName]: csrf.token,
    'Content-Type': 'application/x-www-form-urlencoded',
  },
  body: new URLSearchParams({ username: env.APP_ADMIN_USERNAME, password: env.APP_ADMIN_PASSWORD }),
});
assert.equal(login.status, 200, 'Local administrator login');
for (const raw of login.headers.getSetCookie()) {
  const value = raw.split(';', 1)[0], at = value.indexOf('=');
  cookies.set(value.slice(0, at), value.slice(at + 1));
}
csrf = await request('/api/v1/auth/csrf');
try {
  const before = baseline[path];
  const current = await request(path);
  assert.equal(current.enabled, true, 'Original blockchain configuration must be restored');
  assert.equal(current.status, 'CONFIRMED');
  for (const field of ['transactionHash','blockNumber','recordedAt','evidenceHash','sourceHash','resultHash']) {
    assert.deepEqual(current[field], before[field], `Preserved ${field}`);
  }
  const verification = await request(`${path}/verify`, {});
  assert.equal(verification.chainStatus, 'MATCH');
  assert.equal(verification.filesStatus, 'MATCH');
  assert.ok(verification.checkedFiles > 0);
  const payloadPath = `${path}/payload`;
  const manifestPath = path.replace(/\/evidence$/, '/manifest');
  assert.equal(await request(payloadPath, undefined, true), baseline[payloadPath]);
  assert.equal(await request(manifestPath, undefined, true), baseline[manifestPath]);
  const cases = [];
  for (const reportPath of process.argv.slice(2)) {
    const report = JSON.parse(await readFile(new URL(reportPath, root), 'utf8'));
    for (const result of report.cases || []) {
      assert.equal(result.status, 'PASS');
      const evidence = await request(`/api/v1/archives/${result.archiveId}/evidence`);
      assert.equal(evidence.status, 'NOT_REQUESTED', 'Test archives must not be backfilled onto chain');
      cases.push({ case: result.case, archiveId: result.archiveId, repair: result.status,
        evidence: evidence.status, sourceReportStatus: report.status });
    }
  }
  assert.deepEqual(new Set(cases.map(item => item.case)), new Set(['lid','holder','paperweight']));
  const report = { status:'PASS', preservedArchiveId: current.archiveId,
    transactionHash:current.transactionHash, blockNumber:current.blockNumber,
    chainStatus:verification.chainStatus, filesStatus:verification.filesStatus,
    checkedFiles:verification.checkedFiles, frozenHashesUnchanged:true,
    newChainTransactionsSubmitted:false, cases };
  await writeFile(new URL('.run/backend-refactor/preservation-report.json', root),
    JSON.stringify(report, null, 2), { mode:0o600 });
  console.log(JSON.stringify(report));
} finally {
  await request('/api/v1/auth/logout', {});
}
