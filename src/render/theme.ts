/**
 * 渲染主题：配色、字体与动画时钟（纯常量/纯函数，不依赖任何外部图片或字体资源）。
 * 配色遵循 docs/DEV.md 第 11 节：暖色纸感 + 墨色剪影 + 幽灵蓝 + 琥珀色机关。
 */

export const COLORS = {
  // 纸面
  paper: '#F6EFE3',
  paperTop: '#F8F2E7',
  paperBottom: '#F1E8D8',
  field: '#FBF6EC',
  fieldTop: '#FCF8EF',
  fieldBottom: '#F6EFE2',
  cream: '#FFF9EE',
  white: '#FFFFFF',
  // 墨色
  ink: '#2B2D42',
  inkDark: '#1F2233',
  inkLight: '#3A3D5C',
  inkSoft: 'rgba(43, 45, 66, 0.62)',
  inkMuted: 'rgba(43, 45, 66, 0.45)',
  // 幽灵蓝
  ghost: '#5B8DEF',
  ghostDeep: '#3F6FD8',
  ghostInk: '#2B4C9B',
  // 琥珀 / 金
  amber: '#E9A23B',
  amberBright: '#F4A261',
  amberDeep: '#C97F22',
  gold: '#FFB703',
  goldDeep: '#E08E00',
  goldLight: '#FFD166',
  // 青 / 木 / 红
  teal: '#2A9D8F',
  tealLight: '#4CC2B4',
  tealDeep: '#1F7A70',
  wood: '#7A5C3E',
  woodDark: '#5A4230',
  woodLight: '#96724E',
  red: '#E63946',
  redDeep: '#C42A37',
} as const;

export const FONT_FAMILY = "'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif";

export function font(weight: number | string, size: number): string {
  return `${weight} ${size}px ${FONT_FAMILY}`;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

/**
 * 单调时钟（秒），仅用于呼吸光晕、闪光等装饰性动画，不参与任何游戏逻辑。
 */
export function nowSeconds(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now() / 1000;
  }
  return Date.now() / 1000;
}
