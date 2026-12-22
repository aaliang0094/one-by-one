/**
 * 画面 2：游玩（screen === 'playing'），同时作为画面 3 结算面板的底层画面。
 * 顶栏（返回/重开/标题/自己数/计时条）、关卡区域 FIELD_RECT、控制区四个按钮、闪光反馈。
 */
import {
  TILE,
  GRID_W,
  GRID_H,
  FIELD_X,
  FIELD_Y,
  FIELD_W,
  FIELD_H,
  VIEW_W,
  VIEW_H,
  PLAYER_W,
  PLAYER_H,
  GHOST_W,
  GHOST_H,
  SPIKE_INSET_X,
  SPIKE_TOP_RATIO,
  PLATE_H_RATIO,
} from '../core/constants';
import type {
  GameView,
  LevelDef,
  SimState,
  Ghost,
  GhostFrame,
  PlateDef,
  DoorDef,
  Rect,
} from '../core/types';
import { BUTTONS, FIELD_RECT } from '../ui/layout';
import { COLORS, clamp01 } from './theme';
import {
  archPath,
  drawBean,
  drawButton,
  drawPaperBackground,
  drawSparkle,
  drawText,
  drawTextSegments,
  fillRoundedRect,
  roundedRectPath,
  strokeRoundedRect,
} from './draw';

export interface PlaySceneOpts {
  /** 装饰动画时钟（秒） */
  time: number;
  /** 0..1，仅 playing 且 view.flash !== 'none' 时传入；结算底层画面不传 */
  flashProgress?: number;
}

export function drawPlayScene(ctx: CanvasRenderingContext2D, view: GameView, opts: PlaySceneOpts): void {
  drawPaperBackground(ctx, false);
  drawTopBar(ctx, view, opts.time);

  if (view.level && view.sim) {
    drawField(ctx, view.level, view.sim, opts.time);
  } else {
    // 兜底：极端情况下缺少关卡/模拟状态时仍画出空场地
    fillRoundedRect(ctx, FIELD_RECT.x, FIELD_RECT.y, FIELD_RECT.w, FIELD_RECT.h, 10, COLORS.field);
    strokeRoundedRect(ctx, FIELD_X + 0.5, FIELD_Y + 0.5, FIELD_W - 1, FIELD_H - 1, 10, 'rgba(43, 45, 66, 0.10)', 1.5);
  }

  drawControls(ctx);

  if (opts.flashProgress !== undefined && view.flash !== 'none') {
    drawFlashOverlay(ctx, view, clamp01(opts.flashProgress));
  }
}

// ---------------------------------------------------------------------------
// 顶栏（y 0–80）
// ---------------------------------------------------------------------------

function drawTopBar(ctx: CanvasRenderingContext2D, view: GameView, time: number): void {
  // 返回 / 重开
  drawButton(ctx, BUTTONS.back, { variant: 'ink', radius: 12, fontSize: 15, fontWeight: 700 });
  drawButton(ctx, BUTTONS.restart, { variant: 'ink', radius: 12, fontSize: 15, fontWeight: 700 });

  // 中间标题：第 1-1 关 · 人梯
  const level = view.level;
  const title = level ? `第 ${level.id} 关 · ${level.name}` : '兄弟助我';
  drawText(ctx, title, VIEW_W / 2, 36, {
    size: 16,
    weight: 800,
    color: COLORS.ink,
    maxWidth: 196,
  });

  // 第二行左：自己 × N（N = view.attempt）
  drawTextSegments(
    ctx,
    [
      { text: '自己', size: 12.5, weight: 600, color: COLORS.inkSoft },
      { text: ` × ${view.attempt}`, size: 14.5, weight: 800, color: COLORS.ink },
    ],
    14,
    68,
    'left',
  );

  // 第二行右：计时条（x 100–312，y 64–72；右端留给静音按钮 316–344）
  const barX = 100;
  const barY = 64;
  const barW = 212;
  const barH = 8;
  const timeLimit = level ? Math.max(0.001, level.timeLimit) : 1;
  const ratio = clamp01(view.remaining / timeLimit);
  const low = view.remaining < 2;

  // 底槽
  fillRoundedRect(ctx, barX, barY, barW, barH, barH / 2, 'rgba(43, 45, 66, 0.12)');

  // 剩余部分
  const fillW = barW * ratio;
  if (fillW > 0.25) {
    const w = Math.max(fillW, barH);
    const color = low ? COLORS.red : COLORS.amberBright;
    ctx.save();
    if (low) {
      // 不足 2 秒：红光脉动
      ctx.shadowColor = 'rgba(230, 57, 70, 0.75)';
      ctx.shadowBlur = 7 + 3 * Math.sin(time * 10);
    }
    fillRoundedRect(ctx, barX, barY, w, barH, Math.min(barH / 2, w / 2), color);
    ctx.restore();
    // 顶部高光
    if (w > 6) {
      fillRoundedRect(ctx, barX + 3, barY + 1.25, w - 6, 2, 1, 'rgba(255, 255, 255, 0.35)');
    }
  }
}

