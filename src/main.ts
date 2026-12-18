import { applyMatchLearning } from './ai/learner';
import { MatchObserver } from './ai/observer';
import { PersistentAIMemory } from './ai/types';
import { WardenAgent } from './ai/warden';
import { SoundEngine } from './audio/soundEngine';
import {
  clearCheckpoint,
  GameSettings,
  loadAIMemory,
  loadCheckpoint,
  loadSettings,
  saveAIMemory,
  saveCheckpoint,
  saveSettings,
  SavedRunCheckpoint
} from './persistence/storage';
import { GameSceneRenderer } from './render/scene';
import { TILE_SIZE } from './render/worldMesh';
import { GameSimulation } from './sim/engine';
import { Difficulty, PlayerInput } from './sim/types';
import { renderAIDashboard } from './ui/dashboard';
import { GameHUD } from './ui/hud';
import {
  renderEndScreen,
  renderMainMenu,
  renderPauseModal,
  renderSettingsModal,
  renderTutorialModal
} from './ui/screens';
import './ui/styles.css';
import { generateLevel } from './world/generator';
import { MapSize } from './world/types';

export const GAME_TITLE = 'THE LAST ESCAPE';

type ScreenMode = 'menu' | 'playing' | 'paused' | 'ended' | 'dashboard' | 'tutorial' | 'settings';

class LastEscapeApp {
  private readonly uiRoot: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: GameSceneRenderer;
  private readonly sound: SoundEngine;

  private settings: GameSettings;
  private aiMemory: PersistentAIMemory;
  private mode: ScreenMode = 'menu';
  private returnScreenFromOverlay: ScreenMode = 'menu';

  private sim: GameSimulation | null = null;
  private warden: WardenAgent | null = null;
  private observer: MatchObserver | null = null;
  private hud: GameHUD | null = null;

  private readonly keysDown = new Set<string>();
  private queuedInteract = false;
  private queuedDecoy = false;
  private queuedEmp = false;
  private queuedFlashlight = false;
  private mouseAimAngle: number | undefined = undefined;
  private mouseActive = false;

  private hitStopTimer = 0;
  private lastTimestamp = 0;
  private lastConfig: { difficulty: Difficulty; mapSize: MapSize };

  constructor() {
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.uiRoot = document.getElementById('ui-root') as HTMLElement;
    this.settings = loadSettings();
    this.aiMemory = loadAIMemory();
    this.lastConfig = {
      difficulty: this.settings.difficulty,
      mapSize: this.settings.mapSize
    };

    this.renderer = new GameSceneRenderer(this.canvas);
    this.renderer.setShakeStrength(this.settings.shakeStrength);
    this.sound = new SoundEngine(this.settings);

    // Load a live atmospheric facility backdrop for the title screen
    const previewLevel = generateLevel('compact', 2026);
    this.sim = new GameSimulation(previewLevel, 'operative');
    this.warden = new WardenAgent(previewLevel, 'operative', this.aiMemory, 2026);
    this.renderer.loadLevel(previewLevel, this.sim);

    this.bindInputs();
    this.showMainMenu();
    requestAnimationFrame((ts) => this.loop(ts));
  }

