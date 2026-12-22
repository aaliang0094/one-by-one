# 《兄弟助我》开发文档（DEV）

> 版本：v0.6（H5 MVP，3 关，音效与音乐） · 更新：2026-12-22
> 本文档是脚手架契约，也是多 Agent 协同开发的唯一事实来源。所有实现必须遵守这里的类型、数值与接口；确需偏离时先在交付说明中写明。

---

## 1. 项目概述

**《兄弟助我》（Brothers, Help Me）**：竖屏单屏、单指操作的解谜平台小游戏。每死一次就多一个“兄弟”（分身）来帮你。

- 每关每一遍限时 `timeLimit` 秒（8–12 秒）。
- 这一遍里无论**死亡、超时，还是主动按「定格」**，这一遍的操作都会被录下来；下一遍开始时，它变成一只**分身（幽灵）**，从起点同步重演，并永久留在场上。
- 分身是实体：可以踩在它头上（单向平台），它能压住压力板、触发开关。分身不受尖刺/深坑影响。
- 终点只有“现在的你”能进。**用最少的“自己”过关**是核心评分轴（`par` = 最少自己数）。
- 情绪点：**失败不是重来，失败是你留下的第 N 个自己**（“这关我摇了 5 个自己才过”）。

### 已确认决策

| 项 | 决策 |
|---|---|
| 发布主体 | 个人开发者，纯 IAA（广告）变现 |
| 节奏 | 先 H5 原型验证 → 再分别打包微信小游戏、抖音小游戏 |
| 技术路线 | 纯 TypeScript + Canvas 2D + 平台适配层（零引擎），Vite 构建，Vitest 测试 |

### 本次 MVP 范围

- 3 个关卡：`1-1 人梯`（par 2）、`1-2 填坑`（par 3）、`1-3 五子登科`（par 5）
- 机关：实心方块、尖刺、压力板、门、移动平台（单向）
- 流程：菜单（选关）→ 游玩 → 过关结算 → 下一关 / 再试一次；本地存档最佳“自己数”
- 输入：键盘 + 触屏虚拟按键
- 音效与背景音乐：Web Audio 程序化合成（零音频文件），静音按钮 + M 键
- 不在本次范围：战绩卡、每日同题、微信/抖音适配、关卡编辑器

---

## 2. 目录结构与模块职责

```
/home/aliang/my_idea/game/
├── package.json / tsconfig.json / vite.config.ts / vitest.config.ts / index.html
├── docs/DEV.md                     # 本文档
├── src/
│   ├── core/                       # 平台无关，纯逻辑，确定性
│   │   ├── constants.ts            # [脚手架] 画布/网格/物理常量
│   │   ├── types.ts                # [脚手架] 共享类型契约
│   │   ├── sim.ts                  # [Agent A] 确定性模拟
│   │   ├── recorder.ts             # [Agent A] 一遍的录制与定格
│   │   ├── scoring.ts              # [Agent A] 星级与称号
│   │   └── level.ts                # [Agent A] 关卡校验/解析
│   ├── game/
│   │   └── game.ts                 # [Agent B] 游戏状态机（菜单/游玩/结算/定格过渡）
│   ├── platform/
│   │   ├── adapter.ts              # [脚手架] 平台适配接口
│   │   └── web.ts                  # [Agent B] Web 实现
│   ├── audio/
│   │   ├── music.ts                # 程序化背景音乐循环（八音盒风格，纯数据）
│   │   ├── sfx.ts                  # 音效合成规格（click/jump/land/freeze/death/timeout/win）
│   │   └── audio.ts                # 音频引擎：懒创建、手势解锁、音乐排程、静音持久化
│   ├── render/
│   │   ├── renderer.ts             # [Agent C] Canvas 2D 渲染（菜单/游玩/结算全部画面）
│   │   └── mute.ts                 # 静音按钮绘制
│   ├── ui/
│   │   ├── layout.ts               # [脚手架] 按钮矩形契约（渲染与命中测试共用）
│   │   └── ...                     # [Agent C] 可选的绘制辅助
│   ├── main.ts                     # [Agent B] 入口：输入、RAF 循环、装配
│   └── style.css                   # [Agent B] 页面样式
├── levels/
│   ├── 01.json、02.json、03.json   # [Agent D] 关卡数据（1-1 人梯、1-2 填坑、1-3 五子登科）
│   ├── index.ts                    # [Agent D] 导出 LEVELS: LevelDef[]
│   └── solutions.json              # [Agent D] 每关可复现解法脚本
├── tools/
│   └── validate-levels.ts          # [Agent D] 校验格式 + 回放解法脚本
└── tests/
    ├── core.test.ts                # [Agent A]
    ├── levels.test.ts              # [Agent D]
    └── audio.test.ts               # 音频模块（FakeAudioContext）
```

**依赖方向**：`core` ← `game` ← `main`；`core/types` + `ui/layout` + `platform/adapter` ← `render`。`core` 不得 import 任何 DOM / 平台 / 渲染代码。

**文件所有权**：每个 Agent 只改自己名下的文件；脚手架文件（constants/types/adapter/layout/配置）不要改。发现契约有问题，在交付说明里提出，由集成方统一修改。

---

## 3. 坐标系与几何约定

