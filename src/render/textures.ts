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
  // 1. Industrial floor grate (high-contrast slate steel so corridors read clearly)
  const [fCanvas, fCtx] = makeCanvas(128);
  fCtx.fillStyle = '#1b2636';
  fCtx.fillRect(0, 0, 128, 128);
  fCtx.strokeStyle = '#31445e';
  fCtx.lineWidth = 3;
  fCtx.strokeRect(2, 2, 124, 124);
  fCtx.fillStyle = '#243347';
  for (let y = 12; y < 118; y += 16) {
    for (let x = 12; x < 118; x += 16) {
      fCtx.fillRect(x, y, 8, 8);
    }
  }
  fCtx.fillStyle = '#476182';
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
  wCtx.fillStyle = '#2d3d52';
  wCtx.fillRect(0, 0, 128, 128);
  wCtx.fillStyle = '#3a4e68';
  wCtx.fillRect(6, 10, 116, 50);
  wCtx.fillRect(6, 68, 116, 44);
  wCtx.fillStyle = '#19222e';
  wCtx.fillRect(0, 116, 128, 12);
  wCtx.fillStyle = '#5c7899';
  wCtx.fillRect(0, 62, 128, 3);
  const wall = new THREE.CanvasTexture(wCanvas);
  wall.colorSpace = THREE.SRGBColorSpace;

  // 3. Wall top cap with bright rim for crisp 2.5D maze readability
  const [tCanvas, tCtx] = makeCanvas(64);
  tCtx.fillStyle = '#172130';
  tCtx.fillRect(0, 0, 64, 64);
  tCtx.strokeStyle = '#4a6485';
  tCtx.lineWidth = 4;
  tCtx.strokeRect(2, 2, 60, 60);
  const wallTop = new THREE.CanvasTexture(tCanvas);
  wallTop.colorSpace = THREE.SRGBColorSpace;

  // 4. Hazard caution stripes
  const [hCanvas, hCtx] = makeCanvas(128);
  hCtx.fillStyle = '#1e2530';
  hCtx.fillRect(0, 0, 128, 128);
  hCtx.fillStyle = '#f59e0b';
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
