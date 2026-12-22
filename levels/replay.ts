/**
 * 关卡解法脚本（按键宏）的格式校验与确定性回放（Agent D）。
 * 供 tools/validate-levels.ts（tsx 运行）与 tests/levels.test.ts（vitest 运行）共用。
 *
 * 脚本格式见 levels/solutions.json 的 "_format" 字段：
 *   - 每关一条解法 = 若干次尝试（attempts），按顺序执行；
 *   - 每次尝试 = 若干步骤（按键宏），从出生点开始，用 createSimState + createRecorder 逐 tick 推进；
 *   - 遇到死亡 / 超时 / freeze 步骤，把这一遍录成 ghost 留到下一遍；
 *   - 过关（won）时断言 bodyCount <= level.par（若脚本声明了 bodies 还要求相等）。
 */
import { TICK_RATE } from '../src/core/constants';
import { createRecorder } from '../src/core/recorder';
import { createSimState, getGhostFrame, stepSim } from '../src/core/sim';
import type { Ghost, InputFrame, LevelDef, SimStatus } from '../src/core/types';

export type HoldDir = 'left' | 'right' | 'none';

/** 一个按键宏步骤 */
export interface MacroStep {
  /** 按住的方向（默认 'none'） */
  hold?: HoldDir;
  /** 本步骤持续的 tick 数（60 tick = 1 秒） */
  ticks?: number;
  /** 在本步骤第 1 个 tick 按下跳跃（边沿触发），之后松开 */
  jump?: boolean;
  /** 空等 N tick（与 hold/ticks/jump 互斥） */
  wait?: number;
  /** 立即「定格」结束本遍并留下分身；必须是本遍最后一步 */
  freeze?: boolean;
}

export type Macro = MacroStep[];

export interface LevelSolution {
  /** 脚本用掉的自己数（应等于尝试次数，也等于 par） */
  bodies?: number;
  /** 解法说明 */
  note?: string;
  attempts: Macro[];
}

export interface SolutionsFile {
  _format?: string[];
  levels: Record<string, LevelSolution>;
}

/** 一次尝试（一遍）的回放记录 */
export interface AttemptTrace {
  /** 第几遍（从 1 开始） */
  index: number;
  status: SimStatus;
  /** 这一遍结束时 sim 的 tick */
  ticks: number;
  /** 是否以 freeze 步骤主动结束 */
  frozen: boolean;
  endX: number;
  endY: number;
  /** 连续「可见状态完全不变」的最长 tick 数 */
  maxStaticTicks: number;
  /** 是否出现连续 STUCK_TICKS 个 tick 状态无变化（卡死） */
  stuck: boolean;
}

export interface ReplayResult {
  levelId: string;
  won: boolean;
  /** 过关时 = 用掉的自己数（ghosts.length + 1）；未过关时 = 已执行的尝试数 */
  bodyCount: number;
  attempts: AttemptTrace[];
  /** 已定格的分身（过关时不含最后过关的那一遍） */
  ghosts: Ghost[];
  errors: string[];
}

/** 连续这么多 tick 玩家与所有分身的可见状态完全不变，判定为卡死 */
export const STUCK_TICKS = 60;

/** 单人速通扫描：每个方向最多尝试到第几 tick 起跳 */
export const SOLO_SWEEP_MAX_JUMP_TICK = 140;
/** 单人速通扫描：每次尝试最多回放的 tick 数 */
export const SOLO_SWEEP_MAX_TICKS = 300;
/** 单人速通扫描：连按跳跃的间隔（tick） */
export const SOLO_SWEEP_REPEAT_INTERVAL = 20;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonNegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

const STEP_KEYS = ['hold', 'ticks', 'jump', 'wait', 'freeze'];

