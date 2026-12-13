import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Script } from 'node:vm';

const root = new URL('../', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const entry = readFileSync(new URL(pkg.exports['./client'], root), 'utf8');
const script = new Script(entry, { filename: 'client.js' });

test('the packaged client includes each local asset once, preserving alpha and source bytes', () => {
  const embedded = [...entry.matchAll(/data:image\/(png|webp);base64,([A-Za-z0-9+/=]+)/g)];
  assert.equal(embedded.length, 4);
  for (const file of ['day.png', 'night.png', 'pink.webp', 'yellow.webp']) {
    const bytes = readFileSync(new URL('assets/' + file, root));
    assert.equal(embedded.filter(([, type, data]) =>
      file.endsWith('.' + type) && bytes.equals(Buffer.from(data, 'base64'))).length, 1, file);
  }
});

// Only model the host landmarks the plugin reads. Their bounds are supplied
// independently of the artwork, as in a resized or custom-width conversation.
function host() {
  const observers = new Set();
  const frames = new Map();
  class Observer {
    constructor(callback) { this.callback = callback; }
    observe() { observers.add(this); }
    disconnect() { observers.delete(this); }
  }
  class Element extends EventTarget {
    children = [];
    dataset = {};
    style = { setProperty(key, value) { this[key] = value; } };
    setAttribute(name, value) { this[name] = value; }
    hasAttribute(name) { return Object.hasOwn(this, name); }
    append(node) {
      this.children.push(node);
      node.parentElement = this;
    }
    prepend(node) { this.append(node); }
    remove() {
      if (!this.parentElement) return;
      const children = this.parentElement.children;
      children.splice(children.indexOf(this), 1);
      this.parentElement = null;
    }
    decode() { return Promise.resolve(); }
    getBoundingClientRect() {
      return { left: this.left, right: this.right, width: this.right - this.left, height: 1080 };
    }
  }
  const box = (left, right) => Object.assign(new Element(), { left, right });
  const frame = box(0, 1920);
  const sidebar = box(0, 280);
  const panel = box(1920, 1920);
  const body = box(280, 1920);
  const flow = box(620, 1460);
  const card = box(670, 1550);
  body.dataset.contentPhase = 'active';
  body.querySelector = selector => ({ '[data-chat-flow]': flow, '[data-composer-card]': card })[selector];
  frame.querySelectorAll = () => [body];
  frame.querySelector = selector => selector.includes('sidebarCol') ? sidebar : panel;
  const head = new Element();
  const document = {
    body, head, createElement: () => new Element(),
    querySelector: selector => selector.startsWith('style') ? head.children[0] : { parentElement: frame },
  };
  let plugin, palette;
  const window = { __ModuleLoader__: { load({ id, factory }) {
    assert.equal(id, pkg.name);
    plugin = factory();
  } } };
  script.runInNewContext({
    window, document, Event, ResizeObserver: Observer, MutationObserver: Observer,
    requestAnimationFrame(fn) { frames.set(1, fn); return 1; },
    cancelAnimationFrame(handle) { frames.delete(handle); },
  });
  function enable() {
    const cleanups = [];
    plugin.apply({
      theme: { overrideTokens(source, values) {
        assert.equal(source, pkg.name);
        const layer = { values };
        palette = layer;
        return () => { if (palette === layer) palette = null; };
      } },
      effect(setup) { cleanups.push(setup()); },
    });
    return () => { for (const dispose of cleanups.reverse()) dispose(); };
  }
  return {
    frame, head, body, sidebar, panel, flow, card, observers, frames, enable,
    colors: () => palette?.values,
    resize() { for (const observer of [...observers]) observer.callback([]); },
  };
}

test('actors respect the union of the transcript and composer at both edges', () => {
  const app = host();
  const disable = app.enable();
  const scene = app.frame.children[0];
  assert.equal(scene['aria-hidden'], 'true');
  const actor = name => scene.children.find(node => node.dataset.actor === name);
  const pink = actor('pink');
  const yellow = actor('yellow');
  const left = node => parseFloat(node.style.left);
  const right = node => left(node) + parseFloat(node.style.width);
  assert.ok(left(pink) >= app.sidebar.right && right(pink) <= app.flow.left - 48);
  assert.ok(left(yellow) >= app.card.right + 48 && right(yellow) <= app.panel.left);
  app.panel.left = app.body.right = 1590;
  app.resize();
  assert.equal(yellow.hidden, true);
  assert.equal(pink.hidden, false);
  app.panel.left = app.body.right = 1920;
  app.sidebar.right = app.body.left = 56;
  app.card.left = 350;
  app.flow.right = 1690;
  app.resize();
  assert.equal(yellow.hidden, false);
  assert.ok(right(pink) <= app.card.left && left(yellow) >= app.flow.right);
  disable();
});

test('the first message keeps the welcome scene and its light in both themes', () => {
  const app = host();
  app.body.dataset.contentPhase = 'hero';
  const disable = app.enable();
  const scene = app.frame.children[0];
  const glow = scene.children.find(node => node.className === 'kr-veil');
  const span = [glow.style.left, glow.style.width];
  assert.equal(scene.dataset.view, 'room');
  app.body.dataset.contentPhase = 'active';
  app.resize();
  assert.equal(app.frame.children[0], scene);
  assert.equal(scene.dataset.view, 'room');
  assert.deepEqual([glow.style.left, glow.style.width], span);
  const css = app.head.children[0].textContent;
  assert.doesNotMatch(css, /data-content-phase="active"[^{}]*\{[^{}]*background:\s*(?!\s*transparent)[^;]+;/);
  assert.doesNotMatch(css, /\.kr-veil\s*\{[^{}]*linear-gradient/);
  disable();
});

test('a replacement, late disposal and re-enable leave one palette, style and scene', () => {
  const app = host();
  const first = app.enable();
  const second = app.enable();
  first();
  assert.equal(app.frame.children.length, 1);
  assert.equal(app.head.children.length, 1);
  assert.equal(app.observers.size, 2);
  const tokens = app.colors();
  for (const pair of Object.values(tokens)) {
    assert.equal(typeof pair.light, 'string');
    assert.equal(typeof pair.dark, 'string');
  }
  assert.equal(tokens['--dsw-alias-label-primary'].light, '#282523');
  assert.equal(tokens['--dsw-alias-label-primary'].dark, '#f1f4f9');
  assert.equal(tokens['--dsw-alias-appearance-selected-fill'].dark, '#443529');
  assert.equal(tokens['--dsw-menu-surface-fill'].light, '#ffffff');
  assert.doesNotMatch(app.head.children[0].textContent, /--dsh-chat-content-width\s*:/);
  for (const observer of app.observers) observer.callback([{ type: 'attributes' }]);
  assert.equal(app.frames.size, 1);
  second();
  assert.equal(app.frames.size, 0);
  assert.equal(app.observers.size, 0);
  assert.equal(app.frame.children.length + app.head.children.length, 0);
  assert.equal(app.colors(), undefined);
  const last = app.enable();
  assert.equal(app.frame.children.length, 1);
  last();
  assert.equal(app.observers.size, 0);
});
