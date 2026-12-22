/**
 * 关卡校验 CLI（Agent D）
 *
 * 用法：npx tsx tools/validate-levels.ts
 *
 * 对全部关卡（当前 2 关）逐一执行：
 *   1) validateLevel 格式校验（空数组 = 合法）；
 *   2) 回放 levels/solutions.json 的按键宏脚本：必须过关、用掉的自己数 <= par（且与脚本声明 / par 一致）、
 *      过程中不得出现连续 STUCK_TICKS(60) tick 状态无变化（卡死）；
 *   3) 单人速通扫描：par >= 2 的关卡不能被「一直按住某方向 + 某时刻起跳（含土狼时间 / 连按跳）」的单人脚本过关。
 * 任何一项失败 → 退出码 1。
 */
import { validateLevel } from '../src/core/level';
import type { LevelDef } from '../src/core/types';
import { LEVELS } from '../levels/index';
import solutionsJson from '../levels/solutions.json';
import {
  STUCK_TICKS,
  replaySolution,
  soloSweep,
  validateSolution,
  type ReplayResult,
  type SolutionsFile,
} from '../levels/replay';

const solutions = solutionsJson as unknown as SolutionsFile;

interface LevelReport {
  level: LevelDef;
  ok: boolean;
  formatErrors: string[];
  solutionErrors: string[];
  replay: ReplayResult | null;
  soloHits: string[];
  missingSolution: boolean;
}

function checkLevel(level: LevelDef): LevelReport {
  const formatErrors = validateLevel(level);
  const solutionErrors: string[] = [];
  let replay: ReplayResult | null = null;
  let missingSolution = false;

  const sol = solutions.levels?.[level.id];
  if (!sol) {
    missingSolution = true;
    solutionErrors.push(`solutions.json 缺少关卡 ${level.id} 的解法`);
  } else {
    solutionErrors.push(...validateSolution(sol, `solutions.levels["${level.id}"]`));
    replay = replaySolution(level, sol);
    solutionErrors.push(...replay.errors);
    if (replay.won) {
      if (replay.bodyCount > level.par) {
        solutionErrors.push(`用了 ${replay.bodyCount} 个自己才过关，超过 par=${level.par}`);
      }
      if (replay.bodyCount !== level.par) {
        solutionErrors.push(
          `解法脚本用了 ${replay.bodyCount} 个自己，与 par=${level.par} 不一致（本项目约定解法脚本恰好用 par 个自己）`,
        );
      }
      if (replay.attempts.length !== replay.bodyCount) {
        solutionErrors.push(
          `尝试次数 ${replay.attempts.length} 与过关自己数 ${replay.bodyCount} 不一致`,
        );
      }
    }
  }

  // 单人速通扫描（par >= 2 的关卡必须挡住）
  const soloHits: string[] = [];
  if (level.par > 1) {
    for (const h of soloSweep(level)) {
      soloHits.push(
        `hold=${h.dir} jump@${h.jumpTick}${h.periodicJump ? '+连按跳' : ''}（第 ${h.wonTick} tick 过关）`,
      );
    }
  }

  const ok =
    formatErrors.length === 0 && solutionErrors.length === 0 && soloHits.length === 0 && !missingSolution;
  return { level, ok, formatErrors, solutionErrors, replay, soloHits, missingSolution };
}

function fmtPos(x: number, y: number): string {
  return `(${x.toFixed(1)}, ${y.toFixed(1)})`;
}

/** 分身序号徽章：1→① … 5→⑤，其余退回 "分身N" */
function ghostBadge(id: number): string {
  const badges = ['①', '②', '③', '④', '⑤'];
  return badges[id - 1] ?? `分身${id}`;
}

function printReport(r: LevelReport, index: number, total: number): void {
  const { level, replay } = r;
  console.log('');
  console.log(`[${index + 1}/${total}] ${level.id} ${level.name}  par=${level.par}  timeLimit=${level.timeLimit}s`);

  if (r.formatErrors.length === 0) {
    console.log('  格式校验  [通过] validateLevel 无错误');
  } else {
    console.log(`  格式校验  [失败] ${r.formatErrors.length} 个错误`);
    for (const e of r.formatErrors) console.log(`      - ${e}`);
  }

  if (r.missingSolution) {
    console.log('  解法回放  [失败] 缺少解法');
  } else if (replay) {
    const bodies = replay.won ? `实际用掉 ${replay.bodyCount} 个自己（par ${level.par}）` : `未过关（已执行 ${replay.attempts.length} 遍）`;
    console.log(`  解法回放  [${replay.won ? '通过' : '失败'}] ${bodies}`);
    for (const a of replay.attempts) {
      const what =
        a.status === 'won'
          ? `过关 @ tick ${a.ticks}，玩家停在 ${fmtPos(a.endX, a.endY)}`
          : a.frozen
            ? `定格 @ tick ${a.ticks}，玩家在 ${fmtPos(a.endX, a.endY)}`
            : `${a.status === 'dead' ? '死亡' : a.status === 'timeout' ? '超时' : '未结束'} @ tick ${a.ticks}，玩家在 ${fmtPos(a.endX, a.endY)}`;
      const ghost = replay.ghosts[a.index - 1];
      const ghostNote =
        ghost && a.status !== 'won'
          ? ` → 留下分身${ghostBadge(ghost.id)}，停在 ${fmtPos(ghost.final.x, ghost.final.y)}`
          : '';
      const stuckNote = a.stuck ? `  [卡死：连续 ${STUCK_TICKS} tick 无变化]` : '';
      console.log(`      · 第 ${a.index} 遍：${what}${ghostNote}${stuckNote}`);
    }
    for (const e of r.solutionErrors) console.log(`      - ${e}`);
  }

  if (level.par > 1) {
    if (r.soloHits.length === 0) {
      console.log('  单人扫描  [通过] 未发现单人简单脚本能过关');
    } else {
      console.log(`  单人扫描  [失败] 发现 ${r.soloHits.length} 个单人脚本能过关`);
      for (const h of r.soloHits) console.log(`      - ${h}`);
    }
  }

  console.log(`  结论：${r.ok ? '通过' : '失败'}`);
}

function main(): void {
  console.log('=== 《兄弟助我》关卡校验（levels/01..02.json + levels/solutions.json） ===');

  const reports: LevelReport[] = LEVELS.map((lv) => checkLevel(lv));
  reports.forEach((r, i) => printReport(r, i, LEVELS.length));

  // solutions.json 里多余的关卡 id
  const extraErrors: string[] = [];
  for (const id of Object.keys(solutions.levels ?? {})) {
    if (!LEVELS.some((lv) => lv.id === id)) {
      extraErrors.push(`solutions.json 含未知关卡 id "${id}"（LEVELS 中没有这一关）`);
    }
  }
  if (LEVELS.length === 0) extraErrors.push('LEVELS 为空');

  const failed = reports.filter((r) => !r.ok);
  console.log('');
  if (extraErrors.length > 0) {
    console.log('solutions.json 额外错误：');
    for (const e of extraErrors) console.log(`  - ${e}`);
  }
  console.log(`汇总：${reports.length - failed.length}/${reports.length} 关通过，${failed.length + extraErrors.length} 项失败`);
  if (failed.length > 0) {
    console.log(`未通过：${failed.map((r) => `${r.level.id} ${r.level.name}`).join('、')}`);
  }
  process.exitCode = failed.length > 0 || extraErrors.length > 0 ? 1 : 0;
}

main();
