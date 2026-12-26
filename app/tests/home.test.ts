import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getFeaturedItems,
  heroTitle,
  heroGenres,
  heroDescription,
  isTop10Section,
  top10Items,
  orderSectionsForHome,
} from '../src/renderer/src/lib/home';

test('hero title includes year in brackets', () => {
  assert.equal(heroTitle({ title: 'Avengers: Doomsday', year: 2026 }), 'Avengers: Doomsday (2026)');
  assert.equal(heroTitle({ title: 'Foo' }), 'Foo');
});

test('hero genres returns list', () => {
  assert.deepEqual(heroGenres({ genres: ['Action', 'Drama'] }), ['Action', 'Drama']);
  assert.deepEqual(heroGenres({ genres: 'Action, Drama' }), ['Action', 'Drama']);
  assert.deepEqual(heroGenres({}), []);
});

test('hero description returns text', () => {
  assert.equal(heroDescription({ description: 'A great film.' }), 'A great film.');
  assert.equal(heroDescription({ synopsis: 'Syn.' }), 'Syn.');
  assert.equal(heroDescription({}), '');
});

test('featured items only include items with art, up to 5', () => {
  const sections = [{ items: [
    { title: 'A', backdrop: 'a.jpg' },
    { title: 'B' },
    { title: 'C', poster: 'c.jpg' },
    { title: 'D', image: 'd.jpg' },
    { title: 'E', backdrop: 'e.jpg' },
    { title: 'F', backdrop: 'f.jpg' },
  ] }];
  const res = getFeaturedItems(sections, 5);
  assert.equal(res.length, 5);
  assert.equal(res[0].title, 'A');
  assert.equal(res[4].title, 'F');
});

test('hero hides when no featured items', () => {
  const sections = [{ items: [{ title: 'A' }, { title: 'B' }] }];
  assert.deepEqual(getFeaturedItems(sections, 5), []);
});

test('top10 items are first 10', () => {
  const sec = { items: Array.from({ length: 15 }, (_, i) => ({ title: `T${i + 1}` })) };
  const items = top10Items(sec, 10);
  assert.equal(items.length, 10);
  assert.equal(items[0].title, 'T1');
  assert.equal(items[9].title, 'T10');
});

test('Top 10 Today section is above other rows', () => {
  const sections = [
    { title: 'Action', items: [1] },
    { title: 'Top 10 Today', style: 'top10', items: [2] },
    { title: 'Comedy', items: [3] },
  ];
  const ordered = orderSectionsForHome(sections);
  assert.equal(ordered[0].title, 'Top 10 Today');
  assert.ok(isTop10Section(ordered[0]));
});