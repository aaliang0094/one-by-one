/**
 * 确定性模拟层（docs/DEV.md 第 5 节）。
 *
 * 铁律：
 * - 禁止 Math.random / Date.now / performance.now 及任何 DOM / 平台 API；
 * - 同一输入序列必须产生逐 tick 完全一致的状态；
 * - 所有动态元素（移动平台、分身帧）都是 tick 的纯函数。
 *
 * 坐标系：以关卡左上角为原点的像素坐标；玩家 (x, y) 为脚底中心。
 */
import {
  COYOTE_TICKS,
  DEFAULT_PLATFORM_H,
  DT,
  GHOST_H,
  GHOST_W,
  GRAVITY,
  JUMP_BUFFER_TICKS,
  JUMP_SPEED,
  MAX_FALL_SPEED,
  PLATE_H_RATIO,
  PLAYER_H,
  PLAYER_W,
  SPIKE_INSET_X,
  SPIKE_TOP_RATIO,
  TICK_RATE,
  TILE,
  WALK_SPEED,
} from './constants';
import type {
  DoorDef,
  Facing,
  Ghost,
  GhostFrame,
  InputFrame,
  LevelDef,
  PlateDef,
  PlatformDef,
  PlayerState,
  Rect,
  SimState,
} from './types';

// ---------------------------------------------------------------------------
// 几何辅助（纯函数）
// ---------------------------------------------------------------------------

/** 统一 AABB 重叠判定：严格不等式 */
function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 玩家 AABB（脚底中心 + 宽高） */
export function getPlayerRect(p: { x: number; y: number }): Rect {
  return { x: p.x - PLAYER_W / 2, y: p.y - PLAYER_H, w: PLAYER_W, h: PLAYER_H };
}

/** 尖刺 hitbox（瓦片内缩进） */
function getSpikeRect(tx: number, ty: number): Rect {
  return {
    x: tx * TILE + SPIKE_INSET_X,
    y: ty * TILE + TILE * SPIKE_TOP_RATIO,
    w: TILE - 2 * SPIKE_INSET_X,
    h: TILE * (1 - SPIKE_TOP_RATIO),
  };
}

// ---------------------------------------------------------------------------
// 导出 API：纯函数几何
// ---------------------------------------------------------------------------

/** 取分身在指定 tick 的帧；tick 超出录制范围时停在最后一帧（frames 为空时返回 final） */
export function getGhostFrame(ghost: Ghost, tick: number): GhostFrame {
  const frames = ghost.frames;
  if (!frames || frames.length === 0) return ghost.final;
  const idx = clamp(Math.floor(tick), 0, frames.length - 1);
  return frames[idx];
}

/** 移动平台在指定 tick 的像素矩形（tick 的纯函数） */
export function getPlatformRect(def: PlatformDef, tick: number): Rect {
  const t = tick * DT;
  const phase = def.phase ?? 0;
  const offset = def.distance * TILE * (0.5 - 0.5 * Math.cos(2 * Math.PI * (t / def.period + phase)));
  return {
    x: def.x * TILE + (def.axis === 'x' ? offset : 0),
    y: def.y * TILE + (def.axis === 'y' ? offset : 0),
    w: def.w * TILE,
    h: (def.h ?? DEFAULT_PLATFORM_H) * TILE,
  };
}

/** 终点像素矩形 */
export function getExitRect(level: LevelDef): Rect {
  return {
    x: level.exit.x * TILE,
    y: level.exit.y * TILE,
    w: level.exit.w * TILE,
    h: level.exit.h * TILE,
  };
}

/** 压力板感应区矩形（瓦片底部 PLATE_H_RATIO 高度） */
export function getPlateRect(def: PlateDef): Rect {
  const h = PLATE_H_RATIO * TILE;
  return {
    x: def.x * TILE,
    y: (def.y + 1) * TILE - h,
    w: def.w * TILE,
    h,
  };
}

/** 门像素矩形 */
export function getDoorRect(def: DoorDef): Rect {
  return {
    x: def.x * TILE,
    y: def.y * TILE,
    w: def.w * TILE,
    h: def.h * TILE,
  };
}

// ---------------------------------------------------------------------------
// 内部辅助
// ---------------------------------------------------------------------------

function computePlatforms(level: LevelDef, tick: number): Record<string, Rect> {
  const platforms: Record<string, Rect> = {};
  for (const def of level.platforms ?? []) {
    platforms[def.id] = getPlatformRect(def, tick);
  }
  return platforms;
}

