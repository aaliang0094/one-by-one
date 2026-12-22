/**
 * 程序化音效（Web Audio 振荡器合成，零音频文件）。
 * 每个音效是一组 ToneSpec：振荡器波形、起止频率、相对起点的延迟、时长、音量。
 */

export type SfxName = 'click' | 'jump' | 'land' | 'freeze' | 'death' | 'timeout' | 'win';

export interface ToneSpec {
  type: OscillatorType;
  /** 起始频率（Hz） */
  freq: number;
  /** 结束频率（Hz，可选：做滑音） */
  freqEnd?: number;
  /** 相对音效起点的延迟（秒） */
  start: number;
  /** 持续时长（秒） */
  dur: number;
  /** 峰值音量（0..1） */
  gain: number;
}

export const SFX_SPECS: Record<SfxName, ToneSpec[]> = {
  // 菜单 / 按钮：轻点一下
  click: [{ type: 'triangle', freq: 740, freqEnd: 640, start: 0, dur: 0.07, gain: 0.1 }],
  // 起跳：向上滑音
  jump: [{ type: 'triangle', freq: 300, freqEnd: 620, start: 0, dur: 0.11, gain: 0.14 }],
  // 落地：低沉短促
  land: [{ type: 'sine', freq: 150, freqEnd: 85, start: 0, dur: 0.09, gain: 0.15 }],
  // 定格留下分身：清脆的两声铃音（E6 → B6）
  freeze: [
    { type: 'sine', freq: 1318.5, start: 0, dur: 0.16, gain: 0.1 },
    { type: 'sine', freq: 1975.5, start: 0.07, dur: 0.22, gain: 0.085 },
    { type: 'triangle', freq: 659.25, start: 0, dur: 0.12, gain: 0.05 },
  ],
  // 死亡：向下滑的失落音
  death: [
    { type: 'sawtooth', freq: 320, freqEnd: 110, start: 0, dur: 0.28, gain: 0.09 },
    { type: 'sine', freq: 160, freqEnd: 70, start: 0, dur: 0.3, gain: 0.12 },
  ],
  // 超时：柔和的两声下行钟音（G5 → D5）
  timeout: [
    { type: 'triangle', freq: 783.99, start: 0, dur: 0.18, gain: 0.1 },
    { type: 'triangle', freq: 587.33, start: 0.14, dur: 0.26, gain: 0.09 },
  ],
  // 过关：上行琶音 C5-E5-G5-C6 + 尾巴
  win: [
    { type: 'triangle', freq: 523.25, start: 0, dur: 0.14, gain: 0.12 },
    { type: 'triangle', freq: 659.25, start: 0.09, dur: 0.14, gain: 0.12 },
    { type: 'triangle', freq: 783.99, start: 0.18, dur: 0.14, gain: 0.12 },
    { type: 'triangle', freq: 1046.5, start: 0.27, dur: 0.4, gain: 0.13 },
    { type: 'sine', freq: 1318.5, start: 0.36, dur: 0.36, gain: 0.06 },
  ],
};

/** 在 AudioContext 的当前时间立即排程一个音效（未解锁时由调用方拦截） */
export function playSfx(ctx: AudioContext, dest: AudioNode, name: SfxName): void {
  const specs = SFX_SPECS[name];
  if (!specs) return;
  const t0 = ctx.currentTime + 0.005;
  for (const s of specs) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const start = t0 + s.start;
    const end = start + s.dur;
    osc.type = s.type;
    osc.frequency.setValueAtTime(s.freq, start);
    if (s.freqEnd !== undefined && s.freqEnd !== s.freq) {
      osc.frequency.exponentialRampToValueAtTime(s.freqEnd, end);
    }
    const peak = Math.max(0.0002, s.gain);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + Math.min(0.012, s.dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(end + 0.03);
  }
}
