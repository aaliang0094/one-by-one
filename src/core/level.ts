/**
 * 关卡校验与解析（docs/DEV.md 第 8 节）。
 *
 * - validateLevel(level)：返回错误信息列表，空数组 = 合法；对畸形输入不抛异常。
 * - parseLevel(raw)：校验失败时 throw Error（信息含所有错误），成功返回原对象。
 */
import { DEFAULT_PLATFORM_H, GRID_H, GRID_W, PLAYER_W, TILE } from './constants';
import type { LevelDef } from './types';

const TILE_CHARS = '#.^';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isInteger(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}

/**
 * 出生点脚下是否可能有移动平台可站：
 * 平台顶部在运动周期内扫过的高度包含脚底高度，且水平范围与脚部范围有重叠。
 */
function hasPlatformUnderSpawn(platforms: unknown, sx: number, sy: number): boolean {
  if (!Array.isArray(platforms)) return false;
  const feetLine = (sy + 1) * TILE;
  const footL = (sx + 0.5) * TILE - PLAYER_W / 2;
  const footR = (sx + 0.5) * TILE + PLAYER_W / 2;
  for (const p of platforms) {
    if (!isRecord(p)) continue;
    if (!isFiniteNumber(p.x) || !isFiniteNumber(p.y) || !isFiniteNumber(p.w)) continue;
    const dist = isFiniteNumber(p.distance) && p.distance > 0 ? p.distance : 0;
    let x0 = p.x * TILE;
    let x1 = (p.x + p.w) * TILE;
    let topMin = p.y * TILE;
    let topMax = p.y * TILE;
    if (p.axis === 'x') {
      x1 += dist * TILE;
    } else if (p.axis === 'y') {
      topMax += dist * TILE;
    }
    const coversHeight = topMin - 0.5 <= feetLine && feetLine <= topMax + 0.5;
    const overlapsX = footL < x1 && footR > x0;
    if (coversHeight && overlapsX) return true;
  }
  return false;
}

