import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bestMatch,
  normalizeTitle,
  buildAniListGenreRowsQuery,
  mapAniListMedia,
  mapJikanAnime,
  fillSimilar,
  CatalogCache,
  GENRES,
} from '../src/shared/catalog';
import * as catalog from '../src/main/services/catalog';
import { storage } from '../src/main/services/storage';

test('bestMatch exact match', () => {
  const item = { title: 'Naruto', year: 2002 };
  const results = [{ title: 'Naruto', href: 'a' }, { title: 'Bleach', href: 'b' }];
  assert.equal(bestMatch(item, results)?.href, 'a');
});

test('bestMatch removes season and dub suffixes', () => {
  const item = { title: 'Attack on Titan Season 2' };
  const results = [{ title: 'Attack on Titan (Dub)', href: 'x' }];
  assert.equal(bestMatch(item, results)?.href, 'x');
});

test('bestMatch rejects weak match', () => {
  const item = { title: 'Naruto' };
  const results = [{ title: 'Bleach', href: 'b' }];
  assert.equal(bestMatch(item, results), null);
});

test('bestMatch year tie-break', () => {
  const item = { title: 'Gintama', year: 2015 };
  const results = [
    { title: 'Gintama', year: 2006, href: 'old' },
    { title: 'Gintama', year: 2015, href: 'new' },
  ];
  assert.equal(bestMatch(item, results)?.href, 'new');
});

