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
    sessionKey: 'gmail:session:v1:staging',
  },
  {
    label: 'production',
    file: 'index.html',
    endpoint: 'AKfycbz9SmhnvCcAfgLjYpV_pLbDcMMzVVkpeJv_Camk88h9JeucgRKxfESTfrWbcJQ9Qydc',
    stagingWording: false,
    sessionKey: 'gmail:session:v1',
  },
];

function composedText(el) {
  if (!el) return '';
  if (el.nodeType === 3) return el.textContent;
  if (Array.isArray(el.children) && el.children.length > 0) return el.children.map(composedText).join('');
  return el.textContent || '';
}

function loadPage(page) {
  return fs.readFileSync(path.join(__dirname, '..', page.file), 'utf8');
}

function harness(page, mode = 'preview', search = '', options = {}) {
  const code = loadPage(page).split('<script>')[1].split('</script>')[0];
  const seen = [];
  const elements = new Map();
  const eventHandlers = {};
  const store = new Map(Object.entries(options.seed || {}));
  const storage = {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: key => { store.delete(key); },
  };
  let login;
  const get = id => {
    if (!elements.has(id)) elements.set(id, {
      hidden: id === 'compose' || id === 'draft-review', disabled: false, dataset: {},
      events: {}, children: [],
      addEventListener(name, handler) { this.events[name] = handler; },
      appendChild(child) { this.children.push(child); return child; },
      replaceChildren(...nodes) { this.children = nodes; },
      focus() { this.focused = true; }, scrollIntoView() { this.scrolledIntoView = true; }, select() { this.selected = true; }, reset() { for (const i of ['to', 'subject', 'message']) get('draft-' + i).value = ''; },
    });
    return elements.get(id);
  };
  const createElement = tag => ({
    tagName: String(tag || '').toUpperCase(),
    hidden: false, disabled: false, dataset: {}, children: [], events: {},
    className: '', textContent: '', value: '', type: '', style: {},
    addEventListener(name, handler) { this.events[name] = handler; },
    appendChild(child) { this.children.push(child); return child; },
    replaceChildren(...nodes) { this.children = nodes; },
    focus() {},
  });
  const responses = {
    exchange_session: { ok: true, sessionToken: 'session-fixture', expiresAt: '2999-01-01T00:00:00.000Z' },
    validate_share: { ok: true, sessionToken: 'session-fixture', expiresAt: '2999-01-01T00:00:00.000Z' },
    issue_share_link: { ok: true, token: 'ab'.repeat(32), expiresAt: '2027-01-03T00:00:00.000Z' },
    validate_session: { ok: true },
    compose_status: mode ? { ok: true, mode } : { ok: false },
    prepare_compose: { ok: true, mode, confirmation: 'proof-fixture' },
    confirm_compose: { ok: true, mode, sent: mode === 'send' },
    message_detail: { ok: true, message: {
      id: 'msgfixture1', threadId: 'threadfixture1', subject: '架空の用件',
      from: 'Sender Fixture <sender@example.test>', to: 'owner@example.test',
      cc: 'cc@example.test', replyTo: 'reply@example.test',
      date: '2026-11-28T03:00:00.000Z', body: '架空の本文です', truncated: false, isUnread: true,
    } },
    prepare_reply: { ok: true, mode, confirmation: 'reply-proof-fixture',
      preview: { to: 'Sender Fixture <sender@example.test>', subject: 'Re: 架空の用件', message: 'fixture reply' } },
    confirm_reply: { ok: true, mode, sent: mode === 'send' },
    search_threads: { ok: true, page: 0, pageSize: 25, hasMore: false, threads: [{
      threadId: 'threadfixture1', subject: '架空の用件',
      from: 'Sender Fixture <sender@example.test>', date: '2026-11-28T03:00:00.000Z',
      snippet: '架空の本文です', messageCount: 1, isUnread: true, hasAttachment: false,
    }] },
    thread_detail: { ok: true, thread: { id: 'threadfixture1', subject: '架空の用件', messages: [{
      id: 'msgfixture1', subject: '架空の用件',
      from: 'Sender Fixture <sender@example.test>', to: 'owner@example.test',
      cc: 'cc@example.test', replyTo: 'reply@example.test',
      date: '2026-11-28T03:00:00.000Z', body: '架空の本文です', truncated: false, isUnread: true,
      attachments: [],
    }] } },
    ...(options.responses || {}),
  };
  responses.peek_message ??= responses.message_detail;
  responses.peek_thread ??= responses.thread_detail;
  const loc = {
    search, pathname: options.pathname ?? '/gmail/', hash: options.hash ?? '',
    origin: 'https://freddiefujiwara.com',
    replaced: null,
    replace(url) { this.replaced = url; },
  };
  const historyUrls = [];
  const applyUrl = url => {
    if (typeof url !== 'string') return;
    const parsed = new URL(url, 'https://freddiefujiwara.com');
    loc.pathname = parsed.pathname;
    loc.search = parsed.search;
    loc.hash = parsed.hash;
  };
  const historyStub = {
    pushState(_state, _title, url) { historyUrls.push(url); applyUrl(url); },
    replaceState(_state, _title, url) { historyUrls.push(url); applyUrl(url); },
  };
  vm.runInNewContext(code, {
    localStorage: storage,
    location: loc,
    history: historyStub,
    navigator: { clipboard: options.clipboard, ...(options.navigatorModelContext ? { modelContext: options.navigatorModelContext } : {}) },
    AbortController,
    document: { ...(options.modelContext ? { modelContext: options.modelContext } : {}), execCommand: options.execCommand, getElementById: get, createElement, createTextNode: text => ({ nodeType: 3, textContent: String(text), children: [] }), documentElement: { dataset: {} } },
    window: { google: { accounts: { id: { initialize(o) { login = o.callback; }, renderButton() {} } } } },
    AbortSignal,
    addEventListener(event, fn) { eventHandlers[event] = fn; },
    async fetch(url, opts = {}) {
      if (!url.includes(page.endpoint)) {
        // The new-version check re-fetches the page itself (no body).
        assert.equal(opts.cache, 'no-store');
        return { ok: true, text: async () => options.deployedHtml ?? loadPage(page) };
      }
      assert.equal(opts.cache, 'no-store');
      assert.equal(opts.credentials, 'omit');
      const body = JSON.parse(opts.body);
      seen.push(body);
      if (options.requestFailure && body.action === 'search_threads') return options.requestFailure();
      if (responses[body.action] instanceof Error) throw responses[body.action];
      if (typeof responses[body.action] === 'function') {
        const value = await responses[body.action](body);
        return { ok: true, json: async () => value };
      }
      return { ok: true, json: async () => responses[body.action] };
    },
  });
  eventHandlers.load();
  const submit = () => get('draft-form').events.submit({ preventDefault() {} });
  const submitReply = () => get('reply-form').events.submit({ preventDefault() {} });
  const submitSearch = () => get('search-form').events.submit({ preventDefault() {} });
  const click = id => get(id).events.click();
  return { get, seen, login, submit, submitReply, submitSearch, click, responses, store, loc, historyUrls, popstate: eventHandlers.popstate, pagehide: eventHandlers.pagehide, visibilitychange: eventHandlers.visibilitychange, focus: eventHandlers.focus };
}