- 逻辑画布 `VIEW_W × VIEW_H = 360 × 640`，竖屏。关卡区域在画布中的位置：`FIELD_X=4, FIELD_Y=80`，尺寸 `352 × 480`（`11 × 15` 格，`TILE=32`）。
- 瓦片坐标 `(x, y)`，x 向右，y 向下，整数。瓦片像素矩形：`{ x: x*TILE, y: y*TILE, w: TILE, h: TILE }`。
- 玩家位置 `(x, y)` 表示**脚底中心**。玩家 AABB：`{ x: px - PLAYER_W/2, y: py - PLAYER_H, w: PLAYER_W, h: PLAYER_H }`，`PLAYER_W=20, PLAYER_H=28`。
- 实体像素坐标 = 画布逻辑坐标（渲染器直接用，不需要相机）。`core` 不关心 `FIELD_X/FIELD_Y`，只使用以关卡左上角为原点的像素坐标。

### 实体几何

| 实体 | 像素几何 |
|---|---|
| 实心 `#` | 瓦片整格 |
| 尖刺 `^` | hitbox：`{ x: tx*TILE + SPIKE_INSET_X, y: ty*TILE + TILE*SPIKE_TOP_RATIO, w: TILE - 2*SPIKE_INSET_X, h: TILE*(1 - SPIKE_TOP_RATIO) }`，即 `(tx*32+4, ty*32+12.8, 24, 19.2)` |
| 压力板 | 占据瓦片 `[x, x+w) × [y, y+1)`；感应区是底部 `PLATE_H_RATIO=0.25` 高度：`{ x: x*TILE, y: (y+1)*TILE - 8, w: w*TILE, h: 8 }`。任意“身体”的脚部小矩形 `{ x: bx - PLAYER_W/2, y: by - 4, w: PLAYER_W, h: 4 }` 与感应区重叠即压住（身体 = 当前玩家或某个分身在当前 tick 的帧） |
| 门 | 瓦片矩形 `[x, x+w) × [y, y+h)`；关闭时实心；打开条件：`platesPressed[p] === true` 的任意压力板 `p.targets` 包含该门 id |
| 移动平台 | 基础矩形 `{ x: x*TILE, y: y*TILE, w: w*TILE, h: (h ?? 0.5)*TILE }`，加上偏移：`offset = distance*TILE*(0.5 - 0.5*cos(2π*(t/period + (phase ?? 0))))`，`t = tick * DT`；`axis==='x'` 加在 x 上，`'y'` 加在 y 上。**单向平台**：只能从上方踩住 |
| 终点 | 瓦片矩形 `[x, x+w) × [y, y+h)`，当前玩家 AABB 与之重叠即过关 |
| 分身（幽灵） | 位置取 `getGhostFrame(ghost, tick)`，矩形 `{ x: f.x - GHOST_W/2, y: f.y - GHOST_H, w: GHOST_W, h: GHOST_H }`，`GHOST_W=20, GHOST_H=28`。**单向平台**：只能从上方踩住，可从下方和侧面穿过；不受尖刺/深坑影响；不阻挡其他分身 |

AABB 重叠判定统一用严格不等式：`a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y`。

---

## 4. 数值与物理常量（`src/core/constants.ts`）

| 常量 | 值 | 说明 |
|---|---|---|
| `TICK_RATE` / `DT` | 60 / 1/60 | 固定逻辑步长 |
| `WALK_SPEED` | 128 px/s | 水平速度（瞬时达到，无加速度） |
| `GRAVITY` | 2000 px/s² | |
| `JUMP_SPEED` | 570 px/s | 起跳初速度 |
| `MAX_FALL_SPEED` | 900 px/s | |
| `COYOTE_TICKS` | 5 | 离开地面后仍可起跳的宽限（按第 5 节第 8 步的实现，实际可起跳窗口为离开地面后的 4 个 tick） |
| `JUMP_BUFFER_TICKS` | 6 | 提前按跳的缓冲 |
| `FLASH_TICKS` | 24 | 留下分身/死亡后的定格反馈（游戏层用，sim 不用） |

**由常量推出的参考值（关卡设计必须遵守）**：

- 离散积分（`vy += GRAVITY*DT; y += vy*DT`）下单次跳跃最大高度 ≈ **76.5 px ≈ 2.39 格**：上不了 3 格高台，能上 2 格高台。
- 单次跳跃水平距离 ≈ **73 px ≈ 2.28 格**：能跨 2 格宽缺口，跨不了 3 格。
- 站在分身上时脚底抬高 `PLAYER_H = 28 px = 0.875 格`；从分身头顶起跳可达 `0.875 + 2.39 = 3.27 格`。
- 两个分身叠起来（第二只站在第一只头上）后脚底在 `1.75 格`，再跳可达 `1.75 + 2.39 = 4.14 格`。
- 掉落判定：玩家整体掉出关卡底部 `player.y - PLAYER_H > height*TILE` 即死亡；分身的录制坐标会被夹在关卡范围内（见 recorder）。

---

## 5. 确定性模拟规范（`src/core/sim.ts`）

**铁律**：sim 内禁止 `Math.random`、`Date.now`、`performance.now` 及任何 DOM/平台 API；同一输入序列必须产生逐 tick 完全一致的状态。所有动态元素都是 `tick` 的纯函数。

### 导出 API

```ts
export function createSimState(level: LevelDef, ghosts: Ghost[]): SimState;
/** 原地推进一个 tick 并返回同一个 state。status !== 'running' 时直接返回。 */
export function stepSim(state: SimState, level: LevelDef, input: InputFrame): SimState;
export function getGhostFrame(ghost: Ghost, tick: number): GhostFrame;
export function getPlatformRect(def: PlatformDef, tick: number): Rect;
export function getExitRect(level: LevelDef): Rect;
export function getPlateRect(def: PlateDef): Rect;      // 感应区矩形
export function getDoorRect(def: DoorDef): Rect;
export function getPlayerRect(p: { x: number; y: number }): Rect;
```