test('query builder: one aliased request for many genres', () => {
  const q = buildAniListGenreRowsQuery(['Action', 'Comedy'], true);
  assert.match(q, /g0: Page/);
  assert.match(q, /g1: Page/);
  assert.equal((q.match(/Page\(/g) || []).length, 2);
});

test('query builder: isAdult:false only when adult off', () => {
  const on = buildAniListGenreRowsQuery(['Action'], true);
  const off = buildAniListGenreRowsQuery(['Action'], false);
  assert.ok(!on.includes('isAdult: false'));
  assert.ok(off.includes('isAdult: false'));
});

test('mapJikanAnime maps fields', () => {
  const a = { mal_id: 1, title: 'Foo', title_english: 'Foo EN', images: { jpg: { large_image_url: 'img' } }, genres: [{ name: 'Action' }], score: 8.5, year: 2020, type: 'TV', episodes: 12 };
  const m = mapJikanAnime(a);
  assert.equal(m.title, 'Foo EN');
  assert.equal(m.malId, 1);
  assert.equal(m.image, 'img');
  assert.deepEqual(m.genres, ['Action']);
});

test('CatalogCache fresh hit, stale fallback, 429 backoff', () => {
  const store = { get: () => undefined, set: () => {}, delete: () => {} };
  const c = new CatalogCache(store as any, 1000, 1000);
  c.set('k', [1, 2]);
  assert.deepEqual(c.getFresh('k'), [1, 2]);
  const c2 = new CatalogCache(store as any, 1, 1000);
  c2.set('k2', 'data');
  assert.equal(c2.getFresh('k2', Date.now() + 10), null);
  assert.equal(c2.getStale('k2'), 'data');
  c.mark429();
  assert.ok(c.isBackoff());
});

test('fillSimilar: recommendations first, overlap fills gap, self excluded', () => {
  const recs = [{ title: 'A', genres: ['Action'] }];
  const candidates = [
    { title: 'Self', genres: ['Action', 'Adventure'] },
    { title: 'B', genres: ['Action', 'Adventure'] },
    { title: 'C', genres: ['Comedy'] },
  ];
  const res = fillSimilar(recs, candidates, 'Self', ['Action', 'Adventure'], 3);
  assert.equal(res[0].title, 'A');
  assert.ok(res.some((x: any) => x.title === 'B'));
  assert.ok(!res.some((x: any) => x.title === 'Self'));
  assert.ok(!res.some((x: any) => x.title === 'C'));
});

test('AniList failure falls back to Jikan', async () => {
  catalog.clearCatalogCache();
  storage.delete('jikanGenreIds');
  global.fetch = (async (input: any) => {
    const url = String(input);
    if (url.includes('graphql.anilist.co')) return { ok: false, status: 500, json: async () => ({}) } as any;
    if (url.includes('/genres/anime')) return { ok: true, status: 200, json: async () => ({ data: [{ mal_id: 1, name: 'Action' }] }) } as any;
    if (url.includes('/anime')) return { ok: true, status: 200, json: async () => ({ data: [{ mal_id: 10, title: 'Jikan Title', title_english: 'Jikan Title EN', images: { jpg: { large_image_url: 'img' } }, genres: [{ name: 'Action' }], score: 8, year: 2021, type: 'TV', episodes: 12 }] }) } as any;
    return { ok: false, status: 404, json: async () => ({}) } as any;
  }) as any;
  const r = await catalog.genreRows(['Action']);
  assert.equal(r[0].items[0].title, 'Jikan Title EN');
});

test('Jikan queue spaces calls at least 400 ms apart', async () => {
  catalog.clearCatalogCache();
  storage.delete('jikanGenreIds');
  const times: number[] = [];
  global.fetch = (async (input: any) => {
    const url = String(input);
    if (url.includes('graphql.anilist.co')) return { ok: false, status: 500, json: async () => ({}) } as any;
    if (url.includes('/genres/anime')) { times.push(Date.now()); return { ok: true, status: 200, json: async () => ({ data: [{ mal_id: 1, name: 'Action' }, { mal_id: 2, name: 'Adventure' }] }) } as any; }
    if (url.includes('/anime')) { times.push(Date.now()); return { ok: true, status: 200, json: async () => ({ data: [] }) } as any; }
    return { ok: false, status: 404, json: async () => ({}) } as any;
  }) as any;
  await catalog.genreRows(['Action', 'Adventure']);
  let minGap = Infinity;
  for (let i = 1; i < times.length; i++) minGap = Math.min(minGap, times[i] - times[i - 1]);
  if (times.length >= 2) assert.ok(minGap >= 390, `minGap ${minGap}`);
});

test('genre ids come from /genres/anime', async () => {
  catalog.clearCatalogCache();
  storage.delete('jikanGenreIds');
  let genreCalled = false;
  global.fetch = (async (input: any) => {
    const url = String(input);
    if (url.includes('graphql.anilist.co')) return { ok: false, status: 500, json: async () => ({}) } as any;
    if (url.includes('/genres/anime')) { genreCalled = true; return { ok: true, status: 200, json: async () => ({ data: [{ mal_id: 42, name: 'Action' }] }) } as any; }
    if (url.includes('/anime')) return { ok: true, status: 200, json: async () => ({ data: [] }) } as any;
    return { ok: false, status: 404, json: async () => ({}) } as any;
  }) as any;
  await catalog.genreRows(['Action']);
  assert.ok(genreCalled);
});

test('429 back-off prevents repeated AniList calls', async () => {
  catalog.clearCatalogCache();
  storage.delete('jikanGenreIds');
  let anilistCalls = 0;
  global.fetch = (async (input: any) => {
    const url = String(input);
    if (url.includes('graphql.anilist.co')) { anilistCalls++; return { ok: false, status: 429, json: async () => ({}) } as any; }
    return { ok: false, status: 404, json: async () => ({}) } as any;
  }) as any;
  await catalog.top('TRENDING_DESC', 1);
  const before = anilistCalls;
  await catalog.top('TRENDING_DESC', 1);
  assert.equal(anilistCalls, before);
});

test('cache fresh hit avoids refetch', async () => {
  catalog.clearCatalogCache();
  storage.delete('jikanGenreIds');
  let calls = 0;
  global.fetch = (async (input: any) => {
    const url = String(input);
    if (url.includes('graphql.anilist.co')) { calls++; return { ok: true, status: 200, json: async () => ({ data: { Page: { media: [] } } }) } as any; }
    return { ok: false, status: 404, json: async () => ({}) } as any;
  }) as any;
  await catalog.top('TRENDING_DESC', 1);
  const c1 = calls;
  await catalog.top('TRENDING_DESC', 1);
  assert.equal(calls, c1);
});