'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/spectral.js');
const model = require('../src/core.js');
const engine = require('../src/engine.js');

test('photon units and full retention at the selected operating point', () => {
  const p = model.defaults;
  assert.equal(model.countsPerCycle(p.psi, p.dwell), 21.3);
  const selected = model.stages(2.6, p);
  assert.ok(Math.abs(selected.retained - 0.2859114411451487) < 1e-10);
  assert.ok(model.stages(3, p).retained < selected.retained);
});

test('the population-weighted prediction and seeded finite sample', () => {
  const p = model.defaults;
  const preview = engine.preview(p);
  assert.ok(Math.abs(preview.idealAbsolute - 0.42396882490052257) < 1e-10);
  const sample = engine.simulate(p);
  assert.deepEqual([sample.N, sample.detected, sample.localized, sample.retained], [5000, 3952, 3254, 2057]);
});

test('landing bookmarks reach the distributed interactive entry', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const root = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'start.html'), 'utf8');
  const script = Array.from(html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi), match => match[1])
    .find(body => body.includes('location.replace'));
  assert.ok(script, 'Expected a landing-page bookmark handler');
  for (const hash of ['#explore', '#science', '#export', '#stage-2', '#home']) {
    let destination;
    const search = '?theme=dark';
    vm.runInNewContext(script, { location: { hash, search, replace: url => { destination = url; } } });
    if (hash === '#home') {
      assert.equal(destination, undefined);
    } else {
      assert.equal(destination, 'interactive/MINFLUX_Tracking_Window_Explorer.html' + search + hash);
      assert.ok(fs.statSync(path.join(root, destination.split('?')[0])).isFile());
    }
  }
});