`createSimState`：`tick=0`，`status='running'`；玩家在出生点 `(spawn.x+0.5)*TILE, (spawn.y+1)*TILE`，`vx=vy=0, facing=1, grounded=false, onPlatformId=null, coyote=0, jumpBuffer=0`；`ghosts` 直接引用传入数组；计算并填好 `platforms`、`exitRect`、`platesPressed`、`doorsOpen`。

`getGhostFrame(ghost, tick)`：`ghost.frames[clamp(tick, 0, frames.length-1)]`（frames 为空时返回 `ghost.final`）。

### `stepSim` 每 tick 顺序

1. `state.tick += 1`。计算本 tick 的移动平台矩形 `state.platforms`、终点矩形。
2. **水平输入**：`dir = (right?1:0) - (left?1:0)`；`player.vx = dir * WALK_SPEED`；`dir !== 0` 时 `player.facing = dir`。
3. **跳跃**：若 `input.jump` 为 true → `jumpBuffer = JUMP_BUFFER_TICKS`。若 `jumpBuffer > 0 && (grounded || coyote > 0)` → `vy = -JUMP_SPEED; grounded = false; onPlatformId = null; coyote = 0; jumpBuffer = 0`。
4. **重力**：`vy = Math.min(vy + GRAVITY*DT, MAX_FALL_SPEED)`。
5. **水平移动 + 实心碰撞**：`x += vx*DT`；与所有实心矩形（`#` 瓦片 + 关闭的门）做 AABB 分离：若重叠且 `vx > 0` → `x = rect.x - PLAYER_W/2`；若 `vx < 0` → `x = rect.x + rect.w + PLAYER_W/2`；随后 `vx = 0`。最后把 x 夹在 `[PLAYER_W/2, width*TILE - PLAYER_W/2]`。
6. **垂直移动 + 碰撞**：记 `prevY = player.y`；`player.y += vy*DT`；先置 `grounded = false; onPlatformId = null`。
   - **实心**：若与实心矩形重叠：`vy >= 0` → 落地 `y = rect.y; vy = 0; grounded = true`；`vy < 0` → 顶头 `y = rect.y + rect.h + PLAYER_H; vy = 0`。
   - **单向平台**（所有分身 + 所有移动平台）：对每个表面（分身的 `top = frame.y - GHOST_H`，水平范围 `[frame.x - GHOST_W/2, frame.x + GHOST_W/2]`；平台矩形 `top = rect.y`，水平范围 `[rect.x, rect.x + rect.w]`）：当 `vy >= 0` 且玩家 AABB 与表面水平范围严格重叠，且 `prevY <= top + 0.5`，且 `player.y >= top` → 落在该表面：`y = top; vy = 0; grounded = true; onPlatformId = 平台 id（分身则为 null）`。若同一 tick 命中多个表面，取 `top` 最小（最高）的那个。
   - **世界顶部**：若 `y - PLAYER_H < 0` → `y = PLAYER_H; vy = Math.max(vy, 0)`。
7. **随移动平台移动**：若 `onPlatformId` 非空且 `tick >= 1`，取该平台本 tick 与上一 tick 的矩形差 `(dx, dy)`，令 `player.x += dx; player.y += dy`（再把 x 夹回世界范围）。
8. **计时器衰减**：`grounded ? coyote = COYOTE_TICKS : coyote = Math.max(0, coyote - 1)`；`jumpBuffer = Math.max(0, jumpBuffer - 1)`（第 3 步已消费的为 0）。
9. **重算机关状态**：`platesPressed`（当前玩家 + 所有分身在当前 tick 的帧是否压住各压力板）→ `doorsOpen`（任一关联压力板被压住则开）。
10. **死亡 / 过关 / 超时判定**（按顺序）：
    - 玩家 AABB 与任意尖刺 hitbox 重叠 → `status = 'dead'`。
    - `player.y - PLAYER_H > height*TILE` → `status = 'dead'`。
    - 玩家 AABB 与终点矩形重叠 → `status = 'won'`。
    - 若仍为 `'running'` 且 `tick >= Math.round(timeLimit * TICK_RATE)` → `status = 'timeout'`。
11. 返回 `state`。

**说明**：
- 门关闭时若与玩家重叠，由水平/垂直碰撞自然把玩家推出去；关卡设计应避免门在玩家身上关闭造成卡死。
- 关卡里的瓦片坐标必须保证 `width === GRID_W`、`height === GRID_H`（`level.ts` 校验）。
- 分身之间不碰撞；玩家与分身只在“从上方落到头顶”时发生碰撞。

---

## 6. 录制与定格（`src/core/recorder.ts`）

```ts
export interface AttemptRecorder {
  readonly frames: GhostFrame[];
  /** 每个 tick 调用一次：tick 0（createSimState 之后）调用一次，之后每次 stepSim 后调用 */
  record(state: SimState): void;
  /** 本遍结束（死亡/超时/定格）时调用，生成分身；之后 recorder 不再使用 */
  commit(): Ghost;
}
export function createRecorder(id: number, level: LevelDef): AttemptRecorder;
```

- `record` 把玩家脚底位置夹在关卡范围内后压入 `frames`：`x ∈ [PLAYER_W/2, level.width*TILE - PLAYER_W/2]`，`y ∈ [PLAYER_H, level.height*TILE]`（这样掉坑死亡时幽灵停在坑底边缘，不会跑出画面）。
- `commit()` 返回 `{ id, frames: [...], final: frames[frames.length-1] }`；`frames` 至少含 1 帧（出生帧）。
- 编号 `id` 从 1 开始按留下顺序递增（由 game 层传入 `ghosts.length + 1`）。

