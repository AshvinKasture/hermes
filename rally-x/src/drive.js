const keys = {
  ArrowUp: { x: 0, y: -1 }, w: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 }, s: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 }, a: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 }, d: { x: 1, y: 0 },
};

export function directionForKey(key) {
  return keys[key] || keys[key.toLowerCase()] || null;
}

export function moveOneTile(car, direction, canMove) {
  if (!direction) return car;
  const x = car.x + direction.x;
  const y = car.y + direction.y;
  return canMove(x, y) ? { x, y } : car;
}
