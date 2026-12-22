/**
 * 画面 3：过关结算（screen === 'levelClear'）
 * 在关卡画面之上叠半透明深色遮罩 + 居中面板：标题、自己数、最少自己数、三颗星、称号徽章、新纪录、按钮。
 */
import type { GameView } from '../core/types';
import { VIEW_W, VIEW_H } from '../core/constants';
import { RESULT_BUTTONS } from '../ui/layout';
import { COLORS } from './theme';
import {
  drawButton,
  drawSparkle,
  drawStar,
  drawText,
  drawTextSegments,
  drawTrackedText,
  fillRoundedRect,
  roundedRectPath,
  strokeRoundedRect,
  measureTextWidth,
} from './draw';

/** 面板矩形（约 x 40–320, y 150–560） */
const PANEL = { x: 40, y: 150, w: 280, h: 410, r: 24 } as const;

/** 面板角落的彩纸屑（固定坐标，不随帧变化） */
const CONFETTI: { x: number; y: number; r: number; color: string; rect?: number }[] = [
  { x: 64, y: 184, r: 3.4, color: COLORS.gold },
  { x: 298, y: 176, r: 3.8, color: COLORS.ghost, rect: 0.6 },
  { x: 58, y: 316, r: 3.2, color: COLORS.ghost, rect: -0.5 },
  { x: 302, y: 304, r: 3.2, color: COLORS.red },
  { x: 74, y: 452, r: 3.2, color: COLORS.teal, rect: 0.45 },
  { x: 294, y: 462, r: 3.4, color: COLORS.amberBright },
];

