/**
 * 画面 1：菜单（screen === 'menu'）
 * 标题、副标题、玩法提示、选关按钮（含最佳纪录 ×N）、开始按钮、底部键盘提示。
 */
import type { GameView } from '../core/types';
import { VIEW_W } from '../core/constants';
import { MENU_LEVEL_BUTTONS, MENU_START_BUTTON } from '../ui/layout';
import { COLORS } from './theme';
import {
  drawBean,
  drawButton,
  drawPaperBackground,
  drawText,
  drawTrackedText,
  fillRoundedRect,
  strokeRoundedRect,
  measureTextWidth,
} from './draw';

export function drawMenuScene(ctx: CanvasRenderingContext2D, view: GameView, time: number): void {
  const cx = VIEW_W / 2;
  drawPaperBackground(ctx, true);

  // ---- 标题（带幽灵蓝“重影”，呼应分身主题）----
  drawTrackedText(ctx, '兄弟助我', cx + 3.5, 143.5, {
    size: 52,
    weight: 800,
    color: 'rgba(91, 141, 239, 0.38)',
    tracking: 6,
  });
  drawTrackedText(ctx, '兄弟助我', cx, 140, {
    size: 52,
    weight: 800,
    color: COLORS.ink,
    tracking: 6,
    shadowColor: 'rgba(43, 45, 66, 0.16)',
    shadowBlur: 10,
    shadowOffsetY: 4,
  });

  // ---- 副标题 ----
  drawText(ctx, '每重来一次，就多一个兄弟来帮你', cx, 190, {
    size: 16,
    weight: 600,
    color: 'rgba(43, 45, 66, 0.80)',
    maxWidth: 300,
  });

  // ---- 玩法一句话提示（暖黄胶囊）----
  drawHintPill(ctx, cx, 230, '死了别怕，上一遍的你会回来帮你');

  // ---- 小豆子插画：你与两个分身兄弟 ----
  drawMiniBeans(ctx, cx, 282, time);

  // ---- 关卡选择按钮 ----
  for (let i = 0; i < MENU_LEVEL_BUTTONS.length; i++) {
    const b = MENU_LEVEL_BUTTONS[i];
    const level = view.levels[i];
    if (!level) {
      // 关卡数据不足 5 个时，多余按钮画成弱化占位（保持布局一致）
      drawButton(ctx, b, { variant: 'soft', radius: 13, fontSize: 22, dim: true });
      continue;
    }
    const selected = i === view.levelIndex;
    drawButton(ctx, b, {
      variant: selected ? 'primary' : 'muted',
      radius: 13,
      fontSize: 22,
      fontWeight: 800,
    });
    // 最佳纪录 ×N（按钮下方小字）
    const best = view.best[level.id];
    if (best !== undefined) {
      drawText(ctx, `×${best}`, b.x + b.w / 2, b.y + b.h + 11, {
        size: 11.5,
        weight: 800,
        color: COLORS.amberDeep,
      });
    }
  }

  // ---- 当前选中的关卡名 ----
  const current = view.levels[view.levelIndex];
  if (current) {
    drawText(ctx, `第 ${current.id} 关 · ${current.name}`, cx, 376, {
      size: 12.5,
      weight: 600,
      color: COLORS.inkSoft,
      maxWidth: 250,
    });
  }

  // ---- 开始按钮 ----
  drawButton(ctx, MENU_START_BUTTON, {
    variant: 'primary',
    radius: 20,
    fontSize: 22,
    fontWeight: 800,
  });

  // ---- 底部键盘操作提示 ----
  drawText(ctx, '键盘 A/D 移动 · 空格跳 · S 定格 · R 重开 · M 静音', cx, 618, {
    size: 11.5,
    weight: 500,
    color: 'rgba(43, 45, 66, 0.52)',
    maxWidth: 344,
  });
}

/** 暖黄色胶囊提示条 */
function drawHintPill(ctx: CanvasRenderingContext2D, cx: number, cy: number, text: string): void {
  const tw = measureTextWidth(ctx, text, 600, 13.5);
  const w = tw + 34;
  const h = 30;
  ctx.save();
  fillRoundedRect(ctx, cx - w / 2, cy - h / 2, w, h, 15, 'rgba(255, 183, 3, 0.16)');
  strokeRoundedRect(
    ctx,
    cx - w / 2 + 0.75,
    cy - h / 2 + 0.75,
    w - 1.5,
    h - 1.5,
    14.25,
    'rgba(233, 162, 59, 0.48)',
    1.5,
  );
  ctx.restore();
  drawText(ctx, text, cx, cy + 0.5, { size: 13.5, weight: 600, color: '#6E4E24' });
}

/** 标题下方的小插画：一只墨色豆子 + 两只幽灵蓝豆子站在一条细线上，轻轻上下浮动 */
function drawMiniBeans(ctx: CanvasRenderingContext2D, cx: number, groundY: number, time: number): void {
  const w = 16;
  const h = 23;
  const gap = 28;
  const xs = [cx - gap, cx, cx + gap];
  const bob = (i: number) => Math.sin(time * 2.2 + i * 1.1) * 0.9;

  ctx.save();
  // 地面细线
  ctx.beginPath();
  ctx.moveTo(cx - 58, groundY + 1);
  ctx.lineTo(cx + 58, groundY + 1);
  ctx.strokeStyle = 'rgba(43, 45, 66, 0.20)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.stroke();

  // 脚下小投影
  for (let i = 0; i < xs.length; i++) {
    ctx.beginPath();
    ctx.ellipse(xs[i], groundY + 1.5, w * 0.44, 2.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(43, 45, 66, 0.12)';
    ctx.fill();
  }

  // 两只分身（幽灵蓝）
  for (let i = 1; i < xs.length; i++) {
    drawBean(ctx, {
      cx: xs[i],
      footY: groundY - bob(i),
      w,
      h,
      fill: 'rgba(91, 141, 239, 0.62)',
      facing: 1,
      eyes: 'open',
      eyeColor: 'rgba(255, 255, 255, 0.95)',
      pupilColor: 'rgba(43, 76, 155, 0.85)',
      outline: { color: 'rgba(255, 255, 255, 0.55)', width: 1.1 },
      highlight: true,
    });
  }
  // 现在的你（墨色）
  drawBean(ctx, {
    cx: xs[0],
    footY: groundY - bob(0),
    w,
    h,
    fill: COLORS.inkDark,
    facing: 1,
    eyes: 'open',
    eyeColor: '#FFFFFF',
    pupilColor: COLORS.inkDark,
    highlight: true,
  });
  ctx.restore();
}
