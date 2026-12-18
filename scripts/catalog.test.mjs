import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {releaseRecord} from './catalog.mjs';
const read = file => JSON.parse(readFileSync(new URL('../data/' + file, import.meta.url)));
const products = read('site.json').products;
const catalog = read('releases.json');
test('every product has a matching release and public display name', () => {
  assert.equal(catalog.schema_version, 1);
  assert.equal(new Set(products.map(p=>p.id)).size, products.length);
  for (const p of products) {
    const r = catalog.products[p.id];
    assert.equal(r.repo, p.repo);
    assert.equal(r.displayName, p.name);
    assert.ok(r.summary.ru && r.summary.en);
    assert.ok(['stable','beta'].includes(r.channel));
    assert.ok(Array.isArray(r.builds));
    if (r.builds.length !== 1) assert.equal(r.downloadUrl, r.htmlUrl);
  }
});
test('refuse drafts, beta on stable, alien assets and unverified checksums', () => {
  const p = products.find(p=>p.id==='launcher');
  const root = 'https://github.com/'+p.repo+'/releases/';
  const r = {tag_name:'v2.0.0', html_url:root+'tag/v2.0.0', published_at:'2026-12-18'};
  assert.throws(()=>releaseRecord(p,{...r,draft:true}));
  assert.throws(()=>releaseRecord(p,{...r,prerelease:true}));
  r.assets = [{name:'release.apk', browser_download_url:'https://example.com/release.apk'}];
  assert.equal(releaseRecord(p,r).downloadUrl,r.html_url);
  r.assets.push({name:'demo-linux-arm64.zip', browser_download_url:root+'download/v2.0.0/demo-linux-arm64.zip'});
  const [build] = releaseRecord(p,r).builds;
  assert.equal(build.arch,'arm64');
  assert.equal(build.sha256,null);
});
