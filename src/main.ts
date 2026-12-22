/**
 * Web 入口（Agent B）。
 * 装配 adapter / renderer / game，绑定键盘与画布指针（多点触控）输入，
 * 以 requestAnimationFrame + 固定步长累加器驱动状态机与渲染。
 * 约定见 docs/DEV.md 第 10 节。
 */
import './style.css';
import { DT, VIEW_H, VIEW_W } from './core/constants';
import { createGame, type GameEvent } from './game/game';
import { createWebAdapter } from './platform/web';
import { createRenderer } from './render/renderer';
import { createAudio, type SfxName } from './audio/audio';
import { LEVELS } from '../levels/index';
import {
  BUTTONS,
  MENU_LEVEL_BUTTONS,
  MENU_START_BUTTON,
  RESULT_BUTTONS,
  hitTest,
  muteButtonFor,
} from './ui/layout';
import type { UiButton } from './ui/layout';

// ---------------------------------------------------------------------------
// 装配
// ---------------------------------------------------------------------------

const canvasEl = document.getElementById('game');
if (!(canvasEl instanceof HTMLCanvasElement)) {
  throw new Error('页面缺少 #game <canvas>');
}
const canvas: HTMLCanvasElement = canvasEl;

const adapter = createWebAdapter();
const renderer = createRenderer(canvas, adapter);
const game = createGame(adapter, LEVELS);
const audio = createAudio({
  storageGet: (key) => adapter.storageGet(key),
  storageSet: (key, value) => adapter.storageSet(key, value),
});
audio.setScene('menu');
renderer.setMuted(audio.isMuted());

/** 游戏事件 → 音效 */
const SFX_BY_EVENT: Record<GameEvent, SfxName> = {
  ui: 'click',
  jump: 'jump',
  land: 'land',
  freeze: 'freeze',
  death: 'death',
  timeout: 'timeout',
  win: 'win',
};

/** 切换静音（按钮 / M 键共用） */
function toggleMute(): void {
  const muted = audio.toggleMuted();
  renderer.setMuted(muted);
}

/** 帧间隔上限（秒）：避免切后台恢复后一次性补太多 tick */
const MAX_FRAME_DT = 0.1;

// ---------------------------------------------------------------------------
// 输入状态
// ---------------------------------------------------------------------------

/** 当前按住的左 / 右方向键码（同一方向可能同时按住多个键） */
const keysLeft = new Set<string>();
const keysRight = new Set<string>();

/** pointerId → 按下的按钮 id（支持多点触控：按住与释放一一对应） */
const pointerButtons = new Map<number, string>();

/** 把左右移动状态同步给状态机：键盘或指针任一按住即视为按住 */
function syncMoveLeft(): void {
  let ptr = false;
  for (const id of pointerButtons.values()) {
    if (id === 'left') {
      ptr = true;
      break;
    }
  }
  game.dispatch({ type: 'move-left', down: keysLeft.size > 0 || ptr });
}

function syncMoveRight(): void {
  let ptr = false;
  for (const id of pointerButtons.values()) {
    if (id === 'right') {
      ptr = true;
      break;
    }
  }
  game.dispatch({ type: 'move-right', down: keysRight.size > 0 || ptr });
}

/** 释放全部输入（失焦 / 页面隐藏时避免“卡键”） */
function releaseAllInputs(): void {
  keysLeft.clear();
  keysRight.clear();
  pointerButtons.clear();
  syncMoveLeft();
  syncMoveRight();
}

// ---------------------------------------------------------------------------
// 键盘
// ---------------------------------------------------------------------------

const LEFT_CODES = new Set(['ArrowLeft', 'KeyA']);
const RIGHT_CODES = new Set(['ArrowRight', 'KeyD']);
const JUMP_CODES = new Set(['Space', 'ArrowUp', 'KeyW']);
const FREEZE_CODES = new Set(['KeyS', 'ShiftLeft', 'ShiftRight', 'KeyF']);
/** 需要阻止浏览器默认行为的键（方向键 / 空格会滚动页面） */
const PREVENT_CODES = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space']);

window.addEventListener('keydown', (e) => {
  // 带 Ctrl / Cmd / Alt 的组合键（如刷新）交还给浏览器
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  audio.unlock(); // 首次按键手势解锁音频

  const code = e.code;
  if (PREVENT_CODES.has(code)) e.preventDefault();

  if (LEFT_CODES.has(code)) {
    if (!keysLeft.has(code)) {
      keysLeft.add(code);
      syncMoveLeft();
    }
    return;
  }
  if (RIGHT_CODES.has(code)) {
    if (!keysRight.has(code)) {
      keysRight.add(code);
      syncMoveRight();
    }
    return;
  }

  // 以下动作均为边沿触发：忽略长按 repeat
  if (e.repeat) return;

  if (code === 'KeyM') {
    toggleMute();
    return;
  }

  if (JUMP_CODES.has(code)) {
    game.dispatch({ type: 'jump' });
  } else if (FREEZE_CODES.has(code)) {
    game.dispatch({ type: 'freeze' });
  } else if (code === 'KeyR') {
    game.dispatch({ type: 'restart' });
  } else if (code === 'Escape') {
    game.dispatch({ type: 'back' });
  } else if (code === 'Enter' || code === 'NumpadEnter') {
    const screen = game.getView().screen;
    if (screen === 'menu') {
      game.dispatch({ type: 'start' });
    } else if (screen === 'levelClear') {
      game.dispatch({ type: 'next' });
    }
  }
});