// ---------------------------------------------------------------------------
// 关卡区域（FIELD_RECT）
// ---------------------------------------------------------------------------

function tileAt(level: LevelDef, tx: number, ty: number): string {
  if (tx < 0 || ty < 0 || tx >= level.width || ty >= level.height) return '.';
  const row = level.tiles[ty];
  if (!row) return '.';
  return row[tx] ?? '.';
}

function drawField(ctx: CanvasRenderingContext2D, level: LevelDef, sim: SimState, time: number): void {
  ctx.save();
  // 场地圆角裁剪 + 背景
  roundedRectPath(ctx, FIELD_X, FIELD_Y, FIELD_W, FIELD_H, 10);
  ctx.clip();
  const bg = ctx.createLinearGradient(0, FIELD_Y, 0, FIELD_Y + FIELD_H);
  bg.addColorStop(0, COLORS.fieldTop);
  bg.addColorStop(1, COLORS.fieldBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(FIELD_X, FIELD_Y, FIELD_W, FIELD_H);

  // 之后全部使用关卡局部坐标（与 sim 的像素坐标一致）
  ctx.translate(FIELD_X, FIELD_Y);

  // 极淡的网格点，增加“纸面网格”质感
  ctx.fillStyle = 'rgba(43, 45, 66, 0.07)';
  for (let gy = 0; gy <= GRID_H; gy++) {
    for (let gx = 0; gx <= GRID_W; gx++) {
      ctx.beginPath();
      ctx.arc(gx * TILE, gy * TILE, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 1) 瓦片：实心 / 尖刺
  const cols = Math.min(level.width, GRID_W);
  const rows = Math.min(level.height, GRID_H);
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const ch = tileAt(level, tx, ty);
      if (ch === '#') {
        drawSolidTile(ctx, tx, ty, tileAt(level, tx, ty - 1) !== '#');
      } else if (ch === '^') {
        drawSpikeTile(ctx, tx, ty);
      }
    }
  }

  // 2) 终点（带呼吸光晕）
  drawExit(ctx, sim.exitRect, time);

  // 3) 压力板
  if (level.plates) {
    for (const plate of level.plates) {
      drawPlate(ctx, plate, sim.platesPressed[plate.id] === true, time);
    }
  }

  // 4) 门
  if (level.doors) {
    for (const door of level.doors) {
      drawDoor(ctx, door, sim.doorsOpen[door.id] === true);
    }
  }

  // 5) 移动平台（sim.platforms 已是含偏移的像素矩形）
  const drawnPlatforms = new Set<string>();
  if (level.platforms) {
    for (const def of level.platforms) {
      const rect = sim.platforms[def.id];
      if (rect) {
        drawPlatform(ctx, rect);
        drawnPlatforms.add(def.id);
      }
    }
  }
  for (const key of Object.keys(sim.platforms)) {
    if (drawnPlatforms.has(key)) continue;
    const rect = sim.platforms[key];
    if (rect) drawPlatform(ctx, rect);
  }

  // 6) 分身轨迹
  for (const ghost of sim.ghosts) {
    drawGhostTrail(ctx, ghost);
  }

  // 7) 分身
  for (const ghost of sim.ghosts) {
    drawGhost(ctx, ghost, sim.tick);
  }

  // 8) 玩家
  drawPlayer(ctx, sim);

  ctx.restore();

  // 场地外框描边
  strokeRoundedRect(
    ctx,
    FIELD_X + 0.75,
    FIELD_Y + 0.75,
    FIELD_W - 1.5,
    FIELD_H - 1.5,
    9.5,
    'rgba(43, 45, 66, 0.12)',
    1.5,
  );
}

/** 实心方块：墨色 + 暴露顶面 3px 高光 + 细微颗粒 */
function drawSolidTile(ctx: CanvasRenderingContext2D, tx: number, ty: number, exposedTop: boolean): void {
  const x = tx * TILE;
  const y = ty * TILE;
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(x, y, TILE, TILE);
  // 颗粒（按坐标确定，不闪烁）
  const seed = (tx * 131 + ty * 71) % 7;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
  ctx.fillRect(x + 6 + (seed % 3) * 6, y + 11 + ((seed >> 1) % 3) * 5, 2.5, 2.5);
  ctx.fillRect(x + 8 + ((seed * 3) % 4) * 5, y + 21 + (seed % 2) * 4, 2, 2);
  // 暴露顶面 3px 高光
  if (exposedTop) {
    ctx.fillStyle = COLORS.inkLight;
    ctx.fillRect(x, y, TILE, 3);
  }
}

/** 尖刺：底部对齐格子，三角形严格按 hitbox 比例（左右内缩 4px、顶部 40%） */
function drawSpikeTile(ctx: CanvasRenderingContext2D, tx: number, ty: number): void {
  const x = tx * TILE;
  const y = ty * TILE;
  const bx = x + SPIKE_INSET_X;
  const bw = TILE - SPIKE_INSET_X * 2;
  const tipX = x + TILE / 2;
  const tipY = y + TILE * SPIKE_TOP_RATIO;
  const baseY = y + TILE;

  // 主三角
  ctx.beginPath();
  ctx.moveTo(bx, baseY);
  ctx.lineTo(tipX, tipY);
  ctx.lineTo(bx + bw, baseY);
  ctx.closePath();
  ctx.fillStyle = COLORS.ink;
  ctx.fill();
  // 左侧受光面
  ctx.beginPath();
  ctx.moveTo(bx, baseY);
  ctx.lineTo(tipX, tipY);
  ctx.lineTo(tipX - bw * 0.2, baseY);
  ctx.closePath();
  ctx.fillStyle = COLORS.inkLight;
  ctx.fill();
  // 尖端红点
  ctx.save();
  ctx.shadowColor = 'rgba(230, 57, 70, 0.55)';
  ctx.shadowBlur = 4;
  ctx.beginPath();
  ctx.arc(tipX, tipY + 3.2, 2.3, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.red;
  ctx.fill();
  ctx.restore();
}

/** 终点：暖黄拱门 + 呼吸光晕 */
function drawExit(ctx: CanvasRenderingContext2D, rect: Rect, time: number): void {
  const { x, y, w, h } = rect;
  if (w <= 0 || h <= 0) return;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const pulse = 0.5 + 0.5 * Math.sin(time * 2.4); // 0..1 呼吸

  // 外圈光晕
  const glowR = Math.max(w, h) * (1.05 + 0.16 * pulse);
  const glow = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.12, cx, cy, glowR);
  glow.addColorStop(0, `rgba(255, 183, 3, ${0.42 + 0.16 * pulse})`);
  glow.addColorStop(0.55, `rgba(255, 183, 3, ${0.15 + 0.08 * pulse})`);
  glow.addColorStop(1, 'rgba(255, 183, 3, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
  ctx.fill();

  // 呼吸描边
  const grow = 2.5 + pulse * 3;
  ctx.save();
  archPath(ctx, x - grow, y - grow, w + grow * 2, h + grow * 2, Math.min((w + grow * 2) / 2, h / 2 + grow));
  ctx.strokeStyle = `rgba(255, 183, 3, ${0.22 + 0.32 * pulse})`;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // 拱门主体
  const r = Math.min(w / 2, h / 2);
  archPath(ctx, x, y, w, h, r);
  const body = ctx.createLinearGradient(0, y, 0, y + h);
  body.addColorStop(0, COLORS.goldLight);
  body.addColorStop(1, COLORS.gold);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.strokeStyle = COLORS.goldDeep;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 内拱（门洞）
  const inset = Math.min(w, h) * 0.16;
  archPath(ctx, x + inset, y + inset, w - inset * 2, h - inset, Math.max(1, r - inset));
  const inner = ctx.createLinearGradient(0, y + inset, 0, y + h);
  inner.addColorStop(0, 'rgba(255, 253, 244, 0.94)');
  inner.addColorStop(1, 'rgba(255, 236, 179, 0.86)');
  ctx.fillStyle = inner;
  ctx.fill();

  // 门洞中央的小闪光（随呼吸明暗）
  const sy = y + inset + (h - inset) * 0.42;
  drawSparkle(ctx, cx, sy, Math.min(w, h) * 0.14 * (0.82 + 0.28 * pulse), COLORS.gold, 0.9);
}

/** 压力板：琥珀色描边；压住时填充琥珀亮色并发光 */
function drawPlate(ctx: CanvasRenderingContext2D, plate: PlateDef, pressed: boolean, time: number): void {
  const px = plate.x * TILE;
  const pw = plate.w * TILE;
  const bottom = (plate.y + 1) * TILE;
  const padH = TILE * PLATE_H_RATIO; // 8px，与感应区一致
  const x = px + 2;
  const w = pw - 4;
  const y = bottom - padH;

  ctx.save();
  if (pressed) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 6);
    ctx.shadowColor = 'rgba(244, 162, 97, 0.9)';
    ctx.shadowBlur = 8 + 4 * pulse;
    fillRoundedRect(ctx, x, y, w, padH, 3, COLORS.amberBright);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    // 顶部高光 + 深色描边
    if (w > 8) fillRoundedRect(ctx, x + 3, y + 1.4, w - 6, 2, 1, 'rgba(255, 255, 255, 0.45)');
    strokeRoundedRect(ctx, x, y, w, padH, 3, COLORS.amberDeep, 1.5);
  } else {
    fillRoundedRect(ctx, x, y, w, padH, 3, 'rgba(233, 162, 59, 0.18)');
    strokeRoundedRect(ctx, x, y, w, padH, 3, COLORS.amber, 2);
  }

  // 中央指示点
  const cx = px + pw / 2;
  const cy = y + padH / 2;
  ctx.beginPath();
  ctx.arc(cx, cy, pressed ? 2.3 : 1.8, 0, Math.PI * 2);
  if (pressed) {
    ctx.fillStyle = '#FFF6E5';
    ctx.fill();
  } else {
    ctx.strokeStyle = COLORS.amber;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.restore();
}

/** 门：关闭时木色实心门板（带锁徽）；打开时向上收起并降到 20% 透明度，仅留虚线门框 */
function drawDoor(ctx: CanvasRenderingContext2D, door: DoorDef, open: boolean): void {
  const px = door.x * TILE;
  const py = door.y * TILE;
  const pw = door.w * TILE;
  const ph = door.h * TILE;

  if (open) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, pw, ph);
    ctx.clip();
    ctx.globalAlpha = 0.2;
    drawDoorBody(ctx, px, py - ph * 0.42, pw, ph);
    ctx.restore();
    // 虚线门框，提示这里曾是一扇门
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.lineCap = 'round';
    strokeRoundedRect(ctx, px + 1.5, py + 1.5, pw - 3, ph - 3, 4, 'rgba(122, 92, 62, 0.40)', 1.5);
    ctx.restore();
    return;
  }
  drawDoorBody(ctx, px, py, pw, ph);
}

