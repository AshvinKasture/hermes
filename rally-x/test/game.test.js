import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, collectFlag, deploySmoke, crash, tickFuel } from '../src/game.js';

test('starts a round with ten flags, sixty fuel, and score progression at 100', () => {
  const game = createGame();
  assert.equal(game.flagsRemaining, 10);
  assert.equal(game.fuel, 60);
  assert.equal(game.nextFlagValue, 100);
});

test('flag values rise by 100 and special flag doubles the collected flag points', () => {
  let game = createGame();
  game = collectFlag(game, false);
  assert.equal(game.score, 100);
  assert.equal(game.nextFlagValue, 200);
  game = collectFlag(game, true);
  assert.equal(game.score, 500);
  game = collectFlag(game, false);
  assert.equal(game.score, 1100);
  assert.equal(game.flagsRemaining, 7);
});

test('smoke costs three fuel and is unavailable below three fuel', () => {
  const game = { ...createGame(), fuel: 3 };
  const smoked = deploySmoke(game);
  assert.equal(smoked.fuel, 0);
  assert.equal(smoked.smokeActive, true);
  assert.equal(deploySmoke(smoked), smoked);
});

test('crash costs one life and resets flag score progression, not total score', () => {
  const game = { ...createGame(), score: 700, lives: 3, nextFlagValue: 500, flagsRemaining: 6 };
  const crashed = crash(game);
  assert.equal(crashed.lives, 2);
  assert.equal(crashed.score, 700);
  assert.equal(crashed.nextFlagValue, 100);
  assert.equal(crashed.doubleFlags, false);
  assert.equal(crashed.flagsRemaining, 10);
});

test('fuel drains with time but never below zero', () => {
  assert.equal(tickFuel({ ...createGame(), fuel: 1 }, 2000).fuel, 0);
});
