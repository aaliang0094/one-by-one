/**
 * 关卡与解法脚本测试（Agent D）
 * - 5 关按 01..05 顺序导出，格式通过 validateLevel；
 * - levels/solutions.json 的按键宏脚本能以 <= par 个自己过关（且恰好用掉 par 个自己）、不卡死；
 * - 单人简单脚本无法过关（守住 par 底线）；
 * - 每关设计目标的结构性断言（台高、坑宽/深、双门双板等）。
 */
import { describe, expect, it } from 'vitest';
import { PLAYER_W, TILE, TICK_RATE } from '../src/core/constants';
import { validateLevel } from '../src/core/level';
import { getPlateRect } from '../src/core/sim';
import type { LevelDef, Rect } from '../src/core/types';
import { LEVELS } from '../levels/index';
import solutionsJson from '../levels/solutions.json';
import {
  STUCK_TICKS,
  replaySolution,
  soloSweep,
  validateSolution,
  type SolutionsFile,
} from '../levels/replay';

const solutions = solutionsJson as unknown as SolutionsFile;

/** 设计目标（docs/DEV.md 第 8 节） */
const EXPECTED = [
  { id: '1-1', name: '垫脚石', par: 2 },
  { id: '1-2', name: '替身开门', par: 2 },
  { id: '1-3', name: '三缺一', par: 3 },
  { id: '1-4', name: '填坑', par: 2 },
  { id: '1-5', name: '人梯', par: 3 },
];

function levelById(id: string): LevelDef {
  const lv = LEVELS.find((l) => l.id === id);
  if (!lv) throw new Error(`缺少关卡 ${id}`);
  return lv;
}

function tileAt(level: LevelDef, x: number, y: number): string {
  return level.tiles[y]?.charAt(x) ?? '';
}

