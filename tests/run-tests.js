// Local tests for Smart Work Log (template): period slicing, overwrite guard,
// sync payload shape, and push behavior with a mocked fetch.
// Run: node tests/run-tests.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const appJs = scripts.sort((a, b) => b.length - a.length)[0];

// ---- browser stubs ----
const store = new Map();
const localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
function stubEl() {
  return {
    addEventListener() {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    style: {}, value: '', textContent: '', innerHTML: '', checked: false, disabled: false,
    appendChild() {}, click() {}, reset() {}, remove() {}, querySelectorAll: () => [], options: [],
  };
}
const elCache = new Map();
const documentStub = {
  getElementById: (id) => {
    if (!elCache.has(id)) {
      const el = stubEl();
      if (id === 'authEmail') el.value = 'user@example.com';
      if (id === 'authPassword') el.value = 'test-password-123';
      elCache.set(id, el);
    }
    return elCache.get(id);
  },
  querySelectorAll: () => [],
  createElement: () => stubEl(),
  addEventListener() {},
  visibilityState: 'visible',
};

// ---- mocked fetch (Supabase REST) ----
let fetchCalls = [];
let cloudRow = null; // what GET work_log_state returns
async function fetchMock(url, opts = {}) {
  fetchCalls.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null, headers: opts.headers });
  const reply = (obj, status = 200) => ({
    ok: status < 300, status, text: async () => (obj === null ? '' : JSON.stringify(obj)),
  });
  if (url.includes('/rest/v1/work_log_state') && (opts.method || 'GET') === 'GET') {
    return reply(cloudRow ? [cloudRow] : []);
  }
  if (url.includes('/rest/v1/work_log_state') && opts.method === 'POST') {
    const body = JSON.parse(opts.body);
    cloudRow = { data: body.data, updated_at: body.updated_at };
    return reply([cloudRow], 201);
  }
  if (url.includes('/auth/v1/signup')) {
    return reply({ access_token: 'tok2', refresh_token: 'ref2',
      user: { id: 'user-1' }, expires_in: 3600 }, 200);
  }
  throw new Error('unexpected fetch: ' + url);
}

const sandbox = {
  console, localStorage, document: documentStub, navigator: { onLine: true },
  fetch: fetchMock, setTimeout, clearTimeout, URL, Blob: class {},
  addEventListener() {},
  location: { origin: 'https://example.github.io', pathname: '/smart-work-log/' },
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

// Append test accessors to the real app script (no prod hooks needed).
const testHooks = `
;globalThis.__t = {
  getPeriodForEntryId, shouldBlockOverwrite, syncPayload, isEmptyData,
  pushCloud, pullCloud, setSession, setSyncMeta, getSyncMeta,
  markExplicitOverwrite, normalizeState, signUp, isCloudConfigured,
  APP_VARIANT, STORAGE_KEY, SESSION_KEY, SYNC_META_KEY,
  SUPABASE_CONFIG, DEFAULT_STATE,
  setState: (s) => { state = normalizeState(s); },
  getState: () => state,
  setCloudReady: (v) => { cloudReady = v; },
};`;
vm.runInContext(appJs + testHooks, sandbox);
const t = sandbox.__t;

function dummyEntries(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: 'e' + (i + 1),
    date: new Date(Date.UTC(2030, 0, 1 + i)).toISOString().slice(0, 10),
    location: 'Office', extraHours: 0, sessionsUnder4: 0, sessions4Plus: 0,
    schoolMinutes: 0, notes: '',
  }));
}

