/**
 * 5 个关卡（Agent D）：按 01..05 顺序导出 LEVELS: LevelDef[]。
 *
 * 01.json ~ 05.json 由 TypeScript 推断出的类型较宽（字符串不会收窄成 'x' | 'y' 等联合类型，
 * 缺省的可选字段也不会出现），这里统一断言为 LevelDef；真正的合法性由 src/core/level.ts 的
 * validateLevel 在 tools/validate-levels.ts 与 tests/levels.test.ts 中逐关校验。
 */
import type { LevelDef } from '../src/core/types';
import raw01 from './01.json';
import raw02 from './02.json';
import raw03 from './03.json';
import raw04 from './04.json';
import raw05 from './05.json';

/** JSON 原始对象 → LevelDef（类型断言；运行期格式由 validateLevel 保证） */
function asLevel(raw: unknown): LevelDef {
  return raw as LevelDef;
}

export const LEVELS: LevelDef[] = [
  asLevel(raw01),
  asLevel(raw02),
  asLevel(raw03),
  asLevel(raw04),
  asLevel(raw05),
];
