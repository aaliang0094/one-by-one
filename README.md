# 兄弟助我（Brothers, Help Me）

> 每重来一次，就多一个兄弟来帮你。

🎮 **在线体验：<https://aaliang0094.github.io/one-by-one/>**（推送到 `main` 后由 GitHub Actions 自动构建并部署到 GitHub Pages）

竖屏单指解谜平台小游戏：每遍限时 10 秒，死亡、超时或主动「定格」后，这一遍的你会变成分身（“兄弟”）留场，下一遍同步重演并帮你过关（踩头、压压力板、开门）。用最少的“自己”过关。

![菜单](docs/screenshots/menu.png)
![1-1 人梯](docs/screenshots/play-1-1.png)
![1-2 填坑](docs/screenshots/play-1-2.png)
![1-3 五子登科](docs/screenshots/play-1-3.png)
![结算](docs/screenshots/result-1-3.png)

## 开发

```bash
npm install
npm run dev              # 本地浏览器试玩（http://localhost:5173）
npm run typecheck        # 类型检查
npm test                 # 单元测试（core + levels + audio，共 75 个用例）
npm run validate:levels  # 关卡格式 + 解法脚本 + 单人速通扫描
npm run build            # 构建到 dist/web
```

详细设计、数值、接口契约与多 Agent 分工见 [docs/DEV.md](docs/DEV.md)。

## 操作

- 键盘：`A/D` 或 `←/→` 移动，`空格/↑/W` 跳，`S/F/Shift` 定格，`R` 重开本关，`Esc` 返回，`Enter` 开始/下一关，`M` 静音
- 触屏：底部 ◀ ▶ 移动、跳、定格；右上角 重开/返回；喇叭按钮切换静音（菜单右上角 / 游玩计时条右侧）

## 关卡（v0.5，共 3 关）

| 关卡 | 名称 | 最少自己数 | 机制 |
|---|---|---|---|
| 1-1 | 人梯 | 2 | 空中定格：起跳后在半空定格留下分身，踩着自己跳上 4 格高台 |
| 1-2 | 填坑 | 3 | 4 格宽坑 + 2 格高右岸：坑里叠两个分身（第二个比第一个高）才能跳出去 |
| 1-3 | 五子登科 | 5 | 压力板开门 + 4 格宽坑（坑里叠两个分身）+ 2 格高右岸 + 4 格高塔（空中定格），五重挑战 |

## 目录

```
src/core/       确定性模拟（sim）、录制/分身（recorder）、评分、关卡校验
src/game/       游戏状态机（菜单 / 游玩 / 结算、定格与死亡过渡、最佳纪录）
src/platform/   平台适配接口 + Web 实现（后续 wx.ts / tt.ts）
src/audio/      程序化音效与背景音乐（Web Audio 合成，零音频文件）
src/render/     Canvas 2D 渲染（菜单 / 游玩 / 结算，无外部素材）
src/ui/layout.ts 按钮布局契约（渲染与命中测试共用）
levels/         3 个关卡 JSON + 解法脚本 + 共用回放校验
tools/          关卡校验 CLI
tests/          core / levels / audio 单元测试（vitest）
docs/           开发文档与截图
```

## 状态

- [x] H5 MVP 脚手架与开发文档
- [x] core 模拟 / 录制 / 评分 / 关卡校验（56 个单测）
- [x] 游戏状态机 / Web 适配 / 入口
- [x] Canvas 渲染（菜单 / 游玩 / 结算）
- [x] 3 个关卡 + 解法校验（10 个测试，3/3 关通过）
- [x] 音效与背景音乐（Web Audio 程序化合成，静音按钮 + M 键，静音状态持久化）
- [ ] 微信 / 抖音小游戏适配（后续：`wx.ts` / `tt.ts`、分享、激励视频、排行榜）
