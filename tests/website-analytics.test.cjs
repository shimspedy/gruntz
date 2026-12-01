const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const site = path.join(__dirname, '..', 'website');
const read = file => fs.readFileSync(path.join(site, file), 'utf8');
const loader = read('public/analytics.js');
const HOME = 'https://gruntzfit.com';

function open(address) {
  const added = [];
  const url = new URL(address);
  const window = { location: { href: url.href } };
  const document = {
    createElement: () => {
      const tag = {};
      tag.setAttribute = (name, value) => { tag[name] = value; };
      return tag;
    },
    head: { appendChild: tag => added.push(tag) },
  };
  vm.runInNewContext(loader, { window, document, URL });
  return { added, hook: window.gruntzBeforeSend };
}

test('website analytics loads on every public section', () => {
  const skip = new Set(['admin', 'join', '404', 'index', 'search-index.json']);
  const sections = fs.readdirSync(path.join(site, 'src/pages'))
    .map(name => name.replace(/\.(astro|ts)$/, ''))
    .filter(name => !skip.has(name))
    .map(name => `/${name}/`);
  const deep = ['/', '/?utm_source=x&fbclid=abc', '/tools/army/promotion-points-calculator/', '/reference/ranks/army/sergeant/pay/', '/training/#plan'];
  for (const page of [...sections, ...deep]) {
    const { added } = open(HOME + page);
    assert.equal(added.length, 1, page);
    assert.equal(added[0].src, '/px.js');
    assert.equal(added[0]['data-api'], 'https://asuito.com/api/px');
    assert.equal(added[0]['data-before-send'], 'gruntzBeforeSend');
    assert.equal(added[0]['data-inline-forms'], 'off');
  }
});

test('website analytics never loads on admin, team invites, unknown pages or previews', () => {
  for (const page of ['/admin', '/admin/', '/join', '/join/', '/join/#ABC234', '/nope/']) {
    assert.equal(open(HOME + page).added.length, 0, page);
  }
  for (const origin of ['https://deploy-preview-1--gruntz.netlify.app', 'http://localhost:4321']) {
    assert.equal(open(`${origin}/`).added.length, 0, origin);
  }
  assert.ok(!read('src/pages/admin.astro').includes('analytics.js'));
  assert.ok(!read('src/pages/admin.astro').includes('BaseLayout'));
});

test('website analytics reports carry no private addresses', () => {
  const { hook } = open(`${HOME}/`);
  const view = hook('event', {
    url: `${HOME}/tools/?email=a%40b.co&utm_source=meta&fbclid=abc#secret`,
    referrer: `${HOME}/join/?code=ABC234`,
  });
  assert.equal(view.url, `${HOME}/tools/?utm_source=meta`);
  assert.equal(view.referrer, `${HOME}/`);
  assert.equal(hook('event', { url: `${HOME}/`, referrer: 'https://www.google.com/search?q=private' }).referrer, 'https://www.google.com/search');
  assert.equal(hook('event', { url: `${HOME}/join/#ABC234`, referrer: '' }), null);
  for (const kind of ['leave', 'outbound', 'heat', 'vitals']) {
    for (const bad of ['/join/#ABC234', '/admin/', '/?email=a%40b.co', '/#access_token=x']) {
      assert.equal(hook(kind, { url: HOME + bad }), null, `${kind} ${bad}`);
    }
    assert.ok(hook(kind, { url: `${HOME}/training/?fbclid=abc&utm_source=meta#week-1` }), kind);
  }
});

test('the px.js copy and the security policy match what the analytics loader needs', () => {
  const px = read('public/px.js');
  for (const name of ['data-token', 'data-api', 'data-before-send', 'data-inline-forms']) assert.ok(px.includes(name), name);
  const policy = read('public/_headers').match(/Content-Security-Policy: (.*)/)[1];
  const rule = name => policy.split('; ').find(part => part.startsWith(`${name} `));
  assert.ok(rule('connect-src').split(' ').includes('https://asuito.com/api/px'));
  assert.ok(!rule('script-src').includes('asuito'));
  assert.match(read('src/layouts/BaseLayout.astro'), /<script is:inline defer src="\/analytics\.js">/);
});