---

## 7. 评分（`src/core/scoring.ts`）

```ts
export function starsFor(bodyCount: number, par: number): 1 | 2 | 3; // <=par → 3；<=par+1 → 2；否则 1
export function titleFor(bodyCount: number): string;                 // 1 孤勇者；2 最佳拍档；3–4 摇人高手；>=5 人海战术
```

---

## 8. 关卡数据与校验（`src/core/level.ts` + `levels/`）

### 关卡 JSON 格式

见 `src/core/types.ts` 的 `LevelDef`。示例（示意）：

```json
{
  "id": "1-1",
  "name": "人梯",
  "par": 2,
  "timeLimit": 10,
  "width": 11,
  "height": 15,
  "tiles": ["...........", "..."],
  "spawn": { "x": 1, "y": 13 },
  "exit": { "x": 8, "y": 9, "w": 1, "h": 2 },
  "plates": [{ "id": "p1", "x": 3, "y": 13, "w": 2, "targets": ["d1"] }],
  "doors": [{ "id": "d1", "x": 6, "y": 10, "w": 1, "h": 4 }],
  "platforms": [{ "id": "m1", "x": 2, "y": 8, "w": 2, "axis": "y", "distance": 2, "period": 4, "phase": 0 }]
}
```

约定：
- `tiles` 有 `height` 行、每行 `width` 个字符：`#` 实心、`.` 空、`^` 尖刺。
- `spawn` 格本身不能是 `#` 或 `^`，且脚下（`y+1`）应有可站的地面（或平台）。
- 压力板 `y` 所在瓦片通常是地面（`y+1` 行为 `#`），玩家站在地面上时脚底正好落在该瓦片底部，进入感应区。
- 门/平台/压力板 id 全局唯一；`plate.targets` 必须指向存在的门 id。
- 终点矩形不与 `#` 重叠，位于边界内。
- 所有关卡 `width=11, height=15`，`timeLimit` 建议 10。

### `src/core/level.ts` API

```ts
export function validateLevel(level: LevelDef): string[]; // 返回错误信息列表，空数组 = 合法
export function parseLevel(raw: unknown): LevelDef;        // 校验失败时 throw Error（信息含所有错误）
```

### 关卡设计目标（当前 3 关）

> v0.2 起精简关卡：原 `1-5 人梯` → `1-1`，原 `1-4 填坑` → `1-2`；v0.3 新增 `1-3 五子登科`。v0.4 调整：**空中定格**（跳起后在半空按定格留下分身，再踩着自己头顶往上跳）成为 1-1 与 1-3 高塔的正解——1-1 par 3→2，1-3 par 5→4；1-2 填坑加宽到 4 格坑、右岸抬高到 2 格，坑里必须叠两个分身（第二个比第一个高），par 2→3。v0.5：1-3 的坑同样加宽到 4 格、右岸抬高到 2 格（与 1-2 同构），过坑需要坑里叠两个分身，1-3 par 4→5；门随右岸抬高（门洞在右岸顶面上方 2 格），高塔仍是 4 格高（塔顶在右岸上方 4 格）。

| 关卡 | 名称 | par | 要教/考的机制 | 约束 |
|---|---|---|---|---|
| 1-1 | 人梯 | 2 | 空中定格：走到墙边起跳，跳起约 5 tick 时按定格留下悬空的分身①；第 2 遍等分身①停稳后起跳落到它头顶，再跳上 4 格高台 | 台高 4 格；分身①悬在离地约 40px 处（脚底 y≈408.8），头顶离地约 68px，玩家起跳最高点（76.5px）够得着；站在分身头顶起跳余量约 17px |
| 1-2 | 填坑 | 3 | 坑里叠两个分身：① 跳进 4 格宽、2 格深的尖刺坑死亡，分身①停在坑底；② 跳到分身①头顶定格，分身②比①高；③ 踩分身②头顶再跳上 2 格高的右岸 | 坑宽 4 格、深 2 格、坑底一行 `^`；**右岸比左地面高 2 格**（坑底分身头顶离地仅约 5px，只踩一个分身够不到右岸）；单跳跨不过 4 格坑 |
| 1-3 | 五子登科 | 5 | 五重挑战：① 左走站压力板定格开门；② 跳进 4 格宽尖刺坑死亡，分身②停在坑底；③ 跳到分身②头顶定格（分身③比②高）；④ 踩分身③头顶上 2 格高右岸，穿门到高塔墙边（x=310），起跳 5 tick 时空中定格（分身④悬在塔墙半空）；⑤ 同路到墙边等分身④停稳，踩它头顶再跳上 4 格塔顶进出口 | 门上方整列实心墙（跳不过去）；坑宽 4 格、深 2 格、右岸高 2 格（与 1-2 同构）；塔高 4 格（塔顶在右岸上方 4 格，y=224）；空中定格的分身④脚底 y≈312.8，站上后起跳余量约 16px |

**实现说明（v0.5 已落地）**：
- 当前 3 关均未使用移动平台（`platforms`），但 sim 与单测已覆盖该机关。
- `levels/solutions.json` 的按键宏格式：每次尝试是一串步骤 `{ hold: 'right'|'left'|'none', ticks, jump? }`（`jump:true` 在步骤第 1 个 tick 边沿起跳）、`{ wait: ticks }`、`{ freeze: true }`（本遍最后一步）。
- 共用回放/校验逻辑在 `levels/replay.ts`（`tools/validate-levels.ts` 与 `tests/levels.test.ts` 共用）；校验器额外做「单人速通扫描」，确认 par≥2 的关卡无法用简单单人脚本通过。