/** 校验一遍（一次尝试）的按键宏格式；返回错误列表（空 = 合法） */
export function validateAttemptMacro(raw: unknown, label: string): string[] {
  const errors: string[] = [];
  if (!Array.isArray(raw)) {
    errors.push(`${label} 必须是步骤数组`);
    return errors;
  }
  if (raw.length === 0) {
    errors.push(`${label} 不能为空`);
    return errors;
  }
  raw.forEach((st, i) => {
    const where = `${label}[${i}]`;
    if (!isRecord(st)) {
      errors.push(`${where} 必须是对象`);
      return;
    }
    for (const k of Object.keys(st)) {
      if (!STEP_KEYS.includes(k)) errors.push(`${where} 含未知字段 "${k}"`);
    }
    if (st.freeze !== undefined && typeof st.freeze !== 'boolean') {
      errors.push(`${where}.freeze 必须是布尔值`);
    }
    if (st.freeze === true) {
      if (i !== raw.length - 1) errors.push(`${where}: freeze 必须是本遍最后一步`);
      if (Object.keys(st).some((k) => k !== 'freeze')) {
        errors.push(`${where}: freeze 不能与其他字段混用`);
      }
      return;
    }
    if (st.wait !== undefined) {
      if (!isNonNegInt(st.wait) || st.wait < 1) errors.push(`${where}.wait 必须是 >= 1 的整数`);
      if (Object.keys(st).some((k) => k !== 'wait')) {
        errors.push(`${where}: wait 不能与 hold/ticks/jump 混用`);
      }
      return;
    }
    if (st.hold !== undefined && st.hold !== 'left' && st.hold !== 'right' && st.hold !== 'none') {
      errors.push(`${where}.hold 只能是 "left" | "right" | "none"`);
    }
    if (st.jump !== undefined && typeof st.jump !== 'boolean') {
      errors.push(`${where}.jump 必须是布尔值`);
    }
    if (!isNonNegInt(st.ticks) || st.ticks < 1) {
      errors.push(`${where}.ticks 必须是 >= 1 的整数（纯等待请用 { "wait": N }）`);
    }
    if (st.hold === undefined && st.jump !== true) {
      errors.push(`${where} 至少要有 hold 或 jump:true（纯等待请用 { "wait": N }）`);
    }
  });
  return errors;
}

/** 校验一条解法（整关脚本）的格式；返回错误列表（空 = 合法） */
export function validateSolution(raw: unknown, label: string): string[] {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    errors.push(`${label} 必须是对象`);
    return errors;
  }
  if (raw.bodies !== undefined && (!isNonNegInt(raw.bodies) || raw.bodies < 1)) {
    errors.push(`${label}.bodies 必须是 >= 1 的整数`);
  }
  if (raw.note !== undefined && typeof raw.note !== 'string') {
    errors.push(`${label}.note 必须是字符串`);
  }
  if (!Array.isArray(raw.attempts) || raw.attempts.length === 0) {
    errors.push(`${label}.attempts 必须是非空数组`);
    return errors;
  }
  raw.attempts.forEach((m, i) => {
    errors.push(...validateAttemptMacro(m, `${label}.attempts[${i}]`));
  });
  return errors;
}

/** 可见状态签名：玩家位置/速度/落地/状态 + 各分身当前帧位置（用于卡死检测） */
function visibleSignature(sim: ReturnType<typeof createSimState>, ghosts: Ghost[]): string {
  const p = sim.player;
  let sig = `${p.x}|${p.y}|${p.vy}|${p.grounded ? 1 : 0}|${sim.status}`;
  for (const g of ghosts) {
    const f = getGhostFrame(g, sim.tick);
    sig += `|${f.x},${f.y}`;
  }
  return sig;
}

/**
 * 确定性回放一条解法脚本。
 * 不抛异常：所有问题都记录在返回值的 errors 里（won=false 时 errors 非空）。
 */