  private bindInputs(): void {
    window.addEventListener('resize', () => {
      this.renderer.resize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('keydown', (e) => {
      this.sound.unlock();
      const code = e.code;
      this.keysDown.add(code);

      if (this.mode === 'playing') {
        if (code === 'KeyE') this.queuedInteract = true;
        if (code === 'KeyQ') this.queuedDecoy = true;
        if (code === 'KeyF') this.queuedEmp = true;
        if (code === 'KeyL') this.queuedFlashlight = true;
        if (code === 'Escape' || code === 'KeyP') {
          this.pauseGame();
        }
      } else if (this.mode === 'paused' && (code === 'Escape' || code === 'KeyP')) {
        this.resumeGame();
      } else if (this.mode === 'menu' && code === 'Enter') {
        this.startNewMatch(this.lastConfig.difficulty, this.lastConfig.mapSize);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
    });

    this.canvas.addEventListener('mousemove', (e) => {
      if (this.mode !== 'playing' || !this.sim) return;
      const rect = this.canvas.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      this.mouseAimAngle = Math.atan2(e.clientY - cy, e.clientX - cx);
      this.mouseActive = true;
    });
  }

  private setOverlay(el: HTMLElement | null): void {
    this.uiRoot.innerHTML = '';
    if (el) this.uiRoot.appendChild(el);
  }

  private showMainMenu(): void {
    this.mode = 'menu';
    const checkpoint = loadCheckpoint();
    this.setOverlay(
      renderMainMenu(this.settings, this.aiMemory, checkpoint !== null, {
        onNewGame: (difficulty, mapSize) => {
          this.sound.unlock();
          this.sound.playUiClick();
          this.startNewMatch(difficulty, mapSize);
        },
        onContinue: () => {
          this.sound.unlock();
          this.sound.playUiClick();
          if (checkpoint) this.restoreFromCheckpoint(checkpoint);
        },
        onOpenDashboard: () => {
          this.sound.unlock();
          this.sound.playUiClick();
          this.returnScreenFromOverlay = 'menu';
          this.showDashboard();
        },
        onOpenTutorial: () => {
          this.sound.unlock();
          this.sound.playUiClick();
          this.returnScreenFromOverlay = 'menu';
          this.showTutorial();
        },
        onOpenSettings: () => {
          this.sound.unlock();
          this.sound.playUiClick();
          this.returnScreenFromOverlay = 'menu';
          this.showSettings();
        },
        onConfigChange: (difficulty, mapSize) => {
          this.sound.playUiClick();
          this.lastConfig = { difficulty, mapSize };
          this.settings.difficulty = difficulty;
          this.settings.mapSize = mapSize;
          saveSettings(this.settings);
        }
      })
    );
  }

  private showDashboard(): void {
    this.mode = 'dashboard';
    this.setOverlay(
      renderAIDashboard(
        this.aiMemory,
        () => {
          this.sound.playUiClick();
          if (this.returnScreenFromOverlay === 'ended' && this.aiMemory.matchHistory.length > 0) {
            const last = this.aiMemory.matchHistory[this.aiMemory.matchHistory.length - 1];
            this.showEndScreen(last);
          } else {
            this.showMainMenu();
          }
        },
        (nextMem) => {
          this.aiMemory = nextMem;
          this.showDashboard();
        }
      )
    );
  }

  private showTutorial(): void {
    this.mode = 'tutorial';
    this.setOverlay(
      renderTutorialModal(() => {
        this.sound.playUiClick();
        this.showMainMenu();
      })
    );
  }

  private showSettings(): void {
    this.mode = 'settings';
    this.setOverlay(
      renderSettingsModal(
        this.settings,
        (next) => {
          this.settings = next;
          saveSettings(next);
          this.sound.applySettings(next);
          this.renderer.setShakeStrength(next.shakeStrength);
        },
        () => {
          this.sound.playUiClick();
          if (this.returnScreenFromOverlay === 'paused') {
            this.pauseGame();
          } else {
            this.showMainMenu();
          }
        }
      )
    );
  }

  private startNewMatch(difficulty: Difficulty, mapSize: MapSize, forcedSeed?: number): void {
    this.lastConfig = { difficulty, mapSize };
    const seed = forcedSeed ?? ((Date.now() ^ Math.floor(Math.random() * 0xffffff)) >>> 0);
    const level = generateLevel(mapSize, seed);

    this.sim = new GameSimulation(level, difficulty);
    this.observer = new MatchObserver(this.aiMemory);
    this.warden = new WardenAgent(level, difficulty, this.aiMemory, seed);
    this.renderer.loadLevel(level, this.sim);

    this.hud = new GameHUD(() => this.pauseGame());
    this.setOverlay(this.hud.element);
    this.mode = 'playing';
    this.mouseActive = false;
  }

  private restoreFromCheckpoint(cp: SavedRunCheckpoint): void {
    const level = generateLevel(cp.mapSize, cp.seed);
    this.sim = new GameSimulation(level, cp.difficulty);
    this.sim.elapsedTime = cp.elapsedTime;
    this.sim.player.x = cp.playerX;
    this.sim.player.y = cp.playerY;
    this.sim.player.hp = cp.hp;
    this.sim.player.battery = cp.battery;
    if (typeof cp.flashlightOn === 'boolean') {
      this.sim.player.flashlightOn = cp.flashlightOn;
    }
    this.sim.player.hasKey1 = cp.hasKey1;
    this.sim.player.hasKey2 = cp.hasKey2;
    this.sim.player.overrideProgress = cp.overrideProgress;
    this.sim.player.overrideComplete = cp.overrideComplete;
    this.sim.player.empCharges = cp.empCharges;
    this.sim.player.decoyCharges = cp.decoyCharges;
    this.sim.player.checkpointReached = true;

    const collectedSet = new Set(cp.collectedItemIds);
    for (const item of level.items) {
      if (collectedSet.has(item.id)) item.collected = true;
    }
    for (const k of cp.unlockedDoorKeys) {
      const door = this.sim.doors.get(k);
      if (door) {
        door.unlocked = true;
        door.openProgress = 1;
        this.sim.unlockedDoorKeys.add(k);
      }
    }

    this.observer = new MatchObserver(this.aiMemory);
    this.warden = new WardenAgent(level, cp.difficulty, this.aiMemory, cp.seed);
    this.renderer.loadLevel(level, this.sim);
    this.hud = new GameHUD(() => this.pauseGame());
    this.setOverlay(this.hud.element);
    this.mode = 'playing';
  }

  private persistRunCheckpoint(): void {
    if (!this.sim) return;
    saveCheckpoint({
      seed: this.sim.level.seed,
      mapSize: this.sim.level.size,
      difficulty: this.sim.difficulty,
      elapsedTime: this.sim.elapsedTime,
      playerX: this.sim.player.x,
      playerY: this.sim.player.y,
      hp: this.sim.player.hp,
      battery: this.sim.player.battery,
      flashlightOn: this.sim.player.flashlightOn,
      hasKey1: this.sim.player.hasKey1,
      hasKey2: this.sim.player.hasKey2,
      overrideProgress: this.sim.player.overrideProgress,
      overrideComplete: this.sim.player.overrideComplete,
      empCharges: this.sim.player.empCharges,
      decoyCharges: this.sim.player.decoyCharges,
      collectedItemIds: this.sim.level.items.filter((i) => i.collected).map((i) => i.id),
      unlockedDoorKeys: Array.from(this.sim.unlockedDoorKeys)
    });
  }

  private pauseGame(): void {
    if (!this.sim || !this.hud) return;
    this.mode = 'paused';
    this.keysDown.clear();
    this.persistRunCheckpoint();
    this.setOverlay(
      renderPauseModal({
        onResume: () => {
          this.sound.playUiClick();
          this.resumeGame();
        },
        onSettings: () => {
          this.sound.playUiClick();
          this.returnScreenFromOverlay = 'paused';
          this.showSettings();
        },
        onQuitToMenu: () => {
          this.sound.playUiClick();
          this.showMainMenu();
        }
      })
    );
  }

  private resumeGame(): void {
    if (!this.hud) return;
    this.mode = 'playing';
    this.setOverlay(this.hud.element);
  }

  private finishMatch(): void {
    if (!this.sim || !this.observer) return;
    clearCheckpoint();
    const outcome = this.sim.status === 'victory' ? 'victory' : 'defeat';
    const summary = this.observer.finalizeSummary(
      outcome,
      this.sim.escapeRouteUsed,
      this.sim.elapsedTime,
      this.sim.level.seed,
      this.sim.level.size,
      this.sim.difficulty
    );
    applyMatchLearning(
      this.aiMemory,
      summary,
      this.observer.localTransitions,
      this.observer.localHeatmap
    );
    saveAIMemory(this.aiMemory);
    this.showEndScreen(summary);
  }

  private showEndScreen(summary: ReturnType<MatchObserver['finalizeSummary']>): void {
    this.mode = 'ended';
    this.setOverlay(
      renderEndScreen(summary, {
        onPlayAgain: () => {
          this.sound.playUiClick();
          this.startNewMatch(this.lastConfig.difficulty, this.lastConfig.mapSize);
        },
        onOpenDashboard: () => {
          this.sound.playUiClick();
          this.returnScreenFromOverlay = 'ended';
          this.showDashboard();
        },
        onMainMenu: () => {
          this.sound.playUiClick();
          this.showMainMenu();
        }
      })
    );
  }

  private readInput(): PlayerInput {
    let mx = 0;
    let my = 0;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) my -= 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) my += 1;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) mx -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) mx += 1;