window.addEventListener('keyup', (e) => {
  const code = e.code;
  if (LEFT_CODES.has(code)) {
    if (keysLeft.delete(code)) syncMoveLeft();
  } else if (RIGHT_CODES.has(code)) {
    if (keysRight.delete(code)) syncMoveRight();
  }
});

window.addEventListener('blur', releaseAllInputs);

// ---------------------------------------------------------------------------
// 指针 / 触屏
// ---------------------------------------------------------------------------

/** 游玩屏幕可点击的按钮（顺序即命中优先级） */
const PLAYING_BUTTONS: UiButton[] = [
  BUTTONS.back,
  BUTTONS.restart,
  BUTTONS.left,
  BUTTONS.right,
  BUTTONS.jump,
  BUTTONS.freeze,
];

/** 客户端坐标 → 逻辑坐标（360 x 640）；画布尺寸异常时返回 null */
function toLogical(e: PointerEvent): { x: number; y: number } | null {
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return {
    x: ((e.clientX - rect.left) * VIEW_W) / rect.width,
    y: ((e.clientY - rect.top) * VIEW_H) / rect.height,
  };
}

function onPointerDown(e: PointerEvent): void {
  // 鼠标只响应左键；触摸 / 触控笔全部响应
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  audio.unlock(); // 首次点击/触摸手势解锁音频

  const pos = toLogical(e);
  if (!pos) return;

  const screen = game.getView().screen;

  // 静音按钮：所有画面通用，优先命中
  if (hitTest(muteButtonFor(screen), pos.x, pos.y)) {
    pointerButtons.set(e.pointerId, 'mute');
    toggleMute();
    return;
  }

  if (screen === 'menu') {
    for (let i = 0; i < MENU_LEVEL_BUTTONS.length; i++) {
      const b = MENU_LEVEL_BUTTONS[i];
      if (hitTest(b, pos.x, pos.y)) {
        pointerButtons.set(e.pointerId, b.id);
        game.dispatch({ type: 'select-level', index: i });
        return;
      }
    }
    if (hitTest(MENU_START_BUTTON, pos.x, pos.y)) {
      pointerButtons.set(e.pointerId, MENU_START_BUTTON.id);
      game.dispatch({ type: 'start' });
    }
    return;
  }

  if (screen === 'playing') {
    for (const b of PLAYING_BUTTONS) {
      if (!hitTest(b, pos.x, pos.y)) continue;
      pointerButtons.set(e.pointerId, b.id);
      switch (b.id) {
        case 'back':
          game.dispatch({ type: 'back' });
          break;
        case 'restart':
          game.dispatch({ type: 'restart' });
          break;
        case 'left':
          syncMoveLeft();
          break;
        case 'right':
          syncMoveRight();
          break;
        case 'jump':
          game.dispatch({ type: 'jump' });
          break;
        case 'freeze':
          game.dispatch({ type: 'freeze' });
          break;
      }
      return;
    }
    return;
  }

  if (screen === 'levelClear') {
    if (hitTest(RESULT_BUTTONS.next, pos.x, pos.y)) {
      pointerButtons.set(e.pointerId, RESULT_BUTTONS.next.id);
      game.dispatch({ type: 'next' });
    } else if (hitTest(RESULT_BUTTONS.retry, pos.x, pos.y)) {
      pointerButtons.set(e.pointerId, RESULT_BUTTONS.retry.id);
      game.dispatch({ type: 'retry' });
    }
  }
}

/** 指针抬起 / 取消 / 离开画布：释放该指针按住的按钮（左/右移动据此松开） */
function onPointerEnd(e: PointerEvent): void {
  if (!pointerButtons.delete(e.pointerId)) return;
  syncMoveLeft();
  syncMoveRight();
}

canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
canvas.addEventListener('pointerup', onPointerEnd);
canvas.addEventListener('pointercancel', onPointerEnd);
canvas.addEventListener('pointerleave', onPointerEnd);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------------------------------------------------------------------
// 主循环：requestAnimationFrame + 固定步长累加器
// ---------------------------------------------------------------------------

let lastTime: number | null = null;
let accumulator = 0;

function frame(now: number): void {
  if (lastTime === null) lastTime = now;
  let dt = (now - lastTime) / 1000;
  lastTime = now;
  if (!(dt > 0)) dt = 0; // 首帧 / 时钟回退
  if (dt > MAX_FRAME_DT) dt = MAX_FRAME_DT;

  accumulator += dt;
  while (accumulator >= DT) {
    game.step();
    accumulator -= DT;
  }

  const view = game.getView();
  for (const ev of game.drainEvents()) {
    audio.play(SFX_BY_EVENT[ev]);
  }
  audio.setScene(view.screen === 'menu' ? 'menu' : 'game');
  renderer.render(view);
  requestAnimationFrame(frame);
}

// 切到后台再回来时不补帧，并释放可能残留的按住状态
adapter.onHide(() => {
  releaseAllInputs();
  lastTime = null;
  audio.onHide();
});
adapter.onShow(() => {
  lastTime = null;
  audio.onShow();
});

requestAnimationFrame(frame);
