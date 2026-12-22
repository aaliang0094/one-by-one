/**
 * 共享类型契约（core / game / render / levels 全部依赖本文件）。
 * 本文件由脚手架预先生成，各 Agent 不要修改字段名与语义；确需新增字段请在交付说明里注明。
 */

export type Facing = 1 | -1;

/** 每个逻辑 tick 的输入（由 game 层采样后传给 sim） */
export interface InputFrame {
  left: boolean;
  right: boolean;
  /** 本 tick 是否“刚按下”跳跃（边沿触发，只在按下那一 tick 为 true） */
  jump: boolean;
}

/** 像素矩形，左上角 + 宽高 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 瓦片坐标（整数，y 向下） */
export interface TilePos {
  x: number;
  y: number;
}

// ---------------------------------------------------------------------------
// 关卡定义（levels/*.json）
// ---------------------------------------------------------------------------

/**
 * 压力板：占据瓦片 [x, x+w) × [y, y+1)。
 * 感应区为底部 PLATE_H_RATIO 高度；任意“身体”（当前玩家或分身）的脚部小矩形与之重叠即视为压住。
 */
export interface PlateDef {
  id: string;
  x: number;
  y: number;
  w: number;
  /** 被压住时打开的门 id 列表 */
  targets: string[];
}

/** 门：瓦片矩形；关闭时为实心，打开（任一关联压力板被压住）时不可碰撞 */
export interface DoorDef {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 移动平台（单向平台：只能从上方踩住）。
 * 位置 = 基础矩形 + 沿 axis 的偏移：
 *   offset = distance * TILE * (0.5 - 0.5 * cos(2π * (t / period + phase)))
 * 其中 t 为“当前这一遍”的已进行秒数（tick * DT），phase 默认 0。
 */
export interface PlatformDef {
  id: string;
  x: number;
  y: number;
  w: number;
  /** 默认 DEFAULT_PLATFORM_H（单位：格） */
  h?: number;
  axis: 'x' | 'y';
  /** 振幅（单位：格） */
  distance: number;
  /** 周期（秒） */
  period: number;
  /** 0..1，默认 0 */
  phase?: number;
}

export interface LevelDef {
  /** 关卡 id，例如 "1-1" */
  id: string;
  /** 中文关卡名 */
  name: string;
  /** 最少自己数（拿三星的 bodyCount 上限） */
  par: number;
  /** 每一遍的限时（秒） */
  timeLimit: number;
  /** 瓦片列数（= GRID_W = 11） */
  width: number;
  /** 瓦片行数（= GRID_H = 15） */
  height: number;
  /**
   * height 行字符串，每行 width 个字符：
   *   '#' 实心方块  '.' 空  '^' 尖刺（hitbox 见 constants）
   */
  tiles: string[];
  /** 玩家出生格：脚底中心位于该格底部中心，即 (x+0.5)*TILE, (y+1)*TILE */
  spawn: TilePos;
  /** 终点矩形（瓦片坐标）；当前玩家 AABB 与之重叠即过关 */
  exit: { x: number; y: number; w: number; h: number };
  plates?: PlateDef[];
  doors?: DoorDef[];
  platforms?: PlatformDef[];
}

// ---------------------------------------------------------------------------
// 模拟状态
// ---------------------------------------------------------------------------

export type SimStatus = 'running' | 'dead' | 'timeout' | 'won';

export interface PlayerState {
  /** 脚底中心 x（px） */
  x: number;
  /** 脚底中心 y（px） */
  y: number;
  vx: number;
  vy: number;
  facing: Facing;
  grounded: boolean;
  /** 当前站着的移动平台 id（用于随平台移动），否则 null */
  onPlatformId: string | null;
  /** 剩余土狼时间（tick） */
  coyote: number;
  /** 剩余跳跃缓冲（tick） */
  jumpBuffer: number;
}

export interface GhostFrame {
  x: number;
  y: number;
  facing: Facing;
}

/** 已定格的分身。frames[t] = 该遍第 t tick 时的脚底中心位置；t 超出后停在 final */
export interface Ghost {
  /** 从 1 开始，按留下顺序编号 */
  id: number;
  frames: GhostFrame[];
  final: GhostFrame;
}

export interface SimState {
  /** 当前这一遍已经过的 tick 数（从 0 开始） */
  tick: number;
  status: SimStatus;
  player: PlayerState;
  /** 已定格的分身（只读，sim 不得修改） */
  ghosts: Ghost[];
  /** 本 tick 各压力板是否被压住 */
  platesPressed: Record<string, boolean>;
  /** 本 tick 各门是否打开 */
  doorsOpen: Record<string, boolean>;
  /** 本 tick 各移动平台的像素矩形（已含运动偏移） */
  platforms: Record<string, Rect>;
  /** 终点像素矩形 */
  exitRect: Rect;
}

// ---------------------------------------------------------------------------
// 游戏层视图（传给渲染器）
// ---------------------------------------------------------------------------

export type Screen = 'menu' | 'playing' | 'levelClear';

export interface LevelResult {
  levelId: string;
  /** 通关一共用了几个自己（含最后过关的那一遍） */
  bodyCount: number;
  par: number;
  stars: 1 | 2 | 3;
  /** 称号：孤勇者 / 最佳拍档 / 摇人高手 / 人海战术 */
  title: string;
  isNewBest: boolean;
}

export interface GameView {
  screen: Screen;
  levels: LevelDef[];
  levelIndex: number;
  /** levelId -> 历史最少自己数 */
  best: Record<string, number>;
  /** 以下字段在 playing / levelClear 时有效，menu 时为 null */
  sim: SimState | null;
  level: LevelDef | null;
  /** 当前是第几个自己（= ghosts.length + 1；过渡定格期间表示即将开始的那一遍） */
  attempt: number;
  /** 当前这一遍剩余秒数（>= 0） */
  remaining: number;
  /** 短暂反馈：'ghost' 刚留下分身；'dead' 刚死亡/超时；'none' 正常 */
  flash: 'none' | 'ghost' | 'dead';
  /** levelClear 时有效 */
  result: LevelResult | null;
}
