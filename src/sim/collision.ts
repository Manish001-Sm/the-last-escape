import { LevelData, TileType } from '../world/types';
import { isSolidTile } from '../world/pathfinding';

export function isTileBlockingForBody(
  level: LevelData,
  gx: number,
  gy: number,
  unlockedDoors: Set<string>
): boolean {
  if (gx < 0 || gy < 0 || gx >= level.width || gy >= level.height) {
    return true;
  }
  const tile = level.grid[gy][gx];
  if (isSolidTile(tile) || tile === TileType.LOCKER) {
    return true;
  }
  if (tile === TileType.DOOR_T1 || tile === TileType.DOOR_T2) {
    return !unlockedDoors.has(`${gx},${gy}`);
  }
  return false;
}

/**
 * Resolves a circular collider against the tile grid with smooth wall sliding.
 */
export function resolveCircleGridCollision(
  level: LevelData,
  x: number,
  y: number,
  radius: number,
  unlockedDoors: Set<string>
): { x: number; y: number } {
  let rx = x;
  let ry = y;

  const minGx = Math.floor(rx - radius - 1);
  const maxGx = Math.floor(rx + radius + 1);
  const minGy = Math.floor(ry - radius - 1);
  const maxGy = Math.floor(ry + radius + 1);

  for (let pass = 0; pass < 2; pass++) {
    for (let gy = minGy; gy <= maxGy; gy++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        if (!isTileBlockingForBody(level, gx, gy, unlockedDoors)) continue;

        const closestX = Math.max(gx, Math.min(rx, gx + 1));
        const closestY = Math.max(gy, Math.min(ry, gy + 1));
        const dx = rx - closestX;
        const dy = ry - closestY;
        const distSq = dx * dx + dy * dy;

        if (distSq < radius * radius) {
          const dist = Math.sqrt(distSq);
          if (dist > 1e-6) {
            const overlap = radius - dist;
            rx += (dx / dist) * overlap;
            ry += (dy / dist) * overlap;
          } else {
            // Center inside solid tile fallback: push out toward nearest tile edge
            const leftPen = rx - gx;
            const rightPen = gx + 1 - rx;
            const topPen = ry - gy;
            const bottomPen = gy + 1 - ry;
            const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
            if (minPen === leftPen) rx = gx - radius;
            else if (minPen === rightPen) rx = gx + 1 + radius;
            else if (minPen === topPen) ry = gy - radius;
            else ry = gy + 1 + radius;
          }
        }
      }
    }
  }

  return { x: rx, y: ry };
}
