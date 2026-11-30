# 外挂任务：把长程任务交给本机 agent

> 状态：第一版已实现（2026-11-30，更新版仓库）。只对「本地文件夹」工作区开放。
> 代码：`apps/web/src/features/offload/`。入口：工作台底部 AI 框的「本机 agent」标签。

## 1. 为什么要外挂

站内生成（BYOK）适合一节讲义、一张小图。整本讲义、高难度可视化在浏览器里做，会撞上三道墙：

1. **会断**：标签页一关、浏览器一冻结，生成就停；成品只在做完后落盘，半成品拿不回来。
2. **贵且重复**：逐节生成每节都重发整份系统提示。
3. **只能写、不能验**：模型看不到自己写的页面跑没跑起来，也跑不了检查脚本。

本机 agent（Qoder、Claude Code、Codex、Antigravity、Kimi 等）能读写文件、跑脚本、开浏览器，可以自己闭合「生成 → 检查 → 返工」。知脉在这里的角色是**发任务 + 验收**，执行者可替换。

## 2. 为什么走文件夹，不走本机服务

网页不能启动本机程序。两条路：

| | 文件夹交接（已做） | 本机桥接服务（未做） |
|---|---|---|
| 机制 | 任务包写进工作区文件夹，用户在终端里启动 agent | localhost 服务接收网页指令，替用户启动 agent |
| 体验 | 要复制一次命令 | 一键 |
| 风险 | 只用已有的文件夹授权 | 任何网页都可能调用本机 agent，须做令牌与来源校验 |

桥接服务以后若做，协议就是本文第 3 节的任务包，只多一层「替用户敲命令」。

## 3. 任务包格式

```text
.vein/jobs/index.json          任务清单（只记 id）
.vein/jobs/<id>/job.json       知脉写：规格、执行者、返工轮次、接受记录
.vein/jobs/<id>/TASK.md        知脉写：agent 读的任务说明
.vein/jobs/<id>/prompt.md      知脉写：站内同一份提示词（含共用底线 QUALITY_BAR）
.vein/jobs/<id>/status.json    agent 写：进度
.vein/jobs/<id>/out/**         agent 写：产物；路径 = 接受后在工作区里的路径
.vein/jobs/<id>/out/REPORT.md  agent 写：交付说明（不搬进工作区）
.vein/jobs/<id>/tmp/**         agent 的临时文件（不搬进工作区）
```

`status.json`：

```json
{"state": "running", "steps": [{"title": "写第 1 讲", "done": true}], "note": "正在写第 2 讲", "updatedAt": "ISO 时间"}
```

`state` 取 `waiting`（知脉写）/ `running` / `done` / `failed`（agent 写）。断点续做靠 `steps` 与 `out/` 里已有的文件。

任务 id 形如 `j20261130-1914-1tjy`：日期、时刻加 4 位随机。

## 4. 三类任务

| 类型 | 规范来源 | 产物 | 收货检查 | 接受时 |
|---|---|---|---|---|
| 讲义 | `note.generate` | `out/notes/<题名>.md`，可多讲；不给目录时先写 `out/PLAN.md` | 每节跑 `checkSectionDraft`（四栏目、span id、无 frontmatter、只一个一级标题） | 按路径写进工作区 |
| 可视化 | `lab.visualize` | `out/viz/page.html` + `out/viz/plan.json` | `checkHtml`（来源白名单、veinReady、无存储/弹窗、≤160 KB）+ `checkPlan` | 生成实验记录 `.vein/lab/runs/<id>.json`，登记进实验室历史 |
| 其他 | `note.generate` | `out/` 下任意文件 | 只列文件 | 按路径写进工作区 |

可视化只收浏览器工具（`toolCaps.ts` 里 tier=browser 的），因为页面要在实验室沙箱里跑。

## 5. 收货规则

- 程序检查**只报告、不拦截**（用户 2026-11-30 决定）。
- 「全部接受」一次写入，不逐条预览 diff；保留一步撤销。这是 AGENTS.md §1 第 4 条的明示例外：产物来自用户自己启动的 agent，且写入前经程序检查。
- 不满意的：撤销、在文件栏里删，或「返工」——返工意见与检查问题追加进 `TASK.md` 末尾「返工（第 n 轮）」，状态改回 `waiting`，`out/` 保留，agent 在已有产物上改。
- 「丢弃」删掉任务包里的文件并从清单摘掉。

## 6. 执行者

清单在 `executors.ts`。网页只生成要复制的命令；交给 agent 的那句话所有执行者相同：

```text
读 .vein/jobs/<id>/TASK.md，照它把这个任务做完。
```

| 执行者 | 启动方式 | 本机核对 |
|---|---|---|
| Qoder 客户端 | 在客户端里打开文件夹，发那句话 | — |
| Qoder CLI | `qodercli` 启动后粘贴 | 本机未安装，未核对 |
| Claude Code | `claude "<那句话>"` | 2.1.316 |
| Codex CLI | `codex "<那句话>"` | 0.172.0 |
| Antigravity CLI | `agy -i "<那句话>"` | 1.5.18 |
| Kimi Code | `kimi` 启动后粘贴（`-p` 是无交互模式，长任务不便插话） | 2.7.2 |
| 自定义 | 用户填模板，`{prompt}` 处替换成那句话 | — |

默认用交互模式：长任务中途能看、能插话。

## 7. 已知限制

- 只支持本地文件夹工作区；浏览器工作区要先对齐到文件夹（未做自动转接）。
- 浏览器不能监听文件变化，进度靠每 4 秒读一次 `status.json`；15 分钟没更新提示「可能停了」。
- 产物质量取决于执行者；程序检查只管结构与契约，不管讲得好不好。
- 丢弃后空目录会留下（浏览器文件夹接口删不了非空目录，逐个删文件后不再删目录）。