**解法脚本**：`levels/solutions.json` 为每关提供可复现的“按键宏”脚本（格式自定并在文件内注释），`tools/validate-levels.ts` 用 `createSimState` / `stepSim` / `createRecorder` 回放脚本，断言：
1. 每关 `validateLevel` 无错误；
2. 按脚本执行能在 `bodyCount <= par` 内过关；
3. 执行过程中不出现卡死（例如 60 tick 内状态无变化）。

`tools/validate-levels.ts` 可用 `npx tsx tools/validate-levels.ts` 运行，失败时退出码非 0。`tests/levels.test.ts` 用 vitest 做同样的断言。

---

## 9. 游戏状态机（`src/game/game.ts`）

```ts
export type GameAction =
  | { type: 'move-left'; down: boolean }
  | { type: 'move-right'; down: boolean }
  | { type: 'jump' }          // 边沿：按下的那一瞬间
  | { type: 'freeze' }        // 定格：立即结束本遍、留下分身
  | { type: 'restart' }       // 重开本关：清空所有分身与次数，从头开始
  | { type: 'back' }          // 返回菜单
  | { type: 'start' }         // 菜单：开始游戏（进入当前选中的关卡）
  | { type: 'select-level'; index: number } // 菜单：选关
  | { type: 'next' }          // 结算：下一关（已是最后一关则回菜单）
  | { type: 'retry' };        // 结算：再试一次（本关从头）

export interface Game {
  getView(): GameView;
  step(): void;                      // 推进一个固定 tick（1/60s），由 main 的累加器调用
  dispatch(action: GameAction): void;
}
export function createGame(adapter: PlatformAdapter, levels: LevelDef[]): Game;
```

### 内部状态与规则

- 字段：`screen`（`'menu' | 'playing' | 'levelClear'`）、`levelIndex`、`best: Record<string, number>`、`sim: SimState | null`、`ghosts: Ghost[]`、`recorder: AttemptRecorder | null`、`heldLeft`、`heldRight`、`pendingJump`、`flash: 'none' | 'ghost' | 'dead'`、`flashTicks`、`result: LevelResult | null`。
- **存档**：启动时从 `adapter.storageGet('omm.best.v2')` 读 JSON（try/catch）；`best` 变化时写回。进入菜单默认 `levelIndex = 0`（或上次进度，可选）。v0.2 因关卡重新编号把 key 从 `omm.best.v1` 升到 `v2`，避免旧关卡纪录串到新关卡。
- **开始一关（fresh）**：`ghosts = []`；`sim = createSimState(level, ghosts)`；`recorder = createRecorder(1, level)` 并 `recorder.record(sim)`；`flash='none'`；`flashTicks=0`；`pendingJump=false`；`result=null`；`screen='playing'`。
- **开始新的一遍（next attempt）**：`sim = createSimState(level, ghosts)`；`recorder = createRecorder(ghosts.length + 1, level)` 并 `record(sim)`；`pendingJump=false`。
- **`step()`**：
  - `screen !== 'playing'` → 直接返回。
  - `flashTicks > 0`：`flashTicks--`；归零时执行「开始新的一遍」并 `flash='none'`；本 tick 不再推进 sim。
  - 否则若 `sim.status === 'running'`：`stepSim(sim, level, { left: heldLeft, right: heldRight, jump: consumePendingJump() })`，然后 `recorder.record(sim)`。
  - 随后按 `sim.status`：
    - `'dead' | 'timeout'`：`ghosts.push(recorder.commit())`；`flash='dead'`；`flashTicks=FLASH_TICKS`。
    - `'won'`：`bodyCount = ghosts.length + 1`；计算 `starsFor` / `titleFor`；`isNewBest = best[level.id] === undefined || bodyCount < best[level.id]`；若 `isNewBest` 更新并持久化 `best`；`result = { levelId, bodyCount, par: level.par, stars, title, isNewBest }`；`screen='levelClear'`。
- **`dispatch`**：
  - `move-left/right`：更新 `heldLeft/heldRight`（任何屏幕都记录，仅 playing 生效）。
  - `jump`：若 `screen==='playing'` 且 `flashTicks===0` → `pendingJump = true`（下一 tick 消费一次后清零）。
  - `freeze`：若 `screen==='playing'` 且 `flashTicks===0` 且 `sim.status==='running'` → `ghosts.push(recorder.commit())`；`flash='ghost'`；`flashTicks=FLASH_TICKS`。
  - `restart`：若 `screen==='playing'` → 开始一关（fresh）。
  - `back`：任意屏幕 → `screen='menu'`；清空 `sim/recorder/result/ghosts`；`flash='none'`。
  - `start`：`screen==='menu'` → 开始一关（fresh，使用 `levelIndex`）。
  - `select-level`：`screen==='menu'` 且 index 合法 → `levelIndex = index`。
  - `next`：`screen==='levelClear'` → 若 `levelIndex + 1 < levels.length` 则 `levelIndex++` 并开始一关（fresh）；否则回菜单。
  - `retry`：`screen==='levelClear'` → 开始一关（fresh）。
