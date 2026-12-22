/**
 * 一遍的录制与定格（docs/DEV.md 第 6 节）。
 *
 * 用法：
 *   const recorder = createRecorder(id, level);
 *   recorder.record(sim);            // tick 0（createSimState 之后）调用一次
 *   ... 每 tick stepSim 之后 recorder.record(sim) ...
 *   const ghost = recorder.commit(); // 本遍结束（死亡/超时/定格）时生成分身
 */
import { PLAYER_H, PLAYER_W, TILE } from './constants';
import type { Ghost, GhostFrame, LevelDef, SimState } from './types';

export interface AttemptRecorder {
  readonly frames: GhostFrame[];
  /** 每个 tick 调用一次：tick 0（createSimState 之后）调用一次，之后每次 stepSim 后调用 */
  record(state: SimState): void;
  /** 本遍结束（死亡/超时/定格）时调用，生成分身；之后 recorder 不再使用 */
  commit(): Ghost;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createRecorder(id: number, level: LevelDef): AttemptRecorder {
  const frames: GhostFrame[] = [];
  // 录制坐标夹取范围：x ∈ [PLAYER_W/2, width*TILE - PLAYER_W/2]，y ∈ [PLAYER_H, height*TILE]
  const minX = PLAYER_W / 2;
  const maxX = level.width * TILE - PLAYER_W / 2;
  const minY = PLAYER_H;
  const maxY = level.height * TILE;

  return {
    frames,
    record(state: SimState): void {
      const p = state.player;
      frames.push({
        x: clamp(p.x, minX, maxX),
        y: clamp(p.y, minY, maxY),
        facing: p.facing,
      });
    },
    commit(): Ghost {
      // 兜底：frames 至少含 1 帧（出生帧）
      if (frames.length === 0) {
        frames.push({
          x: clamp((level.spawn.x + 0.5) * TILE, minX, maxX),
          y: clamp((level.spawn.y + 1) * TILE, minY, maxY),
          facing: 1,
        });
      }
      // 返回副本，避免外部修改影响 recorder 内部数据
      const copy: GhostFrame[] = frames.map((f) => ({ x: f.x, y: f.y, facing: f.facing }));
      return { id, frames: copy, final: copy[copy.length - 1] };
    },
  };
}