/** 木门门板本体（可被裁剪/平移，用于开门收起动画） */
function drawDoorBody(ctx: CanvasRenderingContext2D, px: number, py: number, pw: number, ph: number): void {
  ctx.save();
  // 投影 + 底板
  ctx.shadowColor = 'rgba(31, 34, 51, 0.28)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  fillRoundedRect(ctx, px + 1, py + 1, pw - 2, ph - 2, 4, COLORS.wood);
  ctx.restore();

  const vertical = ph >= pw;
  const r = 3;
  ctx.save();
  roundedRectPath(ctx, px + 1, py + 1, pw - 2, ph - 2, 4);
  ctx.clip();

  if (vertical) {
    // 竖向门：逐格木板
    const rows = Math.max(1, Math.round(ph / TILE));
    for (let i = 0; i < rows; i++) {
      const ty = py + i * (ph / rows);
      const th = ph / rows;
      fillRoundedRect(ctx, px + 4, ty + 4, pw - 8, th - 8, r, COLORS.woodLight);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.fillRect(px + 6, ty + 5, pw - 12, 1.5);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
      ctx.fillRect(px + 6, ty + th - 5.5, pw - 12, 1.5);
    }
    // 上下两条横档
    fillRoundedRect(ctx, px + 3, py + 6, pw - 6, 5, 2, COLORS.woodDark);
    fillRoundedRect(ctx, px + 3, py + ph - 11, pw - 6, 5, 2, COLORS.woodDark);
    // 铆钉
    ctx.fillStyle = '#D9B36C';
    for (const ry of [py + 8.5, py + ph - 8.5]) {
      ctx.beginPath();
      ctx.arc(px + 9, ry, 1.7, 0, Math.PI * 2);
      ctx.arc(px + pw - 9, ry, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // 横向门：逐格木板
    const cols = Math.max(1, Math.round(pw / TILE));
    for (let i = 0; i < cols; i++) {
      const tx = px + i * (pw / cols);
      const tw = pw / cols;
      fillRoundedRect(ctx, tx + 4, py + 4, tw - 8, ph - 8, r, COLORS.woodLight);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.fillRect(tx + 5, py + 6, 1.5, ph - 12);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
      ctx.fillRect(tx + tw - 6.5, py + 6, 1.5, ph - 12);
    }
    fillRoundedRect(ctx, px + 6, py + 3, 5, ph - 6, 2, COLORS.woodDark);
    fillRoundedRect(ctx, px + pw - 11, py + 3, 5, ph - 6, 2, COLORS.woodDark);
    ctx.fillStyle = '#D9B36C';
    for (const rx of [px + 8.5, px + pw - 8.5]) {
      ctx.beginPath();
      ctx.arc(rx, py + 9, 1.7, 0, Math.PI * 2);
      ctx.arc(rx, py + ph - 9, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // 外描边
  strokeRoundedRect(ctx, px + 1.5, py + 1.5, pw - 3, ph - 3, 3.5, COLORS.woodDark, 2);

  // 中央黄铜锁徽（门板足够大时）
  if (pw >= 28 && ph >= 44) {
    const cx = px + pw / 2;
    const cy = py + ph / 2;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = '#D9B36C';
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
    ctx.strokeStyle = '#A67C2E';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    // 锁孔
    ctx.fillStyle = COLORS.woodDark;
    ctx.beginPath();
    ctx.arc(cx, cy - 1.2, 1.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(cx - 1, cy - 0.8, 2, 4.4);
  }
}

/** 移动平台：深青色圆角板 + 顶部高光 + 两端圆点 */
function drawPlatform(ctx: CanvasRenderingContext2D, rect: Rect): void {
  const { x, y, w, h } = rect;
  if (w <= 0 || h <= 0) return;
  const r = Math.min(5, h / 2, w / 2);
  ctx.save();
  ctx.shadowColor = 'rgba(31, 122, 112, 0.35)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  fillRoundedRect(ctx, x, y, w, h, r, COLORS.teal);
  ctx.restore();

  // 顶部高光 / 底部暗边（裁剪在圆角内）
  ctx.save();
  roundedRectPath(ctx, x, y, w, h, r);
  ctx.clip();
  const topH = Math.min(2.5, h * 0.28);
  const botH = Math.min(3, h * 0.3);
  ctx.fillStyle = COLORS.tealLight;
  ctx.fillRect(x, y, w, topH);
  ctx.fillStyle = COLORS.tealDeep;
  ctx.fillRect(x, y + h - botH, w, botH);
  ctx.restore();

  // 两端小圆点
  if (w >= 22) {
    const dotR = Math.min(2, h * 0.16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.arc(x + 7, y + h / 2, dotR, 0, Math.PI * 2);
    ctx.arc(x + w - 7, y + h / 2, dotR, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** 分身的淡虚线轨迹：把 frames 每隔几帧连成线 */
function drawGhostTrail(ctx: CanvasRenderingContext2D, ghost: Ghost): void {
  const frames = ghost.frames;
  if (!frames || frames.length < 2) return;
  const step = 6; // 0.1s 采样一次
  ctx.save();
  ctx.beginPath();
  let started = false;
  for (let i = 0; i < frames.length; i += step) {
    const f = frames[i];
    if (!started) {
      ctx.moveTo(f.x, f.y);
      started = true;
    } else {
      ctx.lineTo(f.x, f.y);
    }
  }
  const last = frames[frames.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.strokeStyle = 'rgba(91, 141, 239, 0.34)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([3, 5]);
  ctx.stroke();
  ctx.restore();
}

/** 取分身在当前 tick 的帧（越界停在最后一帧；frames 为空时退回 final） */
function ghostFrameAt(ghost: Ghost, tick: number): GhostFrame {
  const frames = ghost.frames;
  if (frames && frames.length > 0) {
    const idx = Math.max(0, Math.min(tick, frames.length - 1));
    const f = frames[idx];
    if (f) return f;
  }
  return ghost.final;
}

/** 分身：半透明蓝豆子 + 头顶白色圆形序号徽章 */
function drawGhost(ctx: CanvasRenderingContext2D, ghost: Ghost, tick: number): void {
  const frame = ghostFrameAt(ghost, tick);
  const active = ghost.frames.length > 0 && tick < ghost.frames.length;

  drawBean(ctx, {
    cx: frame.x,
    footY: frame.y,
    w: GHOST_W,
    h: GHOST_H,
    fill: 'rgba(91, 141, 239, 0.55)',
    facing: frame.facing,
    eyes: 'open',
    eyeColor: 'rgba(255, 255, 255, 0.92)',
    pupilColor: 'rgba(43, 76, 155, 0.85)',
    outline: { color: 'rgba(255, 255, 255, 0.55)', width: 1.25 },
    highlight: true,
    glow: active ? 'rgba(91, 141, 239, 0.75)' : null,
  });

  // 头顶序号徽章（靠近场地顶部时夹在场地内，避免被裁掉）
  const bx = frame.x;
  const by = Math.max(10, frame.y - GHOST_H - 5);
  const br = 8.5;
  ctx.save();
  ctx.shadowColor = 'rgba(43, 45, 66, 0.28)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1.5;
  ctx.beginPath();
  ctx.arc(bx, by, br, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(bx, by, br, 0, Math.PI * 2);
  ctx.strokeStyle = COLORS.ghost;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const label = String(ghost.id);
  drawText(ctx, label, bx, by + 0.6, {
    size: label.length >= 2 ? 9.5 : 11.5,
    weight: 800,
    color: COLORS.ghostInk,
  });
}

/** 玩家：深色豆子 + 朝向 facing 的两只白眼；死亡叉叉眼、超时闭眼 */
function drawPlayer(ctx: CanvasRenderingContext2D, sim: SimState): void {
  const p = sim.player;
  // 脚下投影
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + 1, PLAYER_W * 0.5, 2.6, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(43, 45, 66, 0.15)';
  ctx.fill();
  ctx.restore();

  const eyes = sim.status === 'dead' ? 'dead' : sim.status === 'timeout' ? 'closed' : 'open';
  drawBean(ctx, {
    cx: p.x,
    footY: p.y,
    w: PLAYER_W,
    h: PLAYER_H,
    fill: COLORS.inkDark,
    facing: p.facing,
    eyes,
    eyeColor: '#FFFFFF',
    pupilColor: COLORS.inkDark,
    highlight: true,
    glow: sim.status === 'won' ? 'rgba(255, 183, 3, 0.85)' : null,
  });
}

// ---------------------------------------------------------------------------
// 控制区（y 560–640）
// ---------------------------------------------------------------------------

function drawControls(ctx: CanvasRenderingContext2D): void {
  drawButton(ctx, BUTTONS.left, { variant: 'ink', radius: 18, icon: 'left' });
  drawButton(ctx, BUTTONS.right, { variant: 'ink', radius: 18, icon: 'right' });
  drawButton(ctx, BUTTONS.freeze, {
    variant: 'ink',
    radius: 18,
    fontSize: 18,
    fontWeight: 800,
    accent: COLORS.amber,
  });
  drawButton(ctx, BUTTONS.jump, { variant: 'ink', radius: 18, fontSize: 26, fontWeight: 800 });
}

// ---------------------------------------------------------------------------
// 闪光反馈
// ---------------------------------------------------------------------------

/** p ∈ [0,1]：定格/死亡反馈已进行的比例（FLASH_TICKS 时长内从 0 到 1） */
function drawFlashOverlay(ctx: CanvasRenderingContext2D, view: GameView, p: number): void {
  const fade = 1 - p;
  if (view.flash === 'ghost') {
    // 全屏淡蓝闪光
    ctx.save();
    ctx.fillStyle = `rgba(91, 141, 239, ${0.16 * fade})`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.restore();

    // 扩散圆环：以刚留下的分身位置为圆心（取最新分身当前帧）
    const sim = view.sim;
    let cx = FIELD_X + FIELD_W / 2;
    let cy = FIELD_Y + FIELD_H / 2;
    if (sim && sim.ghosts.length > 0) {
      const newest = sim.ghosts[sim.ghosts.length - 1];
      const f = ghostFrameAt(newest, sim.tick);
      cx = FIELD_X + f.x;
      cy = FIELD_Y + f.y - GHOST_H / 2;
    }

    ctx.save();
    roundedRectPath(ctx, FIELD_X, FIELD_Y, FIELD_W, FIELD_H, 10);
    ctx.clip();
    const ease = 1 - Math.pow(1 - p, 2);

    // 中心亮斑
    const coreR = 18 + ease * 74;
    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
    core.addColorStop(0, `rgba(255, 255, 255, ${0.55 * fade})`);
    core.addColorStop(0.5, `rgba(130, 176, 255, ${0.45 * fade})`);
    core.addColorStop(1, 'rgba(91, 141, 239, 0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
    ctx.fill();

    // 两道扩散环
    for (let i = 0; i < 2; i++) {
      const rp = clamp01(p * 1.15 - i * 0.18);
      if (rp <= 0) continue;
      const rr = 10 + (1 - Math.pow(1 - rp, 2)) * (124 - i * 30);
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(91, 141, 239, ${(1 - rp) * (i === 0 ? 0.85 : 0.5)})`;
      ctx.lineWidth = (i === 0 ? 5 : 3) * (1 - rp) + 1;
      ctx.stroke();
    }
    ctx.restore();
  } else if (view.flash === 'dead') {
    // 红色暗角
    const strength = 0.62 + 0.38 * fade; // 刚开始最浓，随后略微回落
    const g = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, 96, VIEW_W / 2, VIEW_H / 2, 400);
    g.addColorStop(0, 'rgba(230, 57, 70, 0)');
    g.addColorStop(0.42, `rgba(230, 57, 70, ${0.18 * strength})`);
    g.addColorStop(1, `rgba(190, 24, 38, ${0.84 * strength})`);
    ctx.save();
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = `rgba(230, 57, 70, ${0.05 * strength})`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.restore();
  }
}
