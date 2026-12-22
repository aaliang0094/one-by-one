/**
 * 全局常量：画布、网格、物理、机关尺寸。
 * 所有单位：长度 px，速度 px/s，时间 s（tick 用整数）。
 * 修改任何数值前请先看 docs/DEV.md 的「数值与物理常量」一节，并同步更新关卡验证脚本。
 */

// ---- 逻辑画布（竖屏 9:16） ----
export const VIEW_W = 360;
export const VIEW_H = 640;

// ---- 网格与关卡区域 ----
export const TILE = 32;
export const GRID_W = 11;
export const GRID_H = 15;
/** 关卡区域在逻辑画布中的左上角与尺寸（352 x 480） */
export const FIELD_X = 4;
export const FIELD_Y = 80;
export const FIELD_W = GRID_W * TILE;
export const FIELD_H = GRID_H * TILE;

// ---- 固定步长 ----
export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

// ---- 玩家物理 ----
export const PLAYER_W = 20;
export const PLAYER_H = 28;
/** 水平移动速度（px/s） */
export const WALK_SPEED = 128;
/** 重力加速度（px/s²） */
export const GRAVITY = 2000;
/** 起跳初速度（px/s）。离散积分下最大跳跃高度约 76.5px ≈ 2.39 格，水平跳距约 73px ≈ 2.28 格 */
export const JUMP_SPEED = 570;
export const MAX_FALL_SPEED = 900;
/** 离开地面后仍可起跳的宽限 tick 数 */
export const COYOTE_TICKS = 5;
/** 提前按跳的缓冲 tick 数 */
export const JUMP_BUFFER_TICKS = 6;

// ---- 幽灵（分身） ----
export const GHOST_W = PLAYER_W;
export const GHOST_H = PLAYER_H;

// ---- 机关 ----
/** 尖刺 hitbox 在瓦片内左右各内缩 px */
export const SPIKE_INSET_X = 4;
/** 尖刺 hitbox 顶部位于瓦片高度的 40% 处 */
export const SPIKE_TOP_RATIO = 0.4;
/** 压力板感应区占瓦片底部 25% 高度 */
export const PLATE_H_RATIO = 0.25;
/** 移动平台默认高度（单位：格） */
export const DEFAULT_PLATFORM_H = 0.5;

// ---- 过渡节奏（游戏层使用，单位 tick） ----
/** 留下分身 / 死亡后的定格反馈时长，之后自动开始下一遍 */
export const FLASH_TICKS = 24;
