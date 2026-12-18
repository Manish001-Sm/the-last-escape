import * as THREE from 'three';

interface ExpandingRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  maxScale: number;
}

export class ParticleFXManager {
  readonly root = new THREE.Group();
  private readonly dustPoints: THREE.Points;
  private readonly dustGeo: THREE.BufferGeometry;
  private readonly dustMat: THREE.PointsMaterial;
  private readonly ringGeo: THREE.RingGeometry;
  private readonly activeRings: ExpandingRing[] = [];

  constructor(worldWidth: number, worldHeight: number) {
    // Ambient subterranean floating dust motes
    const count = 180;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = Math.random() * worldWidth;
      positions[i * 3 + 1] = 0.3 + Math.random() * 2.4;
      positions[i * 3 + 2] = Math.random() * worldHeight;
    }
    this.dustGeo = new THREE.BufferGeometry();
    this.dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dustMat = new THREE.PointsMaterial({
      color: 0x94a3b8,
      size: 0.09,
      transparent: true,
      opacity: 0.35
    });
    this.dustPoints = new THREE.Points(this.dustGeo, this.dustMat);
    this.root.add(this.dustPoints);

    this.ringGeo = new THREE.RingGeometry(0.75, 0.95, 28);
    this.ringGeo.rotateX(-Math.PI / 2);
  }

  spawnRipple(wx: number, wz: number, colorHex: number, maxScale: number, duration = 0.75): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.set(wx, 0.07, wz);
    mesh.scale.setScalar(0.2);
    this.root.add(mesh);
    this.activeRings.push({
      mesh,
      mat,
      age: 0,
      maxAge: duration,
      maxScale
    });
  }

  update(dt: number, time: number): void {
    this.dustPoints.position.y = Math.sin(time * 0.6) * 0.12;

    for (let i = this.activeRings.length - 1; i >= 0; i--) {
      const r = this.activeRings[i];
      r.age += dt;
      const t = Math.min(1, r.age / r.maxAge);
      const eased = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(0.2 + eased * r.maxScale);
      r.mat.opacity = 0.65 * (1 - t);

      if (t >= 1) {
        this.root.remove(r.mesh);
        r.mat.dispose();
        this.activeRings.splice(i, 1);
      }
    }
  }

  dispose(): void {
    this.dustGeo.dispose();
    this.dustMat.dispose();
    this.ringGeo.dispose();
    for (const r of this.activeRings) {
      r.mat.dispose();
    }
    this.activeRings.length = 0;
  }
}
