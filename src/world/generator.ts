import { createRng, SeededRng } from './rng';
import { isPassableTile, isSolidTile } from './pathfinding';
import {
  GridPoint,
  LevelData,
  LockerSpot,
  MapSize,
  Room,
  RoomKind,
  TileType,
  WorldItem
} from './types';

interface MacroSpec {
  width: number;
  height: number;
  cols: number;
  rows: number;
}

const SIZE_SPECS: Record<MapSize, MacroSpec> = {
  compact: { width: 19, height: 19, cols: 3, rows: 3 },
  standard: { width: 25, height: 25, cols: 3, rows: 3 },
  complex: { width: 31, height: 31, cols: 4, rows: 3 }
};

const ROOM_NAMES: Record<RoomKind, string[]> = {
  spawn: ['Insertion Bay', 'Cryo Arrival'],
  security: ['Security Vault', 'Armory Sector'],
  exit_main: ['Primary Airlock', 'Surface Lift'],
  exit_alt: ['Maintenance Shaft', 'Service Conduit'],
  power: ['Reactor Core', 'Substation Alpha', 'Turbine Hall'],
  storage: ['Supply Depot', 'Cargo Annex', 'Archive Bay'],
  medbay: ['Bio-Triage Lab', 'Quarantine Wing'],
  corridor_hub: ['Junction Control', 'Relay Chamber', 'Observation Hub']
};

function carveCorridor(
  grid: TileType[][],
  sectorGrid: number[][],
  a: GridPoint,
  b: GridPoint,
  sectorId: number,
  horizontalFirst: boolean
): GridPoint[] {
  const carved: GridPoint[] = [];
  const stepTo = (x0: number, y0: number, x1: number, y1: number) => {
    let cx = x0;
    let cy = y0;
    while (cx !== x1) {
      if (grid[cy][cx] === TileType.WALL) {
        grid[cy][cx] = TileType.FLOOR;
        sectorGrid[cy][cx] = sectorId;
        carved.push({ x: cx, y: cy });
      }
      cx += cx < x1 ? 1 : -1;
    }
    while (cy !== y1) {
      if (grid[cy][cx] === TileType.WALL) {
        grid[cy][cx] = TileType.FLOOR;
        sectorGrid[cy][cx] = sectorId;
        carved.push({ x: cx, y: cy });
      }
      cy += cy < y1 ? 1 : -1;
    }
    if (grid[y1][x1] === TileType.WALL) {
      grid[y1][x1] = TileType.FLOOR;
      sectorGrid[y1][x1] = sectorId;
      carved.push({ x: x1, y: y1 });
    }
  };

  if (horizontalFirst) {
    stepTo(a.x, a.y, b.x, a.y);
    stepTo(b.x, a.y, b.x, b.y);
  } else {
    stepTo(a.x, a.y, a.x, b.y);
    stepTo(a.x, b.y, b.x, b.y);
  }
  return carved;
}

function bfsReachable(
  level: Pick<LevelData, 'width' | 'height' | 'grid'>,
  start: GridPoint,
  tier1Unlocked: boolean,
  tier2Unlocked: boolean
): Set<string> {
  const visited = new Set<string>();
  const queue: GridPoint[] = [start];
  visited.add(`${start.x},${start.y}`);
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1]
  ];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= level.width || ny >= level.height) continue;
      const key = `${nx},${ny}`;
      if (visited.has(key)) continue;
      const tile = level.grid[ny][nx];
      if (!isPassableTile(tile, { tier1Unlocked, tier2Unlocked })) continue;
      visited.add(key);
      queue.push({ x: nx, y: ny });
    }
  }
  return visited;
}

function bfsDistances(
  grid: TileType[][],
  start: GridPoint,
  width: number,
  height: number
): Map<string, number> {
  const dist = new Map<string, number>();
  const queue: GridPoint[] = [start];
  dist.set(`${start.x},${start.y}`, 0);
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1]
  ];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const d0 = dist.get(`${cur.x},${cur.y}`)!;
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      if (isSolidTile(grid[ny][nx]) || grid[ny][nx] === TileType.LOCKER) continue;
      const k = `${nx},${ny}`;
      if (!dist.has(k)) {
        dist.set(k, d0 + 1);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return dist;
}

