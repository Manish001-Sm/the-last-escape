import * as THREE from 'three';
import { WardenState } from '../ai/types';
import { WARDEN_DIFFICULTY_TUNING } from '../ai/perception';
import { Difficulty } from '../sim/types';

export interface PlayerRig {
  root: THREE.Group;
  flashlight: THREE.SpotLight;
  flashlightTarget: THREE.Object3D;
  update(
    wx: number,
    wz: number,
    facingAngle: number,
    speed: number,
    crouching: boolean,
    flashlightOn: boolean,
    hidden: boolean,
    invulnerable: boolean,
    time: number
  ): void;
  dispose(): void;
}

export interface WardenRig {
  root: THREE.Group;
  update(
    wx: number,
    wz: number,
    facingAngle: number,
    state: WardenState,
    time: number
  ): void;
  dispose(): void;
}

export function createPlayerRig(): PlayerRig {
  const root = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const suitMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1e3a5f,
      roughness: 0.4,
      metalness: 0.5
    })
  );
  const armorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.35,
      metalness: 0.7
    })
  );
  const visorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.8
    })
  );

  const torso = new THREE.Mesh(track(new THREE.BoxGeometry(0.54, 0.72, 0.38)), suitMat);
  torso.position.y = 0.68;
  torso.castShadow = true;

  const pack = new THREE.Mesh(track(new THREE.BoxGeometry(0.38, 0.46, 0.2)), armorMat);
  pack.position.set(-0.22, 0.72, 0);
  pack.castShadow = true;

  const head = new THREE.Mesh(track(new THREE.BoxGeometry(0.38, 0.36, 0.36)), armorMat);
  head.position.y = 1.24;
  head.castShadow = true;

  // Front visor (+X local forward)
  const visor = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.14, 0.28)), visorMat);
  visor.position.set(0.18, 1.25, 0);

  bodyGroup.add(torso, pack, head, visor);

  // Flashlight SpotLight attached to player rig
  const flashlight = new THREE.SpotLight(0xdbeafe, 24, 17, Math.PI / 4.2, 0.5, 1.3);
  flashlight.position.set(0.25, 1.15, 0);
  flashlight.castShadow = true;
  flashlight.shadow.mapSize.set(1024, 1024);
  flashlight.shadow.bias = -0.0008;

  const flashlightTarget = new THREE.Object3D();
  flashlightTarget.position.set(6.5, 0.2, 0);
  root.add(flashlight, flashlightTarget);
  flashlight.target = flashlightTarget;

  return {
    root,
    flashlight,
    flashlightTarget,
    update(
      wx,
      wz,
      facingAngle,
      speed,
      crouching,
      flashlightOn,
      hidden,
      invulnerable,
      time
    ) {
      root.position.set(wx, 0, wz);
      // In Three.js XZ plane, facingAngle = atan2(dz, dx) rotates around Y by -facingAngle
      root.rotation.y = -facingAngle;

      bodyGroup.visible = !hidden;
      flashlight.visible = flashlightOn && !hidden;

      if (invulnerable) {
        bodyGroup.visible = !hidden && Math.floor(time * 16) % 2 === 0;
      }

      const targetScaleY = crouching ? 0.72 : 1.0;
      bodyGroup.scale.y += (targetScaleY - bodyGroup.scale.y) * 0.2;
      bodyGroup.position.y = speed > 0.2 ? Math.abs(Math.sin(time * 11)) * 0.08 : 0;
    },
    dispose() {
      flashlight.dispose();
      for (const d of disposables) d.dispose();
    }
  };
}

export function createWardenRig(difficulty: Difficulty): WardenRig {
  const root = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  const chassisMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x18181b,
      roughness: 0.35,
      metalness: 0.85
    })
  );
  const trimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3f3f46,
      roughness: 0.4,
      metalness: 0.75
    })
  );
  const eyeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.2
    })
  );

  const hull = new THREE.Mesh(track(new THREE.CylinderGeometry(0.42, 0.56, 1.35, 8)), chassisMat);
  hull.position.y = 0.85;
  hull.castShadow = true;

  const shoulders = new THREE.Mesh(track(new THREE.BoxGeometry(0.7, 0.35, 1.05)), trimMat);
  shoulders.position.y = 1.38;
  shoulders.castShadow = true;

  const head = new THREE.Mesh(track(new THREE.BoxGeometry(0.44, 0.36, 0.44)), chassisMat);
  head.position.y = 1.72;
  head.castShadow = true;

  const eye = new THREE.Mesh(track(new THREE.SphereGeometry(0.14, 12, 12)), eyeMat);
  eye.position.set(0.22, 1.72, 0);

  // Ground scanner cone showing Warden's real FOV + adaptive state color
  const tuning = WARDEN_DIFFICULTY_TUNING[difficulty];
  const coneRadius = tuning.visionRange * 2.0; // TILE_SIZE = 2.0
  const halfAngle = tuning.visionHalfAngleRad;
  const coneGeo = track(
    new THREE.CircleGeometry(coneRadius, 24, -halfAngle, halfAngle * 2)
  );
  coneGeo.rotateX(-Math.PI / 2);
  const coneMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  const coneMesh = new THREE.Mesh(coneGeo, coneMat);
  coneMesh.position.y = 0.05;

  const beacon = new THREE.PointLight(0xf59e0b, 3.5, 9);
  beacon.position.set(0.3, 1.75, 0);

  root.add(hull, shoulders, head, eye, coneMesh, beacon);

  const STATE_COLORS: Record<WardenState, number> = {
    PATROL: 0xf59e0b,
    INVESTIGATE: 0xfb923c,
    INTERCEPT: 0x22d3ee,
    CHECK_LOCKER: 0xa855f7,
    PURSUIT: 0xef4444,
    STUNNED: 0x60a5fa
  };

  return {
    root,
    update(wx, wz, facingAngle, state, time) {
      root.position.set(wx, 0, wz);
      root.rotation.y = -facingAngle;

      const hover = state === 'STUNNED' ? Math.sin(time * 28) * 0.06 : Math.sin(time * 4) * 0.06;
      hull.position.y = 0.85 + hover;
      shoulders.position.y = 1.38 + hover;
      head.position.y = 1.72 + hover;
      eye.position.y = 1.72 + hover;

      const col = STATE_COLORS[state];
      eyeMat.color.setHex(col);
      eyeMat.emissive.setHex(col);
      coneMat.color.setHex(col);
      beacon.color.setHex(col);

      coneMesh.visible = state !== 'STUNNED';
      coneMat.opacity = state === 'PURSUIT' ? 0.26 : state === 'INTERCEPT' ? 0.22 : 0.14;
    },
    dispose() {
      beacon.dispose();
      for (const d of disposables) d.dispose();
    }
  };
}
