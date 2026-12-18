import * as THREE from 'three';
import { WardenAgent } from '../ai/warden';
import { GameSimulation } from '../sim/engine';
import { SimEvent } from '../sim/types';
import { LevelData } from '../world/types';
import { createPlayerRig, createWardenRig, PlayerRig, WardenRig } from './characters';
import { ParticleFXManager } from './particles';
import { createFacilityTextures, FacilityTextures } from './textures';
import { buildWorldVisuals, TILE_SIZE, WorldVisualHandle } from './worldMesh';

export class GameSceneRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly textures: FacilityTextures;
  private worldVisuals: WorldVisualHandle | null = null;
  private playerRig: PlayerRig | null = null;
  private wardenRig: WardenRig | null = null;
  private fx: ParticleFXManager | null = null;

  private trauma = 0;
  private shakeStrength = 1.0;
  private elapsedRenderTime = 0;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.38;

    this.scene.background = new THREE.Color(0x0d1420);
    this.scene.fog = new THREE.FogExp2(0x0d1420, 0.015);

    this.camera = new THREE.PerspectiveCamera(
      44,
      window.innerWidth / window.innerHeight,
      0.5,
      90
    );

    const ambient = new THREE.AmbientLight(0x64748b, 1.35);
    const hemi = new THREE.HemisphereLight(0x7dd3fc, 0x1e293b, 0.85);
    const dir = new THREE.DirectionalLight(0xcbd5e1, 0.95);
    dir.position.set(16, 28, 14);
    this.scene.add(ambient, hemi, dir);

    this.textures = createFacilityTextures();
  }

  setShakeStrength(strength: number): void {
    this.shakeStrength = Math.max(0, Math.min(1, strength));
  }

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  loadLevel(level: LevelData, sim: GameSimulation): void {
    this.clearLevelObjects();

    this.worldVisuals = buildWorldVisuals(level, this.textures);
    this.scene.add(this.worldVisuals.root);

    this.playerRig = createPlayerRig();
    this.scene.add(this.playerRig.root);

    this.wardenRig = createWardenRig(sim.difficulty);
    this.scene.add(this.wardenRig.root);

    this.fx = new ParticleFXManager(level.width * TILE_SIZE, level.height * TILE_SIZE);
    this.scene.add(this.fx.root);

    const px = sim.player.x * TILE_SIZE - TILE_SIZE / 2;
    const pz = sim.player.y * TILE_SIZE - TILE_SIZE / 2;
    this.camPos.set(px, 14.5, pz + 10.5);
    this.camLook.set(px, 0.6, pz);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  handleSimEvents(events: readonly SimEvent[]): void {
    if (!this.fx) return;
    for (const ev of events) {
      if (ev.type === 'NOISE_EMITTED') {
        const wx = ev.event.x * TILE_SIZE - TILE_SIZE / 2;
        const wz = ev.event.y * TILE_SIZE - TILE_SIZE / 2;
        const color =
          ev.event.source === 'decoy'
            ? 0xa855f7
            : ev.event.source === 'sprint'
              ? 0xf59e0b
              : ev.event.source === 'emp'
                ? 0x38bdf8
                : 0x64748b;
        const scale = Math.min(4.2, ev.event.radius * 0.42);
        this.fx.spawnRipple(wx, wz, color, scale, 0.65);
      } else if (ev.type === 'EMP_TRIGGERED') {
        const wx = ev.x * TILE_SIZE - TILE_SIZE / 2;
        const wz = ev.y * TILE_SIZE - TILE_SIZE / 2;
        this.fx.spawnRipple(wx, wz, 0x38bdf8, 6.5, 0.85);
        this.addTrauma(0.55);
      } else if (ev.type === 'PLAYER_HIT') {
        this.addTrauma(0.85);
      } else if (ev.type === 'ITEM_PICKED' || ev.type === 'DOOR_UNLOCKED') {
        const wx = ev.x * TILE_SIZE - TILE_SIZE / 2;
        const wz = ev.y * TILE_SIZE - TILE_SIZE / 2;
        this.fx.spawnRipple(wx, wz, 0x10b981, 2.2, 0.5);
        this.addTrauma(0.18);
      }
    }
  }

  render(realDt: number, sim: GameSimulation, warden: WardenAgent): void {
    this.elapsedRenderTime += realDt;

    const px = sim.player.x * TILE_SIZE - TILE_SIZE / 2;
    const pz = sim.player.y * TILE_SIZE - TILE_SIZE / 2;
    const wx = warden.x * TILE_SIZE - TILE_SIZE / 2;
    const wz = warden.y * TILE_SIZE - TILE_SIZE / 2;

    if (this.worldVisuals) {
      this.worldVisuals.update(sim, this.elapsedRenderTime);
    }

    if (this.playerRig) {
      const speed = Math.hypot(sim.player.vx, sim.player.vy);
      this.playerRig.update(
        px,
        pz,
        sim.player.facingAngle,
        speed,
        sim.player.crouching,
        sim.player.flashlightOn,
        sim.player.hidingLockerId !== null,
        sim.player.invulnerableTimer > 0,
        this.elapsedRenderTime
      );
    }

    if (this.wardenRig) {
      this.wardenRig.update(wx, wz, warden.facingAngle, warden.state, this.elapsedRenderTime);
    }

    if (this.fx) {
      this.fx.update(realDt, this.elapsedRenderTime);
    }

    // Smooth camera follow + slight velocity look-ahead
    const lookAheadX = sim.player.vx * 0.25;
    const lookAheadZ = sim.player.vy * 0.25;
    const targetCamX = px + lookAheadX;
    const targetCamY = 14.5;
    const targetCamZ = pz + 10.5 + lookAheadZ;

    const smooth = 1 - Math.exp(-realDt * 8);
    this.camPos.x += (targetCamX - this.camPos.x) * smooth;
    this.camPos.y += (targetCamY - this.camPos.y) * smooth;
    this.camPos.z += (targetCamZ - this.camPos.z) * smooth;

    this.camLook.x += (px + lookAheadX * 0.5 - this.camLook.x) * smooth;
    this.camLook.y = 0.6;
    this.camLook.z += (pz + lookAheadZ * 0.5 - this.camLook.z) * smooth;

    // Decaying trauma shake (uses realDt so shake decays during hit-stop)
    let shakeX = 0;
    let shakeY = 0;
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - 1.4 * realDt);
      const shake = this.trauma * this.trauma * this.shakeStrength;
      const t = this.elapsedRenderTime * 34;
      shakeX = 0.45 * shake * Math.sin(t * 1.7);
      shakeY = 0.32 * shake * Math.sin(t * 2.3);
    }

    this.camera.position.set(
      this.camPos.x + shakeX,
      this.camPos.y + shakeY,
      this.camPos.z
    );
    this.camera.lookAt(this.camLook);

    this.renderer.render(this.scene, this.camera);
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private clearLevelObjects(): void {
    if (this.worldVisuals) {
      this.scene.remove(this.worldVisuals.root);
      this.worldVisuals.dispose();
      this.worldVisuals = null;
    }
    if (this.playerRig) {
      this.scene.remove(this.playerRig.root);
      this.playerRig.dispose();
      this.playerRig = null;
    }
    if (this.wardenRig) {
      this.scene.remove(this.wardenRig.root);
      this.wardenRig.dispose();
      this.wardenRig = null;
    }
    if (this.fx) {
      this.scene.remove(this.fx.root);
      this.fx.dispose();
      this.fx = null;
    }
  }

  dispose(): void {
    this.clearLevelObjects();
    this.textures.dispose();
    this.renderer.dispose();
  }
}
