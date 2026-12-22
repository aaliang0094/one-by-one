/**
 * 静音按钮绘制：圆角墨色小方块 + 白色喇叭图标；静音时图标变淡并加一道红色斜杠。
 * 位置由 src/ui/layout.ts 的 muteButtonFor(screen) 提供，main.ts 的命中测试使用同一矩形。
 */
import type { UiButton } from '../ui/layout';
import { COLORS } from './theme';
import { fillRoundedRect, strokeRoundedRect } from './draw';

export function drawMuteButton(ctx: CanvasRenderingContext2D, b: UiButton, muted: boolean): void {
  const s = Math.min(b.w, b.h);
  const r = s * 0.3;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;

  ctx.save();
  // 底板
  fillRoundedRect(ctx, b.x, b.y, b.w, b.h, r, muted ? 'rgba(43, 45, 66, 0.42)' : 'rgba(43, 45, 66, 0.82)');
  strokeRoundedRect(
    ctx,
    b.x + 0.75,
    b.y + 0.75,
    b.w - 1.5,
    b.h - 1.5,
    Math.max(1, r - 0.75),
    muted ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.3)',
    1.2,
  );

  // 喇叭主体
  const white = muted ? 'rgba(255, 255, 255, 0.5)' : '#FFFFFF';
  ctx.fillStyle = white;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.27, cy - s * 0.1);
  ctx.lineTo(cx - s * 0.14, cy - s * 0.1);
  ctx.lineTo(cx + s * 0.02, cy - s * 0.27);
  ctx.lineTo(cx + s * 0.02, cy + s * 0.27);
  ctx.lineTo(cx - s * 0.14, cy + s * 0.1);
  ctx.lineTo(cx - s * 0.27, cy + s * 0.1);
  ctx.closePath();
  ctx.fill();

  if (muted) {
    // 红色斜杠
    ctx.strokeStyle = COLORS.red;
    ctx.lineWidth = Math.max(1.8, s * 0.095);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.27, cy + s * 0.27);
    ctx.lineTo(cx + s * 0.3, cy - s * 0.27);
    ctx.stroke();
  } else {
    // 两道声波弧线
    ctx.strokeStyle = white;
    ctx.lineWidth = Math.max(1.4, s * 0.07);
    ctx.lineCap = 'round';
    for (const k of [0.2, 0.34]) {
      ctx.beginPath();
      ctx.arc(cx + s * 0.03, cy, s * k, -Math.PI / 3.2, Math.PI / 3.2);
      ctx.stroke();
    }
  }
  ctx.restore();
}
