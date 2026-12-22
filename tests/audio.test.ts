/**
 * 音频模块测试（不依赖真实音频设备：用 FakeAudioContext 记录振荡器创建情况）。
 * - 音乐循环与音效规格（纯数据）合法；
 * - 音频引擎：懒创建、手势解锁、静音持久化、场景切换、前后台挂起/恢复。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildMusicLoop,
  midiToFreq,
  MUSIC_BARS,
  MUSIC_BEAT_SEC,
  MUSIC_BEATS_PER_BAR,
  MUSIC_LOOP_SECONDS,
} from '../src/audio/music';
import { SFX_SPECS, type SfxName } from '../src/audio/sfx';
import { createAudio, MUTE_STORAGE_KEY } from '../src/audio/audio';

class FakeParam {
  value = 0;
  setValueAtTime(): void {}
  exponentialRampToValueAtTime(): void {}
  linearRampToValueAtTime(): void {}
  cancelScheduledValues(): void {}
}

class FakeNode {
  connect(): FakeNode {
    return this;
  }
}

class FakeOscillator extends FakeNode {
  type = 'sine';
  frequency = new FakeParam();
  started = 0;
  stopped = 0;
  start(): void {
    this.started += 1;
  }
  stop(): void {
    this.stopped += 1;
  }
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeAudioContext {
  currentTime = 0;
  state: 'suspended' | 'running' = 'running';
  destination = new FakeNode();
  oscillators: FakeOscillator[] = [];
  gains: FakeGain[] = [];

  createOscillator(): FakeOscillator {
    const o = new FakeOscillator();
    this.oscillators.push(o);
    return o;
  }
  createGain(): FakeGain {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }
  suspend(): Promise<void> {
    this.state = 'suspended';
    return Promise.resolve();
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}

function makeEngine(storage: Record<string, string> = {}) {
  const ctx = new FakeAudioContext();
  const audio = createAudio({
    storageGet: (k) => (k in storage ? storage[k] : null),
    storageSet: (k, v) => {
      storage[k] = v;
    },
    contextFactory: () => ctx as unknown as AudioContext,
  });
  return { audio, ctx, storage };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('背景音乐循环（buildMusicLoop）', () => {
  it('循环长度 = 8 小节 × 4 拍 × 拍长', () => {
    expect(MUSIC_BARS).toBe(8);
    expect(MUSIC_BEATS_PER_BAR).toBe(4);
    expect(MUSIC_LOOP_SECONDS).toBeCloseTo(MUSIC_BARS * MUSIC_BEATS_PER_BAR * MUSIC_BEAT_SEC, 6);
  });

  it('midiToFreq：A4 = 440Hz，高八度翻倍', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 6);
    expect(midiToFreq(81)).toBeCloseTo(880, 6);
  });

  it('音符表按时间升序，频率/时长/音量都在合理范围，三种音色齐全', () => {
    const loop = buildMusicLoop();
    expect(loop.length).toBeGreaterThan(80);
    let prev = -1;
    for (const n of loop) {
      expect(n.time).toBeGreaterThanOrEqual(0);
      expect(n.time).toBeLessThan(MUSIC_LOOP_SECONDS);
      expect(n.time).toBeGreaterThanOrEqual(prev);
      prev = n.time;
      expect(n.freq).toBeGreaterThan(60);
      expect(n.freq).toBeLessThan(2000);
      expect(n.dur).toBeGreaterThan(0.05);
      expect(n.dur).toBeLessThan(2);
      expect(n.gain).toBeGreaterThan(0);
      expect(n.gain).toBeLessThanOrEqual(0.2);
    }
    const voices = new Set(loop.map((n) => n.voice));
    expect(voices.has('musicbox')).toBe(true);
    expect(voices.has('bass')).toBe(true);
    expect(voices.has('arp')).toBe(true);
    const melody = loop.filter((n) => n.voice === 'musicbox');
    expect(melody.length).toBeGreaterThanOrEqual(24);
  });
});

describe('音效规格（SFX_SPECS）', () => {
  it('每个音效至少 1 个音，频率 50–2500Hz、时长 ≤ 0.6s、音量 ≤ 0.2', () => {
    const names = Object.keys(SFX_SPECS) as SfxName[];
    expect(names).toEqual(expect.arrayContaining(['click', 'jump', 'land', 'freeze', 'death', 'timeout', 'win']));
    for (const name of names) {
      const tones = SFX_SPECS[name];
      expect(tones.length).toBeGreaterThanOrEqual(1);
      for (const t of tones) {
        expect(t.freq).toBeGreaterThanOrEqual(50);
        expect(t.freq).toBeLessThanOrEqual(2500);
        if (t.freqEnd !== undefined) {
          expect(t.freqEnd).toBeGreaterThanOrEqual(50);
          expect(t.freqEnd).toBeLessThanOrEqual(2500);
        }
        expect(t.start).toBeGreaterThanOrEqual(0);
        expect(t.dur).toBeGreaterThan(0);
        expect(t.dur).toBeLessThanOrEqual(0.6);
        expect(t.gain).toBeGreaterThan(0);
        expect(t.gain).toBeLessThanOrEqual(0.2);
      }
    }
  });
});

describe('音频引擎（createAudio）', () => {
  it('未 unlock 前不创建 AudioContext，play 被忽略', () => {
    const { audio, ctx } = makeEngine();
    audio.setScene('menu');
    audio.play('jump');
    expect(ctx.oscillators.length).toBe(0);
    expect(audio.isMuted()).toBe(false);
  });

  it('unlock 后开始排程背景音乐，play 立即排程音效', () => {
    const { audio, ctx } = makeEngine();
    audio.setScene('menu');
    audio.unlock();
    const musicCount = ctx.oscillators.length;
    expect(musicCount).toBeGreaterThan(0);
    audio.play('jump');
    expect(ctx.oscillators.length).toBe(musicCount + SFX_SPECS.jump.length);
    audio.play('win');
    expect(ctx.oscillators.length).toBe(musicCount + SFX_SPECS.jump.length + SFX_SPECS.win.length);
    audio.dispose();
  });

  it('静音会持久化并同时关闭音效与音乐，重新创建引擎后仍保持静音', () => {
    const storage: Record<string, string> = {};
    const a = makeEngine(storage);
    a.audio.setScene('game');
    a.audio.unlock();
    expect(a.audio.toggleMuted()).toBe(true);
    expect(storage[MUTE_STORAGE_KEY]).toBe('1');
    const countWhileMuted = a.ctx.oscillators.length;
    a.audio.play('click');
    expect(a.ctx.oscillators.length).toBe(countWhileMuted);
    a.audio.dispose();

    // 新引擎读取同一存储：初始即静音，unlock 不排程音乐
    const b = makeEngine(storage);
    expect(b.audio.isMuted()).toBe(true);
    b.audio.setScene('menu');
    b.audio.unlock();
    expect(b.ctx.oscillators.length).toBe(0);
    // 取消静音后音乐开始
    expect(b.audio.toggleMuted()).toBe(false);
    expect(storage[MUTE_STORAGE_KEY]).toBe('0');
    expect(b.ctx.oscillators.length).toBeGreaterThan(0);
    b.audio.dispose();
  });

  it('调度器按时间推进持续排程；场景切到 none 后停止排程', () => {
    vi.useFakeTimers();
    const { audio, ctx } = makeEngine();
    audio.setScene('game');
    audio.unlock();
    const n0 = ctx.oscillators.length;
    expect(n0).toBeGreaterThan(0);

    ctx.currentTime = 1.0;
    vi.advanceTimersByTime(300);
    const n1 = ctx.oscillators.length;
    expect(n1).toBeGreaterThan(n0);

    audio.setScene('none');
    ctx.currentTime = 3.0;
    vi.advanceTimersByTime(1000);
    expect(ctx.oscillators.length).toBe(n1);

    // 切回 game 重新开始排程
    audio.setScene('game');
    expect(ctx.oscillators.length).toBeGreaterThan(n1);
    audio.dispose();
  });

  it('onHide 挂起并停止排程，onShow 恢复', () => {
    vi.useFakeTimers();
    const { audio, ctx } = makeEngine();
    audio.setScene('menu');
    audio.unlock();
    const n0 = ctx.oscillators.length;
    expect(n0).toBeGreaterThan(0);

    audio.onHide();
    expect(ctx.state).toBe('suspended');
    ctx.currentTime = 2.0;
    vi.advanceTimersByTime(1000);
    expect(ctx.oscillators.length).toBe(n0);

    audio.onShow();
    expect(ctx.state).toBe('running');
    ctx.currentTime = 3.0;
    vi.advanceTimersByTime(300);
    expect(ctx.oscillators.length).toBeGreaterThan(n0);
    audio.dispose();
  });
});
