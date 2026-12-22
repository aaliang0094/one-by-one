/**
 * 音频引擎：Web Audio 合成音效 + 程序化背景音乐（零音频文件、零版权素材）。
 *
 * - AudioContext 懒创建：浏览器要求用户手势后才能出声，main.ts 在首次 keydown / pointerdown 调 unlock()。
 * - 背景音乐用「提前量调度」：每 90ms 检查一次，把未来 0.35s 内的音符按 AudioContext 时钟排程。
 * - 静音状态持久化到平台存储（key: omm.mute.v1），并同时静音音效与音乐。
 * - 页面隐藏时挂起 AudioContext 并停止排程，回到前台恢复。
 */
import { buildMusicLoop, MUSIC_LOOP_SECONDS, type MusicNote } from './music';
import { playSfx, type SfxName } from './sfx';

export type { SfxName };
export type MusicScene = 'menu' | 'game' | 'none';

export interface AudioEngine {
  /** 在用户手势里调用（幂等）：创建/恢复 AudioContext，并按当前场景开始播放音乐 */
  unlock(): void;
  /** 播放音效（未解锁 / 静音时忽略） */
  play(name: SfxName): void;
  /** 切换音乐场景：menu / game 使用同一循环不同音量；none 停止排程 */
  setScene(scene: MusicScene): void;
  /** 切换静音并持久化，返回切换后的状态 */
  toggleMuted(): boolean;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  /** 页面隐藏 / 显示（由平台适配层的 onHide / onShow 驱动） */
  onHide(): void;
  onShow(): void;
  dispose(): void;
}

export interface AudioOptions {
  storageGet?: (key: string) => string | null;
  storageSet?: (key: string, value: string) => void;
  /** 测试用：注入 AudioContext 工厂（默认 window.AudioContext / webkitAudioContext） */
  contextFactory?: () => AudioContext | null;
}

export const MUTE_STORAGE_KEY = 'omm.mute.v1';
const LOOKAHEAD_SEC = 0.35;
const SCHEDULE_INTERVAL_MS = 90;
const SCENE_GAIN: Record<MusicScene, number> = { menu: 0.55, game: 0.4, none: 0 };
const MASTER_GAIN = 0.9;