- **`getView()`**：返回 `GameView` 快照。
  - `screen==='menu'`：`sim=null, level=null, result=null, attempt=1, remaining=0, flash='none'`。
  - `screen==='playing' | 'levelClear'`：`sim` 为当前 sim 引用（只读）；`level`；`attempt = ghosts.length + 1`（注意：定格/死亡过渡期间 `ghosts` 已 push，表示即将开始的那一遍）；`remaining = Math.max(0, level.timeLimit - sim.tick * DT)`；`flash` 为当前 flash；`result` 在 levelClear 时非空。
- 注意：`ghosts` 数组传给 `createSimState` 后仍会在后续被 push——下一遍创建 sim 时传同一个数组引用即可（sim 每 tick 都读取最新 ghosts）。**必须保证 push 发生时 sim 不是 running**（本状态机保证）。

---

## 10. 平台适配层与入口（`src/platform/`、`src/main.ts`）

### Web 适配器（`src/platform/web.ts`）

```ts
export function createWebAdapter(): PlatformAdapter;
```
- `storageGet/Set`：`localStorage`（try/catch 包裹，失败时返回 null / 静默）。
- `vibrateShort`：`navigator.vibrate?.(10)`（try/catch）。
- `share`：优先 `navigator.share`，否则忽略（MVP 可不实现具体分享）。
- `getLaunchQuery`：解析 `location.search` 为对象。
- `onShow/onHide`：`document.visibilitychange`。
- `getViewport`：`{ width: VIEW_W, height: VIEW_H, dpr: Math.min(window.devicePixelRatio || 1, 3) }`。

### 入口（`src/main.ts`）

1. 取 `#game` canvas，创建 `adapter = createWebAdapter()`、`renderer = createRenderer(canvas, adapter)`、`game = createGame(adapter, LEVELS)`（`LEVELS` 来自 `../levels/index`）。
2. **键盘**：
   - `ArrowLeft`/`KeyA` → `move-left` down/up；`ArrowRight`/`KeyD` → `move-right` down/up。
   - `Space`/`ArrowUp`/`KeyW` → `jump`（keydown 且 `!e.repeat`）。
   - `KeyS`/`ShiftLeft`/`KeyF` → `freeze`；`KeyR` → `restart`；`Escape` → `back`。
   - `Enter`：menu 时 `start`；levelClear 时 `next`。
   - 对方向键/空格调用 `e.preventDefault()`。
3. **指针/触屏**（在 canvas 上监听 `pointerdown/pointerup/pointercancel/pointerleave`，支持多点触控）：
   - 客户端坐标 → 逻辑坐标：`lx = (clientX - rect.left) * VIEW_W / rect.width`，`ly = (clientY - rect.top) * VIEW_H / rect.height`。
   - 用 `src/ui/layout.ts` 的 `hitTest` 与 `BUTTONS` / `MENU_LEVEL_BUTTONS` / `MENU_START_BUTTON` / `RESULT_BUTTONS` 做命中：
     - `playing`：`back`→back；`restart`→restart；`left`→move-left down；`right`→move-right down；`jump`→jump；`freeze`→freeze。
     - `menu`：关卡按钮→`select-level`；开始按钮→`start`。
     - `levelClear`：`next`→next；`retry`→retry。
   - 记录 `pointerId → 按钮 id`，在 `pointerup/pointercancel/pointerleave` 时释放 left/right 的按住状态（`down:false`）。
4. **主循环**：`requestAnimationFrame` + 累加器（帧间隔上限 0.1s）：`while (acc >= DT) { game.step(); acc -= DT; }`，然后 `renderer.render(game.getView())`。
5. `src/style.css`：页面深色背景居中；canvas 保持 360:640 比例自适应视口：`width: min(100vw, calc(100vh * 360 / 640)); height: min(100vh, calc(100vw * 640 / 360));`，`touch-action: none; user-select: none;`。

---

## 11. 渲染规范（`src/render/renderer.ts`）

```ts
export interface Renderer { render(view: GameView): void; }
export function createRenderer(canvas: HTMLCanvasElement, adapter: PlatformAdapter): Renderer;
```

- 初始化：`dpr = adapter.getViewport().dpr`；`canvas.width = VIEW_W * dpr; canvas.height = VIEW_H * dpr;`；每次 `render` 先 `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` 再按 360×640 逻辑坐标绘制。**不要使用外部图片/字体资源**，全部用 Canvas 矢量绘制；界面文案只用中文。
- 配色（暖色纸感 + 墨色剪影 + 幽灵蓝）：
  - 页面/背景 `#F6EFE3`；关卡区域底色 `#FBF6EC`
  - 实心方块 `#2B2D42`（顶部 3px 高光 `#3A3D5C`）
  - 尖刺 `#2B2D42` 三角 + 尖端红点 `#E63946`
  - 玩家：实心深色豆子 `#1F2233` + 两只白眼（朝向 `facing`）
  - 分身：半透明蓝 `rgba(91,141,239,0.55)` + 白色序号徽章（①②③，用 `ghost.id` 数字）
  - 终点：暖黄拱门/发光门 `#FFB703`（带光晕）
  - 压力板：琥珀色描边 `#E9A23B`；压住时填充 `#F4A261`
  - 门：关闭时木色/墨色条 `#7A5C3E`；打开时降到 20% 透明度或向上收起
  - 移动平台：深青色 `#2A9D8F`
  - 计时条：`#F4A261`，剩余 < 2 秒变 `#E63946`
  - 文字：`#2B2D42`；按钮：圆角矩形，半透明墨色底 + 白字
- 字体：`'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif`。

### 画面 1：菜单（`screen === 'menu'`）

