import test from 'node:test';
import assert from 'node:assert/strict';
import { directionForKey, moveOneTile } from '../src/drive.js';

test('a chosen direction can be applied repeatedly without another key press', () => {
  const direction = directionForKey('ArrowRight');
  const canMove = (x, y) => x < 4 && y === 2;
  let car = { x: 1, y: 2 };
  car = moveOneTile(car, direction, canMove);
  car = moveOneTile(car, direction, canMove);
  assert.deepEqual(car, { x: 3, y: 2 });
});

test('a new direction key replaces the previous direction', () => {
  const up = directionForKey('ArrowUp');
  let car = { x: 2, y: 3 };
  car = moveOneTile(car, up, (x, y) => x === 2 && y === 2);
  assert.deepEqual(car, { x: 2, y: 2 });
});

test('unknown keys and blocked tiles do not move the car', () => {
  const car = { x: 2, y: 2 };
  assert.equal(directionForKey('Escape'), null);
  assert.equal(moveOneTile(car, directionForKey('ArrowLeft'), () => false), car);
});
