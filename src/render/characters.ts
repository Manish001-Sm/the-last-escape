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
      color: 0x2563eb,
      roughness: 0.38,
      metalness: 0.35
    })
  );
  const armorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.3,
      metalness: 0.65
    })
  );
  const visorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x22d3ee,
      emissiveIntensity: 2.2
    })
  );

  const torso = new THREE.Mesh(track(new THREE.BoxGeometry(0.58, 0.76, 0.42)), suitMat);
  torso.position.y = 0.68;
  torso.castShadow = true;

  const shoulders = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.2, 0.66)), armorMat);
  shoulders.position.y = 0.96;
  shoulders.castShadow = true;

  const pack = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.48, 0.24)), armorMat);
  pack.position.set(-0.24, 0.72, 0);
  pack.castShadow = true;

  const packStrip = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.32, 0.14)), visorMat);
  packStrip.position.set(-0.43, 0.74, 0);

  const head = new THREE.Mesh(track(new THREE.BoxGeometry(0.4, 0.38, 0.38)), armorMat);
  head.position.y = 1.28;
  head.castShadow = true;

  // Front visor (+X local forward)
  const visor = new THREE.Mesh(track(new THREE.BoxGeometry(0.1, 0.15, 0.3)), visorMat);
  visor.position.set(0.19, 1.29, 0);

  // Subtle floor ring under player for clear silhouette separation
  const ringMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  const footRing = new THREE.Mesh(track(new THREE.RingGeometry(0.44, 0.56, 24)), ringMat);
  footRing.rotation.x = -Math.PI / 2;
  footRing.position.y = 0.04;

  bodyGroup.add(torso, shoulders, pack, packStrip, head, visor, footRing);

  // Local proximity fill light so nearby walls/corridors & player remain visible even with flashlight OFF
  const proximityLight = new THREE.PointLight(0x93c5fd, 5.2, 11.5, 1.4);
  proximityLight.position.set(0, 2.0, 0);
  root.add(proximityLight);

  // Flashlight SpotLight attached to player rig (centered to avoid wall/locker shadow clipping)
  const flashlight = new THREE.SpotLight(0xe0f2fe, 30, 21, Math.PI / 3.8, 0.55, 1.15);
  flashlight.position.set(0, 1.32, 0);
  flashlight.castShadow = true;
  flashlight.shadow.mapSize.set(1024, 1024);
  flashlight.shadow.camera.near = 0.35;
  flashlight.shadow.bias = -0.0008;

  const flashlightTarget = new THREE.Object3D();
  flashlightTarget.position.set(7.5, 0.2, 0);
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
      proximityLight.intensity = hidden ? 2.0 : 5.2;

      if (invulnerable) {
        bodyGroup.visible = !hidden && Math.floor(time * 16) % 2 === 0;
      }

      const targetScaleY = crouching ? 0.72 : 1.0;
      bodyGroup.scale.y += (targetScaleY - bodyGroup.scale.y) * 0.2;
      bodyGroup.position.y = speed > 0.2 ? Math.abs(Math.sin(time * 11)) * 0.08 : 0;
    },
    dispose() {
      flashlight.dispose();
      proximityLight.dispose();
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
      color: 0x27272a,
      roughness: 0.32,
      metalness: 0.8
    })
  );
  const trimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x71717a,
      roughness: 0.35,
      metalness: 0.75
    })
  );
  const eyeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.6
    })
  );

  const hull = new THREE.Mesh(track(new THREE.CylinderGeometry(0.46, 0.62, 1.5, 8)), chassisMat);
  hull.position.y = 0.92;
  hull.castShadow = true;

  const shoulders = new THREE.Mesh(track(new THREE.BoxGeometry(0.76, 0.38, 1.18)), trimMat);
  shoulders.position.y = 1.48;
  shoulders.castShadow = true;

  const coreVent = new THREE.Mesh(track(new THREE.BoxGeometry(0.56, 0.52, 0.24)), eyeMat);
  coreVent.position.set(0, 1.1, 0);

  const head = new THREE.Mesh(track(new THREE.BoxGeometry(0.48, 0.4, 0.48)), chassisMat);
  head.position.y = 1.84;
  head.castShadow = true;

  const eye = new THREE.Mesh(track(new THREE.SphereGeometry(0.16, 12, 12)), eyeMat);
  eye.position.set(0.24, 1.84, 0);

  // Ground aura ring so Warden silhouette is unmistakable
  const auraMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  const auraRing = new THREE.Mesh(track(new THREE.RingGeometry(0.55, 0.72, 24)), auraMat);
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.04;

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
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  const coneMesh = new THREE.Mesh(coneGeo, coneMat);
  coneMesh.position.y = 0.05;

  const beacon = new THREE.PointLight(0xf59e0b, 6.5, 11.5);
  beacon.position.set(0.3, 1.9, 0);

  root.add(hull, shoulders, coreVent, head, eye, auraRing, coneMesh, beacon);

  const STATE_COLORS: Record<WardenState, number> = {
    PATROL: 0xf59e0b,
    INVESTIGATE: 0xfb923c,
    INTERCEPT: 0x22d3ee,
    CHECK_LOCKER: 0xa855f7,
    PURSUIT: 0xef4444,
    RETREAT: 0x64748b,
    STUNNED: 0x60a5fa
  };

  return {
    root,
    update(wx, wz, facingAngle, state, time) {
      root.position.set(wx, 0, wz);
      root.rotation.y = -facingAngle;

      const hover = state === 'STUNNED' ? Math.sin(time * 28) * 0.06 : Math.sin(time * 4) * 0.06;
      hull.position.y = 0.92 + hover;
      shoulders.position.y = 1.48 + hover;
      coreVent.position.y = 1.1 + hover;
      head.position.y = 1.84 + hover;
      eye.position.y = 1.84 + hover;

      const col = STATE_COLORS[state];
      eyeMat.color.setHex(col);
      eyeMat.emissive.setHex(col);
      coneMat.color.setHex(col);
      auraMat.color.setHex(col);
      beacon.color.setHex(col);

      coneMesh.visible = state !== 'STUNNED';
      coneMat.opacity =
        state === 'PURSUIT'
          ? 0.32
          : state === 'INTERCEPT'
            ? 0.25
            : state === 'RETREAT'
              ? 0.08
              : 0.18;
    },
    dispose() {
      beacon.dispose();
      for (const d of disposables) d.dispose();
    }
  };
}
