/* Offline frontend regressions. No packages or model calls required. */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'frontend/app.js'), 'utf8');
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'frontend/data/export.json'), 'utf8'));

function harness(protocol = 'http:', fetchImpl = async () => ({ ok: true, json: async () => fixture })) {
  const nodes = new Map();
  function node() {
    return {
      children: [], listeners: {}, listenerCounts: {}, hidden: true,
      replaceChildren(...children) { this.children = children; },
      appendChild(child) { this.children.push(child); },
      addEventListener(name, handler) {
        this.listeners[name] = handler;
        this.listenerCounts[name] = (this.listenerCounts[name] || 0) + 1;
      },
      setAttribute() {}, removeAttribute() {}
    };
  }
  const document = {
    readyState: 'loading', addEventListener() {},
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, node());
      return nodes.get(id);
    },
    createElement: node, querySelectorAll: () => [],
    documentElement: node(), head: node()
  };
  const calls = [];
  let reloads = 0;
  const window = { location: { protocol, reload() { reloads++; } } };
  const context = vm.createContext({
    document, window, Node: Object,
    fetch: (...args) => { calls.push(args); return fetchImpl(...args); }
  });
  vm.runInContext(source, context);
  return { context, document, window, calls, get reloads() { return reloads; } };
}

function text(node) {
  return (node.textContent || '') + node.children.map(text).join('');
}

const settle = () => new Promise(resolve => setImmediate(resolve));

test('record labels distinguish empty, synthetic, mixed and non-synthetic exports', () => {
  const h = harness();
  for (const [total, synthetic, expected] of [
    [0, 0, 'No records'],
    [2, 2, 'All 2 records synthetic'],
    [2, 1, '1 of 2 records synthetic'],
    [2, 0, '2 attempts · 0 synthetic']
  ]) {
    h.context.renderMasthead({
      ...fixture, attempts: Array(total).fill({}),
      synthetic_records: synthetic, all_records_synthetic: total > 0 && synthetic === total
    });
    assert.equal(h.document.getElementById('synthetic-chip').textContent, expected);
  }
});

// These tests cover the shipped loader, not the retained browser-run proposal.
for (const protocol of ['http:', 'file:']) {
  test(protocol + ' uses a preloaded wrapper without fetching', () => {
    const h = harness(protocol);
    let rendered;
    h.context.renderOrFail = data => { rendered = data; };
    h.window.LANTERN_EXPORT = fixture;
    h.context.load();
    assert.equal(rendered, fixture);
    assert.equal(h.calls.length, 0);
    assert.equal(h.document.head.children.length, 0);
  });
}

test('a successful JSON fetch renders the export without loading a wrapper', async () => {
  const h = harness();
  let rendered;
  h.context.renderOrFail = data => { rendered = data; };
  h.context.load();
  await settle();
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0][0], 'data/export.json');
  assert.equal(rendered, fixture);
  assert.equal(h.document.head.children.length, 0);
});

test('a structurally invalid fetched export surfaces its missing fields', async () => {
  const h = harness('http:', async () => ({ ok: true, json: async () => ({}) }));
  h.context.load();
  await settle();
  assert.equal(h.document.getElementById('load-error').hidden, false);
  assert.match(text(h.document.getElementById('load-error')), /missing field/);
  assert.equal(h.document.head.children.length, 0);
});

for (const [failure, fetchImpl] of [
  ['HTTP error', async () => ({ ok: false, status: 404 })],
  ['network rejection', async () => { throw new Error('offline'); }],
  ['invalid JSON', async () => ({ ok: true, json: async () => { throw new SyntaxError('invalid'); } })]
]) {
  test(failure + ' falls back asynchronously to the wrapper', async () => {
    const h = harness('http:', fetchImpl);
    let rendered;
    h.context.renderOrFail = data => { rendered = data; };
    h.context.load();
    assert.equal(h.document.head.children.length, 0);
    await settle();
    assert.equal(h.document.head.children.length, 1);
    const script = h.document.head.children[0];
    assert.equal(script.src, 'data/export.js');
    h.window.LANTERN_EXPORT = fixture;
    script.onload();
    assert.equal(rendered, fixture);
  });
}

test('a file page falls back after its JSON fetch is blocked', async () => {
  const h = harness('file:', async () => { throw new Error('file fetch blocked'); });
  let rendered;
  h.context.renderOrFail = data => { rendered = data; };
  h.context.load();
  await settle();
  assert.equal(h.calls.length, 1);
  const script = h.document.head.children[0];
  assert.equal(script.src, 'data/export.js');
  h.window.LANTERN_EXPORT = fixture;
  script.onload();
  assert.equal(rendered, fixture);
});

test('missing and unreadable wrappers show a visible error', async () => {
  for (const event of ['onload', 'onerror']) {
    const h = harness('file:', async () => { throw new Error('blocked'); });
    h.context.load();
    await settle();
    h.document.head.children[0][event]();
    assert.equal(h.document.getElementById('load-error').hidden, false);
    assert.match(text(h.document.getElementById('load-error')), /Could not load the export/);
  }
});

test('an invalid wrapper surfaces its structural error', async () => {
  const h = harness('file:', async () => { throw new Error('blocked'); });
  h.context.load();
  await settle();
  h.window.LANTERN_EXPORT = {};
  h.document.head.children[0].onload();
  assert.equal(h.document.getElementById('load-error').hidden, false);
  assert.match(text(h.document.getElementById('load-error')), /missing field/);
});