export function drawResultOverlay(ctx: CanvasRenderingContext2D, view: GameView, time: number): void {
  // 半透明深色遮罩
  ctx.save();
  ctx.fillStyle = 'rgba(22, 23, 38, 0.62)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.restore();

  const result = view.result;
  if (!result) return;

  const { x: px, y: py, w: pw, h: ph, r: pr } = PANEL;
  const cx = px + pw / 2; // 180

  // ---- 面板底板（带投影）----
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  roundedRectPath(ctx, px, py, pw, ph, pr);
  const panelGrad = ctx.createLinearGradient(0, py, 0, py + ph);
  panelGrad.addColorStop(0, '#FFFBF3');
  panelGrad.addColorStop(1, '#F7EFE1');
  ctx.fillStyle = panelGrad;
  ctx.fill();
  ctx.restore();
  strokeRoundedRect(ctx, px + 0.75, py + 0.75, pw - 1.5, ph - 1.5, pr - 0.75, 'rgba(233, 162, 59, 0.55)', 1.5);
  // 顶部内侧高光
  ctx.save();
  roundedRectPath(ctx, px + 1.5, py + 1.5, pw - 3, ph - 3, pr - 1.5);
  ctx.clip();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.fillRect(px, py, pw, 3);
  ctx.restore();

  // ---- 彩纸屑装饰 ----
  for (const c of CONFETTI) {
    ctx.save();
    if (c.rect !== undefined) {
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rect);
      fillRoundedRect(ctx, -c.r, -c.r * 0.55, c.r * 2, c.r * 1.1, 1.2, c.color);
    } else {
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r * 0.8, 0, Math.PI * 2);
      ctx.fillStyle = c.color;
      ctx.fill();
    }
    ctx.restore();
  }

  // ---- 标题「过关！」----
  drawTrackedText(ctx, '过关！', cx, 204, {
    size: 42,
    weight: 800,
    color: COLORS.ink,
    colorAt: (_i, ch) => (ch === '！' ? COLORS.amber : undefined),
    tracking: 6,
    shadowColor: 'rgba(43, 45, 66, 0.14)',
    shadowBlur: 6,
    shadowOffsetY: 3,
  });
  // 标题两侧小闪光
  const tw = 0.5 + 0.5 * Math.sin(time * 3.2);
  drawSparkle(ctx, cx - 84, 192, 5 + tw * 1.6, COLORS.gold, 0.9);
  drawSparkle(ctx, cx + 86, 214, 4 + (1 - tw) * 1.4, COLORS.ghost, 0.85);

  // ---- 用了 N 个自己 ----
  drawTextSegments(
    ctx,
    [
      { text: '用了 ', size: 17, weight: 600, color: COLORS.inkSoft },
      { text: String(result.bodyCount), size: 30, weight: 800, color: COLORS.ghostDeep, dy: -1 },
      { text: ' 个自己', size: 17, weight: 600, color: COLORS.inkSoft },
    ],
    cx,
    256,
    'center',
  );

  // ---- 最少只要 par 个 ----
  drawTextSegments(
    ctx,
    [
      { text: '最少只要 ', size: 14, weight: 600, color: COLORS.inkSoft },
      { text: String(result.par), size: 15.5, weight: 800, color: COLORS.amberDeep },
      { text: ' 个', size: 14, weight: 600, color: COLORS.inkSoft },
    ],
    cx,
    288,
    'center',
  );

  // ---- 三颗星 ----
  const starXs = [cx - 56, cx, cx + 56];
  for (let i = 0; i < 3; i++) {
    const filled = i < result.stars;
    const isMid = i === 1;
    const baseR = isMid ? 23 : 19.5;
    const pulse = filled ? 1 + 0.03 * Math.sin(time * 3 + i * 0.9) : 1;
    drawStar(ctx, starXs[i], isMid ? 333 : 339, baseR * pulse, filled);
  }

  // ---- 称号徽章 ----
  const titleText = result.title;
  const titleW = measureTextWidth(ctx, titleText, 800, 17);
  const badgeW = titleW + 52;
  const badgeH = 34;
  const badgeX = cx - badgeW / 2;
  const badgeY = 396 - badgeH / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(63, 111, 216, 0.35)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  roundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, badgeH / 2);
  const badgeGrad = ctx.createLinearGradient(0, badgeY, 0, badgeY + badgeH);
  badgeGrad.addColorStop(0, '#6C9BF2');
  badgeGrad.addColorStop(1, '#4A7BE0');
  ctx.fillStyle = badgeGrad;
  ctx.fill();
  ctx.restore();
  strokeRoundedRect(ctx, badgeX + 0.75, badgeY + 0.75, badgeW - 1.5, badgeH - 1.5, badgeH / 2 - 0.75, 'rgba(255, 255, 255, 0.35)', 1.5);
  // 徽章两侧的小星
  drawSparkle(ctx, badgeX + 16, 396, 4.5, COLORS.goldLight, 0.95);
  drawSparkle(ctx, badgeX + badgeW - 16, 396, 4.5, COLORS.goldLight, 0.95);
  drawText(ctx, titleText, cx, 396.5, { size: 17, weight: 800, color: '#FFFFFF' });

  // ---- 新纪录 ----
  if (result.isNewBest) {
    const ny = 440;
    const label = '新纪录！';
    const lw = measureTextWidth(ctx, label, 800, 15);
    const nw = lw + 40;
    const nh = 26;
    const nx = cx - nw / 2;
    const nyTop = ny - nh / 2;
    ctx.save();
    ctx.shadowColor = 'rgba(230, 57, 70, 0.4)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    fillRoundedRect(ctx, nx, nyTop, nw, nh, nh / 2, COLORS.red);
    ctx.restore();
    strokeRoundedRect(ctx, nx + 0.75, nyTop + 0.75, nw - 1.5, nh - 1.5, nh / 2 - 0.75, 'rgba(255, 255, 255, 0.38)', 1.5);
    drawText(ctx, label, cx, ny + 0.5, { size: 15, weight: 800, color: '#FFFFFF' });
    // 两侧小闪光
    const sp = 0.5 + 0.5 * Math.sin(time * 4.2);
    drawSparkle(ctx, nx - 13, ny - 3, 4.5 + sp * 1.5, COLORS.gold, 0.95);
    drawSparkle(ctx, nx + nw + 13, ny + 3, 3.5 + (1 - sp) * 1.3, COLORS.gold, 0.9);
  }

  // ---- 按钮：下一关 / 再试一次 ----
  drawButton(ctx, RESULT_BUTTONS.next, { variant: 'primary', radius: 16, fontSize: 19, fontWeight: 800 });
  drawButton(ctx, RESULT_BUTTONS.retry, { variant: 'outline', radius: 16, fontSize: 18, fontWeight: 800 });
}