- 标题「兄弟助我」大字（居中，约 y=140），副标题「每重来一次，就多一个兄弟来帮你」（y=190）。
- 玩法一句话提示（y=230 附近）：「死了别怕，上一遍的你会回来帮你」。
- 关卡按钮：`MENU_LEVEL_BUTTONS`（当前 3 关，居中排布：x = 100 / 156 / 212），选中的关卡高亮描边；若 `view.best[level.id]` 存在，在按钮下方小字显示 `×N`（最少自己数）。
- 开始按钮：`MENU_START_BUTTON`「开始游戏」。
- 底部小字提示：`键盘 A/D 移动 · 空格跳 · S 定格 · R 重开`。

### 画面 2：游玩（`screen === 'playing'`）

- 顶栏（0–80）：`BUTTONS.back`（返回）、`BUTTONS.restart`（重开）、中间标题 `第 1-1 关 · 人梯`；第二行：左侧 `自己 × N`（N = `view.attempt`），右侧计时条（x 100–348，y 64–72，按 `remaining / timeLimit` 收缩）。
- 关卡区域 `FIELD_RECT`（x=4, y=80, 352×480）：按 `view.sim` 与 `view.level` 绘制：
  - 瓦片：`#` 实心、`^` 尖刺三角（底部对齐格子，按 hitbox 比例画）、`. ` 空。
  - 压力板、门（`sim.doorsOpen` 决定开/关）、移动平台（`sim.platforms` 像素矩形，坐标加 `FIELD_X/FIELD_Y` 偏移）。
  - 终点（`sim.exitRect` + 偏移），带轻微呼吸光晕。
  - 分身：按 `getGhostFrame(ghost, sim.tick)` 绘制（若渲染器不想 import sim，可按 `frames[Math.min(tick, frames.length-1)]` 自行取帧），脚下画淡虚线轨迹（把 `frames` 每隔几帧连成线）；头顶白色圆形序号徽章。
  - 玩家：按 `sim.player` 位置绘制，面朝 `facing`；死亡时（`status==='dead'`）可画成叉叉眼。
- 控制区（y 560–640）：按 `BUTTONS.left/right/freeze/jump` 绘制四个大按钮（圆角矩形 + 文字/箭头），底部可留安全区。
- `view.flash`：`'ghost'` 时在画面上叠一层短暂蓝色闪光/扩散圆环；`'dead'` 时叠一层红色暗角。

### 画面 3：过关结算（`screen === 'levelClear'`）

- 在关卡画面上叠半透明深色遮罩，居中面板（约 x 40–320, y 150–560）：
  - 「过关！」
  - 「用了 **N** 个自己」（N = `result.bodyCount`），下方「最少只要 `par` 个」
  - 称号 `result.title` 徽章 + 三颗星（`result.stars` 亮/暗）
  - `result.isNewBest` 时显示「新纪录！」
  - 按钮：`RESULT_BUTTONS.next`「下一关」、`RESULT_BUTTONS.retry`「再试一次」
- 渲染器不处理点击，只按 `GameView` 绘制。

---

## 11.5 音效与音乐（`src/audio/`）

全部用 Web Audio API 程序化合成，**不引入任何音频文件**（包体零增长、无版权素材）。

### 模块

| 文件 | 职责 |
|---|---|
| `src/audio/music.ts` | 背景音乐循环（纯数据，可测试）：8 小节 × 4 拍、84 BPM、C 大调五声音阶；和弦进行 C-C-Am-Am-F-F-G-G；三层音色 musicbox（主旋律）+ bass（低音）+ arp（分解和弦）；导出 `buildMusicLoop()`、`midiToFreq()`、`MUSIC_LOOP_SECONDS` |
| `src/audio/sfx.ts` | 音效规格 `SFX_SPECS: Record<SfxName, ToneSpec[]>` 与 `playSfx(ctx, dest, name)`。音效：`click`（按钮）、`jump`（起跳）、`land`（落地）、`freeze`（定格留分身，两声铃音）、`death`（死亡）、`timeout`（超时）、`win`（过关琶音） |
| `src/audio/audio.ts` | 音频引擎 `createAudio(options)`：`unlock()` / `play(name)` / `setScene('menu' | 'game' | 'none')` / `toggleMuted()` / `setMuted()` / `isMuted()` / `onHide()` / `onShow()` / `dispose()` |

### 引擎要点

- **懒创建 + 手势解锁**：AudioContext 在首次 `unlock()` 时才创建（浏览器自动播放策略要求用户手势）；`main.ts` 在 window keydown 与 canvas pointerdown 里调用 `unlock()`（幂等）。
- **音乐排程**：每 90ms 用 `setInterval` 检查一次，把未来 0.35s 内的音符按 `AudioContext.currentTime` 排程（八音盒三角波 / 低音正弦 / 分解和弦正弦，指数衰减包络）。场景 `menu` 增益 0.55、`game` 0.4、`none` 停止排程。
- **静音**：`toggleMuted()` 持久化到 `omm.mute.v1`（平台存储），主增益置 0 并停止音乐排程；新会话读取该 key 恢复静音状态。
- **前后台**：`adapter.onHide → audio.onHide()` 挂起 AudioContext 并停止排程；`onShow` 恢复。
- **音效触发**：`game.ts` 暴露 `drainEvents(): GameEvent[]`（`ui` / `jump` / `land` / `freeze` / `death` / `timeout` / `win`），`main.ts` 每帧取出并映射到 `SFX_BY_EVENT` 播放；`jump` 由 `vy` 从 >=0 变负判定，`land` 由 `grounded` 从 false 变 true 判定（跳过出生第 1 tick 的落定）。