/** 校验关卡定义；返回错误信息列表（空数组 = 合法） */
export function validateLevel(level: LevelDef): string[] {
  const errors: string[] = [];
  const raw: unknown = level;
  if (!isRecord(raw)) {
    return ['关卡必须是一个对象'];
  }
  const lv = raw;

  // ---- 基础字段 ----
  if (!isNonEmptyString(lv.id)) errors.push('id 必须是非空字符串');
  if (!isNonEmptyString(lv.name)) errors.push('name 必须是非空字符串');
  if (!isInteger(lv.par) || lv.par < 1) {
    errors.push(`par 必须是 >= 1 的整数（实际：${String(lv.par)}）`);
  }
  if (!isFiniteNumber(lv.timeLimit) || lv.timeLimit <= 0) {
    errors.push(`timeLimit 必须是 > 0 的有限数字（秒，实际：${String(lv.timeLimit)}）`);
  }

  // ---- 尺寸 ----
  if (lv.width !== GRID_W) errors.push(`width 必须等于 ${GRID_W}（实际：${String(lv.width)}）`);
  if (lv.height !== GRID_H) errors.push(`height 必须等于 ${GRID_H}（实际：${String(lv.height)}）`);
  const expW = isInteger(lv.width) && lv.width > 0 ? lv.width : GRID_W;
  const expH = isInteger(lv.height) && lv.height > 0 ? lv.height : GRID_H;

  // ---- tiles ----
  let tilesOk = false;
  const tiles = lv.tiles;
  if (!Array.isArray(tiles)) {
    errors.push('tiles 必须是字符串数组');
  } else {
    tilesOk = true;
    if (tiles.length !== expH) {
      errors.push(`tiles 必须有 ${expH} 行（实际：${tiles.length} 行）`);
      tilesOk = false;
    }
    for (let y = 0; y < tiles.length; y++) {
      const row: unknown = tiles[y];
      if (typeof row !== 'string') {
        errors.push(`tiles[${y}] 必须是字符串`);
        tilesOk = false;
        continue;
      }
      if (row.length !== expW) {
        errors.push(`tiles[${y}] 长度必须为 ${expW}（实际：${row.length}）`);
        tilesOk = false;
      }
      for (let x = 0; x < row.length; x++) {
        const ch = row.charAt(x);
        if (!TILE_CHARS.includes(ch)) {
          errors.push(`tiles[${y}][${x}] 含非法字符 "${ch}"（只允许 # . ^）`);
          tilesOk = false;
        }
      }
    }
  }

  // 仅当 tiles 完全合法时才能做依赖瓦片的检查
  const tileAt = (x: number, y: number): string | null => {
    if (!tilesOk || !Array.isArray(tiles)) return null;
    const row: unknown = tiles[y];
    if (typeof row !== 'string') return null;
    return row.charAt(x);
  };

  // ---- spawn ----
  const spawn = lv.spawn;
  if (!isRecord(spawn) || !isInteger(spawn.x) || !isInteger(spawn.y)) {
    errors.push('spawn 必须是 { x, y } 整数瓦片坐标');
  } else if (spawn.x < 0 || spawn.x >= expW || spawn.y < 0 || spawn.y >= expH) {
    errors.push(`spawn (${spawn.x}, ${spawn.y}) 超出关卡范围 ${expW}x${expH}`);
  } else if (tilesOk) {
    const here = tileAt(spawn.x, spawn.y);
    if (here === '#') errors.push(`spawn (${spawn.x}, ${spawn.y}) 不能位于实心方块 # 中`);
    if (here === '^') errors.push(`spawn (${spawn.x}, ${spawn.y}) 不能位于尖刺 ^ 上`);
    // 脚下（y+1）应有可站的地面（或平台）
    if (spawn.y + 1 >= expH) {
      errors.push(`spawn (${spawn.x}, ${spawn.y}) 位于最底行，脚下没有可站的地面或平台`);
    } else if (
      tileAt(spawn.x, spawn.y + 1) !== '#' &&
      !hasPlatformUnderSpawn(lv.platforms, spawn.x, spawn.y)
    ) {
      errors.push(
        `spawn (${spawn.x}, ${spawn.y}) 脚下 (${spawn.x}, ${spawn.y + 1}) 应为可站的地面 # 或移动平台`,
      );
    }
  }

  // ---- exit ----
  const exit = lv.exit;
  if (
    !isRecord(exit) ||
    !isInteger(exit.x) ||
    !isInteger(exit.y) ||
    !isInteger(exit.w) ||
    !isInteger(exit.h)
  ) {
    errors.push('exit 必须是 { x, y, w, h } 整数瓦片矩形');
  } else {
    if (exit.w < 1 || exit.h < 1) {
      errors.push(`exit 的宽高必须 >= 1（实际：${exit.w}x${exit.h}）`);
    }
    if (exit.x < 0 || exit.y < 0 || exit.x + exit.w > expW || exit.y + exit.h > expH) {
      errors.push(`exit (${exit.x}, ${exit.y}, ${exit.w}x${exit.h}) 超出关卡范围 ${expW}x${expH}`);
    } else if (tilesOk) {
      let blocked = false;
      for (let y = exit.y; y < exit.y + exit.h && !blocked; y++) {
        for (let x = exit.x; x < exit.x + exit.w; x++) {
          if (tileAt(x, y) === '#') {
            errors.push(`exit 与实心方块 # 重叠（瓦片 (${x}, ${y})）`);
            blocked = true;
            break;
          }
        }
      }
    }
  }

  // ---- 机关：plates / doors / platforms ----
  if (lv.plates !== undefined && !Array.isArray(lv.plates)) errors.push('plates 必须是数组');
  if (lv.doors !== undefined && !Array.isArray(lv.doors)) errors.push('doors 必须是数组');
  if (lv.platforms !== undefined && !Array.isArray(lv.platforms)) errors.push('platforms 必须是数组');

  const plateList: unknown[] = Array.isArray(lv.plates) ? lv.plates : [];
  const doorList: unknown[] = Array.isArray(lv.doors) ? lv.doors : [];
  const platformList: unknown[] = Array.isArray(lv.platforms) ? lv.platforms : [];

  // id 全局唯一（门 / 平台 / 压力板）
  const idCounts = new Map<string, number>();
  const collectId = (id: unknown): void => {
    if (isNonEmptyString(id)) idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
  };

  // 压力板
  plateList.forEach((p, i) => {
    const label = `plates[${i}]`;
    if (!isRecord(p)) {
      errors.push(`${label} 必须是对象`);
      return;
    }
    if (!isNonEmptyString(p.id)) errors.push(`${label}.id 必须是非空字符串`);
    else collectId(p.id);
    if (!isInteger(p.x) || !isInteger(p.y)) errors.push(`${label} 的 x, y 必须是整数`);
    if (!isInteger(p.w) || p.w < 1) errors.push(`${label}.w 必须是 >= 1 的整数`);
    if (isInteger(p.x) && isInteger(p.y) && isInteger(p.w) && p.w >= 1) {
      if (p.x < 0 || p.y < 0 || p.x + p.w > expW || p.y + 1 > expH) {
        errors.push(`${label} (${String(p.id)}) 超出关卡范围 ${expW}x${expH}`);
      }
    }
    if (!Array.isArray(p.targets) || p.targets.some((t) => !isNonEmptyString(t))) {
      errors.push(`${label}.targets 必须是字符串数组`);
    } else if (p.targets.length === 0) {
      errors.push(`${label} (${String(p.id)}) 的 targets 不能为空`);
    }
  });

  // 门
  const doorIds = new Set<string>();
  doorList.forEach((d, i) => {
    const label = `doors[${i}]`;
    if (!isRecord(d)) {
      errors.push(`${label} 必须是对象`);
      return;
    }
    if (!isNonEmptyString(d.id)) errors.push(`${label}.id 必须是非空字符串`);
    else {
      collectId(d.id);
      doorIds.add(d.id);
    }
    if (!isInteger(d.x) || !isInteger(d.y)) errors.push(`${label} 的 x, y 必须是整数`);
    if (!isInteger(d.w) || d.w < 1 || !isInteger(d.h) || d.h < 1) {
      errors.push(`${label} 的 w, h 必须是 >= 1 的整数`);
    }
    if (
      isInteger(d.x) &&
      isInteger(d.y) &&
      isInteger(d.w) &&
      isInteger(d.h) &&
      d.w >= 1 &&
      d.h >= 1
    ) {
      if (d.x < 0 || d.y < 0 || d.x + d.w > expW || d.y + d.h > expH) {
        errors.push(`${label} (${String(d.id)}) 超出关卡范围 ${expW}x${expH}`);
      }
    }
  });

  // 移动平台
  platformList.forEach((m, i) => {
    const label = `platforms[${i}]`;
    if (!isRecord(m)) {
      errors.push(`${label} 必须是对象`);
      return;
    }
    if (!isNonEmptyString(m.id)) errors.push(`${label}.id 必须是非空字符串`);
    else collectId(m.id);
    if (!isInteger(m.x) || !isInteger(m.y)) errors.push(`${label} 的 x, y 必须是整数`);
    if (!isFiniteNumber(m.w) || m.w <= 0) errors.push(`${label}.w 必须是 > 0 的数字`);
    if (m.h !== undefined && (!isFiniteNumber(m.h) || m.h <= 0)) {
      errors.push(`${label}.h 必须是 > 0 的数字`);
    }
    if (m.axis !== 'x' && m.axis !== 'y') errors.push(`${label}.axis 必须是 "x" 或 "y"`);
    if (!isFiniteNumber(m.distance) || m.distance <= 0) {
      errors.push(`${label}.distance 必须是 > 0 的数字`);
    }
    if (!isFiniteNumber(m.period) || m.period <= 0) {
      errors.push(`${label}.period 必须是 > 0 的数字`);
    }
    if (m.phase !== undefined && (!isFiniteNumber(m.phase) || m.phase < 0 || m.phase > 1)) {
      errors.push(`${label}.phase 必须在 [0, 1] 范围内`);
    }
    if (isInteger(m.x) && isInteger(m.y) && isFiniteNumber(m.w) && m.w > 0) {
      const h = isFiniteNumber(m.h) && m.h > 0 ? m.h : DEFAULT_PLATFORM_H;
      if (m.x < 0 || m.y < 0 || m.x + m.w > expW || m.y + h > expH) {
        errors.push(`${label} (${String(m.id)}) 的基础矩形超出关卡范围 ${expW}x${expH}`);
      }
    }
  });

  // id 唯一性
  for (const [id, count] of idCounts) {
    if (count > 1) {
      errors.push(`id "${id}" 重复出现 ${count} 次（门/平台/压力板的 id 必须全局唯一）`);
    }
  }

  // plate.targets 必须指向存在的门
  plateList.forEach((p, i) => {
    if (!isRecord(p) || !Array.isArray(p.targets)) return;
    for (const t of p.targets) {
      if (isNonEmptyString(t) && !doorIds.has(t)) {
        errors.push(`plates[${i}] (${String(p.id)}) 的 targets 引用了不存在的门 "${t}"`);
      }
    }
  });

  return errors;
}

/** 解析并校验关卡原始数据；失败时 throw Error（信息包含所有错误） */
export function parseLevel(raw: unknown): LevelDef {
  const errors = validateLevel(raw as LevelDef);
  if (errors.length > 0) {
    throw new Error(`关卡数据非法（共 ${errors.length} 个错误）：\n- ${errors.join('\n- ')}`);
  }
  return raw as LevelDef;
}
