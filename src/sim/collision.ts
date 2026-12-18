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

function clampToMazeBounds(
  level: LevelData,
  x: number,
  y: number,
  radius: number
): { x: number; y: number } {
  const minX = radius;
  const maxX = Math.max(radius, level.width - radius);
  const minY = radius;
  const maxY = Math.max(radius, level.height - radius);
  return {
    x: Math.min(maxX, Math.max(minX, x)),
    y: Math.min(maxY, Math.max(minY, y))
  };
}

/**
 * Resolves a circular collider against the tile grid with smooth wall sliding
 * and strict maze boundary containment.
 */
export function resolveCircleGridCollision(
  level: LevelData,
  x: number,
  y: number,
  radius: number,
  unlockedDoors: Set<string>
): { x: number; y: number } {
  let { x: rx, y: ry } = clampToMazeBounds(level, x, y, radius);

  for (let pass = 0; pass < 3; pass++) {
    const minGx = Math.floor(rx - radius - 1);
    const maxGx = Math.floor(rx + radius + 1);
    const minGy = Math.floor(ry - radius - 1);
    const maxGy = Math.floor(ry + radius + 1);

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
            // Center inside solid tile fallback: push out toward nearest non-blocking neighbor if possible
            const candidates: Array<{ nx: number; ny: number; pen: number }> = [];
            if (!isTileBlockingForBody(level, gx - 1, gy, unlockedDoors)) {
              candidates.push({ nx: gx - radius, ny: ry, pen: rx - gx });
            }
            if (!isTileBlockingForBody(level, gx + 1, gy, unlockedDoors)) {
              candidates.push({ nx: gx + 1 + radius, ny: ry, pen: gx + 1 - rx });
            }
            if (!isTileBlockingForBody(level, gx, gy - 1, unlockedDoors)) {
              candidates.push({ nx: rx, ny: gy - radius, pen: ry - gy });
            }
            if (!isTileBlockingForBody(level, gx, gy + 1, unlockedDoors)) {
              candidates.push({ nx: rx, ny: gy + 1 + radius, pen: gy + 1 - ry });
            }
            if (candidates.length > 0) {
              candidates.sort((a, b) => a.pen - b.pen);
              rx = candidates[0].nx;
              ry = candidates[0].ny;
            } else {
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

    const clamped = clampToMazeBounds(level, rx, ry, radius);
    rx = clamped.x;
    ry = clamped.y;
  }

  return { x: rx, y: ry };
}

/**
 * Swept sub-stepped movement so large velocities or knockbacks can never tunnel
 * across 1-tile walls or escape maze boundaries.
 */
export function moveBodyWithCollision(
  level: LevelData,
  fromX: number,
  fromY: number,
  deltaX: number,
  deltaY: number,
  radius: number,
  unlockedDoors: Set<string>
): { x: number; y: number } {
  const start = resolveCircleGridCollision(level, fromX, fromY, radius, unlockedDoors);
  const totalDist = Math.hypot(deltaX, deltaY);
  if (totalDist < 1e-6) {
    return start;
  }

  const maxStep = Math.max(0.06, radius * 0.4);
  const steps = Math.max(1, Math.ceil(totalDist / maxStep));
  const stepX = deltaX / steps;
  const stepY = deltaY / steps;

  let curX = start.x;
  let curY = start.y;

  for (let i = 0; i < steps; i++) {
    const next = resolveCircleGridCollision(
      level,
      curX + stepX,
      curY + stepY,
      radius,
      unlockedDoors
    );

    const gx = Math.floor(next.x);
    const gy = Math.floor(next.y);
    if (isTileBlockingForBody(level, gx, gy, unlockedDoors)) {
      // Safety net: refuse any step that lands center inside a solid tile
      break;
    }

    // Also guard against crossing > 0.75 tiles in a single sub-step due to corner ejection
    if (Math.hypot(next.x - curX, next.y - curY) > maxStep * 2.5 + radius) {
      break;
    }

    curX = next.x;
    curY = next.y;
  }

  return { x: curX, y: curY };
}
