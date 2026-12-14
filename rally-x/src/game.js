export const FLAGS_PER_ROUND = 10;
export const SMOKE_FUEL_COST = 3;

export function createGame(round = 1) {
  return {
    round,
    score: 0,
    lives: 3,
    fuel: 60,
    flagsRemaining: FLAGS_PER_ROUND,
    nextFlagValue: 100,
    doubleFlags: false,
    smokeActive: false,
    status: 'ready',
  };
}

export function collectFlag(game, isSpecial = false) {
  if (game.flagsRemaining <= 0 || game.status === 'gameover') return game;
  const doubleFlags = game.doubleFlags || isSpecial;
  const points = game.nextFlagValue * (doubleFlags ? 2 : 1);
  const flagsRemaining = game.flagsRemaining - 1;
  return {
    ...game,
    score: game.score + points,
    flagsRemaining,
    nextFlagValue: game.nextFlagValue + 100,
    doubleFlags,
    status: flagsRemaining === 0 ? 'round-clear' : game.status,
  };
}

export function deploySmoke(game) {
  if (game.fuel < SMOKE_FUEL_COST || game.status === 'gameover') return game;
  return { ...game, fuel: game.fuel - SMOKE_FUEL_COST, smokeActive: true };
}

export function crash(game) {
  const lives = Math.max(0, game.lives - 1);
  return {
    ...game,
    lives,
    flagsRemaining: FLAGS_PER_ROUND,
    nextFlagValue: 100,
    doubleFlags: false,
    fuel: 60,
    smokeActive: false,
    status: lives === 0 ? 'gameover' : 'ready',
  };
}

export function tickFuel(game, elapsedMs) {
  if (game.status === 'gameover' || game.status === 'round-clear') return game;
  return { ...game, fuel: Math.max(0, game.fuel - elapsedMs / 2000) };
}