export function createAudio(options: AudioOptions = {}): AudioEngine {
  const storageGet = options.storageGet ?? (() => null);
  const storageSet = options.storageSet ?? (() => {});

  let muted = false;
  try {
    muted = storageGet(MUTE_STORAGE_KEY) === '1';
  } catch {
    muted = false;
  }

  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let sfxGain: GainNode | null = null;
  let musicGain: GainNode | null = null;
  let unlocked = false;
  let hidden = false;
  let scene: MusicScene = 'none';
  let timer: ReturnType<typeof setInterval> | null = null;
  let loop: MusicNote[] = [];
  let nextIndex = 0;
  let loopStart = 0;

  function createContext(): AudioContext | null {
    if (options.contextFactory) {
      try {
        return options.contextFactory();
      } catch {
        return null;
      }
    }
    if (typeof window === 'undefined') return null;
    const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) return null;
    try {
      return new Ctor();
    } catch {
      return null;
    }
  }

  function ensureContext(): AudioContext | null {
    if (ctx) return ctx;
    const c = createContext();
    if (!c) return null;
    ctx = c;
    masterGain = c.createGain();
    masterGain.gain.value = muted ? 0 : MASTER_GAIN;
    masterGain.connect(c.destination);
    sfxGain = c.createGain();
    sfxGain.gain.value = 1;
    sfxGain.connect(masterGain);
    musicGain = c.createGain();
    musicGain.gain.value = SCENE_GAIN[scene];
    musicGain.connect(masterGain);
    loop = buildMusicLoop();
    return ctx;
  }

  // ---- 背景音乐排程 ----

  function scheduleMusicNote(c: AudioContext, dest: AudioNode, note: MusicNote, when: number): void {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = note.type;
    osc.frequency.setValueAtTime(note.freq, when);
    const attack = note.voice === 'musicbox' ? 0.008 : 0.02;
    const peak = Math.max(0.0002, note.gain);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(peak, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + note.dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(when);
    osc.stop(when + note.dur + 0.05);
  }

  function scheduleMusicWindow(): void {
    if (!ctx || !musicGain || muted || hidden || scene === 'none' || loop.length === 0) return;
    const c = ctx;
    const dest = musicGain;
    const horizon = c.currentTime + LOOKAHEAD_SEC;
    let guard = 0;
    while (guard++ < 240) {
      const note = loop[nextIndex];
      const when = loopStart + note.time;
      if (when > horizon) break;
      if (when >= c.currentTime - 0.05) {
        try {
          scheduleMusicNote(c, dest, note, Math.max(when, c.currentTime));
        } catch {
          // 单个音符排程失败不影响其他音符
        }
      }
      nextIndex += 1;
      if (nextIndex >= loop.length) {
        nextIndex = 0;
        loopStart += MUSIC_LOOP_SECONDS;
      }
    }
  }

  function startScheduler(): void {
    if (timer !== null || !ctx) return;
    loopStart = ctx.currentTime + 0.08;
    nextIndex = 0;
    scheduleMusicWindow();
    timer = setInterval(scheduleMusicWindow, SCHEDULE_INTERVAL_MS);
  }

  function stopScheduler(): void {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  function musicShouldPlay(): boolean {
    return unlocked && !muted && !hidden && scene !== 'none' && ctx !== null;
  }

  // ---- 对外接口 ----

  function unlock(): void {
    const c = ensureContext();
    if (!c) return;
    if (c.state === 'suspended') {
      try {
        void c.resume();
      } catch {
        // 忽略
      }
    }
    const first = !unlocked;
    unlocked = true;
    if (first && musicShouldPlay()) startScheduler();
  }

  function play(name: SfxName): void {
    if (muted || !unlocked || !ctx || !sfxGain) return;
    try {
      playSfx(ctx, sfxGain, name);
    } catch {
      // 忽略音效异常
    }
  }

  function setScene(next: MusicScene): void {
    if (next === scene) return;
    scene = next;
    if (musicGain && ctx) musicGain.gain.value = SCENE_GAIN[scene];
    if (scene === 'none') {
      stopScheduler();
    } else if (musicShouldPlay()) {
      startScheduler();
    }
  }

  function applyMuted(): void {
    if (masterGain && ctx) masterGain.gain.value = muted ? 0 : MASTER_GAIN;
    if (muted) {
      stopScheduler();
    } else if (musicShouldPlay()) {
      startScheduler();
    }
  }

  function setMuted(next: boolean): void {
    if (muted === next) return;
    muted = next;
    try {
      storageSet(MUTE_STORAGE_KEY, muted ? '1' : '0');
    } catch {
      // 忽略存储失败
    }
    applyMuted();
  }

  function toggleMuted(): boolean {
    setMuted(!muted);
    return muted;
  }

  function isMuted(): boolean {
    return muted;
  }

  function onHide(): void {
    hidden = true;
    stopScheduler();
    if (ctx && ctx.state === 'running') {
      try {
        void ctx.suspend();
      } catch {
        // 忽略
      }
    }
  }

  function onShow(): void {
    hidden = false;
    if (!ctx || !unlocked || muted) return;
    if (ctx.state === 'suspended') {
      try {
        void ctx.resume();
      } catch {
        // 忽略
      }
    }
    if (musicShouldPlay()) startScheduler();
  }

  function dispose(): void {
    stopScheduler();
    if (ctx) {
      try {
        void ctx.close();
      } catch {
        // 忽略
      }
    }
    ctx = null;
    masterGain = null;
    sfxGain = null;
    musicGain = null;
    unlocked = false;
  }

  return { unlock, play, setScene, toggleMuted, setMuted, isMuted, onHide, onShow, dispose };
}
