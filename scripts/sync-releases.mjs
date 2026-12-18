#!/usr/bin/env node
/**
 * Синхронизирует метаданные релизов GitHub → data/releases.json 
 *
 * Запуск:
 *   node scripts/sync-releases.mjs
 *
 * Что делает:
 *   1. Читает продукты из data/site.json
 *   2. Запрашивает последний релиз, включая беты для продуктов с includePrereleases
 *   3. Сохраняет сборки по ОС и архитектуре для сайта и Launcher.
 *   4. Записывает data/releases.json
 *
 * Если GitHub API недоступен для какого-то продукта — сохраняется
 * предыдущее значение из data/releases.json (если оно было).
 *
 * Токен опционален (GITHUB_TOKEN), но с ним лимит 5000 запросов/час вместо 60.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sitePath = join(root, 'data', 'site.json');
const releasesPath = join(root, 'data', 'releases.json');

const site = JSON.parse(readFileSync(sitePath, 'utf8'));
const previous = existsSync(releasesPath)
  ? JSON.parse(readFileSync(releasesPath, 'utf8'))
  : { products: {} };

const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
const headers = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'made-by-one-site-sync',
  ...(token ? { Authorization: `Bearer ${token}` } : {})
};

import {releaseRecord,previewFor} from './catalog.mjs';

const out = { schema_version: 1, generatedAt: new Date().toISOString(), products: {} };
let failures = 0;

for (const product of site.products || []) {
  const releasePath = product.includePrereleases ? '/releases?per_page=20' : '/releases/latest';
  const url = `https://api.github.com/repos/${product.repo}${releasePath}`;
  try {
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    const response = await res.json();
    const release = product.includePrereleases
      ? response.find((item) => !item.draft && item.published_at)
      : response;
    if (!release) throw new Error('Нет опубликованных релизов');
    out.products[product.id] = releaseRecord(product, release);
    if (product.showPreview && !product.includePrereleases) {
      try {
        const response = await fetch(`https://api.github.com/repos/${product.repo}/releases?per_page=20`, {headers});
        if (!response.ok) throw new Error("Missing release list");
        const record = out.products[product.id];
        const candidate = previewFor(product, record, await response.json());
        if (candidate) record.preview = candidate;
      } catch (error) {
        console.warn(product.repo, "Preview unavailable", error.message);
      }
    }
    console.log(product.repo, release.tag_name);
  } catch (err) {
    failures++;
    const prev = previous.products?.[product.id];
    if (prev) {
      out.products[product.id] = {...prev, stale: true};
      console.warn(`⚠ ${product.repo}: ${err.message} — оставляем прежнее значение ${prev.version}`);
    } else {
      console.warn(`⚠ ${product.repo}: ${err.message} — пропускаем (без прежнего значения)`);
    }
  }
}

if (Object.keys(out.products).length !== site.products.length) {
  throw new Error("Incomplete catalog. Keeping previous snapshot.");
}
writeFileSync(releasesPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(`\nЗаписано ${Object.keys(out.products).length} продуктов → data/releases.json`);

if (failures > 0 && Object.keys(previous.products || {}).length === 0) {
  console.error('Все запросы к GitHub API завершились ошибкой и прежних значений нет.');
  process.exit(1);
}
