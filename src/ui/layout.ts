/**
 * UI 布局契约：逻辑坐标（360 x 640）下的按钮矩形。
 * 渲染器按这些矩形绘制按钮；main.ts 按同样的矩形做点击命中测试。
 * 两边必须引用本文件，不要各写一份坐标。
 */
import { FIELD_X, FIELD_Y, FIELD_W, FIELD_H, VIEW_W, VIEW_H } from '../core/constants';
import type { Screen } from '../core/types';

export interface UiButton {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const BUTTONS: Record<'left' | 'right' | 'freeze' | 'jump' | 'restart' | 'back', UiButton> = {
  back: { id: 'back', label: '返回', x: 12, y: 16, w: 64, h: 40 },
  restart: { id: 'restart', label: '重开', x: 284, y: 16, w: 64, h: 40 },
  left: { id: 'left', label: '◀', x: 16, y: 564, w: 72, h: 72 },
  right: { id: 'right', label: '▶', x: 96, y: 564, w: 72, h: 72 },
  freeze: { id: 'freeze', label: '定格', x: 180, y: 564, w: 64, h: 72 },
  jump: { id: 'jump', label: '跳', x: 272, y: 564, w: 72, h: 72 },
};

export type ButtonId = keyof typeof BUTTONS;

/** 菜单页：关卡选择按钮（当前 3 关，居中排布：x = 100 / 156 / 212）与开始按钮 */
export const MENU_LEVEL_BUTTONS: UiButton[] = Array.from({ length: 3 }, (_, i) => ({
  id: `level-${i}`,
  label: `${i + 1}`,
  x: 100 + i * 56,
  y: 300,
  w: 48,
  h: 48,
}));

export const MENU_START_BUTTON: UiButton = {
  id: 'start',
  label: '开始游戏',
  x: 90,
  y: 390,
  w: 180,
  h: 56,
};

/** 结算页按钮 */
export const RESULT_BUTTONS: { next: UiButton; retry: UiButton } = {
  next: { id: 'next', label: '下一关', x: 36, y: 486, w: 134, h: 52 },
  retry: { id: 'retry', label: '再试一次', x: 190, y: 486, w: 134, h: 52 },
};

/** 静音按钮：菜单画面在右上角；游玩 / 结算画面在第二行右侧（计时条右端） */
export const MUTE_BUTTON_MENU: UiButton = { id: 'mute', label: '音效', x: 314, y: 10, w: 32, h: 32 };
export const MUTE_BUTTON_GAME: UiButton = { id: 'mute', label: '音效', x: 316, y: 50, w: 28, h: 28 };

/** 按画面取静音按钮矩形（渲染与点击命中测试共用） */
export function muteButtonFor(screen: Screen): UiButton {
  return screen === 'menu' ? MUTE_BUTTON_MENU : MUTE_BUTTON_GAME;
}

/** 命中测试：点 (px, py) 是否在按钮内（逻辑坐标） */
export function hitTest(b: UiButton, px: number, py: number): boolean {
  return px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h;
}

/** 关卡区域（逻辑坐标） */
export const FIELD_RECT = { x: FIELD_X, y: FIELD_Y, w: FIELD_W, h: FIELD_H };

export const VIEW_RECT = { x: 0, y: 0, w: VIEW_W, h: VIEW_H };