const tick = () => new Promise(resolve => setTimeout(resolve, 10));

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
    assert.equal(app.get('compose').hidden, true);
    await app.click('fab-compose');
    assert.equal(app.get('compose').hidden, false);
    assert.equal(app.get('list').hidden, true);
    assert.equal(app.get('toolbar').hidden, true);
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

  // Regression (2026-12-07): the compose form used to be shown below
  // the list from the start, so tapping 作成 only focused an
  // off-screen field and looked like nothing happened.
  test(`[${page.label}] regression: compose stays hidden on the list until the compose button is tapped`, async () => {
    const app = harness(page);
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(app.get('list').hidden, false);
    assert.equal(app.get('compose').hidden, true);
    await app.click('fab-compose');
    await tick();
    assert.equal(app.get('compose').hidden, false);
    assert.equal(app.get('list').hidden, true);
    assert.equal(app.get('toolbar').hidden, true);
    assert.equal(app.get('compose').scrolledIntoView, true);
    assert.equal(app.get('draft-to').focused, true);
  });

  test(`[${page.label}] compose button opens a dedicated compose view and back returns to the list`, async () => {
    const app = harness(page, false);
    await app.login({ credential: 'fictional-google-id' });
    assert.equal(app.get('compose').hidden, true);
    await app.click('fab-compose');
    await tick();
    assert.equal(app.get('compose').hidden, true);
    assert.match(app.get('list-status').textContent, /作成画面を開けませんでした/);
    app.responses.compose_status = { ok: true, mode: 'preview' };
    await app.click('fab-compose');
    await tick();
    assert.equal(app.get('compose').hidden, false);
    assert.equal(app.get('list').hidden, true);
    assert.equal(app.get('toolbar').hidden, true);
    await app.click('compose-back');
    assert.equal(app.get('compose').hidden, true);
    assert.equal(app.get('list').hidden, false);
    assert.equal(app.get('toolbar').hidden, false);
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

  test(`[${page.label}] detail stays hidden without a message id in the URL`, async () => {
    const app = harness(page);
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(app.get('detail').hidden, true);
    assert.ok(!app.seen.some(x => x.action === 'message_detail'));
  });

  test(`[${page.label}] detail renders the message and the reply needs its own confirmation`, async () => {
    const app = harness(page, 'preview', '?m=msgfixture1');
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(app.get('compose').hidden, true);
    assert.equal(app.get('detail').hidden, false);
    assert.equal(app.get('detail-content').hidden, false);
    assert.equal(app.get('detail-subject').textContent, '架空の用件');
    assert.equal(composedText(app.get('detail-body')), '架空の本文です');
    assert.equal(app.seen.find(x => x.action === 'message_detail').messageId, 'msgfixture1');
    app.get('reply-message').value = 'fixture reply';
    await app.submitReply();
    assert.equal(app.get('reply-review').hidden, false);
    assert.equal(app.get('reply-review-to').textContent, 'Sender Fixture <sender@example.test>');
    assert.equal(app.get('reply-review-subject').textContent, 'Re: 架空の用件');
    assert.ok(!app.seen.some(x => x.action === 'confirm_reply'));
    await app.click('reply-confirm');
    const confirm = app.seen.find(x => x.action === 'confirm_reply');
    assert.equal(confirm.messageId, 'msgfixture1');
    assert.equal(confirm.message, 'fixture reply');
    assert.equal(confirm.confirmation, 'reply-proof-fixture');
    assert.match(app.get('reply-status').textContent, /実際の返信は送信していません/);
    // Leaving the page wipes the mail content from the screen state.
    app.pagehide();
    assert.equal(app.get('detail').hidden, true);
    assert.equal(app.get('detail-body').textContent, '');
  });

  test(`[${page.label}] detail reports a missing message and live mode sends the reply`, async () => {
    const missing = harness(page, 'preview', '?m=msgfixture1');
    missing.responses.message_detail = { ok: false, error: 'not_found' };
    await missing.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(missing.get('detail-content').hidden, true);
    assert.match(missing.get('detail-status').textContent, /見つかりませんでした/);

    const app = harness(page, 'send', '?m=msgfixture1');
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    app.get('reply-message').value = 'fixture reply';
    await app.submitReply();
    assert.equal(app.get('reply-review-warning').hidden, false);
    assert.equal(app.get('reply-confirm').textContent, '実際に送信する');
    await app.click('reply-confirm');
    assert.match(app.get('reply-status').textContent, /返信を送信しました/);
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

  test(`[${page.label}] login hides the gate and stores the session`, async () => {
    const app = harness(page);
    assert.equal(app.get('gate').hidden, false);
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(app.get('gate').hidden, true);
    const stored = JSON.parse(app.store.get(page.sessionKey));
    assert.equal(stored.sessionToken, 'session-fixture');
    assert.equal(stored.expiresAt, '2999-01-01T00:00:00.000Z');
  });

  test(`[${page.label}] a stored session restores without a new Google login`, async () => {
    const seed = { [page.sessionKey]: JSON.stringify({ sessionToken: 'stored-token', expiresAt: '2999-01-01T00:00:00.000Z' }) };
    const app = harness(page, 'preview', '', { seed });
    await tick();
    assert.equal(app.get('gate').hidden, true);
    assert.equal(app.get('compose').hidden, true);
    assert.ok(!app.seen.some(x => x.action === 'exchange_session'));
    const validate = app.seen.find(x => x.action === 'validate_session');
    assert.equal(validate.sessionToken, 'stored-token');
  });

  test(`[${page.label}] loads the first page during session validation without displaying it early`, async () => {
    let finishValidation;
    const validating = new Promise(resolve => { finishValidation = resolve; });
    const seed = { [page.sessionKey]: JSON.stringify({ sessionToken: 'stored-token', expiresAt: '2999-01-01T00:00:00.000Z' }) };
    const app = harness(page, 'preview', '', { seed, responses: { validate_session: validating } });
    await tick();
    assert.equal(app.seen.find(x => x.action === 'search_threads')?.sessionToken, 'stored-token');
    assert.equal(app.get('list').hidden, true);
    assert.equal(app.get('list-results').children.length, 0);
    finishValidation({ ok: true });
    await tick();
    assert.equal(app.get('list').hidden, false);
    assert.equal(app.get('list-results').children.length, 1);
    assert.equal(app.seen.filter(x => x.action === 'search_threads').length, 1);
  });

  for (const [code, requestFailure] of [
    ['LIST-TIMEOUT', () => { throw Object.assign(new Error('private detail'), { name: 'TimeoutError' }); }],
    ['LIST-NETWORK', () => { throw new Error('private detail'); }],
    ['LIST-HTTP', () => ({ ok: false, status: 503 })],
    ['LIST-JSON', () => ({ ok: true, json: async () => { throw new SyntaxError('private response'); } })],
    ['LIST-RENDER', () => ({ ok: true, json: async () => ({ ok: true, threads: [null] }) })],
  ]) {
    test(`[${page.label}] distinguishes ${code} without revealing exceptions or creating more requests`, async () => {
      const seed = { [page.sessionKey]: JSON.stringify({ sessionToken: 'stored-token', expiresAt: '2999-01-01T00:00:00.000Z' }) };
      const app = harness(page, 'send', '', { seed, requestFailure });
      await tick();
      assert.equal(app.get('gate').hidden, true);
      assert.equal(app.get('compose').hidden, true);
      const message = app.get('list-status').textContent;
      assert.ok(message.includes(code), message);
      assert.doesNotMatch(message, /private|stored-token/);
      assert.equal(app.seen.filter(x => x.action === 'search_threads').length, 1);
      assert.equal(app.seen.some(x => x.action === 'confirm_compose'), false);
    });
  }

  test(`[${page.label}] displays mail while compose settings are still pending`, async () => {
    let finishCompose;
    const configuring = new Promise(resolve => { finishCompose = resolve; });
    const app = harness(page, 'preview', '', { pathname: '/gmail/search/is%3Aunread',
      responses: { compose_status: configuring } });
    const loggingIn = app.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(app.get('list').hidden, false);
    assert.equal(app.get('list-results').children.length, 1);
    assert.equal(app.get('compose').hidden, true);
    const first = app.seen.filter(x => x.action === 'search_threads');
    assert.equal(first.length, 1);
    assert.equal(first[0].query, 'is:unread');

    // A late compose response must not reopen the form over a thread.
    await app.get('list-results').children[0].events.click();
    await tick();
    finishCompose({ ok: true, mode: 'preview' });
    await loggingIn;
    assert.equal(app.get('thread').hidden, false);
    assert.equal(app.get('compose').hidden, true);
  });

  test(`[${page.label}] a stored session restores the detail view from a link`, async () => {
    const seed = { [page.sessionKey]: JSON.stringify({ sessionToken: 'stored-token', expiresAt: '2999-01-01T00:00:00.000Z' }) };
    const app = harness(page, 'send', '?m=msgfixture1', { seed });
    await tick();
    assert.equal(app.get('gate').hidden, true);
    assert.equal(app.get('compose').hidden, true);
    assert.equal(app.get('detail').hidden, false);
    assert.equal(app.get('detail-subject').textContent, '架空の用件');
  });

  test(`[${page.label}] an expired stored session is not used`, async () => {
    const seed = { [page.sessionKey]: JSON.stringify({ sessionToken: 'stored-token', expiresAt: '2000-01-01T00:00:00.000Z' }) };
    const app = harness(page, 'preview', '', { seed });
    await tick();
    assert.equal(app.get('gate').hidden, false);
    assert.ok(!app.seen.some(x => x.action === 'validate_session'));
  });

  test(`[${page.label}] a stored session the server rejects is dropped`, async () => {
    const seed = { [page.sessionKey]: JSON.stringify({ sessionToken: 'stored-token', expiresAt: '2999-01-01T00:00:00.000Z' }) };
    const app = harness(page, 'preview', '', { seed, responses: { validate_session: { ok: false } } });
    await tick();
    assert.equal(app.get('gate').hidden, false);
    assert.equal(app.store.has(page.sessionKey), false);
    assert.equal(app.get('list').hidden, true);
    assert.equal(app.get('list-results').children.length, 0);
  });

  test(`[${page.label}] login without a message link lands on the list and searches all mail`, async () => {
    const app = harness(page);
    assert.equal(app.get('list').hidden, true);
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(app.get('list').hidden, false);
    assert.equal(app.get('toolbar').hidden, false);
    const search = app.seen.find(x => x.action === 'search_threads');
    assert.deepEqual({ query: search.query, page: search.page }, { query: '', page: 0 });
    const rows = app.get('list-results').children;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].className, 'thread-row unread');
    assert.equal(rows[0].children[0].className, 'avatar');
    assert.equal(rows[0].children[0].textContent, 'S');
    assert.equal(rows[0].children[1].children[0].children[0].textContent, 'Sender Fixture');
    assert.equal(rows[0].children[1].children[1].textContent, '架空の用件');
    assert.equal(app.get('list-next').disabled, true);
    assert.equal(app.get('list-prev').disabled, true);
  });

  test(`[${page.label}] search submits the typed query and chips fill it in`, async () => {
    const app = harness(page);
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    app.get('search-query').value = 'from:boss@example.test';
    await app.submitSearch();
    await tick();
    const typed = app.seen.filter(x => x.action === 'search_threads').at(-1);
    assert.equal(typed.query, 'from:boss@example.test');
    assert.equal(typed.page, 0);
    await app.click('chip-unread');
    await tick();
    assert.equal(app.get('search-query').value, 'is:unread');
    assert.equal(app.seen.filter(x => x.action === 'search_threads').at(-1).query, 'is:unread');
  });

  test(`[${page.label}] paging follows hasMore and keeps the query`, async () => {
    const app = harness(page);
    app.responses.search_threads = { ok: true, page: 0, pageSize: 25, hasMore: true, threads: [] };
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(app.get('list-next').disabled, false);
    await app.click('list-next');
    await tick();
    const next = app.seen.filter(x => x.action === 'search_threads').at(-1);
    assert.equal(next.page, 1);
    assert.equal(app.get('list-page').textContent, '2 ページ');
    assert.equal(app.get('list-prev').disabled, false);
  });

  test(`[${page.label}] re-tapping the selected chip asks the server for a fresh list`, async () => {
    const app = harness(page);
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    const searches = () => app.seen.filter(x => x.action === 'search_threads');
    assert.ok(searches().length >= 1);
    assert.equal(searches().at(-1).fresh, undefined);
    await app.click('chip-unread');
    await tick();
    assert.equal(searches().at(-1).fresh, undefined);
    await app.click('chip-unread');
    await tick();
    assert.equal(searches().at(-1).fresh, true);
    assert.equal(searches().at(-1).query, 'is:unread');
  });

  test(`[${page.label}] returning to the list refreshes it fresh`, async () => {
    const app = harness(page);
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    const searches = () => app.seen.filter(x => x.action === 'search_threads');
    const before = searches().length;
    const row = app.get('list-results').children[0];
    await row.events.click();
    await tick();
    await app.click('thread-back');
    await tick();
    assert.equal(searches().length, before + 1);
    assert.equal(searches().at(-1).fresh, true);
    assert.equal(searches().at(-1).query, '');
  });

  test(`[${page.label}] returning to the tab refreshes the list once`, async () => {
    const app = harness(page);
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    const searches = () => app.seen.filter(x => x.action === 'search_threads');
    const before = searches().length;
    app.visibilitychange();
    await tick();
    assert.equal(searches().length, before + 1);
    assert.equal(searches().at(-1).fresh, true);
    app.focus();
    await tick();
    assert.equal(searches().length, before + 1);
  });

  test(`[${page.label}] a stale cached list is refreshed fresh after first paint`, async () => {
    const cachedAt = new Date(Date.now() - 120000).toISOString();
    const app = harness(page, 'preview', '', { responses: {
      search_threads: { ok: true, page: 0, pageSize: 25, hasMore: false, cached: true, cachedAt, threads: [{
        threadId: 'threadfixture1', subject: '架空の用件',
        from: 'Sender Fixture <sender@example.test>', date: '2026-11-28T03:00:00.000Z',
        snippet: '架空の本文です', messageCount: 1, isUnread: true, hasAttachment: false,
      }] },
    } });
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    await tick();
    const searches = app.seen.filter(x => x.action === 'search_threads');
    assert.equal(searches.length, 2);
    assert.equal(searches[0].fresh, undefined);
    assert.equal(searches[1].fresh, true);
  });

  test(`[${page.label}] URLs in a message body render as clickable links`, async () => {
    const body = '詳細は https://example.test/guide?p=1 を見てください（予備は https://example.test/x）。';
    const message = { id: 'msgfixture1', subject: '架空の用件', from: 'Sender Fixture <sender@example.test>',
      to: 'owner@example.test', date: '2026-11-28T03:00:00.000Z', body, truncated: false };
    const app = harness(page, 'preview', '?m=msgfixture1', { responses: {
      message_detail: { ok: true, message },
      thread_detail: { ok: true, thread: { id: 'threadfixture1', subject: '架空の用件',
        messages: [{ ...message, isUnread: true, attachments: [] }] } },
    } });
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    const detailBody = app.get('detail-body');
    assert.equal(composedText(detailBody), body);
    const links = detailBody.children.filter(node => node.tagName === 'A');
    assert.deepEqual(links.map(a => a.href), ['https://example.test/guide?p=1', 'https://example.test/x']);
    assert.equal(links[0].textContent, 'https://example.test/guide?p=1');
    assert.equal(links[0].target, '_blank');
    assert.equal(links[0].rel, 'noopener noreferrer');
    await app.click('detail-back');
    await tick();
    const row = app.get('list-results').children[0];
    await row.events.click();
    await tick();
    const threadBody = app.get('thread-messages').children[0].children.find(node => node.className === 'msg-body');
    assert.equal(composedText(threadBody), body);
    assert.deepEqual(threadBody.children.filter(node => node.tagName === 'A').map(a => a.href),
      ['https://example.test/guide?p=1', 'https://example.test/x']);
  });

  test(`[${page.label}] opening a thread renders its messages and hands a message to the reply flow`, async () => {
    const app = harness(page);
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    const row = app.get('list-results').children[0];
    await row.events.click();
    await tick();
    assert.equal(app.seen.find(x => x.action === 'thread_detail').threadId, 'threadfixture1');
    assert.equal(app.get('thread').hidden, false);
    assert.equal(app.get('list').hidden, true);
    assert.equal(app.get('thread-subject').textContent, '架空の用件');
    const blocks = app.get('thread-messages').children;
    assert.equal(blocks.length, 1);
    assert.equal(blocks[0].children.find(node => node.className === 'msg-meta').textContent,
      '差出人: Sender Fixture <sender@example.test>\n宛先: owner@example.test\n' +
      'CC: cc@example.test\n返信先: reply@example.test');
    assert.equal(composedText(blocks[0].children.find(node => node.className === 'msg-body')), '架空の本文です');
    const replyButton = blocks[0].children.at(-1);
    await replyButton.events.click();
    await tick();
    assert.equal(app.get('thread').hidden, true);
    assert.equal(app.get('detail').hidden, false);
    assert.equal(app.seen.find(x => x.action === 'message_detail').messageId, 'msgfixture1');
    assert.equal(app.get('detail-subject').textContent, '架空の用件');
    assert.equal(app.get('detail-from').textContent, 'Sender Fixture <sender@example.test>');
    assert.equal(app.get('detail-cc').textContent, 'cc@example.test');
    assert.equal(app.get('detail-cc').hidden, false);
    assert.equal(app.get('detail-reply-to').textContent, 'reply@example.test');
    assert.equal(app.get('detail-reply-to').hidden, false);
    await app.click('detail-back');
    assert.equal(app.get('detail').hidden, true);
    assert.equal(app.get('list').hidden, false);
  });

  test(`[${page.label}] chips show the selection, and returning with no selection falls back to all`, async () => {
    const app = harness(page);
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    assert.match(app.get('chip-all').className, /chip-selected/);
    await app.click('chip-unread');
    await tick();
    assert.match(app.get('chip-unread').className, /chip-selected/);
    assert.doesNotMatch(app.get('chip-all').className, /chip-selected/);
    const row = app.get('list-results').children[0];
    await row.events.click();
    await tick();
    await app.click('thread-back');
    assert.match(app.get('chip-unread').className, /chip-selected/);
    app.get('search-query').value = 'from:boss@example.test';
    await app.submitSearch();
    await tick();
    assert.doesNotMatch(app.get('chip-unread').className, /chip-selected/);
    assert.doesNotMatch(app.get('chip-all').className, /chip-selected/);
    const row2 = app.get('list-results').children[0];
    await row2.events.click();
    await tick();
    await app.click('thread-back');
    await tick();
    assert.match(app.get('chip-all').className, /chip-selected/);
    assert.equal(app.seen.filter(x => x.action === 'search_threads').at(-1).query, '');
  });

  // Regression (2026-12-14): the toolbar stays visible above a
  // thread/detail, but tapping a chip there only fetched the list
  // in the background and left the detail on screen, so the tap
  // looked like it did nothing while GAS was slow.
  test(`[${page.label}] regression: a chip tap on a thread/detail switches to the list at once`, async () => {
    const app = harness(page);
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    const row = app.get('list-results').children[0];
    await row.events.click();
    await tick();
    assert.equal(app.get('thread').hidden, false);
    assert.equal(app.get('list').hidden, true);
    app.click('chip-unread');
    // Before the list request resolves, the view has already moved
    // and the searching status is visible.
    assert.equal(app.get('thread').hidden, true);
    assert.equal(app.get('list').hidden, false);
    assert.equal(app.get('list-status').textContent, '検索中…');
    assert.match(app.get('chip-unread').className, /chip-selected/);
    await tick();
    assert.equal(app.seen.filter(x => x.action === 'search_threads').at(-1).query, 'is:unread');
    // Same from the message detail (reply) view, via search submit.
    const row2 = app.get('list-results').children[0];
    await row2.events.click();
    await tick();
    const replyButton = app.get('thread-messages').children[0].children.at(-1);
    await replyButton.events.click();
    await tick();
    assert.equal(app.get('detail').hidden, false);
    assert.equal(app.get('list').hidden, true);
    app.get('search-query').value = 'has:attachment';
    app.submitSearch();
    assert.equal(app.get('detail').hidden, true);
    assert.equal(app.get('list').hidden, false);
    assert.equal(app.get('list-status').textContent, '検索中…');
    await tick();
    assert.equal(app.seen.filter(x => x.action === 'search_threads').at(-1).query, 'has:attachment');
  });

  test(`[${page.label}] a share link in the URL hash signs in without Google`, async () => {
    const token = 'cd'.repeat(32);
    const app = harness(page, 'preview', '', { hash: '#share=' + token });
    await tick();
    const exchange = app.seen.find(x => x.action === 'validate_share');
    assert.equal(exchange.share_token, token);
    assert.ok(!app.seen.some(x => x.action === 'exchange_session'));
    assert.equal(app.get('gate').hidden, true);
    assert.equal(app.get('list').hidden, false);
    assert.equal(JSON.parse(app.store.get(page.sessionKey)).sessionToken, 'session-fixture');
  });

  test(`[${page.label}] an invalid share link falls back to Google sign-in with an error`, async () => {
    const app = harness(page, 'preview', '', {
      hash: '#share=' + 'cd'.repeat(32),
      responses: { validate_share: { ok: false } },
    });
    await tick();
    assert.equal(app.get('gate').hidden, false);
    assert.match(app.get('status').textContent, /共有リンクが無効か、期限が切れています/);
  });

  test(`[${page.label}] issuing a share link shows the one-month URL`, async () => {
    const app = harness(page);
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(app.get('share-open').hidden, false);
    await app.click('share-open');
    assert.equal(app.get('share').hidden, false);
    await app.click('share-issue');
    await tick();
    const issue = app.seen.find(x => x.action === 'issue_share_link');
    assert.equal(issue.sessionToken, 'session-fixture');
    assert.equal(app.get('share-url').value,
      'https://freddiefujiwara.com/gmail/#share=' + 'ab'.repeat(32));
    assert.match(app.get('share-status').textContent, /発行しました/);
  });

  test(`[${page.label}] the share panel stays open until link issuance settles`, async () => {
    let resolveIssue;
    const issueResult = new Promise(resolve => { resolveIssue = resolve; });
    const app = harness(page, 'preview', '', { responses: { issue_share_link: issueResult } });
    await app.login({ credential: 'fictional-google-id' });
    await app.click('share-open');
    const issuing = app.click('share-issue');
    const close = app.get('share-close');
    assert.equal(close.disabled, true);
    await app.click('share-close');
    assert.equal(app.get('share').hidden, false);
    resolveIssue({ ok: true, token: 'ef'.repeat(32), expiresAt: '2027-01-03T00:00:00.000Z' });
    await issuing;
    assert.equal(close.disabled, false);
    assert.match(app.get('share-url').value, /#share=ef/);
    await app.click('share-close');
    assert.equal(app.get('share').hidden, true);
  });

  test(`[${page.label}] a failed share issue lets the user close or retry`, async () => {
    const app = harness(page, 'preview', '', { responses: { issue_share_link: new Error('offline') } });
    await app.login({ credential: 'fictional-google-id' });
    await app.click('share-open');
    await app.click('share-issue');
    assert.equal(app.get('share-close').disabled, false);
    assert.equal(app.get('share-issue').disabled, false);
    assert.match(app.get('share-status').textContent, /発行できませんでした/);
  });

  test(`[${page.label}] copying a share URL never generates another link`, async () => {
    const writes = [];
    const app = harness(page, 'preview', '', { clipboard: { writeText: async value => writes.push(value) } });
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    await app.click('share-open');
    await app.click('share-issue');
    await app.click('share-copy');
    assert.deepEqual(writes, [app.get('share-url').value]);
    assert.equal(app.seen.filter(x => x.action === 'issue_share_link').length, 1);
    assert.match(app.get('share-status').textContent, /コピーしました/);
    await app.click('share-close');
    assert.equal(app.get('share-issued').hidden, true);
    assert.equal(app.get('share-url').value, '');
  });

  test(`[${page.label}] a mail path opens the detail, and the legacy query form still works`, async () => {
    const byPath = harness(page, 'preview', '', { pathname: '/gmail/m/msgfixture1' });
    await byPath.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(byPath.get('detail').hidden, false);
    assert.equal(byPath.seen.find(x => x.action === 'message_detail').messageId, 'msgfixture1');
    const bounced = harness(page, 'preview', '?/m/msgfixture1');
    await bounced.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(bounced.get('detail').hidden, false);
    assert.equal(bounced.loc.pathname, '/gmail/m/msgfixture1');
  });

  test(`[${page.label}] a thread path opens the thread and a search path fills the list`, async () => {
    const byThread = harness(page, 'preview', '', { pathname: '/gmail/t/threadfixture1' });
    await byThread.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(byThread.get('thread').hidden, false);
    assert.equal(byThread.seen.find(x => x.action === 'thread_detail').threadId, 'threadfixture1');
    const bySearch = harness(page, 'preview', '', { pathname: '/gmail/search/is%3Aunread' });
    await bySearch.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(bySearch.get('list').hidden, false);
    assert.equal(bySearch.seen.filter(x => x.action === 'search_threads').at(-1).query, 'is:unread');
    assert.match(bySearch.get('chip-unread').className, /chip-selected/);
  });

  test(`[${page.label}] navigating updates the URL and popstate returns to the list`, async () => {
    const app = harness(page);
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    const row = app.get('list-results').children[0];
    await row.events.click();
    await tick();
    assert.equal(app.loc.pathname, '/gmail/t/threadfixture1');
    app.loc.pathname = '/gmail/';
    app.popstate();
    await tick();
    assert.equal(app.get('thread').hidden, true);
    assert.equal(app.get('list').hidden, false);
  });

  test(`[${page.label}] leaving the page wipes the list and thread content`, async () => {
    const app = harness(page);
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(app.get('list-results').children.length, 1);
    app.pagehide();
    assert.equal(app.get('list').hidden, true);
    assert.equal(app.get('list-results').children.length, 0);
    assert.equal(app.get('thread-messages').children.length, 0);
  });

  test(`[${page.label}] no update bar while the deployed page matches or has no stamp`, async () => {
    const same = harness(page);
    await tick();
    assert.equal(same.get('update-bar').hidden, true);
    const unstamped = harness(page, 'preview', '', { deployedHtml: '<html><body>no stamp</body></html>' });
    await tick();
    assert.equal(unstamped.get('update-bar').hidden, true);
  });

  test(`[${page.label}] a newer deployed build shows the update bar and reloads with a cache buster`, async () => {
    const deployedHtml = loadPage(page).replace('__BUILD_SHA__', 'a'.repeat(40));
    const app = harness(page, 'preview', '', { deployedHtml });
    await tick();
    assert.equal(app.get('update-bar').hidden, false);
    await app.click('update-apply');
    assert.match(app.loc.replaced, /^\/gmail\/\?v=\d+$/);
  });

  test(`[${page.label}] the update reload keeps the open mail parameter`, async () => {
    const deployedHtml = loadPage(page).replace('__BUILD_SHA__', 'b'.repeat(40));
    const app = harness(page, 'preview', '?m=msgfixture1', { deployedHtml });
    await tick();
    assert.equal(app.get('update-bar').hidden, false);
    await app.click('update-apply');
    assert.match(app.loc.replaced, /^\/gmail\/\?m=msgfixture1&v=\d+$/);
  });

  test(`[${page.label}] compose defaults to the ze sender with ff@ze.gs in CC and polls the outcome`, async () => {
    const app = harness(page, 'send', '', { responses: {
      compose_status: { ok: true, mode: 'send', account: 'owner@example.test', zeSenders: ['rakuten@ze.gs'] },
      confirm_compose: { ok: true, mode: 'send', sent: 'pending', attempt: 'attempt-fixture' },
      send_status: { ok: true, status: 'sent' },
    } });
    await app.login({ credential: 'fictional-google-id' });
    assert.equal(app.get('draft-from').value, 'rakuten@ze.gs');
    assert.equal(app.get('draft-cc').value, 'ff@ze.gs');
    app.get('draft-to').value = 'desk@example.test';
    app.get('draft-subject').value = 'Test';
    app.get('draft-message').value = 'fixture';
    await app.submit();
    const prepare = app.seen.find(x => x.action === 'prepare_compose');
    assert.equal(prepare.from, 'rakuten@ze.gs');
    assert.equal(prepare.cc, 'ff@ze.gs');
    assert.equal(app.get('review-from').textContent, 'rakuten@ze.gs');
    assert.equal(app.get('review-cc').textContent, 'ff@ze.gs');
    await app.click('draft-confirm');
    const confirm = app.seen.find(x => x.action === 'confirm_compose');
    assert.equal(confirm.from, 'rakuten@ze.gs');
    await tick(); await tick();
    assert.equal(app.seen.find(x => x.action === 'send_status')?.attempt, 'attempt-fixture');
    assert.match(app.get('compose-status').textContent, /送信しました/);
  });

  test(`[${page.label}] reply prefills the addressed ze alias and sends it with the confirmation`, async () => {
    const app = harness(page, 'send', '?m=msgfixture1', { responses: {
      compose_status: { ok: true, mode: 'send', account: 'owner@example.test', zeSenders: ['rakuten@ze.gs'] },
      message_detail: { ok: true, message: {
        id: 'msgfixture1', threadId: 'threadfixture1', subject: '架空の用件',
        from: 'Sender Fixture <sender@example.test>', to: 'Owner <rakuten@ze.gs>',
        date: '2026-11-28T03:00:00.000Z', body: '架空の本文です', truncated: false, isUnread: true,
      } },
      prepare_reply: { ok: true, mode: 'send', confirmation: 'reply-proof-fixture',
        preview: { to: 'Sender Fixture <sender@example.test>', subject: 'Re: 架空の用件', message: 'fixture reply', from: 'rakuten@ze.gs', cc: 'ff@ze.gs' } },
    } });
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(app.get('reply-from').value, 'rakuten@ze.gs');
    assert.equal(app.get('reply-cc').value, 'ff@ze.gs');
    app.get('reply-message').value = 'fixture reply';
    await app.submitReply();
    assert.equal(app.get('reply-review-from').textContent, 'rakuten@ze.gs');
    assert.equal(app.get('reply-review-cc').textContent, 'ff@ze.gs');
    await app.click('reply-confirm');
    const confirm = app.seen.find(x => x.action === 'confirm_reply');
    assert.equal(confirm.from, 'rakuten@ze.gs');
    assert.equal(confirm.cc, 'ff@ze.gs');
  });

  test(`[${page.label}] Gmail-route compose and reply need no CC copy`, async () => {
    const app = harness(page, 'send', '', { responses: {
      compose_status: { ok: true, mode: 'send', account: 'owner@example.test', zeSenders: ['rakuten@ze.gs'] },
    } });
    await app.login({ credential: 'fictional-google-id' });
    assert.equal(app.get('draft-cc').value, 'ff@ze.gs');
    app.get('draft-from').value = 'owner@example.test';
    app.get('draft-from').events.input();
    assert.equal(app.get('draft-cc').value, '');
    app.get('draft-cc').value = 'custom@example.test';
    app.get('draft-cc').events.input();
    app.get('draft-from').value = 'rakuten@ze.gs';
    app.get('draft-from').events.input();
    assert.equal(app.get('draft-cc').value, 'custom@example.test');

    const reply = harness(page, 'send', '?m=msgfixture1', { responses: {
      compose_status: { ok: true, mode: 'send', account: 'owner@example.test', zeSenders: ['rakuten@ze.gs'] },
    } });
    await reply.login({ credential: 'fictional-google-id' });
    await tick();
    assert.equal(reply.get('reply-from').value, 'owner@example.test');
    assert.equal(reply.get('reply-cc').value, '');
  });
}

test('both pages allow 20,000-character compose and reply bodies', () => {
  for (const page of PAGES) {
    const html = loadPage(page);
    assert.ok(html.includes('<textarea id="draft-message" required maxlength="20000">'));
    assert.ok(html.includes('<textarea id="reply-message" required maxlength="20000">'));
  }
});

test('both pages wire the reader-format favicon set with absolute paths', () => {
  const prod = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const staging = fs.readFileSync(path.join(__dirname, '..', 'staging/index.html'), 'utf8');
  for (const [html, base] of [[prod, '/gmail/'], [staging, '/gmail/staging/']]) {
    assert.ok(html.includes(`<link rel="icon" type="image/svg+xml" href="${base}favicon.svg">`));
    assert.ok(html.includes(`<link rel="manifest" href="${base}manifest.webmanifest">`));
    assert.ok(html.includes(`<link rel="apple-touch-icon" href="${base}icon-180.png">`));
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.name, 'Gmail');
  const pngSize = name => {
    const b = fs.readFileSync(path.join(__dirname, '..', name));
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
  };
  assert.deepEqual(pngSize('icon-180.png'), [180, 180]);
  assert.deepEqual(pngSize('icon-192.png'), [192, 192]);
  assert.deepEqual(pngSize('icon-512.png'), [512, 512]);
  assert.deepEqual(pngSize('icon-maskable-512.png'), [512, 512]);
});

test('404.html bounces deep links back to the app root in query form', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '404.html'), 'utf8');
  assert.ok(html.includes("'/gmail/staging/'"));
  assert.ok(html.includes("'?/' + rest"));
  assert.ok(html.includes('~and~'));
});