/** 实心矩形：所有 '#' 瓦片 + 所有关闭的门（doorsOpen 来自上一 tick 的重算结果） */
function collectSolids(level: LevelDef, doorsOpen: Record<string, boolean>): Rect[] {
  const solids: Rect[] = [];
  for (let ty = 0; ty < level.height; ty++) {
    const row = level.tiles[ty];
    if (!row) continue;
    for (let tx = 0; tx < level.width; tx++) {
      if (row.charAt(tx) === '#') {
        solids.push({ x: tx * TILE, y: ty * TILE, w: TILE, h: TILE });
      }
    }
  }
  for (const door of level.doors ?? []) {
    if (!doorsOpen[door.id]) solids.push(getDoorRect(door));
  }
  return solids;
}

/** 所有“身体”（当前玩家 + 各分身在当前 tick 的帧）的脚部小矩形 */
function collectFeet(state: SimState): Rect[] {
  const feet: Rect[] = [];
  const px = state.player.x;
  const py = state.player.y;
  feet.push({ x: px - PLAYER_W / 2, y: py - 4, w: PLAYER_W, h: 4 });
  for (const ghost of state.ghosts) {
    const f = getGhostFrame(ghost, state.tick);
    feet.push({ x: f.x - GHOST_W / 2, y: f.y - 4, w: GHOST_W, h: 4 });
  }
  return feet;
}

function computePlatesPressed(state: SimState, level: LevelDef): Record<string, boolean> {
  const pressed: Record<string, boolean> = {};
  const plates = level.plates ?? [];
  if (plates.length === 0) return pressed;
  const feet = collectFeet(state);
  for (const plate of plates) {
    const sensor = getPlateRect(plate);
    let isPressed = false;
    for (const foot of feet) {
      if (overlaps(foot, sensor)) {
        isPressed = true;
        break;
      }
    }
    pressed[plate.id] = isPressed;
  }
  return pressed;
}

function computeDoorsOpen(level: LevelDef, platesPressed: Record<string, boolean>): Record<string, boolean> {
  const open: Record<string, boolean> = {};
  const doors = level.doors ?? [];
  if (doors.length === 0) return open;
  const plates = level.plates ?? [];
  for (const door of doors) {
    let isOpen = false;
    for (const plate of plates) {
      if (platesPressed[plate.id] === true && plate.targets.includes(door.id)) {
        isOpen = true;
        break;
      }
    }
    open[door.id] = isOpen;
  }
  return open;
}

