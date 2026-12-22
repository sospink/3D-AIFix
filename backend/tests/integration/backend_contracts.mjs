/**
 * Capture/compare existing public API responses across a backend-only refactor.
 * Reads credentials privately; never writes to business records or calls models/chains.
 * Usage: node backend/tests/integration/backend_contracts.mjs capture|compare
 */
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { createHash } from 'node:crypto';

const root = new URL('../../../', import.meta.url);
const env = { ...parseEnv(await readFile(new URL('.env.local', root), 'utf8')), ...process.env };
const base = env.WORKER_API_URL || 'http://127.0.0.1:8080';
const output = new URL('.run/backend-refactor/', root);
await mkdir(output, { recursive: true, mode: 0o700 });
const cookies = new Map();
let csrf;
const existingOnly = process.argv.includes('--existing-records-only');
const exclusions = {};

async function request(path, { method = 'GET', body, form = false, binary = false } = {}) {
  const headers = { Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') };
  if (body) {
    headers['Content-Type'] = form ? 'application/x-www-form-urlencoded' : 'application/json';
    headers[csrf.headerName] = csrf.token;
  }
  const response = await fetch(`${base}${path}`, {
    method, headers,
    body: body ? (form ? new URLSearchParams(body) : JSON.stringify(body)) : undefined,
    redirect: 'manual',
  });
  for (const raw of response.headers.getSetCookie()) {
    const first = raw.split(';', 1)[0], at = first.indexOf('=');
    cookies.set(first.slice(0, at), first.slice(at + 1));
  }
  assert.equal(response.status, 200, `${path}: expected 200, got ${response.status}`);
  if (binary) {
    return createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
  }
  return (await response.json()).data;
}

csrf = await request('/api/v1/auth/csrf');
await request('/api/v1/auth/login', {
  method: 'POST', form: true,
  body: { username: env.APP_ADMIN_USERNAME, password: env.APP_ADMIN_PASSWORD },
});
csrf = await request('/api/v1/auth/csrf');

try {
  const snapshot = {};
  async function capture(path) { return snapshot[path] = await request(path); }
  await capture('/api/v1/auth/session');
  await capture('/api/v1/system/resources');
  await capture('/api/v1/users?page=1&size=100');
  const projects = await capture('/api/v1/projects');
  const chosen = projects.find(p => p.name === '正式闭环验收 90e7bdcaef');
  assert.ok(chosen, 'Existing synthetic baseline project must exist');
  const project = chosen.id;
  await capture(`/api/v1/projects/${project}`);
  await capture(`/api/v1/projects/${project}/members`);
  await capture(`/api/v1/projects/${project}/download-policy`);
  await capture(`/api/v1/jobs?projectId=${project}&page=1&size=100`);
  const assets = await capture(`/api/v1/assets?projectId=${project}&page=1&size=100`);
  for (const asset of assets.items) {
    await capture(`/api/v1/assets/${asset.id}`);
    await capture(`/api/v1/assets/${asset.id}/versions/${asset.currentVersionId}/context`);
    await capture(`/api/v1/assets/${asset.id}/versions/${asset.currentVersionId}/vision-requests`);
  }
  const templateProject = projects.find(p => p.name === '模板与项目归档 · 原UI验收 1206');
  assert.ok(templateProject, 'Existing template fixture project must exist');
  const templatesPath = `/api/v1/projects/${templateProject.id}/repair-templates`;
  const templates = await capture(`${templatesPath}?page=1&size=100`);
  for (const template of templates.items) {
    await capture(`${templatesPath}/${template.id}`);
    await capture(`${templatesPath}/${template.id}/revisions?page=1&size=100`);
  }
  const archives = await capture(`/api/v1/archives?projectId=${project}&page=1&size=100`);
  for (const archive of archives.items) {
    await capture(`/api/v1/archives/${archive.id}`);
    const path = `/api/v1/archives/${archive.id}/manifest`;
    snapshot[path] = await request(path, { binary: true });
  }
  const chainArchive = 'ee9d24d0-eafc-4c04-91ea-65b7969a237f';
  await capture(`/api/v1/archives/${chainArchive}/evidence`);
  for (const suffix of ['manifest', 'evidence/payload']) {
    const path = `/api/v1/archives/${chainArchive}/${suffix}`;
    snapshot[path] = await request(path, { binary: true });
  }
  const mode = process.argv[2];
  const target = new URL('public-contract-baseline.json', output);
  if (mode === 'capture') {
    await writeFile(target, JSON.stringify(snapshot, null, 2), { mode: 0o600, flag: 'wx' });
  } else if (mode === 'compare') {
    // A saved JSON fixture normalizes JavaScript -0 to 0. Compare in that same
    // JSON domain; byte-for-byte frozen material checks use separate SHA-256s.
    const actual = JSON.parse(JSON.stringify(snapshot));
    const expected = JSON.parse(await readFile(target, 'utf8'));
    if (existingOnly) {
      // Explicit post-acceptance mode: newly created isolated test accounts and
      // projects are expected. Every pre-existing row/value must still match.
      const projectsPath = '/api/v1/projects';
      const projectIds = new Set(expected[projectsPath].map(item => item.id));
      exclusions.projects = actual[projectsPath].length - expected[projectsPath].length;
      assert.ok(exclusions.projects >= 0, 'Existing projects must not disappear');
      actual[projectsPath] = actual[projectsPath].filter(item => projectIds.has(item.id));
      const usersPath = '/api/v1/users?page=1&size=100';
      const users = actual[usersPath], before = expected[usersPath];
      assert.ok(Number.isInteger(users.total) && users.total >= before.total,
        'User count must stay an integer and existing users must remain');
      exclusions.users = users.total - before.total;
      const names = new Set(before.items.map(item => item.username));
      users.items = users.items.filter(item => names.has(item.username));
      users.total = before.total;
    }
    const differences = [];
    function compare(a, b, at) {
      if (a === b) return;
      if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object'
          || Array.isArray(a) !== Array.isArray(b)) {
        differences.push(at);
        return;
      }
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (!(key in a) || !(key in b)) differences.push(`${at}.${key}`);
        else compare(a[key], b[key], `${at}.${key}`);
      }
    }
    compare(actual, expected, '$');
    if (differences.length) {
      await writeFile(new URL('public-contract-actual.json', output),
        JSON.stringify(actual, null, 2), { mode: 0o600 });
      await writeFile(new URL('public-contract-compare-report.json', output),
        JSON.stringify({ status:'FAIL', differences }, null, 2), { mode:0o600 });
      throw new Error(`Public contract mismatch at ${differences.length} paths: ${differences.slice(0, 12).join(', ')}`);
    }
  } else {
    throw new Error('Choose capture or compare');
  }
  const report = { status: 'PASS', mode, endpoints: Object.keys(snapshot).length,
    scope: existingOnly ? 'EXISTING_RECORDS_AND_FROZEN_HASHES' : 'STRICT',
    ...(existingOnly ? { newRecordsExcluded: exclusions } : {}),
  };
  const reportName = existingOnly ? 'public-contract-existing-records-report.json' : `public-contract-${mode}-report.json`;
  await writeFile(new URL(reportName, output),
    JSON.stringify(report, null, 2), { mode: 0o600 });
  console.log(JSON.stringify(report));
} finally {
  await fetch(`${base}/api/v1/auth/logout`, {
    method: 'POST',
    headers: {
      Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
      [csrf.headerName]: csrf.token,
    },
  });
}
