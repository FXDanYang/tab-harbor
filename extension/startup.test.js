'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// @lat: [[startup#Optional fonts never block the workspace]]
test('fonts are served locally and never block the workspace', async () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /<link rel="stylesheet" href="fonts\.css">/);
  assert.doesNotMatch(html, /fonts\.googleapis\.com/);
  assert.doesNotMatch(html, /optionalFonts/);

  const fontsCss = fs.readFileSync(path.join(__dirname, 'fonts.css'), 'utf8');
  assert.match(fontsCss, /font-family: 'Public Sans'/);
  assert.match(fontsCss, /font-display: swap/);
  assert.ok(fs.existsSync(path.join(__dirname, 'fonts', 'public-sans.woff2')));
  assert.ok(fs.existsSync(path.join(__dirname, 'fonts', 'libre-caslon-display-400.woff2')));

  let mountStarted = false;
  const context = vm.createContext({
    document: { getElementById: () => null },
    TabHarborDashboardRuntime: {
      mountDashboardRuntime: () => {
        mountStarted = true;
        return Promise.resolve();
      },
    },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8'), context);
  assert.equal(mountStarted, true);
});