// WebMCP: read-only mail tools for AI agents in the browser.
function fakeModelContext() {
  return {
    tools: [],
    options: [],
    registerTool(tool, options) { this.tools.push(tool); this.options.push(options); },
  };
}
function loadWebMcpHelper(page) {
  const source = loadPage(page).match(/\/\/ webmcp:helper:start([\s\S]*?)\/\/ webmcp:helper:end/)[1];
  const warnings = [];
  const context = vm.createContext({ AbortController, console: { warn: (...args) => warnings.push(args) } });
  const helper = vm.runInContext(`${source}\n;({ getModelContext, registerWebMcpTools })`, context);
  return { ...helper, warnings };
}
// Results come from the page's vm realm; compare them as plain JSON.
const plain = value => JSON.parse(JSON.stringify(value));
const storedSeed = page => ({ [page.sessionKey]: JSON.stringify({ sessionToken: 'stored-token', expiresAt: '2999-01-01T00:00:00.000Z' }) });

for (const page of PAGES) {
  test(`[${page.label}] WebMCP helper does nothing when the browser has no modelContext`, () => {
    const { getModelContext, registerWebMcpTools } = loadWebMcpHelper(page);
    assert.equal(getModelContext({ document: {}, navigator: {} }), null);
    assert.equal(getModelContext({ navigator: { modelContext: {} } }), null);
    assert.equal(registerWebMcpTools([{ name: 'x' }], { scope: {} }), null);
    const app = harness(page);
    assert.equal(app.get('gate').hidden, false);
  });

  test(`[${page.label}] WebMCP helper prefers document.modelContext, registers all tools and unregisters on abort`, async () => {
    const { getModelContext, registerWebMcpTools, warnings } = loadWebMcpHelper(page);
    const fromDocument = fakeModelContext();
    const fromNavigator = fakeModelContext();
    assert.equal(getModelContext({ document: { modelContext: fromDocument }, navigator: { modelContext: fromNavigator } }), fromDocument);
    assert.equal(getModelContext({ document: {}, navigator: { modelContext: fromNavigator } }), fromNavigator);

    const outer = new AbortController();
    const controller = registerWebMcpTools([{ name: 'a' }, { name: 'b' }], { scope: { document: { modelContext: fromDocument } }, signal: outer.signal });
    assert.deepEqual(fromDocument.tools.map(t => t.name), ['a', 'b']);
    assert.equal(fromDocument.options[0].signal.aborted, false);
    outer.abort();
    assert.equal(controller.signal.aborted, true);
    assert.equal(fromDocument.options[1].signal.aborted, true);

    const already = new AbortController();
    already.abort();
    assert.equal(registerWebMcpTools([{ name: 'c' }], { scope: { navigator: { modelContext: fakeModelContext() } }, signal: already.signal }).signal.aborted, true);

    const failing = { registerTool(tool) { if (tool.name === 'sync') throw new Error('no'); return Promise.reject(new Error('later')); } };
    registerWebMcpTools([{ name: 'sync' }, { name: 'async' }], { scope: { document: { modelContext: failing } } });
    await tick();
    assert.deepEqual(warnings.map(w => w[1]), ['sync', 'async']);
  });

  test(`[${page.label}] the page registers the read tools as read-only and the write tools as writes`, () => {
    const mc = fakeModelContext();
    harness(page, 'preview', '', { modelContext: mc });
    assert.deepEqual(mc.tools.map(t => t.name), ['search_mail', 'get_thread', 'get_message', 'send_mail', 'reply_to_mail', 'mark_thread_read']);
    // Thread/message readers peek only: gmail-gas thread_detail / message_detail mark mail as read.
    assert.doesNotMatch(loadPage(page).match(/function createWebMcpTools\(\)[\s\S]*?function createWebMcpWriteTools\(\)/)[0], /thread_detail'|message_detail'/);
    for (const tool of mc.tools.slice(0, 3)) {
      assert.equal(tool.annotations.readOnlyHint, true);
      assert.equal(tool.annotations.untrustedContentHint, true);
      assert.equal(tool.inputSchema.type, 'object');
    }
    for (const tool of mc.tools.slice(3)) {
      assert.equal(tool.annotations.readOnlyHint, false);
      assert.equal(tool.inputSchema.type, 'object');
    }
    // Sending mail goes out to other people and cannot be undone.
    for (const name of ['send_mail', 'reply_to_mail']) {
      const tool = mc.tools.find(t => t.name === name);
      assert.equal(tool.annotations.destructiveHint, true);
      assert.match(tool.description, /sends real email to other people and cannot be undone/);
      assert.ok(tool.inputSchema.required.includes('confirm'));
    }
    assert.equal(mc.tools.find(t => t.name === 'mark_thread_read').annotations.destructiveHint, false);
    const fromNavigator = fakeModelContext();
    harness(page, 'preview', '', { navigatorModelContext: fromNavigator });
    assert.equal(fromNavigator.tools.length, 6);
  });

  test(`[${page.label}] WebMCP tools need a signed-in session`, async () => {
    const mc = fakeModelContext();
    const app = harness(page, 'preview', '', { modelContext: mc });
    for (const tool of mc.tools) {
      assert.match((await tool.execute({ thread_id: 't', message_id: 'm' })).error, /Not signed in/);
    }
    assert.equal(app.seen.length, 0);
  });

  test(`[${page.label}] WebMCP search_mail returns summaries only and never opens or marks mail`, async () => {
    const mc = fakeModelContext();
    const longBody = 'あ'.repeat(5000);
    const threads = Array.from({ length: 25 }, (_, i) => ({
      threadId: 'th' + i, subject: 'S' + i, from: 'A <a@example.test>', date: '2026-11-28T03:00:00.000Z',
      snippet: 'x'.repeat(400), messageCount: 2, isUnread: i === 0, hasAttachment: i === 1,
    }));
    const app = harness(page, 'preview', '', {
      modelContext: mc,
      seed: storedSeed(page),
      responses: {
        search_threads: { ok: true, page: 1, pageSize: 25, hasMore: true, threads },
        peek_thread: { ok: true, thread: { id: 'threadfixture1', subject: '架空の用件', messages: [{
          id: 'm1', subject: '架空の用件', from: 'Sender <s@example.test>', to: 'owner@example.test',
          cc: '', replyTo: 'Sender <s@example.test>', date: '2026-11-28T03:00:00.000Z', body: longBody,
          truncated: false, isUnread: true, attachments: [{ name: 'a.pdf' }],
        }] } },
      },
    });
    await tick();
    const tool = name => mc.tools.find(t => t.name === name);
    assert.match(tool('search_mail').description, /nothing is marked as read/);

    const found = plain(await tool('search_mail').execute({ query: 'is:unread', page: 1 }));
    assert.equal(found.page, 1);
    assert.equal(found.has_more, true);
    assert.equal(found.cut_at_limit, true);
    assert.equal(found.threads.length, 20);
    assert.deepEqual(found.threads[0], {
      thread_id: 'th0', subject: 'S0', from: 'A <a@example.test>', date: '2026-11-28T03:00:00.000Z',
      snippet: 'x'.repeat(300) + '…', message_count: 2, unread: true, has_attachment: false,
    });
    assert.equal('body' in found.threads[0], false);
    const search = app.seen.filter(x => x.action === 'search_threads').at(-1);
    assert.deepEqual(plain(search), { action: 'search_threads', sessionToken: 'stored-token', query: 'is:unread', page: 1 });
    assert.equal((await tool('search_mail').execute({ limit: 99, page: -3 })).threads.length, 25);
    assert.equal(app.seen.filter(x => x.action === 'search_threads').at(-1).page, 0);

    const thread = plain(await tool('get_thread').execute({ thread_id: ' threadfixture1 ' }));
    assert.equal(thread.subject, '架空の用件');
    assert.equal(thread.message_count, 1);
    const [message] = thread.messages;
    assert.equal(message.body.length, 4001);
    assert.equal(message.body_truncated, true);
    assert.equal(message.unread, true);
    assert.deepEqual(message.attachments, ['a.pdf']);
    assert.equal('reply_to' in message, false);
    assert.equal('cc' in message, false);
    assert.equal(app.seen.find(x => x.action === 'peek_thread').threadId, 'threadfixture1');
    assert.equal(app.seen.some(x => x.action === 'thread_detail' || x.action === 'message_detail'), false);

    const one = plain(await tool('get_message').execute({ message_id: 'msgfixture1' }));
    assert.equal(one.message.id, 'msgfixture1');
    assert.equal(one.message.thread_id, 'threadfixture1');
    assert.equal(one.message.cc, 'cc@example.test');
    assert.equal(one.message.reply_to, 'reply@example.test');
    assert.equal(one.message.body, '架空の本文です');

    assert.match((await tool('get_thread').execute({})).error, /thread_id/);
    assert.match((await tool('get_message').execute({ message_id: '' })).error, /message_id/);

    const reads = new Set(['validate_session', 'compose_status', 'search_threads', 'peek_thread', 'peek_message']);
    assert.deepEqual(app.seen.filter(x => !reads.has(x.action)), []);
    // The tool does not change the screen.
    assert.equal(app.get('thread').hidden, true);
    assert.equal(app.get('detail').hidden, true);
  });

  test(`[${page.label}] WebMCP search_mail reports failures without raw errors`, async () => {
    const mc = fakeModelContext();
    const app = harness(page, 'preview', '', {
      modelContext: mc,
      seed: storedSeed(page),
      responses: {
        peek_thread: { ok: false, error: 'not_found' },
        peek_message: { ok: false, error: 'boom' },
      },
    });
    await tick();
    const tool = name => mc.tools.find(t => t.name === name);
    app.responses.search_threads = { ok: false };
    assert.equal((await tool('search_mail').execute({})).error, 'The search failed.');
    app.responses.search_threads = new Error('secret-token-in-message');
    const failed = await tool('search_mail').execute({});
    assert.equal(failed.error, 'Could not load the search results (NETWORK).');
    app.responses.peek_thread = new Error('x');
    assert.match((await tool('get_thread').execute({ thread_id: 'x' })).error, /\(NETWORK\)/);
    app.responses.peek_message = { ok: false, error: 'not_found' };
    assert.equal((await tool('get_message').execute({ message_id: 'x' })).error, 'Message not found.');
    app.responses.peek_message = new Error('x');
    assert.match((await tool('get_message').execute({ message_id: 'x' })).error, /\(NETWORK\)/);
  });

  test(`[${page.label}] WebMCP search_mail drops results when the account switches mid-search`, async () => {
    const mc = fakeModelContext();
    const app = harness(page, 'preview', '', { modelContext: mc, seed: storedSeed(page) });
    await tick();
    const tool = mc.tools.find(t => t.name === 'search_mail');
    const fixture = app.responses.search_threads;
    app.responses.exchange_session = { ok: true, sessionToken: 'other-account-token', expiresAt: '2999-01-01T00:00:00.000Z' };
    app.responses.search_threads = async body => {
      // The first account's search is in flight when the user signs in as someone else.
      app.responses.search_threads = fixture;
      assert.equal(body.sessionToken, 'stored-token');
      await app.login({ credential: 'fictional-other-google-id' });
      return { ok: true, page: 0, hasMore: false, threads: [{ threadId: 'first-account-thread', subject: 'first account mail' }] };
    };
    const result = plain(await tool.execute({ query: 'is:unread' }));
    assert.deepEqual(result, { error: 'The sign-in changed while searching (signed out or switched account). Search again.' });
    assert.doesNotMatch(JSON.stringify(result), /first account/);
    // The next call runs under the new account.
    const next = plain(await tool.execute({}));
    assert.equal(next.threads[0].thread_id, 'threadfixture1');
    assert.equal(app.seen.filter(x => x.action === 'search_threads').at(-1).sessionToken, 'other-account-token');
  });

  test(`[${page.label}] WebMCP search_mail drops results when signed in again mid-search with the same token`, async () => {
    const mc = fakeModelContext();
    const app = harness(page, 'preview', '', { modelContext: mc });
    await app.login({ credential: 'fictional-google-id' });
    await tick();
    const tool = mc.tools.find(t => t.name === 'search_mail');
    const fixture = app.responses.search_threads;
    app.responses.search_threads = async () => {
      app.responses.search_threads = fixture;
      // exchange_session hands out the same fixture token again.
      await app.login({ credential: 'fictional-google-id' });
      return fixture;
    };
    assert.match((await tool.execute({})).error, /sign-in changed/);
  });

  test(`[${page.label}] WebMCP search_mail drops results and errors when signed out mid-search`, async () => {
    const mc = fakeModelContext();
    const app = harness(page, 'preview', '', { modelContext: mc, seed: storedSeed(page) });
    await tick();
    const tool = mc.tools.find(t => t.name === 'search_mail');
    app.responses.search_threads = async () => { app.pagehide(); return { ok: true, page: 0, hasMore: false, threads: [{ threadId: 'x' }] }; };
    assert.match((await tool.execute({})).error, /sign-in changed/);
    assert.match((await tool.execute({})).error, /Not signed in/);

    // Same when the in-flight request then fails: no raw error, just the session change.
    const mc2 = fakeModelContext();
    const app2 = harness(page, 'preview', '', { modelContext: mc2, seed: storedSeed(page) });
    await tick();
    app2.responses.search_threads = async () => { app2.pagehide(); throw new Error('secret-token-in-message'); };
    assert.equal((await mc2.tools[0].execute({})).error, 'The sign-in changed while searching (signed out or switched account). Search again.');
  });

  test(`[${page.label}] WebMCP get_thread and get_message drop peek results when the sign-in changes mid-request`, async () => {
    const mc = fakeModelContext();
    const app = harness(page, 'preview', '', { modelContext: mc, seed: storedSeed(page) });
    await tick();
    const tool = name => mc.tools.find(t => t.name === name);
    app.responses.exchange_session = { ok: true, sessionToken: 'other-account-token', expiresAt: '2999-01-01T00:00:00.000Z' };

    // The first account's peek is in flight when the user signs in as someone else.
    app.responses.peek_thread = async body => {
      assert.equal(body.sessionToken, 'stored-token');
      await app.login({ credential: 'fictional-other-google-id' });
      return { ok: true, thread: { id: 'first-account-thread', subject: 'first account mail', messages: [] } };
    };
    const thread = plain(await tool('get_thread').execute({ thread_id: 'first-account-thread' }));
    assert.match(thread.error, /sign-in changed/);
    assert.doesNotMatch(JSON.stringify(thread), /first account/);

    // Same for a single message, and when the in-flight peek then fails.
    app.responses.peek_message = async () => {
      app.pagehide();
      return { ok: true, message: { id: 'm1', subject: 'other account mail', from: 'A <a@example.test>', to: 'o@example.test', date: null, body: 'secret' } };
    };
    const message = plain(await tool('get_message').execute({ message_id: 'm1' }));
    assert.match(message.error, /sign-in changed/);
    assert.doesNotMatch(JSON.stringify(message), /secret/);
    assert.match((await tool('get_message').execute({ message_id: 'm1' })).error, /Not signed in/);
  });

  test(`[${page.label}] WebMCP tools stop working after leaving the page`, async () => {
    const mc = fakeModelContext();
    const app = harness(page, 'preview', '', { modelContext: mc, seed: storedSeed(page) });
    await tick();
    app.pagehide();
    assert.match((await mc.tools[0].execute({})).error, /Not signed in/);
  });
}