(async () => {
  // 0) Variant, distinct storage keys, empty cloud placeholders, defaults
  assert.strictEqual(t.APP_VARIANT, 'template');
  assert.strictEqual(t.STORAGE_KEY, 'smart_work_log_template_v1_state');
  assert.ok(t.SESSION_KEY.includes('template') && t.SYNC_META_KEY.includes('template'));
  assert.strictEqual(t.SUPABASE_CONFIG.url, '', 'cloud URL placeholder must ship empty');
  assert.strictEqual(t.SUPABASE_CONFIG.anonKey, '', 'cloud key placeholder must ship empty');
  assert.strictEqual(t.isCloudConfigured(), false, 'ships unconfigured -> local mode');

  assert.strictEqual(t.DEFAULT_STATE.entries.length, 0, 'template ships zero entries');
  assert.strictEqual(JSON.stringify(t.DEFAULT_STATE.settings.locations), JSON.stringify(['Location A', 'Location B']));
  assert.strictEqual(JSON.stringify(t.DEFAULT_STATE.settings.periodLabels), '{}');
  for (const [k, v] of Object.entries(t.DEFAULT_STATE.assumptions)) {
    assert.strictEqual(v, 0, 'template assumption ' + k + ' must be 0, got ' + v);
  }
  console.log('template defaults OK (empty, all salary assumptions 0)');

  // Point the app at a dummy cloud project for the sync tests below.
  t.SUPABASE_CONFIG.url = 'https://example.supabase.co';
  t.SUPABASE_CONFIG.anonKey = 'test-publishable-key';
  assert.strictEqual(t.isCloudConfigured(), true);

  // 1) Period logic: 22 -> P1, 23 -> P2, 44 -> P2, 45 -> P3
  t.setState({ entries: dummyEntries(45) });
  assert.strictEqual(t.getPeriodForEntryId('e22'), 1);
  assert.strictEqual(t.getPeriodForEntryId('e23'), 2);
  assert.strictEqual(t.getPeriodForEntryId('e44'), 2);
  assert.strictEqual(t.getPeriodForEntryId('e45'), 3);
  console.log('period logic OK (22->P1, 23->P2, 44->P2, 45->P3)');

  // 2) Overwrite guard unit checks
  const nonEmptyCloud = { data: { entries: dummyEntries(3) }, updated_at: '2030-02-01T00:00:00Z' };
  assert.strictEqual(t.shouldBlockOverwrite({ entries: [] }, nonEmptyCloud, {}, false), true, 'empty over non-empty blocked');
  assert.strictEqual(t.shouldBlockOverwrite({ entries: [] }, nonEmptyCloud, {}, true), false, 'explicit import/reset allowed');
  assert.strictEqual(t.shouldBlockOverwrite({ entries: dummyEntries(5) }, nonEmptyCloud,
    { cloudUpdatedAt: '2030-01-01T00:00:00Z' }, false), true, 'stale device blocked');
  assert.strictEqual(t.shouldBlockOverwrite({ entries: dummyEntries(5) }, nonEmptyCloud,
    { cloudUpdatedAt: '2030-02-01T00:00:00Z' }, false), false, 'up-to-date device may push');
  assert.strictEqual(t.shouldBlockOverwrite({ entries: [] }, null, {}, false), false, 'first creation allowed');
  console.log('overwrite guard OK');

  // 3) Sync payload excludes per-device prefs
  t.setState({ entries: dummyEntries(2), selectedPeriod: 3, activeTab: 'salary' });
  const payload = t.syncPayload();
  assert.deepStrictEqual(Object.keys(payload).sort(), ['assumptions', 'entries', 'settings']);
  console.log('sync payload shape OK (entries/settings/assumptions only)');

  // 4) Push with empty local + non-empty cloud: must adopt cloud, never POST
  t.setSession({
    access_token: 'tok', refresh_token: 'ref',
    user: { id: 'user-1' }, expires_at: Math.floor(Date.now() / 1000) + 3600,
  });
  t.setCloudReady(true);
  cloudRow = { data: { entries: dummyEntries(21), settings: {}, assumptions: {} }, updated_at: '2030-02-01T00:00:00Z' };
  t.setSyncMeta({});
  t.setState({ entries: [] });
  fetchCalls = [];
  await t.pushCloud();
  assert.strictEqual(fetchCalls.filter(c => c.method === 'POST').length, 0, 'no upsert when blocked');
  assert.strictEqual(t.getState().entries.length, 21, 'cloud adopted instead');
  console.log('empty-local push blocked, cloud adopted OK');

  // 5) Normal push: upserts payload with apikey + Bearer, records meta
  t.setSyncMeta({ cloudUpdatedAt: cloudRow.updated_at, dirty: true });
  const st = t.getState();
  st.entries = dummyEntries(22);
  fetchCalls = [];
  await t.pushCloud();
  const post = fetchCalls.find(c => c.method === 'POST');
  assert.ok(post, 'upsert POST happened');
  assert.strictEqual(post.body.user_id, 'user-1');
  assert.strictEqual(post.body.data.entries.length, 22);
  assert.ok(!('selectedPeriod' in post.body.data) && !('activeTab' in post.body.data));
  assert.ok(post.headers.apikey && post.headers.Authorization === 'Bearer tok');
  assert.strictEqual(t.getSyncMeta().dirty, false);
  console.log('normal cloud upsert OK');

  // 6) Explicit overwrite (import/reset) may replace cloud with empty
  t.markExplicitOverwrite();
  t.setState({ entries: [] });
  fetchCalls = [];
  await t.pushCloud();
  assert.ok(fetchCalls.some(c => c.method === 'POST'), 'explicit overwrite pushed');
  assert.strictEqual(cloudRow.data.entries.length, 0);
  console.log('explicit overwrite OK');

  // 7) Sign-up creates a session against the app's own cloud project
  cloudRow = { data: { entries: dummyEntries(2), settings: {}, assumptions: {} }, updated_at: '2030-02-01T00:00:00Z' };
  t.setSyncMeta({});
  fetchCalls = [];
  await t.signUp();
  assert.ok(fetchCalls.some(c => c.url.includes('/auth/v1/signup')), 'signup endpoint called');
  console.log('sign-up flow OK');

  console.log('ALL TESTS PASSED');
})().catch(e => { console.error(e); process.exit(1); });