### 静音按钮与操作

- 按钮矩形在 `src/ui/layout.ts`：`MUTE_BUTTON_MENU`（菜单右上角 314,10,32,32）、`MUTE_BUTTON_GAME`（游玩/结算第二行右侧 316,50,28,28），`muteButtonFor(screen)` 按画面取矩形；渲染器 `setMuted(bool)` + `drawMuteButton` 画喇叭图标（静音时变淡 + 红色斜杠），`main.ts` 用同一矩形做命中测试。
- 游玩画面的计时条相应缩短为 x 100–312（`barW=212`）。
- 键盘 `M` 任意画面切换静音。

---

## 12. 测试与验收

### 必须通过的检查（集成时由集成方执行）

1. `npm run typecheck`（`tsc --noEmit`）通过。
2. `npm test`（vitest）全部通过：
   - `tests/core.test.ts`：确定性（同输入两次结果逐字段一致）、跳跃高度/跳距参考值、分身单向平台落地、压力板+门联动、尖刺/掉落死亡、超时、过关、录制回放（frames 长度与 final 一致、越界夹取）。
   - `tests/levels.test.ts`：3 关格式合法 + 解法脚本以 `<= par` 通关。
   - `tests/audio.test.ts`：音乐循环与音效规格合法性；音频引擎懒创建、手势解锁、静音持久化、场景切换、前后台挂起/恢复（FakeAudioContext，不依赖真实音频设备）。
3. `npm run validate:levels` 通过。
4. `npm run build` 通过。
5. `npm run dev` 浏览器可玩（集成方用 Playwright 截图验证菜单/游玩/结算三个画面）。

### 手动验收清单

- 菜单能选关并开始；游玩中：移动、跳跃、定格、重开、返回都正常。
- 1-1 人梯：第 1 遍墙边起跳、空中定格（分身①悬空），第 2 遍等它停稳后起跳踩它头顶、再跳上 4 格高台（结算 2 个自己 / 最佳拍档 / 3 星）。
- 1-2 填坑：跳进尖刺坑死亡 → 第 2 遍跳到坑底分身①头顶定格（分身②更高）→ 第 3 遍踩分身②跳出 2 格高的右岸（结算 3 个自己 / 摇人高手 / 3 星）。
- 1-3 五子登科：压力板定格 → 跳坑死亡 → 跳到坑底分身头顶定格 → 踩分身过坑穿门到塔墙边、空中定格 → 等分身停稳后踩它头顶再跳上塔顶进出口（结算 5 个自己 / 人海战术 / 3 星）。
- 刷新页面后最佳纪录仍在（localStorage）。
- 结算后「下一关」「再试一次」「返回」正常；最后一关「下一关」回菜单。

---

## 13. 多 Agent 分工与协作约定

| Agent | 负责文件 | 交付物 | 自检命令 |
|---|---|---|---|
| **A · core** | `src/core/sim.ts`、`recorder.ts`、`scoring.ts`、`level.ts`、`tests/core.test.ts` | 第 5–8 节全部逻辑 + 单测 | `npx tsc --noEmit`、`npx vitest run tests/core.test.ts` |
| **B · client** | `src/game/game.ts`、`src/platform/web.ts`、`src/main.ts`、`src/style.css` | 第 9–10 节状态机、Web 适配、入口、样式 | `npx tsc --noEmit`（其余 Agent 文件缺失导致的报错可忽略，交付说明里列出） |
| **C · render** | `src/render/renderer.ts`（可加 `src/render/*` 辅助文件、`src/ui/*` 绘制辅助，**不改 `src/ui/layout.ts`**） | 第 11 节全部画面 | `npx tsc --noEmit` |
| **D · levels** | `levels/01.json`–`03.json`、`levels/index.ts`、`levels/solutions.json`、`tools/validate-levels.ts`、`tests/levels.test.ts` | 第 8 节 3 关 + 解法脚本 + 校验工具 | `npx tsx tools/validate-levels.ts`、`npx vitest run tests/levels.test.ts` |
| **集成方** | 脚手架文件 + 集成修复 | 跑通全部检查 + 截图验收 | 全部命令 |

**协作规则**
- 只改自己名下的文件；不要重命名/删除脚手架文件。
- 不要修改 `src/core/types.ts`、`src/core/constants.ts`、`src/platform/adapter.ts`、`src/ui/layout.ts`、`package.json` 的字段/数值/坐标；如确有必要，在交付说明中写清楚原因与建议 diff，由集成方处理。
- `core` 内严禁 DOM/平台依赖与随机性。
- 代码风格：TypeScript strict；2 空格缩进；中文注释可读；函数保持纯函数优先（`stepSim` 例外，原地更新）。
- 交付说明请列出：完成/未完成项、与文档的偏差、运行过的命令与结果、遗留问题。

---

## 14. 后续里程碑（本次不做）

- **M1 内容与传播**：扩到 15–20 关；战绩卡（离屏 canvas 导出图片）；每日同题；音效；关卡编辑器 + par 校验。
- **M2 微信小游戏**：`src/platform/wx.ts`（`wx.shareAppMessage`、激励视频、开放数据域好友排行）、小游戏备案/自审材料、真机预览。
- **M3 抖音小游戏**：`src/platform/tt.ts`（`tt.shareAppMessage` 录屏视频 channel=video、激励视频）、抖音开发者工具真机预览。
- **M4 上线运营**：扩到 40–60 关、排行榜、发行人计划/达人素材、广告点位（卡关提示/皮肤）。
