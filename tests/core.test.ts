import { describe, it, expect } from 'vitest';
import {
  COYOTE_TICKS,
  DT,
  GHOST_H,
  GHOST_W,
  GRID_H,
  GRID_W,
  JUMP_BUFFER_TICKS,
  PLATE_H_RATIO,
  PLAYER_H,
  PLAYER_W,
  SPIKE_INSET_X,
  SPIKE_TOP_RATIO,
  TICK_RATE,
  TILE,
  WALK_SPEED,
} from '../src/core/constants';
import {
  createSimState,
  getDoorRect,
  getExitRect,
  getGhostFrame,
  getPlateRect,
  getPlatformRect,
  getPlayerRect,
  stepSim,
} from '../src/core/sim';
import { createRecorder } from '../src/core/recorder';
import { starsFor, titleFor } from '../src/core/scoring';
import { parseLevel, validateLevel } from '../src/core/level';
import simSource from '../src/core/sim.ts?raw';
import recorderSource from '../src/core/recorder.ts?raw';
import scoringSource from '../src/core/scoring.ts?raw';
import levelSource from '../src/core/level.ts?raw';
import type {
  Ghost,
  GhostFrame,
  InputFrame,
  LevelDef,
  PlatformDef,
  Rect,
  SimState,
} from '../src/core/types';

// ---------------------------------------------------------------------------
// 测试工具
// ---------------------------------------------------------------------------

const IDLE: InputFrame = { left: false, right: false, jump: false };
const RIGHT: InputFrame = { left: false, right: true, jump: false };
const LEFT: InputFrame = { left: true, right: false, jump: false };
const JUMP: InputFrame = { left: false, right: false, jump: true };
const JUMP_RIGHT: InputFrame = { left: false, right: true, jump: true };
const JUMP_LEFT: InputFrame = { left: true, right: false, jump: true };

function blankTiles(): string[] {
  return Array.from({ length: GRID_H }, () => '.'.repeat(GRID_W));
}

/** 按行覆盖生成瓦片（不足宽度用 '.' 补齐） */
function buildTiles(fill: Record<number, string> = {}): string[] {
  const tiles = blankTiles();
  for (const key of Object.keys(fill)) {
    const y = Number(key);
    tiles[y] = fill[y].padEnd(GRID_W, '.').slice(0, GRID_W);
  }
  return tiles;
}

/** 11x15 测试关卡：默认底部两行（13、14）为实心地面，出生在 (1, 12)，终点在 (9, 11) */
function makeLevel(overrides: Partial<LevelDef> = {}): LevelDef {
  const base: LevelDef = {
    id: 'test-1',
    name: '测试关',
    par: 1,
    timeLimit: 10,
    width: GRID_W,
    height: GRID_H,
    tiles: buildTiles({ 13: '###########', 14: '###########' }),
    spawn: { x: 1, y: 12 },
    exit: { x: 9, y: 11, w: 1, h: 2 },
  };
  return { ...base, ...overrides };
}

function makeGhost(id: number, frames: GhostFrame[]): Ghost {
  return { id, frames, final: frames[frames.length - 1] };
}

function stillGhost(id: number, x: number, y: number, facing: 1 | -1 = 1): Ghost {
  return makeGhost(id, [{ x, y, facing }]);
}

function run(state: SimState, level: LevelDef, input: InputFrame, ticks: number): void {
  for (let i = 0; i < ticks; i++) stepSim(state, level, input);
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function ghostRect(ghost: Ghost, tick: number): Rect {
  const f = getGhostFrame(ghost, tick);
  return { x: f.x - GHOST_W / 2, y: f.y - GHOST_H, w: GHOST_W, h: GHOST_H };
}

function captureError(fn: () => unknown): Error {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(Error);
    return e as Error;
  }
  throw new Error('预期抛出异常，但没有抛出');
}

// ---------------------------------------------------------------------------
// 确定性
// ---------------------------------------------------------------------------

