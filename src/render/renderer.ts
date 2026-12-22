/**
 * Canvas 2D 渲染器入口（docs/DEV.md 第 11 节）。
 *
 * - createRenderer(canvas, adapter) 按 adapter.getViewport().dpr 设置画布像素尺寸
 *   （VIEW_W * dpr × VIEW_H * dpr），每次 render 先 setTransform(dpr, 0, 0, dpr, 0, 0)，
 *   之后全部按 360×640 逻辑坐标绘制。
 * - 只读取 GameView，不修改任何游戏状态，也不 import core/sim。
 * - 三个画面：menu（菜单）/ playing（游玩）/ levelClear（关卡画面 + 结算面板）。
 */
import { VIEW_W, VIEW_H, FLASH_TICKS, DT } from '../core/constants';
import type { GameView } from '../core/types';
import type { PlatformAdapter } from '../platform/adapter';
import { nowSeconds, clamp01 } from './theme';
import { drawMenuScene } from './menu';
import { drawPlayScene } from './play';
import { drawResultOverlay } from './result';
import { drawMuteButton } from './mute';
import { muteButtonFor } from '../ui/layout';

export interface Renderer {
  render(view: GameView): void;
  /** 设置静音图标状态（由 main 在初始化与切换静音时调用） */
  setMuted(muted: boolean): void;
}

/** 定格/死亡反馈的持续时长（秒），与游戏层 FLASH_TICKS 一致 */
const FLASH_DURATION = FLASH_TICKS * DT;

function normalizeDpr(dpr: number): number {
  return Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
}

function applyCanvasSize(canvas: HTMLCanvasElement, dpr: number): void {
  const w = Math.max(1, Math.round(VIEW_W * dpr));
  const h = Math.max(1, Math.round(VIEW_H * dpr));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
}

export function createRenderer(canvas: HTMLCanvasElement, adapter: PlatformAdapter): Renderer {
  const maybeCtx = canvas.getContext('2d');
  if (!maybeCtx) {
    throw new Error('无法获取 Canvas 2D 上下文');
  }
  const ctx: CanvasRenderingContext2D = maybeCtx;

  let dpr = normalizeDpr(adapter.getViewport().dpr);
  applyCanvasSize(canvas, dpr);

  // GameView 只给出 flash 状态，不给出已持续时长；渲染器内部记录 flash 起点用于扩散/暗角动画
  let lastFlashKey = '';
  let flashStartedAt = 0;
  let muted = false;

  function render(view: GameView): void {
    // 视口 dpr 变化（例如窗口拖到另一块屏幕）时同步画布像素尺寸
    const nextDpr = normalizeDpr(adapter.getViewport().dpr);
    if (nextDpr !== dpr) {
      dpr = nextDpr;
      applyCanvasSize(canvas, dpr);
    }

    // 统一复位绘制状态，避免上一帧的 save/restore 或样式泄漏
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.clearRect(0, 0, VIEW_W, VIEW_H);

    ctx.save();
    // 逻辑画布固定为 360×640，裁掉任何越界内容
    ctx.beginPath();
    ctx.rect(0, 0, VIEW_W, VIEW_H);
    ctx.clip();

    const now = nowSeconds();

    // 识别一次新的 flash 事件（状态变化或新分身/新一遍开始）
    const simTick = view.sim ? view.sim.tick : -1;
    const ghostCount = view.sim ? view.sim.ghosts.length : 0;
    const flashKey = `${view.screen}|${view.flash}|${view.attempt}|${simTick}|${ghostCount}`;
    if (view.flash !== 'none' && flashKey !== lastFlashKey) {
      flashStartedAt = now;
    }
    lastFlashKey = flashKey;

    switch (view.screen) {
      case 'menu':
        drawMenuScene(ctx, view, now);
        break;
      case 'playing': {
        const progress =
          view.flash === 'none' ? 0 : clamp01((now - flashStartedAt) / FLASH_DURATION);
        drawPlayScene(ctx, view, { time: now, flashProgress: progress });
        break;
      }
      case 'levelClear':
        // 先画关卡画面作为底，再叠结算遮罩与面板
        drawPlayScene(ctx, view, { time: now });
        drawResultOverlay(ctx, view, now);
        break;
      default:
        // 运行时兜底：未知画面按菜单绘制
        drawMenuScene(ctx, view, now);
        break;
    }

    // 静音按钮始终画在最上层（结算遮罩之上也可见）
    drawMuteButton(ctx, muteButtonFor(view.screen), muted);

    ctx.restore();
  }

  function setMuted(next: boolean): void {
    muted = next;
  }

  return { render, setMuted };
}
