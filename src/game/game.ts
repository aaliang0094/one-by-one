/**
 * 游戏状态机（Agent B）。
 *
 * 负责：菜单 / 游玩 / 结算三个屏幕的切换，每一遍（attempt）的生命周期，
 * 定格与死亡的过渡反馈，最佳纪录（最少自己数）的读写。
 * 平台无关：只通过 PlatformAdapter 访问存档与短震动。
 *
 * 规则见 docs/DEV.md 第 9 节。
 */
import { DT, FLASH_TICKS } from '../core/constants';
import type { GameView, Ghost, LevelDef, LevelResult, Screen, SimState } from '../core/types';
import { createSimState, stepSim } from '../core/sim';
import { createRecorder, type AttemptRecorder } from '../core/recorder';
import { starsFor, titleFor } from '../core/scoring';
import type { PlatformAdapter } from '../platform/adapter';

export type GameAction =
  | { type: 'move-left'; down: boolean }
  | { type: 'move-right'; down: boolean }
  /** 边沿：按下的那一瞬间 */
  | { type: 'jump' }
  /** 定格：立即结束本遍、留下分身 */
  | { type: 'freeze' }
  /** 重开本关：清空所有分身与次数，从头开始 */
  | { type: 'restart' }
  /** 返回菜单 */
  | { type: 'back' }
  /** 菜单：开始游戏（进入当前选中的关卡） */
  | { type: 'start' }
  /** 菜单：选关 */
  | { type: 'select-level'; index: number }
  /** 结算：下一关（已是最后一关则回菜单） */
  | { type: 'next' }
  /** 结算：再试一次（本关从头） */
  | { type: 'retry' };

/** 游戏层事件（供 main 驱动音效等表现层反馈；不参与游戏逻辑） */
export type GameEvent =
  | 'ui' // 菜单 / 按钮操作（选关、开始、重开、返回、下一关、再试一次）
  | 'jump' // 当前角色起跳
  | 'land' // 当前角色落地
  | 'freeze' // 主动「定格」留下分身
  | 'death' // 死亡留下分身
  | 'timeout' // 超时留下分身
  | 'win'; // 过关

export interface Game {
  getView(): GameView;
  /** 推进一个固定 tick（1/60s），由 main 的累加器调用 */
  step(): void;
  dispatch(action: GameAction): void;
  /** 取出并清空自上次调用以来产生的事件 */
  drainEvents(): GameEvent[];
}

type FlashKind = 'none' | 'ghost' | 'dead';

/** 本地存档 key：JSON，形如 { "1-1": 2, "1-2": 3 } */
const BEST_STORAGE_KEY = 'omm.best.v2';

/** 从存档读取最佳纪录；任何异常（无存档 / 损坏 / 存储不可用）都退化为空记录 */
function loadBest(adapter: PlatformAdapter): Record<string, number> {
  const out: Record<string, number> = {};
  try {
    const raw = adapter.storageGet(BEST_STORAGE_KEY);
    if (!raw) return out;
    const data: unknown = JSON.parse(raw);
    if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
      for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
        if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
          out[key] = Math.floor(value);
        }
      }
    }
  } catch {
    // 存档损坏或存储不可用：忽略，使用空记录
  }
  return out;
}

/** 写回最佳纪录；失败时静默（不阻断游戏） */
function saveBest(adapter: PlatformAdapter, best: Record<string, number>): void {
  try {
    adapter.storageSet(BEST_STORAGE_KEY, JSON.stringify(best));
  } catch {
    // 忽略存储失败
  }
}