/** 某列从 fromRow 起第一个 '#' 的顶面像素 y（没有则返回 null） */
function surfaceTopAt(level: LevelDef, col: number, fromRow = 0): number | null {
  for (let y = fromRow; y < level.height; y++) {
    if (tileAt(level, col, y) === '#') return y * TILE;
  }
  return null;
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

describe('关卡导出与格式', () => {
  it('按 01..05 顺序导出 5 关，id / 名称 / par / 尺寸 / 限时符合设计', () => {
    expect(LEVELS).toHaveLength(5);
    LEVELS.forEach((lv, i) => {
      expect(lv.id).toBe(EXPECTED[i].id);
      expect(lv.name).toBe(EXPECTED[i].name);
      expect(lv.par).toBe(EXPECTED[i].par);
      expect(lv.width).toBe(11);
      expect(lv.height).toBe(15);
      expect(lv.tiles).toHaveLength(15);
      expect(lv.timeLimit).toBe(10);
    });
  });

  it('每关都通过 validateLevel 校验（空错误列表）', () => {
    for (const lv of LEVELS) {
      expect({ id: lv.id, errors: validateLevel(lv) }).toEqual({ id: lv.id, errors: [] });
    }
  });

  it('通用约定：出生点在最左侧且出口在右侧，出口落在实心地面上且不压尖刺', () => {
    for (const lv of LEVELS) {
      expect(lv.spawn.x).toBe(1);
      expect(lv.exit.x).toBeGreaterThan(lv.spawn.x);
      // 出口底边正好落在下一行的实心地面上
      const baseRow = lv.exit.y + lv.exit.h;
      for (let x = lv.exit.x; x < lv.exit.x + lv.exit.w; x++) {
        expect(tileAt(lv, x, baseRow)).toBe('#');
      }
      // 出口区域内没有尖刺
      for (let y = lv.exit.y; y < lv.exit.y + lv.exit.h; y++) {
        for (let x = lv.exit.x; x < lv.exit.x + lv.exit.w; x++) {
          expect(tileAt(lv, x, y)).not.toBe('^');
        }
      }
    }
  });
});

describe('解法脚本（levels/solutions.json）', () => {
  it('solutions.json 覆盖全部 5 关且脚本格式合法', () => {
    expect(Object.keys(solutions.levels)).toEqual(LEVELS.map((lv) => lv.id));
    for (const lv of LEVELS) {
      const sol = solutions.levels[lv.id];
      expect(sol, `缺少 ${lv.id} 的解法`).toBeDefined();
      expect(validateSolution(sol, lv.id)).toEqual([]);
      expect(sol.attempts.length).toBeGreaterThan(0);
    }
  });

  it('每关解法脚本都能以 <= par 个自己过关（且恰好用掉 par 个自己）', () => {
    for (const lv of LEVELS) {
      const result = replaySolution(lv, solutions.levels[lv.id]);
      expect(result.errors).toEqual([]);
      expect(result.won).toBe(true);
      expect(result.bodyCount).toBeLessThanOrEqual(lv.par);
      expect(result.bodyCount).toBe(lv.par);
      expect(result.attempts).toHaveLength(lv.par);
      expect(result.attempts[result.attempts.length - 1].status).toBe('won');
      // 前面的每一遍都留下了分身（定格 / 死亡 / 超时），最后一遍过关
      expect(result.ghosts).toHaveLength(lv.par - 1);
      // 过关那一遍不超过限时
      const last = result.attempts[result.attempts.length - 1];
      expect(last.ticks).toBeLessThan(Math.round(lv.timeLimit * TICK_RATE));
    }
  });

  it('回放过程中不出现卡死（没有连续 60 tick 状态无变化）', () => {
    for (const lv of LEVELS) {
      const result = replaySolution(lv, solutions.levels[lv.id]);
      for (const a of result.attempts) {
        expect({ id: lv.id, attempt: a.index, stuck: a.stuck }).toEqual({ id: lv.id, attempt: a.index, stuck: false });
        expect(a.maxStaticTicks).toBeLessThan(STUCK_TICKS);
      }
    }
  });

  it('单人简单脚本（含土狼时间起跳、连按跳）无法过关，守住 par 底线', () => {
    for (const lv of LEVELS) {
      expect({ id: lv.id, hits: soloSweep(lv) }).toEqual({ id: lv.id, hits: [] });
    }
  });
});

describe('各关设计目标的结构断言', () => {
  it('1-1 垫脚石：出口在高 3 格的台子上', () => {
    const lv = levelById('1-1');
    const floorTop = surfaceTopAt(lv, 1);
    const platformTop = surfaceTopAt(lv, 8);
    expect(floorTop).toBe(14 * TILE);
    expect(platformTop).toBe(11 * TILE);
    expect(floorTop! - platformTop!).toBe(3 * TILE);
    expect((lv.exit.y + lv.exit.h) * TILE).toBe(platformTop);
  });

  it('1-2 替身开门：压力板在门之前、门在出口之前，门上方是实心墙（跳不过去）', () => {
    const lv = levelById('1-2');
    expect(lv.plates).toHaveLength(1);
    expect(lv.doors).toHaveLength(1);
    const plate = lv.plates![0];
    const door = lv.doors![0];
    expect(plate.targets).toContain(door.id);
    expect(plate.x + plate.w).toBeLessThanOrEqual(door.x);
    expect(door.x + door.w).toBeLessThanOrEqual(lv.exit.x);
    // 门洞本身是空的，门上方从顶到底都是 '#'，关闭的门挡路、打开后可通过
    for (let y = door.y; y < door.y + door.h; y++) expect(tileAt(lv, door.x, y)).toBe('.');
    for (let y = 0; y < door.y; y++) expect(tileAt(lv, door.x, y)).toBe('#');
  });

  it('1-3 三缺一：两块板各管一扇门，两扇门并排成闸；单个身体不可能同时压住两块板', () => {
    const lv = levelById('1-3');
    expect(lv.plates).toHaveLength(2);
    expect(lv.doors).toHaveLength(2);
    const [p1, p2] = lv.plates!;
    const [d1, d2] = lv.doors!;
    // 两块板分别指向不同的门（p1→d1、p2→d2），两扇门并排，必须同时打开才能通过
    expect(p1.targets).toEqual([d1.id]);
    expect(p2.targets).toEqual([d2.id]);
    expect(d1.id).not.toBe(d2.id);
    expect(d2.x).toBe(d1.x + d1.w);
    expect(d1.x + d1.w + d2.w).toBeLessThanOrEqual(lv.exit.x);
    // 门上方是实心墙（跳不过去），门洞本身为空
    for (const door of [d1, d2]) {
      for (let y = 0; y < door.y; y++) expect(tileAt(lv, door.x, y)).toBe('#');
      for (let y = door.y; y < door.y + door.h; y++) expect(tileAt(lv, door.x, y)).toBe('.');
    }
    // 单个身体（脚部 20px 宽）在任意 x 位置都不可能同时压住两块板
    const r1 = getPlateRect(p1);
    const r2 = getPlateRect(p2);
    let bothPossible = false;
    for (let x = 0; x <= lv.width * TILE; x += 0.25) {
      const feet: Rect = { x: x - PLAYER_W / 2, y: r1.y, w: PLAYER_W, h: r1.h };
      if (overlaps(feet, r1) && overlaps(feet, r2)) {
        bothPossible = true;
        break;
      }
    }
    expect(bothPossible).toBe(false);
  });

  it('1-4 填坑：3 格宽、2 格深的尖刺坑（坑底一行 ^），右岸比左地面高 1 格（防止土狼跳单人跨过）', () => {
    const lv = levelById('1-4');
    const pitCols = [4, 5, 6];
    // 坑宽 3 格：第 13 行为空、第 14 行整行为尖刺
    for (const c of pitCols) {
      expect(tileAt(lv, c, 13)).toBe('.');
      expect(tileAt(lv, c, 14)).toBe('^');
    }
    // 坑两侧（第 3、7 列）是实心地面
    for (const c of [3, 7]) {
      expect(tileAt(lv, c, 13)).toBe('#');
      expect(tileAt(lv, c, 14)).toBe('#');
    }
    // 坑深 2 格：坑内从左侧地面往下连续 2 行都不是实心（第 13、14 行，直到底部边界）
    const leftGroundTop = surfaceTopAt(lv, 1)!;
    const rightBankTop = surfaceTopAt(lv, 8)!;
    expect(leftGroundTop).toBe(13 * TILE);
    expect(rightBankTop).toBe(12 * TILE);
    expect(leftGroundTop - rightBankTop).toBe(TILE);
    const pitTop = leftGroundTop;
    const depthRows = Array.from({ length: lv.height }, (_, y) => y).filter(
      (y) => y * TILE >= pitTop && tileAt(lv, 5, y) !== '#',
    );
    expect(depthRows).toEqual([13, 14]);
    expect((lv.exit.y + lv.exit.h) * TILE).toBe(rightBankTop);
  });

  it('1-5 人梯：出口在高 4 格的台子上（两个分身叠罗汉才够得着）', () => {
    const lv = levelById('1-5');
    const floorTop = surfaceTopAt(lv, 1);
    const platformTop = surfaceTopAt(lv, 8);
    expect(floorTop).toBe(14 * TILE);
    expect(platformTop).toBe(10 * TILE);
    expect(floorTop! - platformTop!).toBe(4 * TILE);
    expect((lv.exit.y + lv.exit.h) * TILE).toBe(platformTop);
    // 台子左侧是一整面墙（从台面一直实心到底部地面），只能从上方上去
    for (let y = 10; y < lv.height; y++) expect(tileAt(lv, 6, y)).toBe('#');
  });
});
