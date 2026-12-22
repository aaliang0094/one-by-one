/**
 * 程序化背景音乐（八音盒风格的 C 大调五声音阶小循环）。
 * 纯函数 + 常量，不依赖任何音频文件或外部资源；由 src/audio/audio.ts 的调度器按音符时间表播放。
 *
 * 结构：8 小节 × 4 拍，84 BPM（一个循环约 22.9 秒）
 *   和弦进行：C | C | Am | Am | F | F | G | G
 *   三层音色：musicbox（主旋律，三角波）+ bass（低音，正弦）+ arp（分解和弦，正弦，很轻）
 */

export type MusicVoice = 'musicbox' | 'bass' | 'arp';

export interface MusicNote {
  /** 相对循环起点的秒数 */
  time: number;
  /** 频率（Hz） */
  freq: number;
  /** 持续秒数 */
  dur: number;
  /** 振荡器波形 */
  type: OscillatorType;
  /** 音量（0..1，相对 musicGain） */
  gain: number;
  /** 音色（用于起音时间等细节） */
  voice: MusicVoice;
}

export const MUSIC_BPM = 84;
export const MUSIC_BEATS_PER_BAR = 4;
export const MUSIC_BARS = 8;
export const MUSIC_BEAT_SEC = 60 / MUSIC_BPM;
export const MUSIC_LOOP_SECONDS = MUSIC_BARS * MUSIC_BEATS_PER_BAR * MUSIC_BEAT_SEC;

/** MIDI 音高 → 频率（Hz） */
export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** 每小节的和弦根音（MIDI）：C C Am Am F F G G */
const BAR_ROOTS = [48, 48, 45, 45, 41, 41, 43, 43];

/** 主旋律：[小节, 拍偏移, MIDI 音高, 持续拍数] */
const MELODY: Array<[number, number, number, number]> = [
  // C
  [0, 0, 76, 1], [0, 1, 79, 1], [0, 2, 84, 1], [0, 3, 79, 1],
  [1, 0, 81, 1], [1, 1, 79, 0.5], [1, 1.5, 76, 1.5], [1, 3, 79, 1],
  // Am
  [2, 0, 72, 1], [2, 1, 76, 1], [2, 2, 81, 1], [2, 3, 76, 1],
  [3, 0, 79, 1], [3, 1, 76, 0.5], [3, 1.5, 72, 1.5], [3, 3, 74, 1],
  // F
  [4, 0, 77, 1], [4, 1, 81, 1], [4, 2, 84, 1], [4, 3, 81, 1],
  [5, 0, 79, 1], [5, 1, 77, 0.5], [5, 1.5, 81, 1.5], [5, 3, 77, 1],
  // G
  [6, 0, 74, 1], [6, 1, 79, 1], [6, 2, 83, 1], [6, 3, 79, 1],
  [7, 0, 81, 1], [7, 1, 79, 0.5], [7, 1.5, 74, 1.5], [7, 3, 72, 1],
];

/** 分解和弦相对根音的半音偏移（每小节 8 个八分音符） */
const ARP_OFFSETS = [12, 19, 24, 19, 12, 19, 24, 19];

/** 生成一个完整循环的音符表（按 time 升序） */
export function buildMusicLoop(): MusicNote[] {
  const notes: MusicNote[] = [];
  const beat = MUSIC_BEAT_SEC;

  // 主旋律：八音盒（三角波，稍短促）
  for (const [bar, beatOff, midi, durBeats] of MELODY) {
    notes.push({
      time: (bar * MUSIC_BEATS_PER_BAR + beatOff) * beat,
      freq: midiToFreq(midi),
      dur: Math.max(0.12, durBeats * beat * 0.92),
      type: 'triangle',
      gain: 0.11,
      voice: 'musicbox',
    });
  }

  // 低音 + 分解和弦
  for (let bar = 0; bar < MUSIC_BARS; bar++) {
    const root = BAR_ROOTS[bar];
    const barStart = bar * MUSIC_BEATS_PER_BAR * beat;
    // 低音：第 1 拍根音、第 3 拍五度
    notes.push({ time: barStart, freq: midiToFreq(root), dur: beat * 1.8, type: 'sine', gain: 0.085, voice: 'bass' });
    notes.push({ time: barStart + 2 * beat, freq: midiToFreq(root + 7), dur: beat * 1.8, type: 'sine', gain: 0.07, voice: 'bass' });
    // 分解和弦：八分音符
    for (let i = 0; i < 8; i++) {
      notes.push({
        time: barStart + i * (beat / 2),
        freq: midiToFreq(root + ARP_OFFSETS[i]),
        dur: beat * 0.42,
        type: 'sine',
        gain: 0.032,
        voice: 'arp',
      });
    }
  }

  notes.sort((a, b) => a.time - b.time);
  return notes;
}