function hitsSpike(rect: Rect, level: LevelDef): boolean {
  for (let ty = 0; ty < level.height; ty++) {
    const row = level.tiles[ty];
    if (!row) continue;
    for (let tx = 0; tx < level.width; tx++) {
      if (row.charAt(tx) !== '^') continue;
      if (overlaps(rect, getSpikeRect(tx, ty))) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// 导出 API：状态创建与推进
// ---------------------------------------------------------------------------

/** 创建一遍的初始状态（tick=0，status='running'，玩家位于出生点） */
export function createSimState(level: LevelDef, ghosts: Ghost[]): SimState {
  const player: PlayerState = {
    x: (level.spawn.x + 0.5) * TILE,
    y: (level.spawn.y + 1) * TILE,
    vx: 0,
    vy: 0,
    facing: 1,
    grounded: false,
    onPlatformId: null,
    coyote: 0,
    jumpBuffer: 0,
  };
  const state: SimState = {
    tick: 0,
    status: 'running',
    player,
    ghosts, // 直接引用传入数组
    platesPressed: {},
    doorsOpen: {},
    platforms: computePlatforms(level, 0),
    exitRect: getExitRect(level),
  };
  state.platesPressed = computePlatesPressed(state, level);
  state.doorsOpen = computeDoorsOpen(level, state.platesPressed);
  return state;
}

/**
 * 原地推进一个 tick 并返回同一个 state。status !== 'running' 时直接返回。
 * 严格按 docs/DEV.md 第 5 节的 11 步顺序执行。
 */
export function stepSim(state: SimState, level: LevelDef, input: InputFrame): SimState {
  if (state.status !== 'running') return state;

  const player = state.player;
  const worldW = level.width * TILE;
  const worldH = level.height * TILE;
  const minX = PLAYER_W / 2;
  const maxX = worldW - PLAYER_W / 2;

  // 1. 推进 tick；计算本 tick 的移动平台矩形与终点矩形
  state.tick += 1;
  const tick = state.tick;
  state.platforms = computePlatforms(level, tick);
  state.exitRect = getExitRect(level);

  // 2. 水平输入
  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  player.vx = dir * WALK_SPEED;
  if (dir !== 0) player.facing = (dir > 0 ? 1 : -1) as Facing;

  // 3. 跳跃（缓冲 + 土狼时间）
  if (input.jump) player.jumpBuffer = JUMP_BUFFER_TICKS;
  if (player.jumpBuffer > 0 && (player.grounded || player.coyote > 0)) {
    player.vy = -JUMP_SPEED;
    player.grounded = false;
    player.onPlatformId = null;
    player.coyote = 0;
    player.jumpBuffer = 0;
  }

  // 4. 重力
  player.vy = Math.min(player.vy + GRAVITY * DT, MAX_FALL_SPEED);

  // 5. 水平移动 + 实心碰撞
  const solids = collectSolids(level, state.doorsOpen);
  let vx = player.vx;
  player.x += vx * DT;
  if (vx !== 0) {
    let rect = getPlayerRect(player);
    for (const solid of solids) {
      if (!overlaps(rect, solid)) continue;
      if (vx > 0) player.x = solid.x - PLAYER_W / 2;
      else player.x = solid.x + solid.w + PLAYER_W / 2;
      player.vx = 0;
      vx = 0;
      rect = getPlayerRect(player);
      break; // 分离后 vx = 0，不再继续分离
    }
  }
  player.x = clamp(player.x, minX, maxX);

  // 6. 垂直移动 + 碰撞
  const prevY = player.y;
  const moveVy = player.vy; // 本次垂直移动所用的速度（用于单向平台“下落中”判定）
  let vy = moveVy;
  player.y += vy * DT;
  player.grounded = false;
  player.onPlatformId = null;

  // 6a. 实心（# 瓦片 + 关闭的门）
  let rect = getPlayerRect(player);
  for (const solid of solids) {
    if (!overlaps(rect, solid)) continue;
    if (vy >= 0) {
      // 落地
      player.y = solid.y;
      vy = 0;
      player.grounded = true;
    } else {
      // 顶头
      player.y = solid.y + solid.h + PLAYER_H;
      vy = 0;
    }
    rect = getPlayerRect(player);
  }

  // 6b. 单向平台：所有分身 + 所有移动平台
  // 条件：下落中（moveVy >= 0）、水平严格重叠、prevY <= top + 0.5、player.y >= top；
  // 同一 tick 命中多个表面时取 top 最小（最高）者；top 相同优先移动平台（可随平台移动）。
  if (moveVy >= 0) {
    let bestTop = Infinity;
    let bestPlatformId: string | null = null;
    const left = player.x - PLAYER_W / 2;
    const right = player.x + PLAYER_W / 2;
    const consider = (top: number, rangeLeft: number, rangeRight: number, platformId: string | null): void => {
      if (!(left < rangeRight && right > rangeLeft)) return;
      if (!(prevY <= top + 0.5)) return;
      if (!(player.y >= top)) return;
      if (top < bestTop || (top === bestTop && platformId !== null && bestPlatformId === null)) {
        bestTop = top;
        bestPlatformId = platformId;
      }
    };
    for (const ghost of state.ghosts) {
      const f = getGhostFrame(ghost, tick);
      consider(f.y - GHOST_H, f.x - GHOST_W / 2, f.x + GHOST_W / 2, null);
    }
    for (const def of level.platforms ?? []) {
      const r = state.platforms[def.id];
      if (!r) continue;
      consider(r.y, r.x, r.x + r.w, def.id);
    }
    if (bestTop !== Infinity) {
      player.y = bestTop;
      vy = 0;
      player.grounded = true;
      player.onPlatformId = bestPlatformId;
    }
  }

  // 6c. 世界顶部
  if (player.y - PLAYER_H < 0) {
    player.y = PLAYER_H;
    vy = Math.max(vy, 0);
  }

  player.vy = vy;

  // 7. 随移动平台移动（tick >= 1 时用本 tick 与上一 tick 的平台矩形差）
  if (player.onPlatformId !== null && tick >= 1) {
    const def = (level.platforms ?? []).find((p) => p.id === player.onPlatformId);
    if (def) {
      const cur = state.platforms[def.id] ?? getPlatformRect(def, tick);
      const prev = getPlatformRect(def, tick - 1);
      player.x += cur.x - prev.x;
      player.y += cur.y - prev.y;
      player.x = clamp(player.x, minX, maxX);
    }
  }

  // 8. 计时器衰减
  player.coyote = player.grounded ? COYOTE_TICKS : Math.max(0, player.coyote - 1);
  player.jumpBuffer = Math.max(0, player.jumpBuffer - 1);

  // 9. 重算机关状态
  state.platesPressed = computePlatesPressed(state, level);
  state.doorsOpen = computeDoorsOpen(level, state.platesPressed);

  // 10. 死亡 / 过关 / 超时判定（按顺序：尖刺/掉落 → 终点 → 超时）
  const pRect = getPlayerRect(player);
  if (hitsSpike(pRect, level)) {
    state.status = 'dead';
    return state;
  }
  if (player.y - PLAYER_H > worldH) {
    state.status = 'dead';
    return state;
  }
  if (overlaps(pRect, state.exitRect)) {
    state.status = 'won';
    return state;
  }
  if (tick >= Math.round(level.timeLimit * TICK_RATE)) {
    state.status = 'timeout';
    return state;
  }

  // 11. 返回 state
  return state;
}