function findRoomDoorCandidates(
  grid: TileType[][],
  room: Room,
  width: number,
  height: number
): GridPoint[] {
  const candidates: GridPoint[] = [];
  const perimeterCheck = (x: number, y: number) => {
    if (x <= 1 || y <= 1 || x >= width - 2 || y >= height - 2) return;
    if (grid[y][x] !== TileType.FLOOR) return;
    const hWalls =
      isSolidTile(grid[y][x - 1]) && isSolidTile(grid[y][x + 1]);
    const vWalls =
      isSolidTile(grid[y - 1][x]) && isSolidTile(grid[y + 1][x]);
    if (hWalls || vWalls) {
      candidates.push({ x, y });
    }
  };

  for (let x = room.x - 1; x <= room.x + room.w; x++) {
    perimeterCheck(x, room.y - 1);
    perimeterCheck(x, room.y + room.h);
  }
  for (let y = room.y; y < room.y + room.h; y++) {
    perimeterCheck(room.x - 1, y);
    perimeterCheck(room.x + room.w, y);
  }
  return candidates;
}

function buildSingleLevel(size: MapSize, rng: SeededRng): LevelData {
  const spec = SIZE_SPECS[size];
  const { width, height, cols, rows } = spec;
  const grid: TileType[][] = Array.from({ length: height }, () =>
    Array.from({ length: width }, () => TileType.WALL)
  );
  const sectorGrid: number[][] = Array.from({ length: height }, () =>
    Array.from({ length: width }, () => -1)
  );

  const cellW = Math.floor((width - 2) / cols);
  const cellH = Math.floor((height - 2) / rows);
  const rooms: Room[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const baseX = 1 + c * cellW;
      const baseY = 1 + r * cellH;
      const maxW = Math.max(3, cellW - 2);
      const maxH = Math.max(3, cellH - 2);
      const rw = rng.int(3, Math.min(5, maxW));
      const rh = rng.int(3, Math.min(5, maxH));
      const ox = rng.int(0, Math.max(0, cellW - rw - 1));
      const oy = rng.int(0, Math.max(0, cellH - rh - 1));
      const rx = Math.min(width - rw - 1, Math.max(1, baseX + ox));
      const ry = Math.min(height - rh - 1, Math.max(1, baseY + oy));

      const id = rooms.length;
      const room: Room = {
        id,
        name: `Sector ${id + 1}`,
        kind: 'corridor_hub',
        x: rx,
        y: ry,
        w: rw,
        h: rh,
        center: {
          x: rx + Math.floor(rw / 2),
          y: ry + Math.floor(rh / 2)
        }
      };
      rooms.push(room);

      for (let yy = ry; yy < ry + rh; yy++) {
        for (let xx = rx; xx < rx + rw; xx++) {
          grid[yy][xx] = TileType.FLOOR;
          sectorGrid[yy][xx] = id;
        }
      }
    }
  }

  // Assign thematic room roles
  const spawnIdx = 0;
  const mainExitIdx = rooms.length - 1;
  const altExitIdx = cols - 1; // top-right room
  const securityIdx = (rows - 1) * cols; // bottom-left room

  const rolePool: RoomKind[] = ['power', 'storage', 'medbay', 'corridor_hub'];
  for (let i = 0; i < rooms.length; i++) {
    let kind: RoomKind;
    if (i === spawnIdx) kind = 'spawn';
    else if (i === mainExitIdx) kind = 'exit_main';
    else if (i === altExitIdx) kind = 'exit_alt';
    else if (i === securityIdx) kind = 'security';
    else kind = rolePool[i % rolePool.length];
    rooms[i].kind = kind;
    rooms[i].name = rng.pick(ROOM_NAMES[kind]);
  }

  // Build adjacency list on macro grid (c, r)
  const edges: Array<[number, number]> = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (c + 1 < cols) edges.push([idx, idx + 1]);
      if (r + 1 < rows) edges.push([idx, idx + cols]);
    }
  }

  // Spanning tree first (excluding mainExit and security room from extra loops so their door gates stay crisp)
  const protectedLeafRooms = new Set([mainExitIdx, securityIdx]);
  const inTree = new Set<number>([spawnIdx]);
  const chosenEdges = new Set<string>();
  const edgeKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

  while (inTree.size < rooms.length) {
    const frontier = edges.filter(
      ([a, b]) =>
        (inTree.has(a) && !inTree.has(b)) || (inTree.has(b) && !inTree.has(a))
    );
    // Prefer connecting non-protected rooms first so protected rooms become clean single-entrance chambers
    const nonProtected = frontier.filter(
      ([a, b]) => !protectedLeafRooms.has(a) && !protectedLeafRooms.has(b)
    );
    const pool = nonProtected.length > 0 ? nonProtected : frontier;
    const picked = rng.pick(pool);
    inTree.add(picked[0]);
    inTree.add(picked[1]);
    chosenEdges.add(edgeKey(picked[0], picked[1]));
  }

  // Add loop corridors among general rooms to ensure multiple tactical routes
  const loopCandidates = edges.filter(([a, b]) => {
    const k = edgeKey(a, b);
    if (chosenEdges.has(k)) return false;
    return !protectedLeafRooms.has(a) && !protectedLeafRooms.has(b);
  });
  rng.shuffle(loopCandidates);
  const extraCount = Math.max(2, Math.ceil(loopCandidates.length * 0.55));
  for (let i = 0; i < Math.min(extraCount, loopCandidates.length); i++) {
    const [a, b] = loopCandidates[i];
    chosenEdges.add(edgeKey(a, b));
  }

  // Carve corridors
  let nextCorridorSector = rooms.length;
  for (const key of chosenEdges) {
    const [aStr, bStr] = key.split('-');
    const a = rooms[Number(aStr)];
    const b = rooms[Number(bStr)];
    carveCorridor(
      grid,
      sectorGrid,
      a.center,
      b.center,
      nextCorridorSector++,
      rng.next() > 0.5
    );
  }

  // Add tactical pillars in larger rooms (>= 4x4) without blocking doorways
  for (const room of rooms) {
    if (
      room.w >= 4 &&
      room.h >= 4 &&
      room.kind !== 'spawn' &&
      room.kind !== 'exit_main'
    ) {
      const px = room.x + 1 + rng.int(0, room.w - 3);
      const py = room.y + 1 + rng.int(0, room.h - 3);
      if (px !== room.center.x || py !== room.center.y) {
        grid[py][px] = TileType.PILLAR;
      }
    }
  }

  const spawnRoom = rooms[spawnIdx];
  const mainExitRoom = rooms[mainExitIdx];
  const altExitRoom = rooms[altExitIdx];
  const securityRoom = rooms[securityIdx];

  const playerSpawn: GridPoint = { ...spawnRoom.center };
  const mainExit: GridPoint = { ...mainExitRoom.center };
  const altExit: GridPoint = { ...altExitRoom.center };

  // Place Exits
  grid[mainExit.y][mainExit.x] = TileType.EXIT_MAIN;
  grid[altExit.y][altExit.x] = TileType.EXIT_ALT;

  // Gate Main Exit room with Tier 2 Door at its single threshold if possible
  const mainDoorChoices = findRoomDoorCandidates(
    grid,
    mainExitRoom,
    width,
    height
  );
  if (mainDoorChoices.length === 1) {
    const d = mainDoorChoices[0];
    grid[d.y][d.x] = TileType.DOOR_T2;
  } else {
    // Fallback: enclose an adjacent cell or place Tier 2 door on one approach,
    // or ensure at least one DOOR_T2 exists cleanly adjacent to mainExit
    const approach = mainDoorChoices[0] ?? {
      x: mainExit.x - 1,
      y: mainExit.y
    };
    grid[approach.y][approach.x] = TileType.DOOR_T2;
  }

  // Gate Security room with Tier 1 Door on its entrance
  const secDoorChoices = findRoomDoorCandidates(
    grid,
    securityRoom,
    width,
    height
  );
  if (secDoorChoices.length >= 1) {
    const d = secDoorChoices[0];
    grid[d.y][d.x] = TileType.DOOR_T1;
  }

  // Compute reachability with 0 keys to place KEYCARD_1 safely
  const reachableNoKeys = bfsReachable(
    { width, height, grid },
    playerSpawn,
    false,
    false
  );

  // Pick a room far from spawn inside reachableNoKeys for KEYCARD_1
  const distFromSpawn = bfsDistances(grid, playerSpawn, width, height);
  const openRooms = rooms.filter(
    (r) =>
      r.id !== spawnIdx &&
      r.id !== mainExitIdx &&
      r.id !== securityIdx &&
      reachableNoKeys.has(`${r.center.x},${r.center.y}`)
  );
  openRooms.sort((a, b) => {
    const da = distFromSpawn.get(`${a.center.x},${a.center.y}`) ?? 0;
    const db = distFromSpawn.get(`${b.center.x},${b.center.y}`) ?? 0;
    return db - da;
  });

  const key1Room = openRooms[0] ?? rooms[1];
  const key1Pos = findOpenSpotInRoom(grid, key1Room, [playerSpawn, altExit]);

  // Place KEYCARD_2 inside securityRoom (behind DOOR_T1)
  const key2Pos = findOpenSpotInRoom(grid, securityRoom, [playerSpawn]);

  // Place Override Terminal & Checkpoint Node in open rooms
  const midRoom =
    openRooms[Math.min(1, openRooms.length - 1)] ?? rooms[Math.floor(rooms.length / 2)];
  const overrideTerminal = findOpenSpotInRoom(grid, midRoom, [
    playerSpawn,
    key1Pos,
    altExit
  ]);
  grid[overrideTerminal.y][overrideTerminal.x] = TileType.TERMINAL;

  const checkRoom = openRooms[Math.min(2, openRooms.length - 1)] ?? rooms[2];
  const checkpointNode = findOpenSpotInRoom(grid, checkRoom, [
    playerSpawn,
    key1Pos,
    overrideTerminal,
    altExit
  ]);
  grid[checkpointNode.y][checkpointNode.x] = TileType.CHECKPOINT;

  // Place Hiding Lockers along room corners (never blocking doors or exits)
  const lockers: LockerSpot[] = [];
  for (const room of rooms) {
    if (room.id === mainExitIdx || lockers.length >= 6) continue;
    const corners: GridPoint[] = [
      { x: room.x, y: room.y },
      { x: room.x + room.w - 1, y: room.y },
      { x: room.x, y: room.y + room.h - 1 },
      { x: room.x + room.w - 1, y: room.y + room.h - 1 }
    ];
    for (const pt of corners) {
      if (grid[pt.y][pt.x] !== TileType.FLOOR) continue;
      if (pt.x === playerSpawn.x && pt.y === playerSpawn.y) continue;
      if (pt.x === key1Pos.x && pt.y === key1Pos.y) continue;
      if (pt.x === key2Pos.x && pt.y === key2Pos.y) continue;
      if (hasAdjacentCorridorExit(grid, room, pt)) continue;

      grid[pt.y][pt.x] = TileType.LOCKER;
      lockers.push({
        id: `locker-${lockers.length + 1}`,
        x: pt.x,
        y: pt.y,
        sectorId: room.id
      });
      break;
    }
  }

  // Place utility items
  const items: WorldItem[] = [
    { id: 'key-1', kind: 'KEYCARD_1', x: key1Pos.x, y: key1Pos.y, collected: false },
    { id: 'key-2', kind: 'KEYCARD_2', x: key2Pos.x, y: key2Pos.y, collected: false }
  ];

  const utilityKinds: Array<'EMP' | 'DECOY' | 'BATTERY' | 'MEDKIT'> = [
    'DECOY',
    'EMP',
    'BATTERY',
    'DECOY',
    'MEDKIT'
  ];
  const candidateRooms = rooms.filter(
    (r) => r.id !== spawnIdx && r.id !== mainExitIdx
  );
  for (let i = 0; i < utilityKinds.length; i++) {
    const r = candidateRooms[i % candidateRooms.length];
    const pt = findOpenSpotInRoom(grid, r, [
      playerSpawn,
      key1Pos,
      key2Pos,
      overrideTerminal,
      checkpointNode,
      mainExit,
      altExit,
      ...items
    ]);
    items.push({
      id: `item-${i + 1}`,
      kind: utilityKinds[i],
      x: pt.x,
      y: pt.y,
      collected: false
    });
  }

  // Choose Warden Spawn: far from playerSpawn (>= 10 Manhattan) and reachable
  const walkableTiles: GridPoint[] = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (grid[y][x] === TileType.FLOOR && reachableNoKeys.has(`${x},${y}`)) {
        const md = Math.abs(x - playerSpawn.x) + Math.abs(y - playerSpawn.y);
        if (md >= 10) {
          walkableTiles.push({ x, y });
        }
      }
    }
  }
  walkableTiles.sort((a, b) => {
    const da = Math.abs(a.x - playerSpawn.x) + Math.abs(a.y - playerSpawn.y);
    const db = Math.abs(b.x - playerSpawn.x) + Math.abs(b.y - playerSpawn.y);
    return db - da;
  });
  const wardenSpawn =
    walkableTiles.length > 0
      ? walkableTiles[rng.int(0, Math.min(8, walkableTiles.length - 1))]
      : { x: altExitRoom.center.x, y: altExitRoom.center.y };

  // Compute corridor/room junctions (>= 3 passable neighbors)
  const junctions: GridPoint[] = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (grid[y][x] !== TileType.FLOOR) continue;
      let deg = 0;
      if (!isSolidTile(grid[y][x + 1])) deg++;
      if (!isSolidTile(grid[y][x - 1])) deg++;
      if (!isSolidTile(grid[y + 1][x])) deg++;
      if (!isSolidTile(grid[y - 1][x])) deg++;
      if (deg >= 3) junctions.push({ x, y });
    }
  }

  return {
    seed: rng.seed,
    size,
    width,
    height,
    grid,
    sectorGrid,
    rooms,
    items,
    lockers,
    junctions,
    playerSpawn,
    wardenSpawn,
    mainExit,
    altExit,
    overrideTerminal,
    checkpointNode
  };
}

