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
test('a Connect candidate appears separately until a newer stable release ships', async () => {
  const {previewFor} = await import('./catalog.mjs');
  const p = products.find(p=>p.id==='connect');
  const base = 'https://github.com/'+p.repo+'/releases/';
  const stable = {publishedAt:'2026-12-01'};
  const r = {tag_name:'v1.0.2-rc.1', html_url:base+'tag/v1.0.2-rc.1', published_at:'2026-12-18',
    prerelease:true, assets:[{name:'connect.apk', browser_download_url:base+'download/v1.0.2-rc.1/connect.apk'}]};
  assert.equal(previewFor(p,stable,[r]).htmlUrl,r.html_url);
  assert.equal(previewFor(p,{publishedAt:'2026-12-19'},[r]),null);
  assert.equal(previewFor(p,stable,[{...r,draft:true}]),null);
  assert.equal(previewFor(p,stable,[{...r,assets:[]}]),null);
  assert.throws(()=>previewFor(p,stable,[{...r,html_url:'https://example.org'}]));
});
test('the project cards expose every build in all languages and keep previews secondary', async () => {
  const {runInNewContext} = await import('node:vm');
  const js = readFileSync(new URL('../assets/studio-v48.js',import.meta.url),'utf8');
  const functions = ['t','escapeHtml','cleanLabel','pickLocalized','previewLink','buildLinks','productRelease','productFeatures','renderProducts']
    .map(name => {
      const start = js.indexOf('function '+name+'(');
      assert.notEqual(start,-1);
      return js.slice(start,js.indexOf('\n}',start)+2);
    }).join('\n');
  for (const currentLang of ['en','ru','uk','fr','pt','es','de','zh']) {
    const list = {};
    const dict = JSON.parse(readFileSync(new URL('../localization/'+currentLang+'.json',import.meta.url)));
    runInNewContext(functions+'\nrenderProducts();',{
      document:{getElementById:()=>list}, setupReveal:()=>{},
      TRANSLATIONS:{[currentLang]:dict},DEFAULT_LANG:'en',currentLang,
      SITE_CONFIG:{products}, RELEASES:catalog.products
    },{timeout:1000});
    assert.equal((list.innerHTML.match(/data-product=/g)||[]).length,4);
    for(const product of products) {
      const release = catalog.products[product.id];
      const card = list.innerHTML.split('data-product="'+product.id+'"')[1].split('</article>')[0];
      assert.ok(card.includes('btn btn-primary" href="'+release.downloadUrl+'"'));
      for(const build of release.builds) assert.ok(card.includes('href="'+build.url+'"'));
      if (release.preview) assert.ok(card.includes('btn btn-quiet" href="'+release.preview.htmlUrl+'"'));
    }
  }
});
test('identify Intel macOS releases without assuming an architecture for older builds', () => {
  const product = products.find(p=>p.id==='launcher');
  const root = 'https://github.com/'+product.repo+'/releases/';
  const r = {tag_name:'v2.0.0', html_url:root+'tag/v2.0.0', published_at:'2026-12-18',
    assets:[{name:'Launcher-macos.zip',browser_download_url:root+'download/v2.0.0/Launcher-macos.zip'}]};
  assert.equal(releaseRecord(product,r).builds[0].arch,null);
  assert.equal(releaseRecord(product,{...r,body:'macOS build targets Intel x86_64'}).builds[0].arch,'x86_64');
});