export function createGame(adapter: PlatformAdapter, levels: LevelDef[]): Game {
  // ---- 内部状态 ----
  let screen: Screen = 'menu';
  let levelIndex = 0;
  let best: Record<string, number> = loadBest(adapter);
  let sim: SimState | null = null;
  let ghosts: Ghost[] = [];
  let recorder: AttemptRecorder | null = null;
  let heldLeft = false;
  let heldRight = false;
  let pendingJump = false;
  let flash: FlashKind = 'none';
  let flashTicks = 0;
  let result: LevelResult | null = null;
  const events: GameEvent[] = [];

  function emit(e: GameEvent): void {
    if (events.length < 64) events.push(e);
  }

  // ---- 辅助 ----

  function currentLevel(): LevelDef | null {
    return levels[levelIndex] ?? null;
  }

  /** 短震动反馈（宿主不支持时忽略） */
  function haptic(): void {
    try {
      adapter.vibrateShort();
    } catch {
      // 忽略
    }
  }

  /** 回到菜单并清空当前关卡相关状态（保留 levelIndex 与 best） */
  function goMenu(): void {
    screen = 'menu';
    sim = null;
    ghosts = [];
    recorder = null;
    result = null;
    flash = 'none';
    flashTicks = 0;
    pendingJump = false;
  }

  /** 开始一关（fresh）：清空所有分身，从第 1 个自己开始 */
  function startFresh(): void {
    const level = currentLevel();
    if (!level) return;
    ghosts = [];
    sim = createSimState(level, ghosts);
    recorder = createRecorder(1, level);
    recorder.record(sim);
    flash = 'none';
    flashTicks = 0;
    pendingJump = false;
    result = null;
    screen = 'playing';
  }

  /** 开始新的一遍：沿用已留下的分身，编号为 ghosts.length + 1 */
  function startNextAttempt(level: LevelDef): void {
    sim = createSimState(level, ghosts);
    recorder = createRecorder(ghosts.length + 1, level);
    recorder.record(sim);
    pendingJump = false;
  }

  // ---- step：推进一个固定 tick ----

  function step(): void {
    if (screen !== 'playing') return;
    const level = currentLevel();
    if (!level || !sim) return;

    // 定格 / 死亡过渡：只倒计时，不推进 sim；归零时自动开始新的一遍
    if (flashTicks > 0) {
      flashTicks--;
      if (flashTicks === 0) {
        startNextAttempt(level);
        flash = 'none';
      }
      return;
    }

    // 正常推进一个 tick（jump 为边沿触发，消费一次后清零）
    let state: SimState = sim;
    if (state.status === 'running') {
      if (!recorder) return;
      const jump = pendingJump;
      pendingJump = false;
      const prevVy = state.player.vy;
      const prevGrounded = state.player.grounded;
      const prevTick = state.tick;
      state = stepSim(state, level, { left: heldLeft, right: heldRight, jump });
      sim = state;
      recorder.record(state);
      // 起跳：vy 从 >=0 变为负；落地：grounded 从 false 变 true（跳过出生第 1 tick 的落定）
      if (state.player.vy < 0 && prevVy >= 0) {
        emit('jump');
      } else if (!prevGrounded && state.player.grounded && prevTick > 2) {
        emit('land');
      }
    }

    // 按本 tick 结束后的状态结算
    if (state.status === 'dead' || state.status === 'timeout') {
      // 死亡 / 超时：本遍操作定格为分身，红色反馈后自动开始新的一遍
      if (recorder) {
        ghosts.push(recorder.commit());
        recorder = null;
      }
      emit(state.status === 'dead' ? 'death' : 'timeout');
      flash = 'dead';
      flashTicks = FLASH_TICKS;
      haptic();
    } else if (state.status === 'won') {
      // 过关：当前这一遍的自己也算一个
      const bodyCount = ghosts.length + 1;
      const stars = starsFor(bodyCount, level.par);
      const title = titleFor(bodyCount);
      const prevBest = best[level.id];
      const isNewBest = prevBest === undefined || bodyCount < prevBest;
      if (isNewBest) {
        best = { ...best, [level.id]: bodyCount };
        saveBest(adapter, best);
      }
      result = {
        levelId: level.id,
        bodyCount,
        par: level.par,
        stars,
        title,
        isNewBest,
      };
      screen = 'levelClear';
      emit('win');
      haptic();
    }
  }

  // ---- dispatch：处理全部动作 ----

  function dispatch(action: GameAction): void {
    switch (action.type) {
      case 'move-left':
        // 任何屏幕都记录，仅 playing 生效
        heldLeft = action.down;
        break;

      case 'move-right':
        heldRight = action.down;
        break;

      case 'jump':
        if (screen === 'playing' && flashTicks === 0) {
          pendingJump = true;
        }
        break;

      case 'freeze':
        // 定格：立即结束本遍、留下分身，蓝色反馈后自动开始新的一遍
        if (screen === 'playing' && flashTicks === 0 && sim !== null && sim.status === 'running' && recorder !== null) {
          ghosts.push(recorder.commit());
          recorder = null;
          emit('freeze');
          flash = 'ghost';
          flashTicks = FLASH_TICKS;
          haptic();
        }
        break;

      case 'restart':
        if (screen === 'playing') {
          startFresh();
          emit('ui');
        }
        break;

      case 'back':
        if (screen !== 'menu') emit('ui');
        goMenu();
        break;

      case 'start':
        if (screen === 'menu') {
          startFresh();
          emit('ui');
        }
        break;

      case 'select-level':
        if (screen === 'menu' && Number.isInteger(action.index) && action.index >= 0 && action.index < levels.length) {
          levelIndex = action.index;
          emit('ui');
        }
        break;

      case 'next':
        if (screen === 'levelClear') {
          emit('ui');
          if (levelIndex + 1 < levels.length) {
            levelIndex++;
            startFresh();
          } else {
            goMenu();
          }
        }
        break;

      case 'retry':
        if (screen === 'levelClear') {
          startFresh();
          emit('ui');
        }
        break;
    }
  }

  // ---- getView：返回 GameView 快照 ----

  function getView(): GameView {
    const level = currentLevel();

    if (screen === 'menu' || sim === null || level === null) {
      return {
        screen: 'menu',
        levels,
        levelIndex,
        best: { ...best },
        sim: null,
        level: null,
        attempt: 1,
        remaining: 0,
        flash: 'none',
        result: null,
      };
    }

    return {
      screen,
      levels,
      levelIndex,
      best: { ...best },
      sim,
      level,
      // 定格 / 死亡过渡期间 ghosts 已 push，表示即将开始的那一遍
      attempt: ghosts.length + 1,
      remaining: Math.max(0, level.timeLimit - sim.tick * DT),
      flash,
      result: screen === 'levelClear' ? result : null,
    };
  }

  function drainEvents(): GameEvent[] {
    const out = events.slice();
    events.length = 0;
    return out;
  }

  return { getView, step, dispatch, drainEvents };
}