function hasAdjacentCorridorExit(
  grid: TileType[][],
  room: Room,
  pt: GridPoint
): boolean {
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1]
  ];
  for (const [dx, dy] of dirs) {
    const nx = pt.x + dx;
    const ny = pt.y + dy;
    const insideRoom =
      nx >= room.x &&
      nx < room.x + room.w &&
      ny >= room.y &&
      ny < room.y + room.h;
    if (!insideRoom && !isSolidTile(grid[ny]?.[nx] ?? TileType.WALL)) {
      return true;
    }
  }
  return false;
}

function findOpenSpotInRoom(
  grid: TileType[][],
  room: Room,
  avoid: GridPoint[]
): GridPoint {
  for (let y = room.y; y < room.y + room.h; y++) {
    for (let x = room.x; x < room.x + room.w; x++) {
      if (grid[y][x] !== TileType.FLOOR) continue;
      if (avoid.some((p) => p.x === x && p.y === y)) continue;
      return { x, y };
    }
  }
  return { ...room.center };
}

export function verifyLevelSolvable(
  level: LevelData
): { ok: boolean; reason?: string } {
  const key1 = level.items.find((i) => i.kind === 'KEYCARD_1');
  const key2 = level.items.find((i) => i.kind === 'KEYCARD_2');
  if (!key1 || !key2) {
    return { ok: false, reason: 'Missing keycards' };
  }

  // Stage 0: No keys -> must reach KEYCARD_1, wardenSpawn, overrideTerminal, altExit
  const reach0 = bfsReachable(level, level.playerSpawn, false, false);
  if (!reach0.has(`${key1.x},${key1.y}`)) {
    return { ok: false, reason: 'KEYCARD_1 unreachable without keys' };
  }
  if (!reach0.has(`${level.overrideTerminal.x},${level.overrideTerminal.y}`)) {
    return { ok: false, reason: 'Override terminal unreachable' };
  }
  if (!reach0.has(`${level.altExit.x},${level.altExit.y}`)) {
    return { ok: false, reason: 'Alternate exit unreachable' };
  }

  // Stage 1: With KEYCARD_1 -> must reach KEYCARD_2
  const reach1 = bfsReachable(level, level.playerSpawn, true, false);
  if (!reach1.has(`${key2.x},${key2.y}`)) {
    return { ok: false, reason: 'KEYCARD_2 unreachable with KEYCARD_1' };
  }

  // Stage 2: With KEYCARD_1 + KEYCARD_2 -> must reach MAIN_EXIT
  const reach2 = bfsReachable(level, level.playerSpawn, true, true);
  if (!reach2.has(`${level.mainExit.x},${level.mainExit.y}`)) {
    return { ok: false, reason: 'Main exit unreachable with both keycards' };
  }

  const spawnDist =
    Math.abs(level.playerSpawn.x - level.wardenSpawn.x) +
    Math.abs(level.playerSpawn.y - level.wardenSpawn.y);
  if (spawnDist < 10) {
    return { ok: false, reason: 'Warden spawned too close to player' };
  }

  if (level.lockers.length < 3) {
    return { ok: false, reason: 'Insufficient hiding lockers' };
  }

  return { ok: true };
}

export function generateLevel(size: MapSize, seed: number): LevelData {
  for (let attempt = 0; attempt < 25; attempt++) {
    const rng = createRng(seed + attempt * 997);
    const level = buildSingleLevel(size, rng);
    if (verifyLevelSolvable(level).ok) {
      // Preserve the requested seed property on the final level object
      return { ...level, seed };
    }
  }
  throw new Error(`Failed to generate solvable level for size=${size}, seed=${seed}`);
}
