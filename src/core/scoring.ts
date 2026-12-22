/**
 * 星级与称号（docs/DEV.md 第 7 节）。
 */

/** 星级：bodyCount <= par → 3；<= par + 1 → 2；否则 1 */
export function starsFor(bodyCount: number, par: number): 1 | 2 | 3 {
  if (bodyCount <= par) return 3;
  if (bodyCount <= par + 1) return 2;
  return 1;
}

/** 称号：1 孤勇者；2 最佳拍档；3–4 摇人高手；>=5 人海战术 */
export function titleFor(bodyCount: number): string {
  if (bodyCount <= 1) return '孤勇者';
  if (bodyCount === 2) return '最佳拍档';
  if (bodyCount <= 4) return '摇人高手';
  return '人海战术';
}
