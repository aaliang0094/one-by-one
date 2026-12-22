/**
 * Canvas 2D 矢量绘制原语：圆角矩形、拱门、文字、星星、豆子角色、按钮、纸面背景。
 * 全部为纯绘制函数，不持有状态。
 */
import { VIEW_W, VIEW_H } from '../core/constants';
import type { UiButton } from '../ui/layout';
import { COLORS, font, clamp } from './theme';

export type Fill = string | CanvasGradient | CanvasPattern;
export type CornerRadii = number | [number, number, number, number];

// ---------------------------------------------------------------------------
// 基础路径
// ---------------------------------------------------------------------------

/** 圆角矩形路径（四角半径可分别指定），调用后当前路径即该矩形 */
export function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: CornerRadii = 0,
): void {
  const [tl0, tr0, br0, bl0] = typeof r === 'number' ? [r, r, r, r] : r;
  const max = Math.max(0, Math.min(w, h) / 2);
  const tl = clamp(tl0, 0, max);
  const tr = clamp(tr0, 0, max);
  const br = clamp(br0, 0, max);
  const bl = clamp(bl0, 0, max);
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr > 0) ctx.arcTo(x + w, y, x + w, y + tr, tr);
  ctx.lineTo(x + w, y + h - br);
  if (br > 0) ctx.arcTo(x + w, y + h, x + w - br, y + h, br);
  ctx.lineTo(x + bl, y + h);
  if (bl > 0) ctx.arcTo(x, y + h, x, y + h - bl, bl);
  ctx.lineTo(x, y + tl);
  if (tl > 0) ctx.arcTo(x, y, x + tl, y, tl);
  ctx.closePath();
}

export function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: CornerRadii,
  fill: Fill,
): void {
  roundedRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

export function strokeRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: CornerRadii,
  stroke: string,
  lineWidth = 2,
): void {
  roundedRectPath(ctx, x, y, w, h, r);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

/** 拱门路径：顶部两角为半径 r 的圆弧，底部直角 */
export function archPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = clamp(r, 0, Math.min(w / 2, h));
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + rr);
  if (rr > 0) ctx.arc(x + rr, y + rr, rr, Math.PI, Math.PI * 1.5);
  ctx.lineTo(x + w - rr, y);
  if (rr > 0) ctx.arc(x + w - rr, y + rr, rr, Math.PI * 1.5, Math.PI * 2);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
}

// ---------------------------------------------------------------------------
// 文字
// ---------------------------------------------------------------------------

export interface TextOpts {
  size?: number;
  weight?: number | string;
  color?: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  /** 超过该宽度时自动等比缩小字号 */
  maxWidth?: number;
  alpha?: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetY?: number;
}

/** 绘制单行文字，返回实际绘制宽度（px） */
export function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts: TextOpts = {},
): number {
  const {
    size = 16,
    weight = 600,
    color = COLORS.ink,
    align = 'center',
    baseline = 'middle',
    maxWidth,
    alpha,
    shadowColor,
    shadowBlur = 0,
    shadowOffsetY = 0,
  } = opts;
  ctx.save();
  let fs = size;
  ctx.font = font(weight, fs);
  let width = ctx.measureText(text).width;
  if (maxWidth !== undefined && maxWidth > 0 && width > maxWidth) {
    fs = Math.max(6, (size * maxWidth) / width);
    ctx.font = font(weight, fs);
    width = ctx.measureText(text).width;
  }
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  if (shadowColor) {
    ctx.shadowColor = shadowColor;
    ctx.shadowBlur = shadowBlur;
    ctx.shadowOffsetY = shadowOffsetY;
  }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(text, x, y);
  ctx.restore();
  return width;
}

/** 测量文字宽度（不改变 ctx 状态） */
export function measureTextWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number | string,
  size: number,
): number {
  ctx.save();
  ctx.font = font(weight, size);
  const w = ctx.measureText(text).width;
  ctx.restore();
  return w;
}

export interface TextSegment {
  text: string;
  size?: number;
  weight?: number | string;
  color?: string;
  /** 相对基线中线的垂直偏移 */
  dy?: number;
}

/** 绘制混排文字（不同字号/字重/颜色拼成一行），返回总宽度 */
export function drawTextSegments(
  ctx: CanvasRenderingContext2D,
  segments: TextSegment[],
  x: number,
  y: number,
  align: 'left' | 'center' | 'right' = 'center',
  base: { size?: number; weight?: number | string; color?: string } = {},
): number {
  const baseSize = base.size ?? 16;
  const baseWeight = base.weight ?? 600;
  const baseColor = base.color ?? COLORS.ink;
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const widths = segments.map((s) => {
    ctx.font = font(s.weight ?? baseWeight, s.size ?? baseSize);
    return ctx.measureText(s.text).width;
  });
  const total = widths.reduce((a, b) => a + b, 0);
  let cursor = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    ctx.font = font(s.weight ?? baseWeight, s.size ?? baseSize);
    ctx.fillStyle = s.color ?? baseColor;
    ctx.fillText(s.text, cursor, y + (s.dy ?? 0));
    cursor += widths[i];
  }
  ctx.restore();
  return total;
}

