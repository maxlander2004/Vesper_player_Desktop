import test from 'node:test';
import assert from 'node:assert/strict';
import { findNextEpisode, shouldResumeProgress } from '../src/renderer/src/lib/playback';
import { shouldAutoRetry } from '../src/shared/retry';

test('findNextEpisode returns the next episode', () => {
  const episodes = [{ href: 'a' }, { href: 'b' }, { href: 'c' }];
  assert.equal(findNextEpisode(episodes, 'a')?.href, 'b');
});

test('findNextEpisode returns null at the end', () => {
  const episodes = [{ href: 'a' }, { href: 'b' }];
  assert.equal(findNextEpisode(episodes, 'b'), null);
});

test('shouldResumeProgress allows same episode', () => {
  assert.equal(shouldResumeProgress({ episodeId: 'a' }, 'a'), true);
});

test('shouldResumeProgress blocks a different episode', () => {
  assert.equal(shouldResumeProgress({ episodeId: 'a' }, 'b'), false);
});

test('shouldAutoRetry allows one retry', () => {
  assert.equal(shouldAutoRetry(1, 2), true);
  assert.equal(shouldAutoRetry(2, 2), false);
});