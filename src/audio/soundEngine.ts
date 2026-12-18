import { WardenState } from '../ai/types';
import { GameSettings } from '../persistence/storage';
import { SimEvent } from '../sim/types';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private uiGain: GainNode | null = null;

  private droneOsc: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private heartbeatTimer = 0;
  private settings: GameSettings;

  constructor(settings: GameSettings) {
    this.settings = { ...settings };
  }

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.ratio.value = 12;

    this.masterGain = this.ctx.createGain();
    this.musicGain = this.ctx.createGain();
    this.sfxGain = this.ctx.createGain();
    this.ambienceGain = this.ctx.createGain();
    this.uiGain = this.ctx.createGain();

    this.musicGain.connect(this.masterGain);
    this.sfxGain.connect(this.masterGain);
    this.ambienceGain.connect(this.masterGain);
    this.uiGain.connect(this.masterGain);
    this.masterGain.connect(limiter);
    limiter.connect(this.ctx.destination);

    this.applySettings(this.settings);
    this.startAmbienceDrone();
  }

  applySettings(settings: GameSettings): void {
    this.settings = { ...settings };
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const setBus = (node: GainNode | null, slider: number) => {
      if (!node) return;
      const g = slider <= 0.001 ? 0 : slider * slider;
      node.gain.setTargetAtTime(g, now, 0.03);
    };
    setBus(this.masterGain, settings.masterVolume);
    setBus(this.musicGain, settings.musicVolume);
    setBus(this.sfxGain, settings.sfxVolume);
    setBus(this.ambienceGain, settings.ambienceVolume);
    setBus(this.uiGain, settings.uiVolume);
  }

  private startAmbienceDrone(): void {
    if (!this.ctx || !this.ambienceGain || this.droneOsc) return;
    this.droneOsc = this.ctx.createOscillator();
    this.droneGain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    this.droneOsc.type = 'sawtooth';
    this.droneOsc.frequency.value = 48;
    filter.type = 'lowpass';
    filter.frequency.value = 135;
    this.droneGain.gain.value = 0.09;

    this.droneOsc.connect(filter);
    filter.connect(this.droneGain);
    this.droneGain.connect(this.ambienceGain);
    this.droneOsc.start();
  }

  updateTension(dt: number, wardenDistance: number, state: WardenState): void {
    if (!this.ctx || !this.musicGain || this.ctx.state !== 'running') return;

    const threat =
      state === 'PURSUIT'
        ? 1.0
        : state === 'RETREAT' || state === 'STUNNED'
          ? 0.0
          : state === 'INTERCEPT' || state === 'CHECK_LOCKER'
            ? Math.max(0.35, 1 - wardenDistance / 16)
            : Math.max(0, 1 - wardenDistance / 12);

    if (threat < 0.2) {
      this.heartbeatTimer = 0;
      return;
    }

    const interval = Math.max(0.38, 1.15 - threat * 0.72);
    this.heartbeatTimer += dt;
    if (this.heartbeatTimer >= interval) {
      this.heartbeatTimer -= interval;
      this.playTone(
        state === 'PURSUIT' ? 68 : 54,
        state === 'PURSUIT' ? 42 : 36,
        0.14,
        'sine',
        0.12 + threat * 0.14,
        this.musicGain
      );
    }
  }

  handleSimEvents(events: readonly SimEvent[]): void {
    if (!this.ctx || !this.sfxGain) return;
    for (const ev of events) {
      switch (ev.type) {
        case 'NOISE_EMITTED':
          if (ev.event.source === 'walk' || ev.event.source === 'sprint') {
            const pitchJitter = 0.94 + Math.random() * 0.12;
            const vol = ev.event.source === 'sprint' ? 0.11 : 0.055;
            this.playTone(125 * pitchJitter, 55, 0.06, 'triangle', vol, this.sfxGain);
          } else if (ev.event.source === 'decoy') {
            this.playTone(920, 1240, 0.12, 'sine', 0.14, this.sfxGain);
          }
          break;
        case 'ITEM_PICKED':
          this.playTone(520, 780, 0.14, 'triangle', 0.18, this.sfxGain);
          setTimeout(() => {
            if (this.sfxGain) this.playTone(780, 1040, 0.16, 'sine', 0.15, this.sfxGain);
          }, 70);
          break;
        case 'DOOR_UNLOCKED':
          this.playTone(180, 320, 0.22, 'sawtooth', 0.16, this.sfxGain);
          break;
        case 'DOOR_DENIED':
          this.playTone(150, 110, 0.16, 'square', 0.13, this.sfxGain);
          break;
        case 'LOCKER_TOGGLED':
          this.playTone(220, 140, 0.1, 'square', 0.1, this.sfxGain);
          break;
        case 'EMP_TRIGGERED':
          this.playTone(880, 95, 0.35, 'sawtooth', 0.24, this.sfxGain);
          break;
        case 'PLAYER_HIT':
          this.playTone(160, 42, 0.28, 'sawtooth', 0.3, this.sfxGain);
          break;
        case 'CHECKPOINT_SAVED':
        case 'TERMINAL_PROGRESS':
          this.playTone(440, 660, 0.14, 'sine', 0.15, this.sfxGain);
          break;
        case 'FLASHLIGHT_TOGGLED':
          this.playTone(720, 620, 0.04, 'triangle', 0.08, this.sfxGain);
          break;
        case 'ESCAPE_VICTORY':
          this.playTone(440, 880, 0.35, 'triangle', 0.22, this.sfxGain);
          break;
        case 'CAPTURED_DEFEAT':
          this.playTone(220, 52, 0.55, 'sawtooth', 0.25, this.sfxGain);
          break;
      }
    }
  }

  playUiClick(): void {
    if (!this.ctx || !this.uiGain) return;
    this.playTone(640, 480, 0.05, 'triangle', 0.1, this.uiGain);
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    bus: GainNode
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(bus);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  dispose(): void {
    try {
      this.droneOsc?.stop();
    } catch {
      // ignore
    }
    void this.ctx?.close();
    this.ctx = null;
  }
}
