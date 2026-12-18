import { WardenAgent } from '../ai/warden';
import { GameSimulation } from '../sim/engine';

export const MINIMAP_COLORS = {
  player: '#3b82f6', // Blue
  keycard: '#22c55e', // Green
  hidingSpot: '#d946ef', // Vibrant Purple
  wardenPursuit: '#ef4444',
  wardenNearby: '#f59e0b',
  terminal: '#06b6d4',
  doorLocked: '#f59e0b',
  doorUnlocked: '#34d399',
  exitMain: '#f8fafc',
  exitAlt: '#fbbf24'
} as const;

export interface MinimapMarker {
  id: string;
  x: number;
  y: number;
  color: string;
  kind: 'player' | 'keycard' | 'hiding_spot' | 'warden';
  label?: string;
}

export interface MinimapSnapshot {
  width: number;
  height: number;
  player: MinimapMarker & { facingAngle: number };
  keycards: MinimapMarker[];
  hidingSpots: MinimapMarker[];
  warden: MinimapMarker | null;
}

export function buildMinimapSnapshot(
  sim: GameSimulation,
  warden: WardenAgent
): MinimapSnapshot {
  const keycards: MinimapMarker[] = [];
  for (const item of sim.level.items) {
    if (item.collected) continue;
    if (item.kind !== 'KEYCARD_1' && item.kind !== 'KEYCARD_2') continue;
    keycards.push({
      id: item.id,
      x: item.x + 0.5,
      y: item.y + 0.5,
      color: MINIMAP_COLORS.keycard,
      kind: 'keycard',
      label: item.kind === 'KEYCARD_1' ? 'Alpha' : 'Beta'
    });
  }

  const hidingSpots: MinimapMarker[] = sim.level.lockers.map((locker) => ({
    id: locker.id,
    x: locker.x + 0.5,
    y: locker.y + 0.5,
    color: MINIMAP_COLORS.hidingSpot,
    kind: 'hiding_spot'
  }));

  const dist = Math.hypot(warden.x - sim.player.x, warden.y - sim.player.y);
  const showWarden = dist < 7.5 || warden.state === 'PURSUIT';

  return {
    width: sim.level.width,
    height: sim.level.height,
    player: {
      id: 'player',
      x: sim.player.x,
      y: sim.player.y,
      facingAngle: sim.player.facingAngle,
      color: MINIMAP_COLORS.player,
      kind: 'player'
    },
    keycards,
    hidingSpots,
    warden: showWarden
      ? {
          id: 'warden',
          x: warden.x,
          y: warden.y,
          color:
            warden.state === 'PURSUIT'
              ? MINIMAP_COLORS.wardenPursuit
              : MINIMAP_COLORS.wardenNearby,
          kind: 'warden'
        }
      : null
  };
}
