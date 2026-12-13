const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.NODE_ENV = 'test';
process.env.KODIK_TOKEN = 'local-test-only';
const { searchAnime, animeBySelection, isKodikOrigin } = require('../src/services/kodik');

test('Catalogue merges requests, supports keyboard correction and returns trusted episodes', async t => {
  const calls = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'error');
    const params = new URL(url).searchParams;
    calls.push(params.get('title'));
    const found = params.get('title') === 'джоджо' || params.get('shikimori_id') === '42';
    const results = found ? [{
      shikimori_id: 42, id: 'test', title: 'Джоджо', link: '//player.example/title'
    }] : [];
    return Response.json({ results });
  });
  const [results, again] = await Promise.all([searchAnime('l;jl;j'), searchAnime('l;jl;j')]);
  assert.equal(results[0].title, 'Джоджо');
  assert.deepEqual(results, again);
  assert.equal(calls.filter(q => q === 'джоджо').length, 1);
  const selected = await animeBySelection({ shikimoriId: '42' });
  assert.ok(selected.videos[0].iframeUrl.startsWith('https://player.example/'));
  assert.equal(isKodikOrigin('https://player.example'), true);
  assert.equal(isKodikOrigin('https://other.example'), false);
  assert.equal(JSON.stringify(selected).includes(process.env.KODIK_TOKEN), false);
});
