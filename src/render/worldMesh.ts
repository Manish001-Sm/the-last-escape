import * as THREE from 'three';
import { GameSimulation } from '../sim/engine';
import { LevelData, TileType, WorldItem } from '../world/types';
import { FacilityTextures } from './textures';

export const TILE_SIZE = 2.0;
export const WALL_HEIGHT = 2.25;

export interface DoorVisual {
  key: string;
  mesh: THREE.Mesh;
  statusBar: THREE.Mesh;
  baseX: number;
  baseZ: number;
  tier: 1 | 2;
}

export interface ItemVisual {
  item: WorldItem;
  group: THREE.Group;
  baseY: number;
}

export interface WorldVisualHandle {
  root: THREE.Group;
  update(sim: GameSimulation, time: number): void;
  dispose(): void;
}

export function tileToWorld(gx: number, gy: number): { x: number; z: number } {
  return {
    x: gx * TILE_SIZE,
    z: gy * TILE_SIZE
  };
}

export function buildWorldVisuals(
  level: LevelData,
  textures: FacilityTextures
): WorldVisualHandle {
  const root = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];

  const track = <T extends { dispose(): void }>(obj: T): T => {
    disposables.push(obj);
    return obj;
  };

  // Floor plane spanning the facility
  const totalW = level.width * TILE_SIZE;
  const totalH = level.height * TILE_SIZE;
  const floorTex = textures.floor.clone();
  floorTex.needsUpdate = true;
  floorTex.repeat.set(level.width, level.height);
  track(floorTex);

  const floorGeo = track(new THREE.PlaneGeometry(totalW, totalH));
  const floorMat = track(
    new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.78,
      metalness: 0.35
    })
  );
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(totalW / 2 - TILE_SIZE / 2, 0, totalH / 2 - TILE_SIZE / 2);
  floorMesh.receiveShadow = true;
  root.add(floorMesh);

  // Shared geometries & materials for walls and pillars
  const wallGeo = track(new THREE.BoxGeometry(TILE_SIZE, WALL_HEIGHT, TILE_SIZE));
  const capGeo = track(new THREE.BoxGeometry(TILE_SIZE + 0.04, 0.14, TILE_SIZE + 0.04));
  const pillarGeo = track(new THREE.CylinderGeometry(0.45, 0.55, WALL_HEIGHT, 8));

  const wallMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.wall,
      roughness: 0.65,
      metalness: 0.45
    })
  );
  const capMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.wallTop,
      roughness: 0.8,
      metalness: 0.3
    })
  );
  const pillarMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x263242,
      roughness: 0.5,
      metalness: 0.6
    })
  );

  // Count walls and pillars for instanced rendering
  const wallCoords: Array<{ x: number; y: number }> = [];
  const pillarCoords: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      const t = level.grid[y][x];
      if (t === TileType.WALL) wallCoords.push({ x, y });
      else if (t === TileType.PILLAR) pillarCoords.push({ x, y });
    }
  }

  const dummy = new THREE.Object3D();
  if (wallCoords.length > 0) {
    const wallInst = new THREE.InstancedMesh(wallGeo, wallMat, wallCoords.length);
    const capInst = new THREE.InstancedMesh(capGeo, capMat, wallCoords.length);
    wallInst.castShadow = true;
    wallInst.receiveShadow = true;
    wallCoords.forEach((pt, idx) => {
      dummy.position.set(pt.x * TILE_SIZE, WALL_HEIGHT / 2, pt.y * TILE_SIZE);
      dummy.updateMatrix();
      wallInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(pt.x * TILE_SIZE, WALL_HEIGHT + 0.06, pt.y * TILE_SIZE);
      dummy.updateMatrix();
      capInst.setMatrixAt(idx, dummy.matrix);
    });
    wallInst.instanceMatrix.needsUpdate = true;
    capInst.instanceMatrix.needsUpdate = true;
    root.add(wallInst, capInst);
  }

  if (pillarCoords.length > 0) {
    const pillarInst = new THREE.InstancedMesh(pillarGeo, pillarMat, pillarCoords.length);
    pillarInst.castShadow = true;
    pillarInst.receiveShadow = true;
    pillarCoords.forEach((pt, idx) => {
      dummy.position.set(pt.x * TILE_SIZE, WALL_HEIGHT / 2, pt.y * TILE_SIZE);
      dummy.updateMatrix();
      pillarInst.setMatrixAt(idx, dummy.matrix);
    });
    pillarInst.instanceMatrix.needsUpdate = true;
    root.add(pillarInst);
  }

  // Doors
  const doorVisuals: DoorVisual[] = [];
  const doorGeo = track(new THREE.BoxGeometry(TILE_SIZE * 0.94, WALL_HEIGHT * 0.92, 0.34));
  const barGeo = track(new THREE.BoxGeometry(TILE_SIZE * 0.72, 0.14, 0.4));

  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      const t = level.grid[y][x];
      if (t !== TileType.DOOR_T1 && t !== TileType.DOOR_T2) continue;
      const tier = t === TileType.DOOR_T1 ? 1 : 2;
      const doorMat = track(
        new THREE.MeshStandardMaterial({
          map: textures.hazard,
          color: tier === 1 ? 0xfbbf24 : 0xf87171,
          roughness: 0.45,
          metalness: 0.6
        })
      );
      const barMat = track(
        new THREE.MeshStandardMaterial({
          color: tier === 1 ? 0xf59e0b : 0xef4444,
          emissive: tier === 1 ? 0xf59e0b : 0xef4444,
          emissiveIntensity: 1.4
        })
      );
      const mesh = new THREE.Mesh(doorGeo, doorMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const wx = x * TILE_SIZE;
      const wz = y * TILE_SIZE;
      mesh.position.set(wx, WALL_HEIGHT * 0.46, wz);

      // Align door slab perpendicular to corridor walls
      const verticalWalls =
        level.grid[y - 1]?.[x] === TileType.WALL &&
        level.grid[y + 1]?.[x] === TileType.WALL;
      if (verticalWalls) {
        mesh.rotation.y = Math.PI / 2;
      }

      const statusBar = new THREE.Mesh(barGeo, barMat);
      statusBar.position.set(0, 0.4, 0);
      mesh.add(statusBar);

      root.add(mesh);
      doorVisuals.push({
        key: `${x},${y}`,
        mesh,
        statusBar,
        baseX: wx,
        baseZ: wz,
        tier
      });
    }
  }

  // Hiding Lockers
  const lockerGeo = track(new THREE.BoxGeometry(1.1, 1.85, 1.1));
  const lockerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b4f6b,
      roughness: 0.35,
      metalness: 0.6
    })
  );
  const ledGeo = track(new THREE.BoxGeometry(0.45, 0.14, 1.14));
  const ledMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.8
    })
  );
  for (const locker of level.lockers) {
    const mesh = new THREE.Mesh(lockerGeo, lockerMat);
    mesh.position.set(locker.x * TILE_SIZE, 0.925, locker.y * TILE_SIZE);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const led = new THREE.Mesh(ledGeo, ledMat);
    led.position.set(0, 0.65, 0);
    mesh.add(led);
    root.add(mesh);
  }

  // Override Terminal
  const termGroup = new THREE.Group();
  termGroup.position.set(
    level.overrideTerminal.x * TILE_SIZE,
    0,
    level.overrideTerminal.y * TILE_SIZE
  );
  const termBase = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.9, 1.15, 0.7)),
    track(new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.4 }))
  );
  termBase.position.y = 0.575;
  termBase.castShadow = true;
  const termScreenMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.6
    })
  );
  const termScreen = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.66, 0.44, 0.08)),
    termScreenMat
  );
  termScreen.position.set(0, 1.32, 0.1);
  termScreen.rotation.x = -0.35;
  termGroup.add(termBase, termScreen);
  root.add(termGroup);

  // Checkpoint Node
  const cpGroup = new THREE.Group();
  cpGroup.position.set(
    level.checkpointNode.x * TILE_SIZE,
    0,
    level.checkpointNode.y * TILE_SIZE
  );
  const cpPad = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.7, 0.8, 0.12, 16)),
    track(new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.4 }))
  );
  cpPad.position.y = 0.06;
  const cpCrystalMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.5
    })
  );
  const cpCrystal = new THREE.Mesh(
    track(new THREE.OctahedronGeometry(0.32, 0)),
    cpCrystalMat
  );
  cpCrystal.position.y = 0.95;
  cpGroup.add(cpPad, cpCrystal);
  root.add(cpGroup);

  // Main & Alternate Exits
  const mainExitMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.2
    })
  );
  const mainExitRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.72, 0.1, 8, 24)),
    mainExitMat
  );
  mainExitRing.rotation.x = Math.PI / 2;
  mainExitRing.position.set(level.mainExit.x * TILE_SIZE, 0.12, level.mainExit.y * TILE_SIZE);
  root.add(mainExitRing);

  const altExitMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.0
    })
  );
  const altExitRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.66, 0.09, 8, 20)),
    altExitMat
  );
  altExitRing.rotation.x = Math.PI / 2;
  altExitRing.position.set(level.altExit.x * TILE_SIZE, 0.12, level.altExit.y * TILE_SIZE);
  root.add(altExitRing);

  // Collectibles
  const itemVisuals: ItemVisual[] = [];
  const cardGeo = track(new THREE.BoxGeometry(0.72, 0.12, 0.48));
  const orbGeo = track(new THREE.OctahedronGeometry(0.32, 0));
  const haloGeo = track(new THREE.RingGeometry(0.38, 0.52, 20));
  haloGeo.rotateX(-Math.PI / 2);

  for (const item of level.items) {
    const group = new THREE.Group();
    const colorMap: Record<WorldItem['kind'], number> = {
      KEYCARD_1: 0xf59e0b,
      KEYCARD_2: 0xef4444,
      EMP: 0x38bdf8,
      DECOY: 0xa855f7,
      BATTERY: 0x22c55e,
      MEDKIT: 0x10b981
    };
    const col = colorMap[item.kind];
    const mat = track(
      new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 1.85,
        roughness: 0.2,
        metalness: 0.5
      })
    );
    const haloMat = track(
      new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    const isCard = item.kind === 'KEYCARD_1' || item.kind === 'KEYCARD_2';
    const mesh = new THREE.Mesh(isCard ? cardGeo : orbGeo, mat);
    mesh.castShadow = true;
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.position.y = -0.56;
    group.add(mesh, halo);

    if (isCard) {
      const itemLight = new THREE.PointLight(col, 2.4, 5.5);
      itemLight.position.y = 0.2;
      group.add(itemLight);
      disposables.push(itemLight);
    }

    const baseY = 0.68;
    group.position.set(item.x * TILE_SIZE, baseY, item.y * TILE_SIZE);
    root.add(group);
    itemVisuals.push({ item, group, baseY });
  }

  return {
    root,
    update(sim: GameSimulation, time: number) {
      // Animate doors sliding open into floor/side
      for (const dv of doorVisuals) {
        const state = sim.doors.get(dv.key);
        if (!state) continue;
        dv.mesh.position.y = WALL_HEIGHT * 0.46 - state.openProgress * (WALL_HEIGHT * 0.92);
        dv.mesh.visible = state.openProgress < 0.96;
        const barMat = dv.statusBar.material as THREE.MeshStandardMaterial;
        if (state.unlocked) {
          barMat.color.setHex(0x10b981);
          barMat.emissive.setHex(0x10b981);
        }
      }

      // Animate collectibles
      for (const iv of itemVisuals) {
        iv.group.visible = !iv.item.collected;
        if (!iv.item.collected) {
          iv.group.rotation.y = time * 2.1;
          iv.group.position.y = iv.baseY + Math.sin(time * 3.2 + iv.item.x) * 0.11;
        }
      }

      // Checkpoint prism rotation & status
      cpCrystal.rotation.y = time * 1.8;
      cpCrystal.position.y = 0.95 + Math.sin(time * 2.5) * 0.09;
      if (sim.player.checkpointReached) {
        cpCrystalMat.color.setHex(0x10b981);
        cpCrystalMat.emissive.setHex(0x10b981);
      }

      // Override terminal color
      if (sim.player.overrideComplete) {
        termScreenMat.color.setHex(0x10b981);
        termScreenMat.emissive.setHex(0x10b981);
      }

      // Exit beacon colors
      if (sim.player.hasKey2) {
        mainExitMat.color.setHex(0x10b981);
        mainExitMat.emissive.setHex(0x10b981);
      }
      if (sim.player.overrideComplete) {
        altExitMat.color.setHex(0x10b981);
        altExitMat.emissive.setHex(0x10b981);
      }
    },
    dispose() {
      for (const d of disposables) d.dispose();
    }
  };
}