// WebMCP write tools: send_mail, reply_to_mail, mark_thread_read.
// Every request is mocked by the harness; nothing reaches gmail-gas.
const sendConfig = { ok: true, mode: 'send', account: 'owner@example.test', zeSenders: ['shop@ze.gs', 'news@ze.gs'] };
const validMail = { to: 'clerk@shop.example.test', subject: '架空の件名', message: '架空の本文', confirm: true };
const writeActions = new Set(['prepare_compose', 'confirm_compose', 'send_status', 'prepare_reply', 'confirm_reply', 'thread_detail', 'message_detail']);
const writes = app => app.seen.filter(x => writeActions.has(x.action));

async function signedIn(page, mode = 'preview', options = {}) {
  const mc = fakeModelContext();
  const app = harness(page, mode, '', { modelContext: mc, seed: storedSeed(page), ...options });
  await tick();
  const tool = name => mc.tools.find(t => t.name === name);
  return { app, mc, tool };
}

for (const page of PAGES) {
  test(`[${page.label}] WebMCP write tools need a signed-in session and send nothing otherwise`, async () => {
    const mc = fakeModelContext();
    const app = harness(page, 'send', '', { modelContext: mc });
    const tool = name => mc.tools.find(t => t.name === name);
    assert.match((await tool('send_mail').execute(validMail)).error, /Not signed in/);
    assert.match((await tool('reply_to_mail').execute({ message_id: 'm1', message: 'x', confirm: true })).error, /Not signed in/);
    assert.match((await tool('mark_thread_read').execute({ thread_id: 't1' })).error, /Not signed in/);
    assert.equal(app.seen.length, 0);
  });

  test(`[${page.label}] WebMCP write tools stop when the saved session is gone, replaced or expired`, async () => {
    for (const change of [
      store => store.delete(page.sessionKey),
      store => store.set(page.sessionKey, JSON.stringify({ sessionToken: 'another-share-link', expiresAt: '2999-01-01T00:00:00.000Z' })),
      store => store.set(page.sessionKey, JSON.stringify({ sessionToken: 'stored-token', expiresAt: '2000-01-01T00:00:00.000Z' })),
    ]) {
      const { app, tool } = await signedIn(page, 'send');
      const before = app.seen.length;
      change(app.store);
      assert.match((await tool('send_mail').execute(validMail)).error, /sign-in changed or ended/);
      assert.match((await tool('reply_to_mail').execute({ message_id: 'm1', message: 'x', confirm: true })).error, /sign-in changed or ended/);
      assert.match((await tool('mark_thread_read').execute({ thread_id: 't1' })).error, /sign-in changed or ended/);
      assert.equal(app.seen.length, before);
    }
  });

  test(`[${page.label}] WebMCP send_mail validates its input and needs confirm: true`, async () => {
    const { app, tool } = await signedIn(page, 'send');
    const send = tool('send_mail');
    const cases = [
      [{ ...validMail, to: undefined }, /to must be one email address/],
      [{ ...validMail, to: 'not an address' }, /to must be one email address/],
      [{ ...validMail, to: 'a@example.test, b@example.test' }, /to must be one email address/],
      [{ ...validMail, subject: '  ' }, /subject is required/],
      [{ ...validMail, subject: 'x'.repeat(161) }, /160 characters/],
      [{ ...validMail, message: '' }, /message is required/],
      [{ ...validMail, message: 'x'.repeat(20001) }, /20,000 characters/],
      [{ ...validMail, from: 'bad' }, /from must be one email address/],
      [{ ...validMail, cc: 'bad@' }, /cc must be one email address/],
      [{ ...validMail, confirm: undefined }, /confirm: true/],
      [{ ...validMail, confirm: 'true' }, /confirm: true/],
    ];
    for (const [input, pattern] of cases) assert.match((await send.execute(input)).error, pattern);
    assert.deepEqual(writes(app), []);
  });

  test(`[${page.label}] WebMCP send_mail in preview mode checks the mail like the screen and sends nothing`, async () => {
    const { app, tool } = await signedIn(page, 'preview');
    // Text being typed in the compose form must survive the tool call.
    app.get('draft-to').value = 'typing@example.test';
    app.get('draft-message').value = 'half-written';
    const result = plain(await tool('send_mail').execute({ ...validMail, cc: '' }));
    assert.equal(result.ok, true);
    assert.equal(result.mode, 'preview');
    assert.equal(result.sent, false);
    assert.match(result.note, /NOT sent/);
    const [prepare, confirm] = writes(app);
    assert.deepEqual(plain(prepare), { action: 'prepare_compose', to: 'clerk@shop.example.test', subject: '架空の件名', message: '架空の本文', from: '', cc: '', sessionToken: 'stored-token' });
    assert.equal(confirm.action, 'confirm_compose');
    assert.equal(confirm.confirmation, 'proof-fixture');
    assert.equal(confirm.sessionToken, 'stored-token');
    assert.equal(app.get('draft-to').value, 'typing@example.test');
    assert.equal(app.get('draft-message').value, 'half-written');
    assert.doesNotMatch(JSON.stringify(result), /stored-token|proof-fixture|AKfycb/);
  });

  test(`[${page.label}] WebMCP send_mail sends with the screen's sender defaults, waits for the outcome and refreshes the list`, async () => {
    const { app, tool } = await signedIn(page, 'send', { responses: {
      compose_status: sendConfig,
      confirm_compose: { ok: true, mode: 'send', sent: 'pending', attempt: 'attempt-1' },
      send_status: { ok: true, status: 'sent' },
    } });
    const listed = app.seen.filter(x => x.action === 'search_threads').length;
    const result = plain(await tool('send_mail').execute(validMail));
    assert.deepEqual(result, { ok: true, mode: 'send', sent: true,
      mail: { to: 'clerk@shop.example.test', from: 'shop@ze.gs', cc: 'ff@ze.gs', subject: '架空の件名' } });
    const sent = writes(app);
    assert.deepEqual(sent.map(x => x.action), ['prepare_compose', 'confirm_compose', 'send_status']);
    assert.equal(sent[0].from, 'shop@ze.gs');
    assert.equal(sent[0].cc, 'ff@ze.gs');
    assert.equal(sent[2].attempt, 'attempt-1');
    await tick();
    const refresh = app.seen.filter(x => x.action === 'search_threads');
    assert.equal(refresh.length, listed + 1);
    assert.equal(refresh.at(-1).fresh, true);

    // An explicit sender and no CC are used as given.
    app.responses.confirm_compose = { ok: true, mode: 'send', sent: true, duplicate: true };
    const again = plain(await tool('send_mail').execute({ ...validMail, from: 'owner@example.test', cc: '' }));
    assert.equal(again.duplicate, true);
    assert.equal(writes(app).at(-2).from, 'owner@example.test');
    assert.equal(writes(app).at(-2).cc, '');
  });

  test(`[${page.label}] WebMCP send_mail reports refusals, failures and unknown outcomes without raw errors`, async () => {
    const { app, tool } = await signedIn(page, 'send', { responses: { compose_status: sendConfig } });
    app.responses.prepare_compose = { ok: false, error: 'invalid_draft' };
    assert.match((await tool('send_mail').execute(validMail)).error, /not accepted \(invalid_draft\)\. Nothing was sent/);
    assert.equal(writes(app).some(x => x.action === 'confirm_compose'), false);
    app.responses.prepare_compose = new Error('secret-token-in-message');
    assert.equal((await tool('send_mail').execute(validMail)).error, 'Could not send the mail (NETWORK). Nothing was sent.');
    app.responses.prepare_compose = { ok: true, mode: 'send', confirmation: 'proof-fixture' };
    app.responses.confirm_compose = { ok: false, error: 'busy' };
    assert.match((await tool('send_mail').execute(validMail)).error, /Not sent \(busy\)/);
    app.responses.confirm_compose = new Error('secret-token-in-message');
    const unknown = await tool('send_mail').execute(validMail);
    assert.match(unknown.error, /Do not send it again/);
    assert.doesNotMatch(unknown.error, /secret/);
    app.responses.confirm_compose = { ok: true, mode: 'send', sent: 'pending', attempt: 'a2' };
    app.responses.send_status = { ok: true, status: 'failed' };
    assert.match((await tool('send_mail').execute(validMail)).error, /Sending failed/);
    app.responses.send_status = { ok: true, status: 'unknown' };
    assert.match((await tool('send_mail').execute(validMail)).error, /Could not confirm whether the mail was sent/);
  });

  test(`[${page.label}] WebMCP send_mail says when sending is not available`, async () => {
    const { app, tool } = await signedIn(page, false);
    assert.match((await tool('send_mail').execute(validMail)).error, /not available/);
    assert.match((await tool('reply_to_mail').execute({ message_id: 'm1', message: 'x', confirm: true })).error, /not available/);
    assert.deepEqual(writes(app), []);
  });

  test(`[${page.label}] WebMCP send_mail never confirms after the sign-in changes between the check and the send`, async () => {
    const { app, tool } = await signedIn(page, 'send', { responses: { compose_status: sendConfig } });
    app.responses.exchange_session = { ok: true, sessionToken: 'other-account-token', expiresAt: '2999-01-01T00:00:00.000Z' };
    app.responses.prepare_compose = async body => {
      assert.equal(body.sessionToken, 'stored-token');
      await app.login({ credential: 'fictional-other-google-id' });
      return { ok: true, mode: 'send', confirmation: 'proof-fixture' };
    };
    assert.match((await tool('send_mail').execute(validMail)).error, /sign-in changed or ended.*Nothing more was done/);
    assert.equal(app.seen.some(x => x.action === 'confirm_compose'), false);

    // A different share link saved on this device (same page session) stops it too.
    const second = await signedIn(page, 'send', { responses: { compose_status: sendConfig } });
    second.app.responses.prepare_compose = async () => {
      second.app.store.set(page.sessionKey, JSON.stringify({ sessionToken: 'another-share-link', expiresAt: '2999-01-01T00:00:00.000Z' }));
      return { ok: true, mode: 'send', confirmation: 'proof-fixture' };
    };
    assert.match((await second.tool('send_mail').execute(validMail)).error, /sign-in changed or ended/);
    assert.equal(second.app.seen.some(x => x.action === 'confirm_compose'), false);
  });

  test(`[${page.label}] WebMCP send_mail drops the result when the sign-in ends while sending`, async () => {
    const { app, tool } = await signedIn(page, 'send', { responses: { compose_status: sendConfig } });
    const listed = app.seen.filter(x => x.action === 'search_threads').length;
    app.responses.confirm_compose = async () => { app.pagehide(); return { ok: true, mode: 'send', sent: true }; };
    const result = plain(await tool('send_mail').execute(validMail));
    assert.deepEqual(Object.keys(result), ['error']);
    assert.match(result.error, /may already have been sent: do not send it again/);
    await tick();
    // Nothing is shown on the screen afterwards.
    assert.equal(app.seen.filter(x => x.action === 'search_threads').length, listed);
    assert.equal(app.get('compose-status').textContent, '');

    // Same while waiting for the outcome of a pending send.
    const second = await signedIn(page, 'send', { responses: {
      compose_status: sendConfig,
      confirm_compose: { ok: true, mode: 'send', sent: 'pending', attempt: 'a3' },
    } });
    second.app.responses.send_status = async () => { second.app.pagehide(); return { ok: true, status: 'sent' }; };
    assert.match((await second.tool('send_mail').execute(validMail)).error, /may already have been sent/);
  });

  test(`[${page.label}] WebMCP reply_to_mail validates its input and needs confirm: true`, async () => {
    const { app, tool } = await signedIn(page, 'send');
    const reply = tool('reply_to_mail');
    const ok = { message_id: 'msgfixture1', message: '架空の返信', confirm: true };
    const cases = [
      [{ ...ok, message_id: '' }, /message_id is required/],
      [{ ...ok, message_id: '../x' }, /not a valid message id/],
      [{ ...ok, message: ' ' }, /message is required/],
      [{ ...ok, message: 'x'.repeat(20001) }, /20,000 characters/],
      [{ ...ok, from: 'nope' }, /from must be one email address/],
      [{ ...ok, cc: 'a@b c' }, /cc must be one email address/],
      [{ ...ok, confirm: false }, /confirm: true/],
    ];
    for (const [input, pattern] of cases) assert.match((await reply.execute(input)).error, pattern);
    assert.deepEqual(writes(app), []);
    assert.equal(app.seen.some(x => x.action === 'peek_message'), false);
  });

  test(`[${page.label}] WebMCP reply_to_mail replies from the addressed alias without marking the mail read`, async () => {
    const { app, tool } = await signedIn(page, 'send', { responses: {
      compose_status: sendConfig,
      peek_message: { ok: true, message: { id: 'msgfixture1', to: 'Shop <shop@ze.gs>', from: 'Clerk <clerk@example.test>', subject: '架空の用件', body: 'x' } },
      prepare_reply: { ok: true, mode: 'send', confirmation: 'reply-proof-fixture',
        preview: { to: 'Clerk <clerk@example.test>', from: 'shop@ze.gs', cc: 'ff@ze.gs', subject: 'Re: 架空の用件' } },
      confirm_reply: { ok: true, mode: 'send', sent: true },
    } });
    const result = plain(await tool('reply_to_mail').execute({ message_id: ' msgfixture1 ', message: '架空の返信', confirm: true }));
    assert.deepEqual(result, { ok: true, mode: 'send', sent: true, reply: {
      message_id: 'msgfixture1', to: 'Clerk <clerk@example.test>', from: 'shop@ze.gs', cc: 'ff@ze.gs', subject: 'Re: 架空の用件' } });
    const sent = writes(app);
    assert.deepEqual(sent.map(x => x.action), ['prepare_reply', 'confirm_reply']);
    assert.deepEqual(plain(sent[0]), { action: 'prepare_reply', messageId: 'msgfixture1', message: '架空の返信', from: 'shop@ze.gs', cc: 'ff@ze.gs', sessionToken: 'stored-token' });
    assert.equal(sent[1].confirmation, 'reply-proof-fixture');
    assert.equal(app.seen.some(x => x.action === 'message_detail'), false);

    // Given a sender, it does not even peek.
    const peeks = app.seen.filter(x => x.action === 'peek_message').length;
    await tool('reply_to_mail').execute({ message_id: 'msgfixture1', message: 'x', from: 'owner@example.test', confirm: true });
    assert.equal(app.seen.filter(x => x.action === 'peek_message').length, peeks);
    assert.equal(writes(app).at(-2).from, 'owner@example.test');
    assert.equal(writes(app).at(-2).cc, '');

    app.responses.peek_message = { ok: false, error: 'not_found' };
    assert.equal((await tool('reply_to_mail').execute({ message_id: 'gone', message: 'x', confirm: true })).error, 'Message not found.');
  });

  test(`[${page.label}] WebMCP reply_to_mail in preview mode sends nothing`, async () => {
    const { app, tool } = await signedIn(page, 'preview');
    const result = plain(await tool('reply_to_mail').execute({ message_id: 'msgfixture1', message: 'x', confirm: true }));
    assert.equal(result.sent, false);
    assert.equal(result.mode, 'preview');
    assert.equal(result.reply.subject, 'Re: 架空の用件');
    assert.deepEqual(writes(app).map(x => x.action), ['prepare_reply', 'confirm_reply']);
  });

  test(`[${page.label}] WebMCP reply_to_mail stops when the sign-in changes mid-request`, async () => {
    const { app, tool } = await signedIn(page, 'send', { responses: { compose_status: sendConfig } });
    app.responses.exchange_session = { ok: true, sessionToken: 'other-account-token', expiresAt: '2999-01-01T00:00:00.000Z' };
    app.responses.peek_message = async () => {
      await app.login({ credential: 'fictional-other-google-id' });
      return { ok: true, message: { id: 'm1', to: 'shop@ze.gs' } };
    };
    assert.match((await tool('reply_to_mail').execute({ message_id: 'm1', message: 'x', confirm: true })).error, /sign-in changed or ended/);
    assert.deepEqual(writes(app), []);

    const second = await signedIn(page, 'send', { responses: { compose_status: sendConfig } });
    second.app.responses.confirm_reply = async () => { second.app.pagehide(); return { ok: true, mode: 'send', sent: true }; };
    const result = plain(await second.tool('reply_to_mail').execute({ message_id: 'm1', message: 'x', from: 'shop@ze.gs', confirm: true }));
    assert.deepEqual(Object.keys(result), ['error']);
    assert.match(result.error, /may already have been sent/);
  });

  test(`[${page.label}] WebMCP mark_thread_read marks the thread read like opening it and returns no content`, async () => {
    const { app, tool } = await signedIn(page, 'preview');
    const listed = app.seen.filter(x => x.action === 'search_threads').length;
    const result = plain(await tool('mark_thread_read').execute({ thread_id: ' threadfixture1 ' }));
    assert.deepEqual(result, { ok: true, thread_id: 'threadfixture1', marked_read: true });
    assert.deepEqual(plain(writes(app)), [{ action: 'thread_detail', threadId: 'threadfixture1', sessionToken: 'stored-token' }]);
    await tick();
    assert.equal(app.seen.filter(x => x.action === 'search_threads').length, listed + 1);
    // The screen stays where it was.
    assert.equal(app.get('thread').hidden, true);

    assert.match((await tool('mark_thread_read').execute({})).error, /thread_id is required/);
    assert.match((await tool('mark_thread_read').execute({ thread_id: 'a/b' })).error, /not a valid thread id/);
    app.responses.thread_detail = { ok: false, error: 'not_found' };
    assert.equal((await tool('mark_thread_read').execute({ thread_id: 'gone' })).error, 'Thread not found.');
    app.responses.thread_detail = new Error('secret-token-in-message');
    assert.equal((await tool('mark_thread_read').execute({ thread_id: 'x' })).error, 'Could not mark the thread as read (NETWORK).');
  });

  test(`[${page.label}] WebMCP mark_thread_read drops the result when the sign-in ends mid-request`, async () => {
    const { app, tool } = await signedIn(page, 'preview');
    const listed = app.seen.filter(x => x.action === 'search_threads').length;
    app.responses.thread_detail = async () => { app.pagehide(); return app.responses.search_threads && { ok: true, thread: { id: 't', messages: [] } }; };
    assert.match((await tool('mark_thread_read').execute({ thread_id: 't' })).error, /sign-in changed or ended/);
    await tick();
    assert.equal(app.seen.filter(x => x.action === 'search_threads').length, listed);
  });
}