    const input: PlayerInput = {
      moveX: mx,
      moveY: my,
      sprint: this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight'),
      crouch:
        this.keysDown.has('KeyC') ||
        this.keysDown.has('ControlLeft') ||
        this.keysDown.has('ControlRight'),
      interactPressed: this.queuedInteract,
      decoyPressed: this.queuedDecoy,
      empPressed: this.queuedEmp,
      flashlightTogglePressed: this.queuedFlashlight,
      aimAngle: this.mouseActive && mx === 0 && my === 0 ? this.mouseAimAngle : undefined
    };

    this.queuedInteract = false;
    this.queuedDecoy = false;
    this.queuedEmp = false;
    this.queuedFlashlight = false;
    return input;
  }

  private loop(timestamp: number): void {
    const rawDt = this.lastTimestamp === 0 ? 1 / 60 : (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    const realDt = Math.min(rawDt, 0.08);

    if (this.mode === 'playing' && this.sim && this.warden && this.observer && this.hud) {
      let simDt = realDt;
      if (this.hitStopTimer > 0) {
        this.hitStopTimer = Math.max(0, this.hitStopTimer - realDt);
        simDt *= 0.08;
      }

      const input = this.readInput();
      this.sim.step(simDt, input);

      // Process simulation events for observer, audio, EMP stun, checkpoint save & game feel
      const events = this.sim.drainEvents();
      for (const ev of events) {
        if (ev.type === 'LOCKER_TOGGLED' && ev.hidden) {
          this.observer.recordLockerUse();
        } else if (ev.type === 'DECOY_THROWN') {
          this.observer.recordDecoyThrow();
        } else if (ev.type === 'CHECKPOINT_SAVED') {
          this.persistRunCheckpoint();
        } else if (ev.type === 'EMP_TRIGGERED') {
          const distToWarden = Math.hypot(
            this.warden.x - ev.x,
            this.warden.y - ev.y
          );
          if (distToWarden <= ev.radius) {
            this.warden.applyEmpStun(2.6);
          }
        } else if (ev.type === 'PLAYER_HIT') {
          this.hitStopTimer = 0.075;
        }
      }

      const pSpeed = Math.hypot(this.sim.player.vx, this.sim.player.vy);
      this.observer.samplePlayerFrame(
        this.sim.level,
        this.sim.player.x,
        this.sim.player.y,
        this.sim.player.sprinting,
        this.sim.player.crouching,
        pSpeed,
        this.sim.elapsedTime
      );

      this.warden.step(simDt, this.sim, this.observer);

      // Drain any events triggered by Warden attack
      const postEvents = this.sim.drainEvents();
      const allEvents = events.concat(postEvents);
      for (const ev of postEvents) {
        if (ev.type === 'PLAYER_HIT') {
          this.hitStopTimer = 0.075;
        }
      }

      this.renderer.handleSimEvents(allEvents);
      this.sound.handleSimEvents(allEvents);
      this.hud.handleEvents(allEvents, this.settings.reduceFlashing);

      const wardenDist = Math.hypot(
        this.warden.x - this.sim.player.x,
        this.warden.y - this.sim.player.y
      );
      this.sound.updateTension(realDt, wardenDist, this.warden.state);

      this.hud.update(this.sim, this.warden);
      this.renderer.render(realDt, this.sim, this.warden);

      if (this.sim.status !== 'playing') {
        this.finishMatch();
      }
    } else if (this.sim && this.warden) {
      // Keep rendering facility backdrop behind pause/end screens
      this.renderer.render(0, this.sim, this.warden);
    }

    requestAnimationFrame((ts) => this.loop(ts));
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  // Prevent unused import lint on TILE_SIZE while keeping coordinate constant accessible
  void TILE_SIZE;
  new LastEscapeApp();
}
