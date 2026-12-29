'use strict';
// Shared browser fixture. Serve a compiled WebUI on loopback with synthetic device data.
const path = require('node:path');
const fs = require('node:fs');
const {startFixture} = require('./fixture-server.cjs');
const REPO = path.resolve(__dirname, '..', '..');

async function launch() {
  const { chromium } = require('../prompts/node_modules/playwright');
  return chromium.launch({ channel: 'chrome', headless: true });
}

function pageUrl(origin, route = '/', { state = 'populated', role = 'root', lang = 'zh-CN', extra = '' } = {}) {
  return `${origin}/?state=${state}&role=${role}&lang=${lang}${extra}#${route}`;
}

function mkdirp(p) { fs.mkdirSync(p, { recursive: true }); return p; }

module.exports = { REPO, startFixture, launch, pageUrl, mkdirp };