export function replaySolution(level: LevelDef, solution: LevelSolution): ReplayResult {
  const errors: string[] = [];
  const ghosts: Ghost[] = [];
  const attempts: AttemptTrace[] = [];
  const fail = (): ReplayResult => ({
    levelId: level.id,
    won: false,
    bodyCount: attempts.length,
    attempts,
    ghosts,
    errors,
  });

  const fmtErrors = validateSolution(solution, `解法 ${level.id}`);
  if (fmtErrors.length > 0) {
    errors.push(...fmtErrors);
    return fail();
  }

  for (let a = 0; a < solution.attempts.length; a++) {
    const macro = solution.attempts[a];
    const sim = createSimState(level, ghosts);
    const recorder = createRecorder(ghosts.length + 1, level);
    recorder.record(sim); // tick 0 出生帧

    let frozen = false;
    let prevSig = visibleSignature(sim, ghosts);
    let staticTicks = 0;
    let maxStaticTicks = 0;
    let stuck = false;

    stepLoop: for (const step of macro) {
      if (sim.status !== 'running') break;
      if (step.freeze === true) {
        // 定格：立即结束本遍并留下分身（与 game 层 freeze 行为一致，不再推进 sim）
        ghosts.push(recorder.commit());
        frozen = true;
        break;
      }
      const ticks = step.wait ?? step.ticks ?? 0;
      const hold = step.hold ?? 'none';
      for (let i = 0; i < ticks; i++) {
        if (sim.status !== 'running') break stepLoop;
        const input: InputFrame = {
          left: hold === 'left',
          right: hold === 'right',
          jump: step.jump === true && i === 0,
        };
        stepSim(sim, level, input);
        recorder.record(sim);
        const sig = visibleSignature(sim, ghosts);
        if (sig === prevSig) {
          staticTicks += 1;
          if (staticTicks > maxStaticTicks) maxStaticTicks = staticTicks;
          if (staticTicks >= STUCK_TICKS) stuck = true;
        } else {
          staticTicks = 0;
        }
        prevSig = sig;
      }
    }

    attempts.push({
      index: a + 1,
      status: sim.status,
      ticks: sim.tick,
      frozen,
      endX: sim.player.x,
      endY: sim.player.y,
      maxStaticTicks,
      stuck,
    });
    if (stuck) {
      errors.push(`第 ${a + 1} 遍出现过连续 ${STUCK_TICKS} tick 状态无变化（卡死）`);
    }

    if (sim.status === 'won') {
      const bodyCount = ghosts.length + 1;
      if (bodyCount > level.par) {
        errors.push(`用了 ${bodyCount} 个自己才过关，超过 par=${level.par}`);
      }
      if (solution.bodies !== undefined && solution.bodies !== bodyCount) {
        errors.push(`脚本声明用 ${solution.bodies} 个自己，实际用了 ${bodyCount} 个`);
      }
      return {
        levelId: level.id,
        won: errors.length === 0,
        bodyCount,
        attempts,
        ghosts,
        errors,
      };
    }

    if (frozen) {
      if (a === solution.attempts.length - 1) {
        errors.push(`第 ${a + 1} 遍定格后没有后续尝试，未能过关`);
        return fail();
      }
      continue;
    }

    if (sim.status === 'dead' || sim.status === 'timeout') {
      // 死亡 / 超时：留下分身，进入下一遍
      ghosts.push(recorder.commit());
      if (a === solution.attempts.length - 1) {
        errors.push(
          `最后一遍（第 ${a + 1} 遍）${sim.status === 'dead' ? '死亡' : '超时'}（tick ${sim.tick}），未能过关`,
        );
        return fail();
      }
      continue;
    }

    // 仍为 running：脚本没有以 freeze 收尾，也没有过关/死亡/超时
    errors.push(
      `第 ${a + 1} 遍脚本执行完时仍在运行（tick ${sim.tick}，位置 (${sim.player.x.toFixed(1)}, ${sim.player.y.toFixed(1)})）：` +
        '请用 { "freeze": true } 结束本遍，或让脚本走到过关/死亡/超时',
    );
    return fail();
  }

  if (errors.length === 0) errors.push('脚本没有产生任何结果');
  return fail();
}

/** 单人速通扫描命中项 */
export interface SoloHit {
  dir: HoldDir;
  /** 第几个 tick 起跳（0 表示从不跳） */
  jumpTick: number;
  /** 起跳后是否每 SOLO_SWEEP_REPEAT_INTERVAL tick 再按一次跳 */
  periodicJump: boolean;
  wonTick: number;
}

/**
 * 单人速通扫描：不带任何分身，尝试一组简单单人脚本，看能否直接过关。
 * 用于守住 par 的底线：par >= 2 的关卡不应被「一直按住某方向 + 某个时刻起跳」的单人脚本通过
 * （包含走出平台边缘后的土狼时间起跳、连按跳跃）。
 * 返回命中的脚本列表（空 = 没有单人简单脚本能过关）。
 */
export function soloSweep(
  level: LevelDef,
  maxJumpTick: number = SOLO_SWEEP_MAX_JUMP_TICK,
  maxTicks: number = SOLO_SWEEP_MAX_TICKS,
): SoloHit[] {
  const hits: SoloHit[] = [];
  const dirs: HoldDir[] = ['right', 'left', 'none'];
  const limit = Math.max(1, Math.min(maxTicks, Math.round(level.timeLimit * TICK_RATE)));
  for (const dir of dirs) {
    for (const periodicJump of [false, true]) {
      for (let jumpTick = 0; jumpTick <= maxJumpTick; jumpTick++) {
        if (jumpTick === 0 && periodicJump) continue; // 与「从不跳」重复
        const sim = createSimState(level, []);
        for (let t = 1; t <= limit; t++) {
          const jump =
            jumpTick > 0 &&
            (t === jumpTick ||
              (periodicJump && t > jumpTick && (t - jumpTick) % SOLO_SWEEP_REPEAT_INTERVAL === 0));
          stepSim(sim, level, { left: dir === 'left', right: dir === 'right', jump });
          if (sim.status === 'won') {
            hits.push({ dir, jumpTick, periodicJump, wonTick: t });
            break;
          }
          if (sim.status !== 'running') break;
        }
      }
    }
  }
  return hits;
}
