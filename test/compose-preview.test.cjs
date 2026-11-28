const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const code = fs.readFileSync(require('node:path').join(__dirname, '../staging/index.html'), 'utf8')
  .split('<script>')[1].split('</script>')[0];

function harness(mode = true) {
  const seen = [];
  const elements = new Map();
  const eventHandlers = {};
  let login;
  const get = id => {
    if (!elements.has(id)) elements.set(id, {
      hidden: id === 'compose' || id === 'draft-review', disabled: false, dataset: {},
      events: {}, addEventListener(name, handler) { this.events[name] = handler; },
      focus() {}, reset() { for (const i of ['to', 'subject', 'message']) get('draft-' + i).value = ''; },
    });
    return elements.get(id);
  };
  const responses = {
    exchange_session: { ok: true, sessionToken: 'session-fixture' },
    validate_session: { ok: true },
    compose_status: mode ? { ok: true, mode: 'preview' } : { ok: false },
    prepare_compose: { ok: true, mode: 'preview', confirmation: 'proof-fixture' },
    confirm_compose: { ok: true, mode: 'preview', sent: false },
  };
  vm.runInNewContext(code, {
    document: { getElementById: get, documentElement: { dataset: {} } },
    window: { google: { accounts: { id: { initialize(o) { login = o.callback; }, renderButton() {} } } } },
    AbortSignal,
    addEventListener(event, fn) { eventHandlers[event] = fn; },
    async fetch(url, opts) {
      assert.equal(opts.cache, 'no-store');
      assert.equal(opts.credentials, 'omit');
      const body = JSON.parse(opts.body);
      seen.push(body);
      return { ok: true, json: async () => responses[body.action] };
    },
  });
  eventHandlers.load();
  const submit = () => get('draft-form').events.submit({ preventDefault() {} });
  const click = id => get(id).events.click();
  return { get, seen, login, submit, click, pagehide: eventHandlers.pagehide };
}

test('does not expose compose before login or when the staging API has not enabled it', async () => {
  const app = harness(false);
  assert.equal(app.get('compose').hidden, true);
  await app.login({ credential: 'fictional-google-id' });
  assert.equal(app.get('compose').hidden, true);
  assert.match(app.get('status').textContent, /ログイン確認に成功/);
});

test('review shows plain text, and only explicit second action confirms the same immutable draft', async () => {
  const app = harness();
  await app.login({ credential: 'fictional-google-id' });
  assert.equal(app.get('compose').hidden, false);
  app.get('draft-to').value = 'fixture@example.test';
  app.get('draft-subject').value = 'Test';
  app.get('draft-message').value = '<tag> fictional sample';
  await app.submit();
  assert.equal(app.get('draft-review').hidden, false);
  assert.equal(app.get('review-message').textContent, '<tag> fictional sample');
  assert.ok(!app.seen.some(x => x.action === 'confirm_compose'));
  app.get('draft-message').value = 'edited after review';
  await app.click('draft-confirm');
  assert.equal(app.seen.at(-1).message, '<tag> fictional sample');
  assert.equal(app.seen.at(-1).confirmation, 'proof-fixture');
  assert.match(app.get('compose-status').textContent, /実際のメールは送信していません/);
  assert.equal(app.get('draft-message').value, '');
});

test('going back or leaving the page clears the confirmation', async () => {
  const app = harness();
  await app.login({ credential: 'fictional-google-id' });
  await app.submit();
  await app.click('draft-back');
  await app.click('draft-confirm');
  assert.equal(app.get('draft-review').hidden, true);
  assert.ok(!app.seen.some(x => x.action === 'confirm_compose'));
  app.pagehide();
  assert.equal(app.get('compose').hidden, true);
});