export interface TrackedTextOpts {
  size: number;
  weight?: number | string;
  color?: string;
  /** 按字符覆盖颜色（返回 undefined 时使用 color） */
  colorAt?: (index: number, ch: string) => string | undefined;
  /** 字间距（px） */
  tracking?: number;
  alpha?: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetY?: number;
}

/** 以 cx 为中心绘制带字间距的文字，返回总宽度 */
export function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  y: number,
  opts: TrackedTextOpts,
): number {
  const {
    size,
    weight = 800,
    color = COLORS.ink,
    colorAt,
    tracking = 0,
    alpha,
    shadowColor,
    shadowBlur = 0,
    shadowOffsetY = 0,
  } = opts;
  const chars = Array.from(text);
  ctx.save();
  ctx.font = font(weight, size);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  if (alpha !== undefined) ctx.globalAlpha *= alpha;
  if (shadowColor) {
    ctx.shadowColor = shadowColor;
    ctx.shadowBlur = shadowBlur;
    ctx.shadowOffsetY = shadowOffsetY;
  }
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + tracking * Math.max(0, chars.length - 1);
  let cursor = cx - total / 2;
  for (let i = 0; i < chars.length; i++) {
    ctx.fillStyle = colorAt?.(i, chars[i]) ?? color;
    ctx.fillText(chars[i], cursor, y);
    cursor += widths[i] + tracking;
  }
  ctx.restore();
  return total;
}

// ---------------------------------------------------------------------------
// 星星 / 闪光
// ---------------------------------------------------------------------------

