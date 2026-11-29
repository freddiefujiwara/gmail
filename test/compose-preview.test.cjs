const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const PAGES = [
  {
    label: 'staging',
    file: 'staging/index.html',
    endpoint: 'AKfycbyHWWeIjv6FjcQtxoHXPB1oYNxEv8o-Wu2Z4kuSQU1QU1ldsavN5_BfiI-aiTcmjRic1g',
    stagingWording: true,
  },
  {
    label: 'production',
    file: 'index.html',
    endpoint: 'AKfycbz9SmhnvCcAfgLjYpV_pLbDcMMzVVkpeJv_Camk88h9JeucgRKxfESTfrWbcJQ9Qydc',
    stagingWording: false,
  },
];

function loadPage(page) {
  return fs.readFileSync(path.join(__dirname, '..', page.file), 'utf8');
}

function harness(page, mode = 'preview') {
  const code = loadPage(page).split('<script>')[1].split('</script>')[0];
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
    compose_status: mode ? { ok: true, mode } : { ok: false },
    prepare_compose: { ok: true, mode, confirmation: 'proof-fixture' },
    confirm_compose: { ok: true, mode, sent: mode === 'send' },
  };
  vm.runInNewContext(code, {
    document: { getElementById: get, documentElement: { dataset: {} } },
    window: { google: { accounts: { id: { initialize(o) { login = o.callback; }, renderButton() {} } } } },
    AbortSignal,
    addEventListener(event, fn) { eventHandlers[event] = fn; },
    async fetch(url, opts) {
      assert.equal(opts.cache, 'no-store');
      assert.equal(opts.credentials, 'omit');
      assert.ok(url.includes(page.endpoint), 'page must call its own API endpoint');
      const body = JSON.parse(opts.body);
      seen.push(body);
      if (responses[body.action] instanceof Error) throw responses[body.action];
      return { ok: true, json: async () => responses[body.action] };
    },
  });
  eventHandlers.load();
  const submit = () => get('draft-form').events.submit({ preventDefault() {} });
  const click = id => get(id).events.click();
  return { get, seen, login, submit, click, responses, pagehide: eventHandlers.pagehide };
}

for (const page of PAGES) {
  test(`[${page.label}] page points at its own endpoint and uses the right wording`, () => {
    const html = loadPage(page);
    assert.ok(html.includes(page.endpoint));
    assert.equal(html.includes('ステージング'), page.stagingWording);
  });

  test(`[${page.label}] does not expose compose before login or when the API has not enabled it`, async () => {
    const app = harness(page, false);
    assert.equal(app.get('compose').hidden, true);
    await app.login({ credential: 'fictional-google-id' });
    assert.equal(app.get('compose').hidden, true);
    assert.match(app.get('status').textContent, /ログイン確認に成功/);
  });

  test(`[${page.label}] review shows plain text, and only explicit second action confirms the same immutable draft`, async () => {
    const app = harness(page);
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

  test(`[${page.label}] going back or leaving the page clears the confirmation`, async () => {
    const app = harness(page);
    await app.login({ credential: 'fictional-google-id' });
    await app.submit();
    await app.click('draft-back');
    await app.click('draft-confirm');
    assert.equal(app.get('draft-review').hidden, true);
    assert.ok(!app.seen.some(x => x.action === 'confirm_compose'));
    app.pagehide();
    assert.equal(app.get('compose').hidden, true);
  });

  test(`[${page.label}] live send mode is clearly labeled and still needs the second confirmation`, async () => {
    const app = harness(page, 'send');
    await app.login({ credential: 'fictional-google-id' });
    assert.match(app.get('compose-mode-note').textContent, /実際に送信します/);
    assert.equal(app.get('draft-confirm').textContent, '実際に送信する');
    app.get('draft-to').value = 'one@example.test';
    app.get('draft-subject').value = 'Test';
    app.get('draft-message').value = 'fixture';
    await app.submit();
    assert.equal(app.get('send-review-warning').hidden, false);
    assert.ok(!app.seen.some(x => x.action === 'confirm_compose'));
    await app.click('draft-confirm');
    assert.match(app.get('compose-status').textContent, /テストメールを送信しました/);
  });

  test(`[${page.label}] mode mismatch is denied and unknown live results stop a retry`, async () => {
    const app = harness(page, 'send');
    await app.login({ credential: 'fictional-google-id' });
    app.get('draft-to').value = 'one@example.test';
    app.get('draft-subject').value = 'Test';
    app.get('draft-message').value = 'fixture';
    app.responses.prepare_compose.mode = 'preview';
    await app.submit();
    assert.equal(app.get('draft-review').hidden, true);
    app.responses.prepare_compose.mode = 'send';
    await app.submit();
    app.responses.confirm_compose = new Error('connection lost');
    await app.click('draft-confirm');
    assert.match(app.get('compose-status').textContent, /再送せず/);
    assert.equal(app.get('draft-fields').disabled, true);
    await app.submit();
    await app.click('draft-confirm');
    assert.equal(app.seen.filter(x => x.action === 'confirm_compose').length, 1);
  });
}
