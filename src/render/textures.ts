import * as THREE from 'three';

export interface FacilityTextures {
  floor: THREE.CanvasTexture;
  wall: THREE.CanvasTexture;
  wallTop: THREE.CanvasTexture;
  hazard: THREE.CanvasTexture;
  dispose(): void;
}

function makeCanvas(size = 128): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export function createFacilityTextures(): FacilityTextures {
  // 1. Industrial floor grate
  const [fCanvas, fCtx] = makeCanvas(128);
  fCtx.fillStyle = '#0f1620';
  fCtx.fillRect(0, 0, 128, 128);
  fCtx.strokeStyle = '#1d2939';
  fCtx.lineWidth = 2;
  fCtx.strokeRect(2, 2, 124, 124);
  fCtx.fillStyle = '#151f2b';
  for (let y = 12; y < 118; y += 16) {
    for (let x = 12; x < 118; x += 16) {
      fCtx.fillRect(x, y, 8, 8);
    }
  }
  fCtx.fillStyle = '#253547';
  for (const [rx, ry] of [
    [8, 8],
    [116, 8],
    [8, 116],
    [116, 116]
  ]) {
    fCtx.fillRect(rx, ry, 4, 4);
  }
  const floor = new THREE.CanvasTexture(fCanvas);
  floor.wrapS = THREE.RepeatWrapping;
  floor.wrapT = THREE.RepeatWrapping;
  floor.colorSpace = THREE.SRGBColorSpace;

  // 2. Brushed steel wall panel
  const [wCanvas, wCtx] = makeCanvas(128);
  wCtx.fillStyle = '#1b2430';
  wCtx.fillRect(0, 0, 128, 128);
  wCtx.fillStyle = '#243040';
  wCtx.fillRect(6, 10, 116, 50);
  wCtx.fillRect(6, 68, 116, 44);
  wCtx.fillStyle = '#10161e';
  wCtx.fillRect(0, 116, 128, 12);
  wCtx.fillStyle = '#334458';
  wCtx.fillRect(0, 62, 128, 2);
  const wall = new THREE.CanvasTexture(wCanvas);
  wall.colorSpace = THREE.SRGBColorSpace;

  // 3. Wall top cap
  const [tCanvas, tCtx] = makeCanvas(64);
  tCtx.fillStyle = '#0d1219';
  tCtx.fillRect(0, 0, 64, 64);
  tCtx.strokeStyle = '#273547';
  tCtx.lineWidth = 3;
  tCtx.strokeRect(2, 2, 60, 60);
  const wallTop = new THREE.CanvasTexture(tCanvas);
  wallTop.colorSpace = THREE.SRGBColorSpace;

  // 4. Hazard caution stripes
  const [hCanvas, hCtx] = makeCanvas(128);
  hCtx.fillStyle = '#161b22';
  hCtx.fillRect(0, 0, 128, 128);
  hCtx.fillStyle = '#d97706';
  for (let i = -128; i < 256; i += 28) {
    hCtx.beginPath();
    hCtx.moveTo(i, 0);
    hCtx.lineTo(i + 14, 0);
    hCtx.lineTo(i + 14 + 128, 128);
    hCtx.lineTo(i + 128, 128);
    hCtx.closePath();
    hCtx.fill();
  }
  const hazard = new THREE.CanvasTexture(hCanvas);
  hazard.colorSpace = THREE.SRGBColorSpace;

  return {
    floor,
    wall,
    wallTop,
    hazard,
    dispose() {
      floor.dispose();
      wall.dispose();
      wallTop.dispose();
      hazard.dispose();
    }
  };
}