export function starPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points = 5,
  rotation = -Math.PI / 2,
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = rotation + (i * Math.PI) / points;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** 五角星（亮/暗两态） */
export function drawStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, filled: boolean): void {
  const inner = r * 0.5;
  ctx.save();
  ctx.lineJoin = 'round';
  if (filled) {
    starPath(ctx, cx, cy, r, inner);
    ctx.fillStyle = COLORS.gold;
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = r * 0.24;
    ctx.fill();
    ctx.stroke();
    // 高光小点
    ctx.beginPath();
    ctx.arc(cx - r * 0.2, cy - r * 0.22, r * 0.15, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
    ctx.fill();
    // 金色外轮廓
    starPath(ctx, cx, cy, r, inner);
    ctx.strokeStyle = COLORS.goldDeep;
    ctx.lineWidth = Math.max(1.2, r * 0.08);
    ctx.stroke();
  } else {
    starPath(ctx, cx, cy, r, inner);
    ctx.fillStyle = 'rgba(43, 45, 66, 0.10)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(43, 45, 66, 0.22)';
    ctx.lineWidth = Math.max(1.5, r * 0.1);
    ctx.stroke();
  }
  ctx.restore();
}

/** 四角星闪光 */
export function drawSparkle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
  alpha = 1,
): void {
  if (r <= 0) return;
  const k = r * 0.22;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx + k, cy - k, cx + r, cy);
  ctx.quadraticCurveTo(cx + k, cy + k, cx, cy + r);
  ctx.quadraticCurveTo(cx - k, cy + k, cx - r, cy);
  ctx.quadraticCurveTo(cx - k, cy - k, cx, cy - r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 豆子角色（玩家 / 分身 / 菜单小插画共用）
// ---------------------------------------------------------------------------

export type BeanEyes = 'open' | 'dead' | 'closed' | 'none';

export interface BeanOpts {
  /** 脚底中心 x */
  cx: number;
  /** 脚底 y */
  footY: number;
  w: number;
  h: number;
  fill: string;
  facing?: 1 | -1;
  eyes?: BeanEyes;
  eyeColor?: string;
  pupilColor?: string | null;
  outline?: { color: string; width: number } | null;
  highlight?: boolean;
  /** 外发光颜色（可选） */
  glow?: string | null;
}

/**
 * 绘制一只“豆子”：上圆下略收的圆角胶囊，眼睛朝向 facing。
 * 坐标以脚底中心为锚点，与 types.ts 中玩家/分身的几何一致。
 */
export function drawBean(ctx: CanvasRenderingContext2D, o: BeanOpts): void {
  const {
    cx,
    footY,
    w,
    h,
    fill,
    facing = 1,
    eyes = 'open',
    eyeColor = '#FFFFFF',
    pupilColor = null,
    outline = null,
    highlight = false,
    glow = null,
  } = o;
  const x = cx - w / 2;
  const y = footY - h;
  const radii: [number, number, number, number] = [w / 2, w / 2, w * 0.36, w * 0.36];

  ctx.save();
  // 身体
  if (glow) {
    ctx.shadowColor = glow;
    ctx.shadowBlur = 10;
  }
  roundedRectPath(ctx, x, y, w, h, radii);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;

  // 顶部柔和高光
  if (highlight) {
    ctx.save();
    roundedRectPath(ctx, x, y, w, h, radii);
    ctx.clip();
    ctx.beginPath();
    ctx.ellipse(cx - w * 0.16, y + h * 0.16, w * 0.26, h * 0.07, -0.35, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fill();
    ctx.restore();
  }

  // 描边
  if (outline) {
    roundedRectPath(ctx, x, y, w, h, radii);
    ctx.strokeStyle = outline.color;
    ctx.lineWidth = outline.width;
    ctx.stroke();
  }

  // 眼睛
  if (eyes !== 'none') {
    const eyeY = footY - h * 0.64;
    const eyeR = w * 0.12;
    const sep = w * 0.15;
    const lw = Math.max(1.6, w * 0.085);
    ctx.lineCap = 'round';
    if (eyes === 'dead') {
      // 叉叉眼
      ctx.strokeStyle = eyeColor;
      ctx.lineWidth = lw;
      for (const s of [-1, 1]) {
        const ex = cx + s * sep;
        ctx.beginPath();
        ctx.moveTo(ex - eyeR, eyeY - eyeR);
        ctx.lineTo(ex + eyeR, eyeY + eyeR);
        ctx.moveTo(ex + eyeR, eyeY - eyeR);
        ctx.lineTo(ex - eyeR, eyeY + eyeR);
        ctx.stroke();
      }
    } else if (eyes === 'closed') {
      // 闭眼（超时）
      ctx.strokeStyle = eyeColor;
      ctx.lineWidth = lw;
      for (const s of [-1, 1]) {
        const ex = cx + s * sep;
        ctx.beginPath();
        ctx.moveTo(ex - eyeR, eyeY);
        ctx.lineTo(ex + eyeR, eyeY);
        ctx.stroke();
      }
    } else {
      const shift = facing * w * 0.13;
      for (const s of [-1, 1]) {
        const ex = cx + shift + s * sep;
        ctx.beginPath();
        ctx.arc(ex, eyeY, eyeR, 0, Math.PI * 2);
        ctx.fillStyle = eyeColor;
        ctx.fill();
        if (pupilColor) {
          ctx.beginPath();
          ctx.arc(ex + facing * eyeR * 0.45, eyeY + eyeR * 0.08, eyeR * 0.48, 0, Math.PI * 2);
          ctx.fillStyle = pupilColor;
          ctx.fill();
        }
      }
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 按钮
// ---------------------------------------------------------------------------

export type ButtonVariant = 'ink' | 'primary' | 'muted' | 'gold' | 'soft' | 'outline';

export interface ButtonStyleOpts {
  variant?: ButtonVariant;
  radius?: number;
  fontSize?: number;
  fontWeight?: number | string;
  /** 覆盖 layout 中的 label */
  label?: string;
  /** 用矢量图标替代文字 */
  icon?: 'left' | 'right';
  /** 底部强调条颜色（如定格键的琥珀色指示条） */
  accent?: string | null;
  /** 整体弱化（占位/禁用） */
  dim?: boolean;
}

/**
 * 按 layout 给出的矩形绘制圆角按钮；坐标严格等于 b.x / b.y / b.w / b.h。
 */
export function drawButton(
  ctx: CanvasRenderingContext2D,
  b: UiButton,
  opts: ButtonStyleOpts = {},
): void {
  const {
    variant = 'ink',
    radius = Math.min(14, b.h * 0.28),
    fontSize,
    fontWeight = 700,
    label = b.label,
    icon,
    accent = null,
    dim = false,
  } = opts;
  const { x, y, w, h } = b;
  const r = Math.min(radius, w / 2, h / 2);

  ctx.save();
  if (dim) ctx.globalAlpha *= 0.55;

  // 投影（实心按钮）
  if (variant === 'ink' || variant === 'primary' || variant === 'gold') {
    ctx.save();
    ctx.shadowColor = variant === 'primary' ? 'rgba(31, 34, 51, 0.38)' : 'rgba(31, 34, 51, 0.28)';
    ctx.shadowBlur = variant === 'primary' ? 12 : 8;
    ctx.shadowOffsetY = 3.5;
    roundedRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = COLORS.ink;
    ctx.fill();
    ctx.restore();
  }

  // 主体
  if (variant === 'ink') {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(64, 67, 100, 0.95)');
    g.addColorStop(0.5, 'rgba(43, 45, 66, 0.95)');
    g.addColorStop(1, 'rgba(35, 37, 56, 0.96)');
    fillRoundedRect(ctx, x, y, w, h, r, g);
    strokeRoundedRect(ctx, x + 1, y + 1, w - 2, h - 2, Math.max(1, r - 1), 'rgba(255, 255, 255, 0.10)', 1.5);
  } else if (variant === 'primary') {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#3D4060');
    g.addColorStop(0.55, '#2B2D42');
    g.addColorStop(1, '#23253A');
    fillRoundedRect(ctx, x, y, w, h, r, g);
    strokeRoundedRect(
      ctx,
      x + 1.25,
      y + 1.25,
      w - 2.5,
      h - 2.5,
      Math.max(1, r - 1.25),
      'rgba(255, 183, 3, 0.95)',
      2.5,
    );
  } else if (variant === 'muted') {
    fillRoundedRect(ctx, x, y, w, h, r, 'rgba(43, 45, 66, 0.42)');
    strokeRoundedRect(ctx, x + 1, y + 1, w - 2, h - 2, Math.max(1, r - 1), 'rgba(255, 255, 255, 0.22)', 1.5);
  } else if (variant === 'gold') {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#FFC94D');
    g.addColorStop(1, '#F4A261');
    fillRoundedRect(ctx, x, y, w, h, r, g);
    strokeRoundedRect(ctx, x + 1.25, y + 1.25, w - 2.5, h - 2.5, Math.max(1, r - 1.25), 'rgba(255, 255, 255, 0.38)', 1.5);
  } else if (variant === 'soft') {
    fillRoundedRect(ctx, x, y, w, h, r, 'rgba(43, 45, 66, 0.14)');
    strokeRoundedRect(ctx, x + 1, y + 1, w - 2, h - 2, Math.max(1, r - 1), 'rgba(43, 45, 66, 0.24)', 1.5);
  } else {
    // outline
    fillRoundedRect(ctx, x, y, w, h, r, 'rgba(43, 45, 66, 0.06)');
    strokeRoundedRect(ctx, x + 1.25, y + 1.25, w - 2.5, h - 2.5, Math.max(1, r - 1.25), COLORS.ink, 2.5);
  }

  // 底部强调条
  if (accent) {
    const aw = Math.min(w * 0.36, 26);
    fillRoundedRect(ctx, x + (w - aw) / 2, y + h - 11, aw, 3.5, 1.75, accent);
  }

  // 前景（图标或文字）
  const fg =
    variant === 'soft' || variant === 'outline' || variant === 'gold' ? COLORS.ink : '#FFF9EE';
  const cx = x + w / 2;
  const cy = y + h / 2;
  if (icon === 'left' || icon === 'right') {
    const dir = icon === 'left' ? -1 : 1;
    const hh = Math.min(h * 0.16, 11);
    const tipX = cx + dir * 8.5;
    const baseX = cx - dir * 7;
    ctx.beginPath();
    ctx.moveTo(baseX, cy - hh);
    ctx.lineTo(tipX, cy);
    ctx.lineTo(baseX, cy + hh);
    ctx.closePath();
    ctx.fillStyle = fg;
    ctx.strokeStyle = fg;
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.fill();
    ctx.stroke();
  } else {
    const fs = fontSize ?? Math.min(22, h * 0.4);
    drawText(ctx, label, cx, cy + (accent ? -2.5 : 0.5), {
      size: fs,
      weight: fontWeight,
      color: fg,
      maxWidth: w - 12,
    });
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 背景
// ---------------------------------------------------------------------------

/** 暖纸色底：纵向渐变 + 可选的柔和光斑与点阵纹理 */
export function drawPaperBackground(ctx: CanvasRenderingContext2D, decorative: boolean): void {
  const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  g.addColorStop(0, COLORS.paperTop);
  g.addColorStop(0.55, COLORS.paper);
  g.addColorStop(1, COLORS.paperBottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  if (!decorative) return;

  ctx.save();
  // 柔和光斑
  const blobs: [number, number, number, string][] = [
    [54, 104, 130, 'rgba(255, 183, 3, 0.11)'],
    [322, 62, 110, 'rgba(91, 141, 239, 0.11)'],
    [304, 566, 140, 'rgba(42, 157, 143, 0.08)'],
    [28, 604, 120, 'rgba(244, 162, 97, 0.11)'],
  ];
  for (const [x, y, r, c] of blobs) {
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, c);
    rg.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // 交错点阵纹理
  ctx.fillStyle = 'rgba(43, 45, 66, 0.05)';
  let row = 0;
  for (let gy = 20; gy < VIEW_H; gy += 24, row++) {
    const off = row % 2 === 0 ? 0 : 12;
    for (let gx = 12 + off; gx < VIEW_W; gx += 24) {
      ctx.beginPath();
      ctx.arc(gx, gy, 1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
