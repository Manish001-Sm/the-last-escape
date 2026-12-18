import { GridPoint, LevelData, PathOptions, TileType } from './types';

const DIRS: readonly GridPoint[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 }
];

export function isSolidTile(tile: TileType): boolean {
  return tile === TileType.WALL || tile === TileType.PILLAR;
}

export function isOpaqueTile(
  tile: TileType,
  closedDoors?: Set<string>,
  gx?: number,
  gy?: number
): boolean {
  if (isSolidTile(tile)) return true;
  if (
    (tile === TileType.DOOR_T1 || tile === TileType.DOOR_T2) &&
    closedDoors &&
    gx !== undefined &&
    gy !== undefined
  ) {
    return closedDoors.has(`${gx},${gy}`);
  }
  return false;
}

export function isPassableTile(
  tile: TileType,
  options: PathOptions = {},
  gx?: number,
  gy?: number
): boolean {
  if (isSolidTile(tile)) return false;
  if (tile === TileType.LOCKER) return false;
  if (tile === TileType.DOOR_T1) {
    if (options.unlockedDoors && gx !== undefined && gy !== undefined) {
      return options.unlockedDoors.has(`${gx},${gy}`);
    }
    return Boolean(options.tier1Unlocked || options.allowLockedDoors);
  }
  if (tile === TileType.DOOR_T2) {
    if (options.unlockedDoors && gx !== undefined && gy !== undefined) {
      return options.unlockedDoors.has(`${gx},${gy}`);
    }
    return Boolean(options.tier2Unlocked || options.allowLockedDoors);
  }
  return true;
}

export function findPath(
  level: LevelData,
  start: GridPoint,
  goal: GridPoint,
  options: PathOptions = {}
): GridPoint[] {
  const { width, height, grid } = level;
  if (
    start.x < 0 ||
    start.y < 0 ||
    start.x >= width ||
    start.y >= height ||
    goal.x < 0 ||
    goal.y < 0 ||
    goal.x >= width ||
    goal.y >= height
  ) {
    return [];
  }

  if (start.x === goal.x && start.y === goal.y) {
    return [{ x: start.x, y: start.y }];
  }

  const startKey = start.y * width + start.x;
  const goalKey = goal.y * width + goal.x;

  const gScore = new Float64Array(width * height).fill(Infinity);
  const fScore = new Float64Array(width * height).fill(Infinity);
  const cameFrom = new Int32Array(width * height).fill(-1);
  const closed = new Uint8Array(width * height);
  const open: number[] = [startKey];

  gScore[startKey] = 0;
  fScore[startKey] = Math.abs(goal.x - start.x) + Math.abs(goal.y - start.y);

  while (open.length > 0) {
    let bestIdx = 0;
    let bestF = fScore[open[0]];
    for (let i = 1; i < open.length; i++) {
      const f = fScore[open[i]];
      if (f < bestF) {
        bestF = f;
        bestIdx = i;
      }
    }

    const current = open[bestIdx];
    open.splice(bestIdx, 1);

    if (current === goalKey) {
      const path: GridPoint[] = [];
      let cur = current;
      while (cur !== -1) {
        path.push({ x: cur % width, y: Math.floor(cur / width) });
        cur = cameFrom[cur];
      }
      path.reverse();
      return path;
    }

    if (closed[current]) continue;
    closed[current] = 1;

    const cx = current % width;
    const cy = Math.floor(current / width);

    for (const d of DIRS) {
      const nx = cx + d.x;
      const ny = cy + d.y;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;

      const nKey = ny * width + nx;
      if (closed[nKey]) continue;

      const tile = grid[ny][nx];
      const isGoal = nKey === goalKey;
      if (!isGoal && !isPassableTile(tile, options, nx, ny)) continue;
      if (isGoal && isSolidTile(tile)) continue;

      const stepPenalty =
        options.avoidTiles && options.avoidTiles.has(`${nx},${ny}`) ? 6 : 1;
      const tentativeG = gScore[current] + stepPenalty;

      if (tentativeG < gScore[nKey]) {
        cameFrom[nKey] = current;
        gScore[nKey] = tentativeG;
        fScore[nKey] =
          tentativeG + Math.abs(goal.x - nx) + Math.abs(goal.y - ny);
        if (!open.includes(nKey)) {
          open.push(nKey);
        }
      }
    }
  }

  return [];
}

/**
 * Continuous DDA raycast from (x0, y0) to (x1, y1) in tile units.
 * Returns true if unobstructed by walls, pillars, or closed locked doors.
 */
export function hasLineOfSight(
  grid: TileType[][],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  closedDoors?: Set<string>
): boolean {
  const height = grid.length;
  const width = height > 0 ? grid[0].length : 0;
  if (width === 0 || height === 0) return false;

  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return true;

  // Step finely across the ray in world tile units to avoid corner-clipping artifacts
  const steps = Math.ceil(dist * 12);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    const gx = Math.floor(px);
    const gy = Math.floor(py);
    if (gx < 0 || gy < 0 || gx >= width || gy >= height) return false;
    if (isOpaqueTile(grid[gy][gx], closedDoors, gx, gy)) {
      return false;
    }
  }

  return true;
}
