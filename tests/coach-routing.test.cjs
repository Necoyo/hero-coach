const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const root = 'https://necoyo.github.io/hero-coach/';

test('both preview bookmarks replace the current entry and retain profile settings', () => {
  const script = read('preview/index.html').match(/<script>([\s\S]+?)<\/script>/)[1];
  for (const suffix of ['preview/', 'preview/index.html']) {
    for (const hash of ['', '#player=Pilot-1234&role=tank&aim=1', '#ow-profile=%7B%22role%22%3A%22tank%22%7D']) {
      const location = new URL(root + suffix + '?v=3&test=1' + hash);
      let destination;
      location.replace = url => { destination = url; };
      vm.runInNewContext(script, { URL, location });
      assert.equal(destination, root + '?test=1' + hash);
    }
  }
});

test('Coach personal bookmarks reopen from the main route with choices and no stats', () => {
  const account = { player:'Pílót-12345', platform:'console', region:'asia' };
  const state = {
    HeroCoachReference:{friends:[]}, window:{addEventListener(){}}, URL, URLSearchParams,
    location:new URL(root + 'index.html?old=1'), account, personal:true, profileProvider:'overfast',
    wallpaper:'street', streetSeason:'christmas', history:{ replaceState(_, title, url){ state.cleaned=url; } }
  };
  const links = vm.runInNewContext(read('assets/js/coach-links.js') + '\ncoachLinks;', state);
  assert.equal(links.read(), undefined);
  state.location = new URL(links.build('damage','all'));
  assert.equal(state.location.pathname, '/hero-coach/');
  assert.equal(state.location.search, '');
  assert.deepEqual({...links.read()}, {
    ...account, preferred:'damage', view:'all', lessAim:true, wallpaper:'street', season:'christmas', provider:'overfast'
  });
  assert.equal(state.cleaned, '/hero-coach/');
  state.location.hash = '#player=invalid';
  assert.equal(links.read().invalid, true);
});

test('the Coach entry loads available assets and links to the other tools', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /noindex|current version|hero coach preview|href="\.\.\/"/i);
  const links = [...html.matchAll(/<a [^>]*data-tool href="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(links, ['/', '/hero-coach/map-picks/', '/hero-coach/OW2-Tracking-Tester.html']);
  for (const [,file] of html.matchAll(/(?:src|href)="(assets\/[^"?]+)/g)) assert.ok(read(file).length, file);
  assert.match(html, /id="homeCoach" href="#top"/);
  assert.match(html, /id="clearProfile"[^>]+href=|href="\.\/" id="clearProfile"/);
});