describe('确定性', () => {
  function playgroundLevel(): LevelDef {
    const tiles = buildTiles({
      9: '...........',
      10: '.....##....',
      11: '.....##....',
      12: '.....##....',
      13: '###########',
      14: '###########',
    });
    return makeLevel({
      tiles,
      spawn: { x: 1, y: 12 },
      exit: { x: 9, y: 11, w: 1, h: 2 },
      plates: [
        { id: 'p1', x: 3, y: 12, w: 2, targets: ['d1'] },
        { id: 'p2', x: 7, y: 12, w: 1, targets: ['d1'] },
      ],
      doors: [{ id: 'd1', x: 8, y: 10, w: 1, h: 3 }],
      platforms: [
        { id: 'm1', x: 2, y: 8, w: 2, axis: 'x', distance: 2, period: 3, phase: 0 },
        { id: 'm2', x: 5, y: 5, w: 2, axis: 'y', distance: 3, period: 4, phase: 0.25 },
      ],
    });
  }

  function playgroundGhosts(): Ghost[] {
    const walker: GhostFrame[] = [];
    for (let t = 0; t < 150; t++) {
      walker.push({ x: 112, y: 416, facing: 1 });
      if (t >= 40) walker[t] = { x: 112 + (t - 39) * 2, y: 416, facing: 1 };
    }
    const hopper: GhostFrame[] = [];
    for (let t = 0; t < 150; t++) {
      const y = t < 20 ? 416 : 416 - Math.min(70, (t - 20) * 5);
      hopper.push({ x: 176 + (t < 60 ? t : 60) * 0.5, y, facing: t < 30 ? 1 : -1 });
    }
    return [makeGhost(1, walker), makeGhost(2, hopper)];
  }

  function scriptedInput(t: number): InputFrame {
    if (t < 10) return IDLE;
    if (t < 40) return RIGHT;
    if (t === 40) return JUMP_RIGHT;
    if (t < 70) return RIGHT;
    if (t < 100) return LEFT;
    if (t === 100) return JUMP_LEFT;
    if (t < 130) return LEFT;
    if (t < 160) return RIGHT;
    if (t === 160) return JUMP;
    if (t < 190) return IDLE;
    if (t < 220) return RIGHT;
    return IDLE;
  }

  function runScript(): string[] {
    const level = playgroundLevel();
    const state = createSimState(level, playgroundGhosts());
    const log: string[] = [];
    const snap = (): string =>
      JSON.stringify({
        tick: state.tick,
        status: state.status,
        player: state.player,
        platesPressed: state.platesPressed,
        doorsOpen: state.doorsOpen,
        platforms: state.platforms,
        exitRect: state.exitRect,
      });
    log.push(snap()); // tick 0
    for (let t = 0; t < 320; t++) {
      stepSim(state, level, scriptedInput(t));
      log.push(snap());
    }
    return log;
  }

  it('同一输入序列跑两次，逐 tick 序列化结果完全一致', () => {
    const a = runScript();
    const b = runScript();
    expect(a.length).toBe(321);
    expect(a).toEqual(b);
    // 逐 tick 字符串也完全一致
    for (let i = 0; i < a.length; i++) {
      expect(a[i]).toBe(b[i]);
    }
  });

  it('同一输入序列在“克隆后”的分身上也一致（不依赖共享引用）', () => {
    const level = playgroundLevel();
    const runWith = (ghosts: Ghost[]): string => {
      const state = createSimState(level, ghosts);
      for (let t = 0; t < 200; t++) stepSim(state, level, scriptedInput(t));
      return JSON.stringify(state);
    };
    const g1 = playgroundGhosts();
    const g2 = JSON.parse(JSON.stringify(g1)) as Ghost[];
    expect(runWith(g1)).toBe(runWith(g2));
  });

  it('sim 源码不含随机/时间/DOM API', () => {
    const sources = [simSource, recorderSource, scoringSource, levelSource];
    for (const src of sources) {
      expect(src.length).toBeGreaterThan(0);
      expect(src).not.toMatch(/Math\.random\s*\(|Date\.now\s*\(|performance\.now\s*\(|document\.|window\./);
    }
  });

  it('createSimState 初始字段符合规范', () => {
    const level = makeLevel();
    const ghosts: Ghost[] = [];
    const state = createSimState(level, ghosts);
    expect(state.tick).toBe(0);
    expect(state.status).toBe('running');
    expect(state.ghosts).toBe(ghosts); // 直接引用传入数组
    expect(state.player).toEqual({
      x: (1 + 0.5) * TILE,
      y: (12 + 1) * TILE,
      vx: 0,
      vy: 0,
      facing: 1,
      grounded: false,
      onPlatformId: null,
      coyote: 0,
      jumpBuffer: 0,
    });
    expect(state.exitRect).toEqual(getExitRect(level));
    expect(state.platforms).toEqual({});
    expect(state.platesPressed).toEqual({});
    expect(state.doorsOpen).toEqual({});
  });

  it('非 running 状态下 stepSim 不推进', () => {
    const level = makeLevel({ timeLimit: 0.05 }); // 3 tick 超时
    const state = createSimState(level, []);
    run(state, level, IDLE, 3);
    expect(state.status).toBe('timeout');
    expect(state.tick).toBe(3);
    stepSim(state, level, RIGHT);
    expect(state.tick).toBe(3);
    expect(state.player.x).toBe((1 + 0.5) * TILE);
  });
});

// ---------------------------------------------------------------------------
// 跳跃参考值
// ---------------------------------------------------------------------------

describe('跳跃参考值', () => {
  it('从平地起跳的最大高度约 2.39 格（76.5px ± 2px）', () => {
    const level = makeLevel();
    const state = createSimState(level, []);
    stepSim(state, level, IDLE); // 先落地
    expect(state.player.grounded).toBe(true);
    const groundY = state.player.y;
    expect(groundY).toBe(13 * TILE);

    let minY = groundY;
    stepSim(state, level, JUMP);
    minY = Math.min(minY, state.player.y);
    expect(state.player.grounded).toBe(false);
    expect(state.player.vy).toBeLessThan(0);
    let airTicks = 1;
    while (!state.player.grounded && airTicks < 120) {
      stepSim(state, level, IDLE);
      minY = Math.min(minY, state.player.y);
      airTicks++;
    }
    const maxHeight = groundY - minY;
    expect(maxHeight).toBeGreaterThan(76.5 - 2);
    expect(maxHeight).toBeLessThan(76.5 + 2);
    expect(maxHeight).toBeCloseTo(76.5, 1);
    expect(maxHeight / TILE).toBeGreaterThan(2.3);
    expect(maxHeight / TILE).toBeLessThan(2.45);
    // 落回原地
    expect(state.player.grounded).toBe(true);
    expect(state.player.y).toBe(groundY);
    expect(state.player.vy).toBe(0);
  });

  it('单次跳跃水平距离约 73px（≈ 2.28 格）：能跨 2 格宽缺口，跨不了 3 格', () => {
    const level = makeLevel();
    const state = createSimState(level, []);
    stepSim(state, level, IDLE);
    const takeoffX = state.player.x;
    stepSim(state, level, JUMP_RIGHT);
    let airTicks = 1;
    while (!state.player.grounded && airTicks < 120) {
      stepSim(state, level, RIGHT);
      airTicks++;
    }
    const dist = state.player.x - takeoffX;
    expect(dist).toBeGreaterThan(70);
    expect(dist).toBeLessThan(75);
    expect(dist).toBeCloseTo(72.53, 0);
    expect(dist).toBeGreaterThan(2 * TILE); // 跨得了 2 格
    expect(dist).toBeLessThan(3 * TILE); // 跨不了 3 格
  });

  it('能上 2 格高台', () => {
    const tiles = buildTiles({
      11: '.....##....',
      12: '.....##....',
      13: '###########',
      14: '###########',
    });
    const level = makeLevel({ tiles, spawn: { x: 2, y: 12 } });
    const state = createSimState(level, []);
    run(state, level, RIGHT, 15); // 助跑
    expect(state.player.grounded).toBe(true);
    expect(state.player.y).toBe(13 * TILE);

    let landedOnLedge = false;
    stepSim(state, level, JUMP_RIGHT);
    for (let i = 0; i < 40; i++) {
      if (state.player.grounded && state.player.y === 11 * TILE) {
        landedOnLedge = true;
        break;
      }
      stepSim(state, level, RIGHT);
    }
    expect(landedOnLedge).toBe(true);
    expect(state.player.grounded).toBe(true);
    expect(state.player.y).toBe(11 * TILE); // 台顶 = 高 2 格（64px）
    expect(state.player.x).toBeGreaterThan(5 * TILE - PLAYER_W / 2);
    expect(state.player.x).toBeLessThan(7 * TILE + PLAYER_W / 2);
  });

  it('上不了 3 格高台', () => {
    const tiles = buildTiles({
      10: '.....##....',
      11: '.....##....',
      12: '.....##....',
      13: '###########',
      14: '###########',
    });
    const level = makeLevel({ tiles, spawn: { x: 2, y: 12 } });
    const state = createSimState(level, []);
    let minY = state.player.y;
    for (let t = 0; t < 300; t++) {
      const input = t % 40 === 20 ? JUMP_RIGHT : RIGHT;
      stepSim(state, level, input);
      minY = Math.min(minY, state.player.y);
      // 永远高不过 3 格台顶（y = 10*TILE = 320）
      expect(state.player.y).toBeGreaterThan(10 * TILE);
      expect(state.player.grounded && state.player.y < 13 * TILE).toBe(false);
    }
    expect(state.status).toBe('running');
    expect(state.player.y).toBe(13 * TILE); // 仍在地面
    expect(state.player.x).toBeLessThanOrEqual(5 * TILE - PLAYER_W / 2 + 1e-9); // 被台子侧面挡住
    expect(13 * TILE - minY).toBeCloseTo(76.5, 1);
  });

  it('土狼时间：离开地面后 COYOTE_TICKS 内仍可起跳，超过后不行', () => {
    const tiles = buildTiles({ 13: '####.......', 14: '####.......' });
    const level = makeLevel({ tiles, exit: { x: 0, y: 0, w: 1, h: 1 } });

    // 先找“离开地面”的第一个 tick
    const probe = createSimState(level, []);
    let leaveTick = -1;
    for (let t = 1; t <= 120; t++) {
      stepSim(probe, level, RIGHT);
      if (!probe.player.grounded) {
        leaveTick = t;
        break;
      }
    }
    expect(leaveTick).toBeGreaterThan(0);

    // 在离开地面后的第 k 个 tick 按跳
    const tryJumpAfter = (k: number): boolean => {
      const state = createSimState(level, []);
      for (let t = 1; t < leaveTick + k; t++) stepSim(state, level, RIGHT);
      const vyBefore = state.player.vy;
      stepSim(state, level, JUMP_RIGHT);
      // 若成功起跳，vy 会从“下落速度”变为约 -JUMP_SPEED + GRAVITY*DT
      return state.player.vy < 0 && vyBefore >= 0;
    };
    expect(tryJumpAfter(1)).toBe(true);
    expect(tryJumpAfter(COYOTE_TICKS - 1)).toBe(true);
    expect(tryJumpAfter(COYOTE_TICKS)).toBe(false);
    expect(tryJumpAfter(COYOTE_TICKS + 1)).toBe(false);
  });

  it('跳跃缓冲：落地前 JUMP_BUFFER_TICKS 内按跳会在落地后自动起跳，太早则不行', () => {
    // 出生在空中，下方是地面
    const level = makeLevel({ spawn: { x: 1, y: 2 } });
    // 先测出从出生到落地的 tick 数
    const probe = createSimState(level, []);
    let landTick = -1;
    for (let t = 1; t <= 200; t++) {
      stepSim(probe, level, IDLE);
      if (probe.player.grounded) {
        landTick = t;
        break;
      }
    }
    expect(landTick).toBeGreaterThan(10);

    const jumpPressTicksBeforeLanding = (n: number): boolean => {
      const state = createSimState(level, []);
      for (let t = 1; t < landTick; t++) {
        stepSim(state, level, t === landTick - n ? JUMP : IDLE);
      }
      // 再过 2 tick：若缓冲生效，玩家应已重新离地上升
      stepSim(state, level, IDLE);
      stepSim(state, level, IDLE);
      return !state.player.grounded && state.player.vy < 0;
    };
    expect(jumpPressTicksBeforeLanding(1)).toBe(true);
    expect(jumpPressTicksBeforeLanding(JUMP_BUFFER_TICKS - 2)).toBe(true);
    expect(jumpPressTicksBeforeLanding(JUMP_BUFFER_TICKS + 1)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 分身的单向平台
// ---------------------------------------------------------------------------

describe('分身的单向平台', () => {
  it('从上方落到分身头顶能站住，并可从头顶起跳', () => {
    const level = makeLevel({
      tiles: buildTiles({ 14: '###########' }),
      spawn: { x: 5, y: 2 },
      exit: { x: 0, y: 0, w: 1, h: 1 },
    });
    const ghost = stillGhost(1, 5.5 * TILE, 388); // 头顶 top = 388 - 28 = 360
    const state = createSimState(level, [ghost]);

    let landedTick = -1;
    for (let t = 1; t <= 120; t++) {
      stepSim(state, level, IDLE);
      if (state.player.grounded) {
        landedTick = t;
        break;
      }
    }
    expect(landedTick).toBeGreaterThan(0);
    expect(state.player.y).toBe(360);
    expect(state.player.vy).toBe(0);
    expect(state.player.onPlatformId).toBeNull();

    // 站住：再过 60 tick 仍在头顶
    run(state, level, IDLE, 60);
    expect(state.player.grounded).toBe(true);
    expect(state.player.y).toBe(360);
    expect(state.status).toBe('running');

    // 从分身头顶起跳：同样能跳 76.5px，并落回头顶
    let minY = state.player.y;
    stepSim(state, level, JUMP);
    minY = Math.min(minY, state.player.y);
    let ticks = 1;
    while (!state.player.grounded && ticks < 120) {
      stepSim(state, level, IDLE);
      minY = Math.min(minY, state.player.y);
      ticks++;
    }
    expect(360 - minY).toBeCloseTo(76.5, 1);
    expect(state.player.grounded).toBe(true);
    expect(state.player.y).toBe(360);
  });

  it('从下方穿过分身身体：不碰撞、不阻挡，轨迹与无分身时完全一致', () => {
    const level = makeLevel({
      tiles: buildTiles({ 14: '###########' }),
      spawn: { x: 2, y: 13 },
      exit: { x: 0, y: 0, w: 1, h: 1 },
    });
    const ghost = stillGhost(1, 2.5 * TILE, 388); // top = 360，比脚底 448 高 88px，跳不上去
    const withGhost = createSimState(level, [ghost]);
    const withoutGhost = createSimState(level, []);

    stepSim(withGhost, level, IDLE);
    stepSim(withoutGhost, level, IDLE);
    expect(withGhost.player.grounded).toBe(true);

    stepSim(withGhost, level, JUMP);
    stepSim(withoutGhost, level, JUMP);
    let overlapped = false;
    for (let t = 0; t < 80; t++) {
      if (t > 0) {
        stepSim(withGhost, level, IDLE);
        stepSim(withoutGhost, level, IDLE);
      }
      if (overlaps(getPlayerRect(withGhost.player), ghostRect(ghost, withGhost.tick))) {
        overlapped = true;
      }
      expect(withGhost.player).toEqual(withoutGhost.player);
    }
    expect(overlapped).toBe(true); // 确实穿过了分身身体
    expect(withGhost.player.y).toBe(14 * TILE); // 落回地面，没被挡住也没落在分身上
    expect(withGhost.player.grounded).toBe(true);
  });

  it('落在分身头顶时使用的是该 tick 的帧；分身移走后不再有支撑', () => {
    // 分身前 5 tick 在 x=112，之后移到 x=240
    const frames: GhostFrame[] = [];
    for (let t = 0; t < 10; t++) {
      frames.push({ x: t < 5 ? 112 : 240, y: 388, facing: 1 });
    }
    const ghost = makeGhost(1, frames);
    const level = makeLevel({
      tiles: buildTiles({ 14: '###########' }),
      spawn: { x: 7, y: 4 }, // x = 240，脚底 y = 160
      exit: { x: 0, y: 0, w: 1, h: 1 },
    });

    // 玩家在 x=240：下落约 27 tick，远超第 5 tick，落在分身移动后的位置（top=360）
    const state = createSimState(level, [ghost]);
    let landedTick = -1;
    for (let t = 1; t <= 120; t++) {
      stepSim(state, level, IDLE);
      if (state.player.grounded) {
        landedTick = t;
        break;
      }
    }
    expect(landedTick).toBeGreaterThan(5);
    expect(state.player.y).toBe(360);
    expect(state.player.x).toBe(240);

    // 玩家在 x=112：下落过程中分身已移走，踩不到分身 → 直接落到底部地面
    const level2 = makeLevel({
      tiles: buildTiles({ 14: '###########' }),
      spawn: { x: 3, y: 4 }, // x = 112
      exit: { x: 0, y: 0, w: 1, h: 1 },
    });
    const state2 = createSimState(level2, [ghost]);
    let touchedGhostTop = false;
    for (let t = 0; t < 120; t++) {
      stepSim(state2, level2, IDLE);
      if (state2.player.y === 360) touchedGhostTop = true;
    }
    expect(touchedGhostTop).toBe(false);
    expect(state2.status).toBe('running');
    expect(state2.player.grounded).toBe(true);
    expect(state2.player.y).toBe(14 * TILE);
  });

  it('getGhostFrame：越界钳制，frames 为空时返回 final', () => {
    const frames: GhostFrame[] = [
      { x: 1, y: 2, facing: 1 },
      { x: 3, y: 4, facing: -1 },
    ];
    const ghost: Ghost = { id: 1, frames, final: { x: 3, y: 4, facing: -1 } };
    expect(getGhostFrame(ghost, -5)).toEqual(frames[0]);
    expect(getGhostFrame(ghost, 0)).toEqual(frames[0]);
    expect(getGhostFrame(ghost, 1)).toEqual(frames[1]);
    expect(getGhostFrame(ghost, 2)).toEqual(frames[1]);
    expect(getGhostFrame(ghost, 9999)).toEqual(frames[1]);
    const empty: Ghost = { id: 2, frames: [], final: { x: 9, y: 9, facing: 1 } };
    expect(getGhostFrame(empty, 3)).toEqual({ x: 9, y: 9, facing: 1 });
  });
});

// ---------------------------------------------------------------------------
// 压力板 + 门
// ---------------------------------------------------------------------------

describe('压力板与门', () => {
  function plateLevel(): LevelDef {
    return makeLevel({
      plates: [{ id: 'p1', x: 3, y: 12, w: 2, targets: ['d1'] }],
      doors: [{ id: 'd1', x: 6, y: 10, w: 1, h: 3 }],
    });
  }

  it('几何辅助：压力板感应区 / 门 / 终点 / 玩家矩形', () => {
    expect(getPlateRect({ id: 'p1', x: 3, y: 12, w: 2, targets: [] })).toEqual({
      x: 96,
      y: 408,
      w: 64,
      h: PLATE_H_RATIO * TILE,
    });
    expect(PLATE_H_RATIO * TILE).toBe(8);
    expect(getDoorRect({ id: 'd1', x: 6, y: 10, w: 1, h: 3 })).toEqual({ x: 192, y: 320, w: 32, h: 96 });
    expect(getExitRect(makeLevel())).toEqual({ x: 288, y: 352, w: 32, h: 64 });
    expect(getPlayerRect({ x: 100, y: 200 })).toEqual({ x: 90, y: 172, w: PLAYER_W, h: PLAYER_H });
  });

  it('玩家压板 → 门开；离开 → 门关；关闭的门挡住玩家', () => {
    const level = plateLevel();
    const state = createSimState(level, []);
    expect(state.platesPressed).toEqual({ p1: false });
    expect(state.doorsOpen).toEqual({ d1: false });

    // 走上压力板
    let pressedTick = -1;
    for (let t = 1; t <= 120; t++) {
      stepSim(state, level, RIGHT);
      if (state.platesPressed.p1) {
        pressedTick = t;
        break;
      }
    }
    expect(pressedTick).toBeGreaterThan(0);
    expect(state.doorsOpen.d1).toBe(true);

    // 站在板上不动：保持压住、门保持打开
    run(state, level, IDLE, 10);
    expect(state.platesPressed.p1).toBe(true);
    expect(state.doorsOpen.d1).toBe(true);

    // 继续向右离开压力板 → 门关
    let released = false;
    for (let t = 1; t <= 120; t++) {
      stepSim(state, level, RIGHT);
      if (!state.platesPressed.p1) {
        released = true;
        break;
      }
    }
    expect(released).toBe(true);
    expect(state.doorsOpen.d1).toBe(false);

    // 关闭的门挡住玩家
    run(state, level, RIGHT, 120);
    expect(state.status).toBe('running');
    expect(state.player.x).toBe(6 * TILE - PLAYER_W / 2);
    expect(state.player.x).toBeLessThan(6 * TILE);
  });

  it('分身压板 → 门开 → 本体穿过门到达终点过关', () => {
    const level = plateLevel();
    const ghost = stillGhost(1, 3.5 * TILE, 13 * TILE); // 站在压力板上
    const state = createSimState(level, [ghost]);
    expect(state.platesPressed).toEqual({ p1: true });
    expect(state.doorsOpen).toEqual({ d1: true });

    let wonTick = -1;
    for (let t = 1; t <= 300; t++) {
      stepSim(state, level, RIGHT);
      expect(state.platesPressed.p1).toBe(true);
      expect(state.doorsOpen.d1).toBe(true);
      if (state.status === 'won') {
        wonTick = t;
        break;
      }
    }
    expect(wonTick).toBeGreaterThan(0);
    expect(state.player.x).toBeGreaterThan(6 * TILE); // 已经穿过门
  });

  it('多块压力板联动同一扇门：任意一块被压住即开；分身离开后门关', () => {
    const level = makeLevel({
      plates: [
        { id: 'p1', x: 2, y: 12, w: 1, targets: ['d1'] },
        { id: 'p2', x: 4, y: 12, w: 1, targets: ['d1'] },
      ],
      doors: [{ id: 'd1', x: 6, y: 10, w: 1, h: 3 }],
    });
    // 只有 p2 上有分身（p1 空着）
    const still = stillGhost(1, 4.5 * TILE, 13 * TILE);
    const s1 = createSimState(level, [still]);
    expect(s1.platesPressed).toEqual({ p1: false, p2: true });
    expect(s1.doorsOpen.d1).toBe(true);

    // 分身前 5 tick 站在 p2 上，之后离开 → 第 5 tick 起门关闭
    const moving = makeGhost(
      1,
      Array.from({ length: 20 }, (_, t) => ({
        x: t < 5 ? 4.5 * TILE : 8.5 * TILE,
        y: 13 * TILE,
        facing: 1 as const,
      })),
    );
    const s2 = createSimState(level, [moving]);
    expect(s2.doorsOpen.d1).toBe(true);
    for (let t = 1; t <= 4; t++) {
      stepSim(s2, level, IDLE);
      expect(s2.platesPressed.p2).toBe(true);
      expect(s2.doorsOpen.d1).toBe(true);
    }
    stepSim(s2, level, IDLE); // tick 5
    expect(s2.platesPressed.p2).toBe(false);
    expect(s2.doorsOpen.d1).toBe(false);
  });

  it('玩家与分身同时压不同压力板时都记录为压住', () => {
    const level = makeLevel({
      plates: [
        { id: 'p1', x: 2, y: 12, w: 1, targets: ['d1'] },
        { id: 'p2', x: 4, y: 12, w: 1, targets: ['d1'] },
      ],
      doors: [{ id: 'd1', x: 6, y: 10, w: 1, h: 3 }],
    });
    const ghost = stillGhost(1, 4.5 * TILE, 13 * TILE); // 压 p2
    const state = createSimState(level, [ghost]);
    expect(state.platesPressed).toEqual({ p1: false, p2: true });
    // 玩家向右走，进入 p1 感应区（x ∈ (54, 106)）
    let both = false;
    for (let t = 1; t <= 60; t++) {
      stepSim(state, level, RIGHT);
      if (state.platesPressed.p1 && state.platesPressed.p2) {
        both = true;
        break;
      }
    }
    expect(both).toBe(true);
    expect(state.doorsOpen.d1).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 死亡 / 过关 / 超时
// ---------------------------------------------------------------------------

describe('死亡 / 过关 / 超时', () => {
  it('碰到尖刺 → dead，且之后不再推进', () => {
    const tiles = buildTiles({ 12: '....^......', 13: '###########', 14: '###########' });
    const level = makeLevel({ tiles });
    const state = createSimState(level, []);
    let deadTick = -1;
    for (let t = 1; t <= 120; t++) {
      stepSim(state, level, RIGHT);
      if (state.status === 'dead') {
        deadTick = t;
        break;
      }
    }
    expect(deadTick).toBeGreaterThan(0);
    // 死亡时恰好与尖刺 hitbox 相交
    const spikeRect: Rect = {
      x: 4 * TILE + SPIKE_INSET_X,
      y: 12 * TILE + TILE * SPIKE_TOP_RATIO,
      w: TILE - 2 * SPIKE_INSET_X,
      h: TILE * (1 - SPIKE_TOP_RATIO),
    };
    expect(overlaps(getPlayerRect(state.player), spikeRect)).toBe(true);
    expect(state.player.x + PLAYER_W / 2).toBeGreaterThan(spikeRect.x);
    expect(state.player.x + PLAYER_W / 2).toBeLessThanOrEqual(
      spikeRect.x + WALK_SPEED * DT + 1e-9,
    );
    // 死后不再推进
    const tickAtDeath = state.tick;
    const playerAtDeath = { ...state.player };
    stepSim(state, level, RIGHT);
    expect(state.tick).toBe(tickAtDeath);
    expect(state.status).toBe('dead');
    expect(state.player).toEqual(playerAtDeath);
  });

  it('时机合适时可以跳过尖刺', () => {
    const tiles = buildTiles({ 12: '....^......', 13: '###########', 14: '###########' });
    const level = makeLevel({ tiles });
    const state = createSimState(level, []);
    for (let t = 1; t <= 100; t++) {
      stepSim(state, level, t === 32 ? JUMP_RIGHT : RIGHT);
      if (t === 32) expect(state.status).toBe('running');
    }
    expect(state.status).toBe('running');
    expect(state.player.x).toBeGreaterThan(5 * TILE);
    expect(state.player.grounded).toBe(true);
    expect(state.player.y).toBe(13 * TILE);
  });

  it('掉出世界底部 → dead', () => {
    const tiles = buildTiles({ 13: '####.......', 14: '####.......' });
    const level = makeLevel({ tiles, exit: { x: 0, y: 0, w: 1, h: 1 } });
    const state = createSimState(level, []);
    let deadTick = -1;
    for (let t = 1; t <= 200; t++) {
      stepSim(state, level, RIGHT);
      if (state.status === 'dead') {
        deadTick = t;
        break;
      }
    }
    expect(deadTick).toBeGreaterThan(0);
    expect(state.player.y - PLAYER_H).toBeGreaterThan(GRID_H * TILE);
    expect(state.player.x).toBeGreaterThan(4 * TILE); // 确实是从缺口掉下去的
    // 死后不再推进
    const tickAtDeath = state.tick;
    stepSim(state, level, IDLE);
    expect(state.tick).toBe(tickAtDeath);
    expect(state.status).toBe('dead');
  });

  it('未死亡时不会误判掉出世界（贴在坑边）', () => {
    const tiles = buildTiles({ 13: '####.......', 14: '####.......' });
    const level = makeLevel({ tiles, exit: { x: 0, y: 0, w: 1, h: 1 } });
    const state = createSimState(level, []);
    run(state, level, RIGHT, 30); // 还站在地上
    expect(state.status).toBe('running');
    expect(state.player.grounded).toBe(true);
    expect(state.player.y).toBe(13 * TILE);
  });

  it('超时 → timeout（tick >= round(timeLimit * TICK_RATE)）', () => {
    const level = makeLevel({ timeLimit: 0.5 }); // 30 tick
    expect(Math.round(level.timeLimit * TICK_RATE)).toBe(30);
    const state = createSimState(level, []);
    run(state, level, IDLE, 29);
    expect(state.status).toBe('running');
    expect(state.tick).toBe(29);
    stepSim(state, level, IDLE);
    expect(state.status).toBe('timeout');
    expect(state.tick).toBe(30);
    // 超时后不再推进
    stepSim(state, level, RIGHT);
    expect(state.tick).toBe(30);
    expect(state.status).toBe('timeout');
  });

  it('默认 10 秒限时：599 tick 仍 running，600 tick 超时', () => {
    const level = makeLevel();
    const state = createSimState(level, []);
    run(state, level, IDLE, 599);
    expect(state.status).toBe('running');
    stepSim(state, level, IDLE);
    expect(state.status).toBe('timeout');
    expect(state.tick).toBe(600);
  });

  it('到达终点 → won，且之后不再推进', () => {
    const level = makeLevel();
    const state = createSimState(level, []);
    let wonTick = -1;
    for (let t = 1; t <= 200; t++) {
      stepSim(state, level, RIGHT);
      if (state.status === 'won') {
        wonTick = t;
        break;
      }
    }
    expect(wonTick).toBeGreaterThan(0);
    expect(overlaps(getPlayerRect(state.player), state.exitRect)).toBe(true);
    expect(state.player.x + PLAYER_W / 2).toBeGreaterThan(9 * TILE);
    stepSim(state, level, RIGHT);
    expect(state.tick).toBe(wonTick);
    expect(state.status).toBe('won');
  });

  it('判定顺序：终点与尖刺重叠时尖刺优先（dead 而非 won）', () => {
    const tiles = buildTiles({ 12: '....^......', 13: '###########', 14: '###########' });
    const level = makeLevel({ tiles, spawn: { x: 4, y: 12 }, exit: { x: 4, y: 12, w: 1, h: 1 } });
    const state = createSimState(level, []);
    stepSim(state, level, IDLE);
    // 玩家落在尖刺瓦片上，同时与终点矩形重叠
    expect(overlaps(getPlayerRect(state.player), state.exitRect)).toBe(true);
    expect(state.status).toBe('dead');
  });

  it('判定顺序：同一 tick 既到终点又超时 → won 优先', () => {
    // 出生格就在终点内，timeLimit 极小（1 tick 即超时）
    const level = makeLevel({ timeLimit: 0.01, exit: { x: 1, y: 12, w: 1, h: 1 } });
    expect(Math.round(level.timeLimit * TICK_RATE)).toBe(1);
    const state = createSimState(level, []);
    stepSim(state, level, IDLE);
    expect(state.status).toBe('won');
  });

  it('判定顺序：同一 tick 既碰尖刺又超时 → dead 优先', () => {
    const tiles = buildTiles({ 12: '....^......', 13: '###########', 14: '###########' });
    const level = makeLevel({ tiles, spawn: { x: 4, y: 12 }, timeLimit: 0.01, exit: { x: 9, y: 11, w: 1, h: 2 } });
    const state = createSimState(level, []);
    stepSim(state, level, IDLE);
    expect(state.status).toBe('dead');
  });
});

// ---------------------------------------------------------------------------
// 录制与定格
// ---------------------------------------------------------------------------

describe('录制与定格（recorder）', () => {
  it('每个 tick 记录一帧，commit 返回 { id, frames, final }', () => {
    const level = makeLevel();
    const recorder = createRecorder(1, level);
    const state = createSimState(level, []);
    recorder.record(state); // tick 0
    const expected: GhostFrame[] = [{ x: 48, y: 416, facing: 1 }];
    for (let t = 1; t <= 60; t++) {
      stepSim(state, level, t === 20 ? JUMP_RIGHT : RIGHT);
      recorder.record(state);
      expected.push({ x: state.player.x, y: state.player.y, facing: state.player.facing });
    }
    expect(recorder.frames.length).toBe(61);
    expect(recorder.frames).toEqual(expected);

    const ghost = recorder.commit();
    expect(ghost.id).toBe(1);
    expect(ghost.frames.length).toBe(61);
    expect(ghost.frames).toEqual(expected);
    expect(ghost.final).toEqual(expected[60]);
    expect(ghost.final).toEqual(ghost.frames[ghost.frames.length - 1]);

    // commit 返回副本：修改不影响 recorder
    ghost.frames.pop();
    expect(recorder.frames.length).toBe(61);
  });

  it('记录 facing（向左走为 -1）与 id 透传', () => {
    const level = makeLevel();
    const recorder = createRecorder(3, level);
    const state = createSimState(level, []);
    recorder.record(state);
    for (let t = 1; t <= 10; t++) {
      stepSim(state, level, LEFT);
      recorder.record(state);
    }
    const ghost = recorder.commit();
    expect(ghost.id).toBe(3);
    expect(ghost.frames.length).toBe(11);
    expect(ghost.frames[0].facing).toBe(1);
    expect(ghost.frames[10].facing).toBe(-1);
    expect(ghost.frames[10].x).toBeCloseTo(48 - 10 * WALK_SPEED * DT, 6);
    expect(ghost.final).toEqual(ghost.frames[10]);
  });

  it('record 把坐标夹在关卡范围内', () => {
    const level = makeLevel();
    const recorder = createRecorder(2, level);
    const state = createSimState(level, []);
    state.player.x = -100;
    state.player.y = 9999;
    recorder.record(state);
    expect(recorder.frames[0]).toEqual({ x: PLAYER_W / 2, y: GRID_H * TILE, facing: 1 });

    state.player.x = 9999;
    state.player.y = -50;
    state.player.facing = -1;
    recorder.record(state);
    expect(recorder.frames[1]).toEqual({
      x: GRID_W * TILE - PLAYER_W / 2,
      y: PLAYER_H,
      facing: -1,
    });
    const ghost = recorder.commit();
    expect(ghost.frames).toHaveLength(2);
    expect(ghost.final).toEqual(ghost.frames[1]);
  });

  it('掉坑死亡：幽灵最后一帧停在关卡底边，所有帧都在范围内', () => {
    const tiles = buildTiles({ 13: '####.......', 14: '####.......' });
    const level = makeLevel({ tiles, exit: { x: 0, y: 0, w: 1, h: 1 } });
    const state = createSimState(level, []);
    const recorder = createRecorder(1, level);
    recorder.record(state);
    while (state.status === 'running' && state.tick < 300) {
      stepSim(state, level, RIGHT);
      recorder.record(state);
    }
    expect(state.status).toBe('dead');
    // 死亡时真实 y 已掉出世界底部
    expect(state.player.y).toBeGreaterThan(GRID_H * TILE);
    const ghost = recorder.commit();
    expect(ghost.frames.length).toBe(state.tick + 1);
    expect(ghost.final.y).toBe(GRID_H * TILE); // 夹在底边
    expect(ghost.final.x).toBeGreaterThanOrEqual(PLAYER_W / 2);
    expect(ghost.final.x).toBeLessThanOrEqual(GRID_W * TILE - PLAYER_W / 2);
    for (const f of ghost.frames) {
      expect(f.y).toBeGreaterThanOrEqual(PLAYER_H);
      expect(f.y).toBeLessThanOrEqual(GRID_H * TILE);
      expect(f.x).toBeGreaterThanOrEqual(PLAYER_W / 2);
      expect(f.x).toBeLessThanOrEqual(GRID_W * TILE - PLAYER_W / 2);
    }
    // 回放：越界 tick 停在 final
    expect(getGhostFrame(ghost, ghost.frames.length - 1)).toEqual(ghost.final);
    expect(getGhostFrame(ghost, 9999)).toEqual(ghost.final);
  });

  it('未调用 record 时 commit 也至少含 1 帧（出生帧）', () => {
    const level = makeLevel();
    const recorder = createRecorder(5, level);
    const ghost = recorder.commit();
    expect(ghost.id).toBe(5);
    expect(ghost.frames).toHaveLength(1);
    expect(ghost.frames[0]).toEqual({ x: 48, y: 416, facing: 1 });
    expect(ghost.final).toEqual(ghost.frames[0]);
  });

  it('录制的分身回放：第 2 遍踩在第 1 遍定格的头顶上', () => {
    // 第 1 遍：走到 x=112 处停住，然后定格
    const level = makeLevel();
    const state1 = createSimState(level, []);
    const rec1 = createRecorder(1, level);
    rec1.record(state1);
    for (let t = 1; t <= 30; t++) {
      stepSim(state1, level, RIGHT);
      rec1.record(state1);
    }
    const ghost1 = rec1.commit();
    const ghostX = ghost1.final.x;
    expect(ghostX).toBeCloseTo(48 + 30 * WALK_SPEED * DT, 6);

    // 第 2 遍：用 ghost1 作为分身；玩家从上方落到它头顶
    const level2 = makeLevel({ spawn: { x: 2, y: 4 } }); // x = 80
    const state2 = createSimState(level2, [ghost1]);
    let landedOnGhost = false;
    for (let t = 1; t <= 120; t++) {
      // 向右微调直到水平重叠（分身最终停在 x≈112）
      stepSim(state2, level2, state2.player.x < ghostX - 1 ? RIGHT : IDLE);
      if (state2.player.grounded && state2.player.y === ghost1.final.y - PLAYER_H) {
        landedOnGhost = true;
        break;
      }
    }
    expect(landedOnGhost).toBe(true);
    expect(state2.player.y).toBe(ghost1.final.y - GHOST_H);
  });
});

// ---------------------------------------------------------------------------
// 移动平台
// ---------------------------------------------------------------------------

describe('移动平台', () => {
  const baseDef: PlatformDef = { id: 'm1', x: 2, y: 8, w: 2, axis: 'y', distance: 2, period: 4, phase: 0 };

  it('getPlatformRect 是 tick 的纯函数（t=0 / period/4 / period/2 / period）', () => {
    // t=0：offset = 0
    expect(getPlatformRect(baseDef, 0)).toEqual({ x: 64, y: 256, w: 64, h: 16 });
    // t = period/4 = 1s → tick 60：cos(π/2) = 0 → offset = 32
    expect(getPlatformRect(baseDef, 60).y).toBeCloseTo(288, 6);
    // t = period/2 = 2s → tick 120：cos(π) = -1 → offset = 64
    expect(getPlatformRect(baseDef, 120).y).toBeCloseTo(320, 6);
    // t = 3/4 period = 3s → tick 180：offset = 32
    expect(getPlatformRect(baseDef, 180).y).toBeCloseTo(288, 6);
    // t = period = 4s → tick 240：回到起点
    expect(getPlatformRect(baseDef, 240).y).toBeCloseTo(256, 6);
    // 垂直平台 x 不变
    expect(getPlatformRect(baseDef, 120).x).toBe(64);

    // axis = 'x'：偏移加在 x 上，y 不变
    const xDef: PlatformDef = { ...baseDef, id: 'm2', axis: 'x', h: 1 };
    expect(getPlatformRect(xDef, 0)).toEqual({ x: 64, y: 256, w: 64, h: 32 });
    expect(getPlatformRect(xDef, 120).x).toBeCloseTo(128, 6);
    expect(getPlatformRect(xDef, 120).y).toBe(256);

    // phase 平移：phase=0.5 时 tick 0 相当于 phase=0 的半个周期
    const phased: PlatformDef = { ...baseDef, phase: 0.5 };
    expect(getPlatformRect(phased, 0).y).toBeCloseTo(320, 6);
    expect(getPlatformRect(phased, 120).y).toBeCloseTo(256, 6);

    // 纯函数：重复调用结果一致，且不修改 def
    const defCopy = { ...baseDef };
    expect(getPlatformRect(baseDef, 77)).toEqual(getPlatformRect(baseDef, 77));
    expect(baseDef).toEqual(defCopy);
  });

  it('state.platforms 每 tick 等于 getPlatformRect(def, tick)', () => {
    const level = makeLevel({ platforms: [baseDef] });
    const state = createSimState(level, []);
    expect(state.platforms.m1).toEqual(getPlatformRect(baseDef, 0));
    for (let t = 1; t <= 150; t++) {
      stepSim(state, level, IDLE);
      expect(state.platforms.m1).toEqual(getPlatformRect(baseDef, t));
    }
    expect(state.status).toBe('running');
  });

  it('玩家站在水平移动平台上会随平台一起移动', () => {
    const platform: PlatformDef = { id: 'm1', x: 2, y: 10, w: 2, axis: 'x', distance: 2, period: 4, phase: 0 };
    const level = makeLevel({
      platforms: [platform],
      spawn: { x: 2, y: 8 }, // 脚底 (80, 288)，平台顶 y = 320
      exit: { x: 10, y: 0, w: 1, h: 1 },
    });
    const state = createSimState(level, []);
    let landedTick = -1;
    for (let t = 1; t <= 60; t++) {
      stepSim(state, level, IDLE);
      if (state.player.grounded) {
        landedTick = t;
        break;
      }
    }
    expect(landedTick).toBeGreaterThan(0);
    expect(state.player.y).toBe(320);
    expect(state.player.onPlatformId).toBe('m1');
    const xAtLand = state.player.x;
    const rectAtLand = getPlatformRect(platform, landedTick);

    for (let t = landedTick + 1; t <= landedTick + 150; t++) {
      stepSim(state, level, IDLE);
      const r = getPlatformRect(platform, t);
      expect(state.status).toBe('running');
      expect(state.player.grounded).toBe(true);
      expect(state.player.onPlatformId).toBe('m1');
      expect(state.player.y).toBeCloseTo(r.y, 6); // 水平平台 y 不变
      expect(state.player.x).toBeCloseTo(xAtLand + (r.x - rectAtLand.x), 6); // 随平台 x 偏移
    }
    // 平台确实移动过（不是原地不动）
    expect(getPlatformRect(platform, 120).x - getPlatformRect(platform, 0).x).toBeCloseTo(64, 6);
  });

  it('玩家站在垂直移动平台上会随平台上下移动，不会掉落', () => {
    const platform: PlatformDef = { id: 'm1', x: 2, y: 10, w: 2, axis: 'y', distance: 2, period: 4, phase: 0 };
    const level = makeLevel({
      platforms: [platform],
      spawn: { x: 2, y: 7 }, // 脚底 (80, 256)，平台顶从 y=320 起振
      exit: { x: 10, y: 0, w: 1, h: 1 },
    });
    const state = createSimState(level, []);
    let landedTick = -1;
    for (let t = 1; t <= 60; t++) {
      stepSim(state, level, IDLE);
      if (state.player.grounded) {
        landedTick = t;
        break;
      }
    }
    expect(landedTick).toBeGreaterThan(0);
    expect(state.player.onPlatformId).toBe('m1');
    let minY = state.player.y;
    let maxY = state.player.y;
    for (let t = landedTick + 1; t <= landedTick + 240; t++) {
      stepSim(state, level, IDLE);
      const r = getPlatformRect(platform, t);
      expect(state.status).toBe('running');
      expect(state.player.grounded).toBe(true);
      expect(state.player.onPlatformId).toBe('m1');
      // 允许亚像素偏差（随平台移动用本 tick 与上一 tick 的矩形差）
      expect(Math.abs(state.player.y - r.y)).toBeLessThan(1);
      minY = Math.min(minY, state.player.y);
      maxY = Math.max(maxY, state.player.y);
    }
    // 确实跟着平台上下走完了整个振幅（2 格 = 64px）
    expect(maxY - minY).toBeGreaterThan(62);
    expect(maxY - minY).toBeLessThan(66);
  });

  it('移动平台是单向的：从下方跳穿过不碰撞、不落脚', () => {
    const platform: PlatformDef = { id: 'm1', x: 2, y: 10, w: 2, axis: 'x', distance: 2, period: 4, phase: 0 };
    const level = makeLevel({
      platforms: [platform],
      spawn: { x: 2, y: 12 }, // 站在地面 y=416，平台在 y=320..336
      exit: { x: 10, y: 0, w: 1, h: 1 },
    });
    const plainLevel = makeLevel({ spawn: { x: 2, y: 12 }, exit: { x: 10, y: 0, w: 1, h: 1 } });
    const withPlatform = createSimState(level, []);
    const withoutPlatform = createSimState(plainLevel, []);
    stepSim(withPlatform, level, IDLE);
    stepSim(withoutPlatform, plainLevel, IDLE);
    stepSim(withPlatform, level, JUMP);
    stepSim(withoutPlatform, plainLevel, JUMP);
    let overlappedPlatformBody = false;
    for (let t = 0; t < 80; t++) {
      if (t > 0) {
        stepSim(withPlatform, level, IDLE);
        stepSim(withoutPlatform, plainLevel, IDLE);
      }
      const platRect = withPlatform.platforms.m1;
      if (overlaps(getPlayerRect(withPlatform.player), platRect)) overlappedPlatformBody = true;
      expect(withPlatform.player).toEqual(withoutPlatform.player);
    }
    expect(overlappedPlatformBody).toBe(true); // 确实穿过了平台身体
    expect(withPlatform.player.grounded).toBe(true);
    expect(withPlatform.player.y).toBe(13 * TILE);
    expect(withPlatform.player.onPlatformId).toBeNull();
  });

  it('没有移动平台时 state.platforms 为空对象', () => {
    const level = makeLevel();
    const state = createSimState(level, []);
    expect(state.platforms).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// 评分
// ---------------------------------------------------------------------------

describe('评分', () => {
  it('starsFor：<=par → 3；<=par+1 → 2；否则 1', () => {
    expect(starsFor(1, 1)).toBe(3);
    expect(starsFor(2, 2)).toBe(3);
    expect(starsFor(3, 2)).toBe(2);
    expect(starsFor(4, 2)).toBe(1);
    expect(starsFor(5, 2)).toBe(1);
    expect(starsFor(3, 3)).toBe(3);
    expect(starsFor(4, 3)).toBe(2);
    expect(starsFor(5, 3)).toBe(1);
    expect(starsFor(2, 1)).toBe(2);
    expect(starsFor(3, 1)).toBe(1);
  });

  it('titleFor：1 孤勇者；2 最佳拍档；3–4 摇人高手；>=5 人海战术', () => {
    expect(titleFor(1)).toBe('孤勇者');
    expect(titleFor(2)).toBe('最佳拍档');
    expect(titleFor(3)).toBe('摇人高手');
    expect(titleFor(4)).toBe('摇人高手');
    expect(titleFor(5)).toBe('人海战术');
    expect(titleFor(12)).toBe('人海战术');
  });
});

// ---------------------------------------------------------------------------
// 关卡校验
// ---------------------------------------------------------------------------

describe('关卡校验 validateLevel / parseLevel', () => {
  it('合法关卡返回空数组', () => {
    expect(validateLevel(makeLevel())).toEqual([]);
    expect(
      validateLevel(
        makeLevel({
          plates: [
            { id: 'p1', x: 3, y: 12, w: 2, targets: ['d1'] },
            { id: 'p2', x: 7, y: 12, w: 1, targets: ['d1'] },
          ],
          doors: [{ id: 'd1', x: 6, y: 10, w: 1, h: 3 }],
          platforms: [{ id: 'm1', x: 2, y: 8, w: 2, axis: 'y', distance: 2, period: 4, phase: 0 }],
        }),
      ),
    ).toEqual([]);
  });

  it('合法关卡：出生点脚下可以是移动平台', () => {
    const level = makeLevel({
      tiles: blankTiles(),
      spawn: { x: 1, y: 12 },
      platforms: [{ id: 'm1', x: 1, y: 12, w: 1, axis: 'y', distance: 1, period: 2, phase: 0 }],
    });
    expect(validateLevel(level)).toEqual([]);
  });

  it('尺寸错误：width / height 必须为 11 / 15', () => {
    const e1 = validateLevel(makeLevel({ width: 10 })).join('\n');
    expect(e1).toContain('width');
    const e2 = validateLevel(makeLevel({ height: 14 })).join('\n');
    expect(e2).toContain('height');
  });

  it('tiles：行数、行长度、非法字符', () => {
    const rows = buildTiles({ 13: '###########', 14: '###########' }).slice(0, 14);
    expect(validateLevel(makeLevel({ tiles: rows })).join('\n')).toContain('tiles 必须有 15 行');

    const shortRow = buildTiles({ 13: '###########', 14: '###########' });
    shortRow[5] = '....';
    expect(validateLevel(makeLevel({ tiles: shortRow })).join('\n')).toContain('tiles[5]');

    const badChar = buildTiles({ 13: '###########', 14: '###########' });
    badChar[5] = '....X......';
    expect(validateLevel(makeLevel({ tiles: badChar })).join('\n')).toContain('非法字符');

    expect(validateLevel(makeLevel({ tiles: 'oops' as unknown as string[] })).join('\n')).toContain(
      'tiles',
    );
  });

  it('spawn：越界、位于 # 或 ^、脚下无地面', () => {
    expect(validateLevel(makeLevel({ spawn: { x: -1, y: 12 } })).join('\n')).toContain('spawn');
    expect(validateLevel(makeLevel({ spawn: { x: 11, y: 12 } })).join('\n')).toContain('spawn');
    expect(validateLevel(makeLevel({ spawn: { x: 1, y: 15 } })).join('\n')).toContain('spawn');
    expect(validateLevel(makeLevel({ spawn: { x: 1, y: 13 } })).join('\n')).toContain('不能位于实心方块');

    const spikeAtSpawn = buildTiles({ 12: '.^.........', 13: '###########', 14: '###########' });
    expect(validateLevel(makeLevel({ tiles: spikeAtSpawn, spawn: { x: 1, y: 12 } })).join('\n')).toContain(
      '尖刺',
    );

    const noGround = buildTiles({});
    expect(validateLevel(makeLevel({ tiles: noGround })).join('\n')).toContain('脚下');

    // 最底行
    expect(validateLevel(makeLevel({ spawn: { x: 1, y: 14 } })).join('\n')).toContain('spawn');
  });

  it('exit：越界、尺寸非法、与 # 重叠', () => {
    expect(validateLevel(makeLevel({ exit: { x: 10, y: 11, w: 2, h: 2 } })).join('\n')).toContain('exit');
    expect(validateLevel(makeLevel({ exit: { x: -1, y: 11, w: 1, h: 2 } })).join('\n')).toContain('exit');
    expect(validateLevel(makeLevel({ exit: { x: 9, y: 11, w: 0, h: 2 } })).join('\n')).toContain('exit');
    expect(validateLevel(makeLevel({ exit: { x: 9, y: 11, w: 1, h: 0 } })).join('\n')).toContain('exit');
    const overlapFloor = validateLevel(makeLevel({ exit: { x: 1, y: 13, w: 1, h: 1 } })).join('\n');
    expect(overlapFloor).toContain('exit');
    expect(overlapFloor).toContain('重叠');
  });

  it('par / timeLimit 合法性', () => {
    for (const par of [0, -1, 1.5, Number.NaN]) {
      expect(validateLevel(makeLevel({ par })).join('\n')).toContain('par');
    }
    for (const timeLimit of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(validateLevel(makeLevel({ timeLimit })).join('\n')).toContain('timeLimit');
    }
  });

  it('id 唯一：门 / 平台 / 压力板之间不得重复', () => {
    const dupPlateDoor = makeLevel({
      plates: [{ id: 'x1', x: 3, y: 12, w: 2, targets: ['x1'] }],
      doors: [{ id: 'x1', x: 6, y: 10, w: 1, h: 3 }],
    });
    expect(validateLevel(dupPlateDoor).join('\n')).toContain('重复');

    const dupPlatform = makeLevel({
      platforms: [
        { id: 'm1', x: 2, y: 8, w: 2, axis: 'y', distance: 2, period: 4 },
        { id: 'm1', x: 5, y: 8, w: 2, axis: 'x', distance: 1, period: 3 },
      ],
    });
    expect(validateLevel(dupPlatform).join('\n')).toContain('重复');

    const dupDoor = makeLevel({
      doors: [
        { id: 'd1', x: 6, y: 10, w: 1, h: 3 },
        { id: 'd1', x: 7, y: 10, w: 1, h: 3 },
      ],
    });
    expect(validateLevel(dupDoor).join('\n')).toContain('重复');
  });

  it('plate.targets 必须指向存在的门', () => {
    const missing = makeLevel({
      plates: [{ id: 'p1', x: 3, y: 12, w: 2, targets: ['d9'] }],
      doors: [{ id: 'd1', x: 6, y: 10, w: 1, h: 3 }],
    });
    expect(validateLevel(missing).join('\n')).toContain('不存在的门');

    const emptyTargets = makeLevel({
      plates: [{ id: 'p1', x: 3, y: 12, w: 2, targets: [] }],
    });
    expect(validateLevel(emptyTargets).join('\n')).toContain('targets');

    const badTargets = makeLevel({
      plates: [{ id: 'p1', x: 3, y: 12, w: 2, targets: 'd1' as unknown as string[] }],
      doors: [{ id: 'd1', x: 6, y: 10, w: 1, h: 3 }],
    });
    expect(validateLevel(badTargets).join('\n')).toContain('targets');
  });

  it('机关字段与范围校验', () => {
    // 压力板越界
    expect(
      validateLevel(
        makeLevel({ plates: [{ id: 'p1', x: 10, y: 12, w: 2, targets: ['d1'] }], doors: [{ id: 'd1', x: 6, y: 10, w: 1, h: 3 }] }),
      ).join('\n'),
    ).toContain('plates[0]');
    // 门越界
    expect(validateLevel(makeLevel({ doors: [{ id: 'd1', x: 10, y: 10, w: 2, h: 3 }] })).join('\n')).toContain(
      'doors[0]',
    );
    // 平台非法字段
    const badPlatform = makeLevel({
      platforms: [
        { id: 'm1', x: 2, y: 8, w: 2, axis: 'z' as unknown as 'x', distance: 0, period: 0, phase: 1.5 },
      ],
    });
    const msg = validateLevel(badPlatform).join('\n');
    expect(msg).toContain('axis');
    expect(msg).toContain('distance');
    expect(msg).toContain('period');
    expect(msg).toContain('phase');
    // 平台基础矩形越界
    expect(
      validateLevel(makeLevel({ platforms: [{ id: 'm1', x: 10, y: 8, w: 2, axis: 'y', distance: 1, period: 2 }] })).join('\n'),
    ).toContain('platforms[0]');
    // 数组类型错误
    expect(validateLevel(makeLevel({ plates: {} as unknown as [] })).join('\n')).toContain('plates 必须是数组');
  });

  it('非对象输入不抛异常', () => {
    expect(validateLevel(null as unknown as LevelDef).length).toBeGreaterThan(0);
    expect(validateLevel(undefined as unknown as LevelDef).length).toBeGreaterThan(0);
    expect(validateLevel([] as unknown as LevelDef).length).toBeGreaterThan(0);
    expect(validateLevel('1-1' as unknown as LevelDef).length).toBeGreaterThan(0);
  });

  it('parseLevel：合法时返回原对象；非法时抛 Error 且包含所有错误', () => {
    const level = makeLevel();
    expect(parseLevel(level)).toBe(level);

    const err = captureError(() => parseLevel(makeLevel({ width: 5, par: 0 })));
    expect(err.message).toContain('width');
    expect(err.message).toContain('par');

    const err2 = captureError(() => parseLevel(null));
    expect(err2.message).toContain('对象');

    const err3 = captureError(() =>
      parseLevel(makeLevel({ plates: [{ id: 'p1', x: 3, y: 12, w: 2, targets: ['nope'] }] })),
    );
    expect(err3.message).toContain('nope');
  });
});
