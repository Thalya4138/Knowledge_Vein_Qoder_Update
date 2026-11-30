# 开发日志 / 过程证据

> **只记录实际发生的事。** 未运行的写"未验证"，不写"通过"。
> 这份日志同时是比赛帖子第 5 段（Qoder 开发过程）的素材来源。

---

## 2026-11-30 · 验收截图移出 Git，按版本挂 Release；改写历史瘦身

**用户指令**：证据截图打包挂 Release，按版本归档；本仓库是复制出来的更新版、不是比赛提交仓库，用 git filter-repo 改写历史真正缩小体积，完成后提交并推送。

**为什么全部移出**：`docs/evidence/` 223 张 PNG 占 40 MB，历史里累计 58 MB（全仓 61.8 MB 的绝大部分），每跑一次 e2e 都重写一批。文档对截图的 92 处提及都是代码格式里的文件名，没有一处是图片链接，GitHub 上本来就不显示，所以不必挑图留在仓库。

**改了什么**：
- `.gitignore` 排除 `docs/evidence/*.png`；脚本仍写到这个目录，文档里的路径不用改。新增 `docs/evidence/README.md` 说明各版本截图包与发版做法。
- 截图包：`evidence-v-contest.zip`（比赛提交版 `aad0b30` 的 215 张）、`evidence-v-1130.zip`（本版 223 张），由 `git archive` 从对应提交取出，zip 内路径为 `docs/evidence/…`。
- `git filter-repo --path-glob 'docs/evidence/*.png' --invert-paths` 改写全部历史；改写前用 `git bundle --all` 在仓库外留了完整备份。tag `v-contest`、`v-1130` 打在改写后的对应提交上。

**已知缺陷**：GitHub 上 PR #1 的 `refs/pull/1/*` 与 fork 仍引用旧提交，网页显示的仓库占用不一定立即下降；新克隆只取分支与 tag，不受影响。

---

## 2026-11-30 · 评估反馈四条：核心文件确认、撤销落盘、面板按需加载、许可证统一

**用户指令**：项目评估（PR #1 已合并）留了几条没改的建议，用户决定其中四条：「其他」任务覆盖核心文件前单独提示——修；README 与 LICENSE 不一致——统一为开源；外挂面板所在脚本约 1.1 MB——改成点开再加载；撤销记录只在内存里——修。

**范围**：只动 `features/offload/`、四个板块对入口的 import、README 第 2 行、`TASK_OFFLOAD.md`。**不做**：证据截图的去留与 e2e 输出目录（另议）；git 历史改写；本轮不提交、不推送。

**改了什么**：
- `jobs.ts`：`Inspection` 增加 `overwrites`（会覆盖的已有文件）与 `core`（交付里的核心文件，`isCoreFile`：`graph.json`、`maps/**`、`resources/manifest.json`）。接受改为「先备份、后覆盖」：原文件与写入内容的 SHA-256 写进 `.vein/jobs/<id>/undo/`，索引最后写；`loadSnapshot` 读回，读不全返回 null；`editedSinceAccept` 按哈希找出接受后被改过或删掉的文件；返工后再接受时同一路径保留最早的原文件。撤销后删备份。
- `OffloadPanel.tsx`：交付清单逐个标「覆盖核心文件 / 新建核心文件 / 覆盖已有文件」；有核心文件时第一次点接受只亮说明与「确认写入核心文件」；打开已接受的任务从硬盘读回撤销备份；撤销前查到被改过的文件先列出，第二次点「仍然撤销」才写回。
- 新文件 `OffloadEntry.tsx`：工具栏按钮与抽屉，面板本体 `lazy` 加载；四个板块改从这里 import。占位不用 `.desk-panel`（第一版用了，验收脚本把占位当成面板就绪，跑到一半超时）。
- README：「版权所有，侵权必究」改为 MIT，并写明示例知识库里的第三方材料按各自来源许可（清单在 `content/demo/linear-algebra/rendered/README.md`）。

**体积**：评估里说的 1.1 MB chunk 主要是 KaTeX（约 586K 源码）、parse5 与 Markdown 管线，四个板块本来都要用，打包器借了 `OffloadPanel` 的名字。按各页首屏静态依赖闭包合计（未压缩）：工作台 1552K → 1359K，实验室 1473K → 1264K，关联探索 1521K → 1403K，图谱 1516K → 1237K。省下的主要是 `jobs.ts` 引入的其他板块检查器（实验室模板组装、导图核对等），面板自己只占 47K。剩下的大头是 KaTeX 与 Markdown 栈，要再降得让各页把用到它们的组件也延后，本轮不做。

**怎么验证的**：
- `npm run typecheck && npm run test && npm run build` 全过，**487 passed**（`offload.test.ts` 22 → 27：核心文件点名、刷新后读回备份撤销、接受后手改被查出、返工再接受撤销到最初）。
- `node scripts/e2e-offload.mjs` 50 项全过（原 43 项 + 新增：备份落盘、整页重载后仍能撤销、撤销后备份删掉、交付清单点名核心文件、第一次点接受不写文件、确认后才写、撤销恢复原图谱）。新增截图 `docs/evidence/offload-core-confirm-1366.png`；其余被重写的截图已还原。
- 回归：`e2e-tour` 16、`e2e-lab-fit` 105、`e2e-linkage` 9、`e2e-history-close` 17 项全过。

**已知缺陷**：「丢弃这个任务」会连撤销备份一起删，丢弃已接受的任务后就不能再撤销（丢弃本来就是收尾动作，界面未另加提示）；可视化与关联探索的接受仍由各自页面登记历史，不走这套备份。

---

## 2026-11-30 · QoderWang2 · 本机 agent 第二轮：四个板块各一个入口、可视化统一外观、DeepSeek Harness

**用户指令**：入口放在学习工作台的对话框里不合适，每个窗口各放一个；只做基于当前打开文件夹的；可视化要统一外观；执行者加 DeepSeek Harness；推送到新仓库。

**范围**：入口从工作台 AI 框移出，四个板块工具栏各一个「本机 agent」按钮（右侧抽屉），任务类型由板块决定；新增关联探索与思维导图两类任务；可视化改为只交计划与画图核心、由站内模板壳组装。**不做**：本机桥接服务、浏览器 / GitHub 工作区支持、公网部署。

**改了什么**：
- `taskDoc.ts`：五类任务（讲义 / 其他 / 可视化 / 关联探索 / 导图）的任务说明；可视化与导图的输出格式直接引用站内契约（`PLAN_FORMAT`、`mindGen.CONTRACT`，为此导出），关联探索按模式带站内阶段要求（`STAGE_*`）。
- `jobs.ts`：按类型检查与接受。可视化组装预览页 `.vein/jobs/<id>/preview.html` 供 agent 自测；关联探索与导图的出处、节点按整个工作区核对（agent 能读整个文件夹，不按站内检索预算截）；关联探索与可视化的结果交给所在页面登记——页面把历史放内存里合并写回，直接改文件会被覆盖。
- `OffloadPanel.tsx`：`OffloadEntry`（按钮 + 抽屉）；自带 `styles/offload.css`（路由按需加载，样式不能依赖工作台的 CSS）。
- 入口：工作台讲义工具栏、实验室首页「历史」旁、关联探索顶部、图谱导图工具栏与「没有导图」空状态。实验打开后的顶栏不放（`e2e-lab-fit` 守「顶栏只留视图操作」，第一版放了被它拦下）。
- `executors.ts`：加 DeepSeek Harness（`dsh --profile headless`；用法按 npm 包 `@deepseek-ai/dsh` 0.2.2-rc.5 自带 README，本机未装）。
- 导图核对遇到损坏的旧 `maps/mind.json`（没有 root）会崩：改为不当底图。

**怎么验证的**：
- 单测 `offload.test.ts` 23 项：五类任务说明、可视化组装与检查、关联探索用示例答案（`explore/fragments.md`）按示例工作区核对、导图编造出处被删与撤销恢复原图等。
- 浏览器端到端 `node scripts/e2e-offload.mjs` 43 项全过：四个板块的入口与抽屉；讲义发出 → 进度 → 交付 → 接受 → 撤销 → 返工；可视化预览页生成 → 接受后实验室打开并记进历史；关联探索接受后对话进历史并由页面写回；图谱空状态发任务 → 接受后重读出导图；窄屏；控制台无错误。
- `npm run verify:content && npm run typecheck && npm run test && npm run build` 全过，**483 passed**。回归：`e2e-tour`、`e2e-lab-fit`（105 项）、`e2e-linkage`、`e2e-history-close`、`e2e-fix87`、`e2e-resource-download`、`e2e-pdf-preview` 通过；`e2e-fix83`、`e2e-fontfix`、`e2e-lab-gen`（历史条数）、`e2e-scan-ask`、`e2e-connection-pan` 失败，在比赛版原仓库同样失败（既有问题，本轮未处理）。

- 真实 agent 实测（可视化新契约）：临时文件夹发 D3.js 任务，Claude Code 无交互模式执行；后台每 15 秒按面板同样的方式组装预览页。agent 无运行授权，改为读 preview.html 里的壳代码对照核对，自行修掉两处（壳里不存在的颜色变量、读数与 caveat 角标重叠）；进度时间为真实系统时间；知脉检查零问题。无头浏览器打开预览页：veinReady 已调用、3 个滑块、拖动重画、4 步可走、控制台无错误，外观与站内生成页一致。

**已知缺陷**：模板壳右栏的长控件名会把单位挤到读数旁（壳的排版问题，非本轮引入）；讲义、关联探索、导图三类还没有用真实 agent 跑过；Qoder 客户端 / Qoder CLI / DeepSeek Harness 未实测；预览页只在面板开着时生成。

**状态**：已改，未提交。

---

## 2026-11-30 · QoderWang2 · 外挂任务：长程任务交给本机 agent（更新版仓库）

**用户指令**：超长程任务（大体量讲义、高难度可视化）能不能直接外挂给电脑上的 agent；先做文件夹交接（方案 A）；执行者多个可选（Qoder 客户端 / Qoder CLI / Codex / Claude Code / Antigravity / Kimi / 自定义）；产物不逐条预览，批量接受后不行的删掉或返工；先在更新版仓库完成并本地使用，暂不部署公网。

**范围**：新增 `features/offload/`，工作台 AI 框加「本机 agent」标签；修阅读器在文件被改写后报 Failed to fetch。**不做**：本机桥接服务（方案 B）、浏览器工作区自动转接、公网部署、提交与推送。

**改了什么**：
- 任务包格式与收货规则见 `docs/TASK_OFFLOAD.md`。三类任务：讲义（逐节跑 `checkSectionDraft`）、可视化（`checkHtml` + `checkPlan`，接受后生成实验记录并登记进实验室历史）、其他。
- `executors.ts`：执行者清单与启动命令。claude / codex / agy / kimi 按本机 `--help` 核对；qodercli 本机未装，界面标「未在本机实测」。
- `jobs.ts`：发任务、读进度（每 4 秒）、检查、全部接受（可一步撤销）、返工（意见与检查问题追加进 TASK.md）、丢弃。
- `AGENTS.md` §1 第 4 条加外挂任务的明示例外。
- `localFolder.ts` / `FileViewer.tsx`：打开本地文件时复制字节再建地址；文件栏重扫时阅读器重读。原因：`getFile()` 返回惰性 File，文件被改写后由它建的地址读不出来——比赛版即有，外挂任务的接受 / 撤销会频繁触发。

**怎么验证的**：
- 单测 `features/offload/offload.test.ts` 16 项，含内存工作区上的完整往返（发出 → 模拟 agent → 检查 → 接受 → 撤销 → 返工 → 丢弃；可视化接受后实验记录与历史）。
- 浏览器端到端 `node scripts/e2e-offload.mjs` 27 项全过：用浏览器私有文件系统（OPFS）的真目录句柄登记本地文件夹工作区，走完整流程；含窄屏 420px 与控制台无错误。首轮发现撤销失败（同一惰性 File 问题，已修）。截图 `docs/evidence/offload-*.png`。
- 真实 agent 实测：临时文件夹里发一个可视化任务（D3.js，正交投影误差为何垂直），Claude Code 无交互模式执行。产物位置、进度文件、REPORT.md 均按约定；知脉检查零问题；无头浏览器打开页面：veinReady 已调用、KaTeX 36 处、拖滑块重画、控制台无错误。实测暴露两处契约问题已改进 TASK.md：prompt.md 的「外壳 / 核心契约」与完整页面冲突；agent 估计了 updatedAt 时间。
- `npm run verify:content && npm run typecheck && npm run test && npm run build` 全过，**476 passed / 48 files**；`e2e-fix87`、`e2e-resource-download`、`e2e-pdf-preview` 未回归。

**已知缺陷**：讲义类外挂任务未做真实 agent 实测；Qoder 客户端与 Qoder CLI 未实测；可视化产物用 agent 自己的版式，与站内模板壳生成的页面外观不统一；丢弃后留空目录。

**下一步**：用真实资料跑一次整本讲义任务；按需要决定可视化是否改成「只交画图核心、由模板壳组装」以统一外观。

**状态**：已改，未提交。

---

## 2026-11-29 · QoderJudge1 · 收尾核对：任务与需求状态文档同步

**用户指令**：「现在整个任务几乎完工……请你把仓库里的任务项目核对书啥的都更新一下」。

**范围**：只改状态类文档，按接龙 #37–#120、README 与 `docs/evidence/` 逐项核对后重写状态列。不改代码、不改需求原文与规格、不动 HANDOFF §4.0 指针与 §4.5 接龙（#120 修复进行中，回填由其完成）、不构建 `dist`。

**改了什么**：
- `REQUIREMENTS_TRACE.md`：§0 总览改为「无 key / 接模型」两栏；§1–§5、§7–§9 的现状列逐条更新并标证据接龙号；D-1 补核对结论（实际走了 BYOK 实时生成，示例讲义仍是人工示范）；D-2 仍未定。
- `IMPLEMENTATION_PLAN.md`：§5.1 R1b–R7、P 的状态列；§5.6 两条已完成的待办划掉。
- `CONTEST_SUBMISSION.md`：§3 截图清单按当前产品改写并对到 `docs/evidence/` 文件；§4 提交前检查逐项打勾或注明缺口。
- `HANDOFF.md`：§4.3 看板与 §4.4 上手清单从 T0 阶段改写为当前状态。

**怎么核对的**：证据只认接龙里写明测试 / e2e / 截图的条目；`git ls-files` 与 `git grep` 检查仓库无私人材料与形似密钥的字符串（唯一跟踪的 PDF 为示例用 MIT OCW 公开讲义）；代码中确认无 zod（T0-3 未做）、`atlas.quiz` 只在注册表登记。

**如实保留的缺口**：真实模型生成质量未系统评测；语义检索、工作区整体导出为本机文件夹、智能出题、资源库汇总页、逻辑视图独立成页未做；手机实机走查无记录；帖子标题不含 `〖StudyHack〗`、本地定稿七部分 vs 模板九段，均待以天池原页要求核对；帖子第七部分图片仍为本地路径，须在天池编辑器重新上传。

**状态**：文档已改，未提交。

---

## 2026-11-29 · QoderWang2 · 原文预览页面未加载修复

**用户指令**：「哦还有原文预览页面好像没有加载出来，这个也修一下修完提交部署」。

**范围**：先在生产与本地复现资源抽屉「原文预览」空白，锁定加载链路后只修 PDF 预览的数据读取、渲染与错误呈现；不改 Markdown 真源、不改第三方来源声明、不接真实模型 key、不加依赖。用户已授权修好后提交并部署现有个人版公网；本轮不 push `main`。

**定位与改法**：生产回归先确认 PDF 请求返回 200，但响应为 `application/octet-stream`，原 iframe 导航触发 `Page.downloadWillBegin`，所以页面空白并下载文件。`ResourceDrawer` 改为复用已有 `pdfjsLib()`：fetch 读取 PDF 字节，按资源链接 `#page=N` 渲染对应页到 canvas；每次 effect 自建 canvas，避免 React StrictMode 双执行时复用同一画布；加载失败显示明确提示并保留上方原文链接。预览框改为内部可滚动容器。

**验证**：
- `scripts/e2e-pdf-preview.mjs` 修复前在生产稳定变红（iframe、无 canvas、PDF 下载事件）；修复后本地 4/4 通过：桌面渲染出第 2 页、无下载、420px 窄屏完整可见且无横向溢出、控制台无应用级错误。
- 截图：`docs/evidence/pdf-preview-1366.png`、`docs/evidence/pdf-preview-420.png`。
- `node scripts/e2e-resource-download.mjs` 9/9、`node scripts/e2e-fix87.mjs` 12/12，讲义新标签页与资源抽屉既有交互未回归。
- `npm run verify:content && npm run typecheck && npm run test && npm run build` 全过；**460 passed / 47 files**；构建仅有既有大 chunk 警告。

**提交与推送**：`task/R3-QoderWang2-source-preview` 提交 `0bf03c9`；推送前 L3 深度安全审查 0 findings；任务分支已推送。按项目规则未 push `main`。

**公网部署与验收**：个人版公网 action `b5995065` 发布后 `published:true`、`readiness:publication_completed`。线上入口 `index-Ce_V9xlY.js`、`NoteReader-CzsvqAMj.js` 与 `NoteReader-aPaZwBuB.css` 的 SHA-256 均与本地构建一致；根路径及 `/workspace`、`/lab`、`/connection`、`/atlas`、`/guide` 六入口匿名请求均 200。`node scripts/e2e-pdf-preview.mjs --production` 4/4：桌面渲染第 2 页、无下载、420px 窄屏无横向溢出、控制台无应用级错误；生产截图已回填同两名文件。

**状态**：已提交、已推送任务分支，个人版公网已发布并完成生产回归。

---

## 2026-11-29 · QoderWang2 · 认领：讲义资源点击触发下载修复

**用户指令**：「还有一个bug就是这个页面只要我点一次讲义的这个栏目它就会把讲义下载到我电脑里一次，bug修好之后提交推送部署」。

**范围**：先用无头浏览器监听下载事件，分别点击讲义资源卡与资源抽屉「课程页（字幕下载）」定位触发点；只修资源区点击/下载边界，不改讲义真源、不改第三方来源声明、不接真实模型 key。用户已授权修好后提交、推送任务分支并部署现有个人版公网。

**状态**：已提交、已推送任务分支，个人版公网已发布并完成生产回归。

**提交与推送**：`task/R3-QoderWang2-resource-download` 提交 `a801d4f`；推送前 L3 深度安全审查 0 findings。按项目规则未 push `main`。

**定位与改法**：无头浏览器先监听 `Page.downloadWillBegin`、下载目录与网络请求，确认资源卡和抽屉「课程页（字幕下载）」均不下载讲义；公网将 `.md` 以 `application/octet-stream` 返回，真正触发下载的是工具栏「新标签页打开」直接链接原始文件。该链接改为站内 `/workspace?ws=…&file=…` 路由，源文件视图保留 `view=source`，不再依赖静态服务器对 Markdown 的 MIME 处理。

**验证**：
- `scripts/e2e-resource-download.mjs` 先红后绿，最终 9 项全过：真实点击新标签页进入站内阅读页且不产生下载、资源卡与课程页动作无 blob/Markdown 下载请求、阅读/源文件视图链接正确、控制台无应用级错误。
- 截图：`docs/evidence/resource-download-regression.png`。
- `npm run verify:content && npm run typecheck && npm run test && npm run build` 全过；**460 passed / 47 files**；构建仅有既有大 chunk 警告。

**公网部署与验收**：个人版公网 action `67c5ea78` 发布后 `published:true`、`readiness:publication_completed`。线上入口 `index-BQPfbBeu.js` 与 `WorkspacePage-ZOmNxB7n.js` 的 SHA-256 均与本地构建一致；根路径与 `/workspace`、`/lab`、`/connection`、`/atlas`、`/guide` 六入口匿名文档请求均 200 且指向同一入口包。无头 Chrome 在生产页面用真实鼠标点击「新标签页打开」，成功进入站内阅读页，下载事件与下载目录均为空；源文件视图链接保留 `view=source`，控制台无应用级错误。

---

## 2026-11-29 · QoderWang2 · 历史面板 × 修复推送与部署回填

**用户指令**：「提交推送部署」。

**提交与推送**：任务分支提交 `ae0733a` 已 push 到 `task/R3-QoderWang2`；部署源码为本地 `main` `1ac5335`，包含 #115 的 main 更新、资源抽屉修复与 #116 的历史面板 × 修复。按项目规则未 push `main`。

**验证**：
- 推送前 L3 深度安全审查 0 findings。
- 四道门全绿：`verify:content`、`typecheck`、`test` **460 passed / 47 files**、`build`。
- `scripts/e2e-history-close.mjs` **17/17**：关联探索与实验室桌面/窄屏四场景的 × 位置、可点击性、真实点击关闭、原按钮 `aria-expanded=false`、控制台无应用级错误。
- `scripts/e2e-fix87.mjs` **12/12**：资源抽屉贴顶、关闭按钮与标题完整、遮罩盖页眉、焦点/Esc/窄屏全宽、控制台无应用级错误。
- 构建入口 `index-lj8sZkPG.js`；个人版公网 action `821f9916` 发布后 `published:true`、`readiness:publication_completed`。

**公网匿名验收**：根路径与 `/workspace`、`/lab`、`/connection`、`/atlas`、`/guide` 六入口均以 `Accept: text/html` 请求返回 200，且都指向同一入口包。入口包 SHA-256 为 `ac8f1cd26b1780adc4afce6a6e03428d204fc7b3b18ab1adbb3aaf90a286e837`，与本地 `apps/web/dist/assets/index-lj8sZkPG.js` 一致；`ConnectionPage-Lqb7YEAr.js` 与 `LabPage-w_gFesWA.js` 的 SHA-256 也与本地一致，且分别包含 `cx-history-close`/`关闭对话历史`、`lab-history-close`/`关闭会话历史`。

**已知缺陷 / 下一步**：本地 `main` 仍未 push；真实 key 生成质量与公网跨域未实测。预览面板打开结果以最终交付为准。

---

## 2026-11-29 · QoderWang2 · 历史面板右上角关闭按钮

**用户指令**：「一个小bug修一下就是‘历史’按钮按下之后，历史记录展开，但是覆盖住了按钮无法再次按下按钮收起，在展开页面右上角加一个×好关掉」。

**范围**：只修关联探索与可视化实验室的历史面板关闭入口；不改历史数据、层级或原切换逻辑，不提交、不推送、不部署、零新依赖。

**复现与改法**：新增 `scripts/e2e-history-close.mjs`，用无头 Chrome 在 1366×800 与 420×800 下走 `/connection?ws=linear-algebra`、`/lab?ws=linear-algebra`。修复前四个场景均无关闭按钮；`elementFromPoint` 确认关联探索桌面/窄屏、实验室桌面的原历史按钮中心被面板命中，实验室窄屏原按钮仍可点。两处面板各加真实 `<button type="button">`，复用 `Icon name="close"`，提供中英文 `aria-label`，点击后关闭面板；标题预留右侧空间，× 定位在面板右上角并保留全局焦点样式。

**验证**：
- 回归脚本先红后绿；最终四场景共 17 项检查全过：按钮位于面板右上角 24px 内、可被真实鼠标点击、点击后面板消失、原按钮 `aria-expanded=false`、控制台无应用级错误。
- 展开态截图：`docs/evidence/history-overlay-{connection,lab}-{1366,420}.png`；关闭后截图：`docs/evidence/history-close-{connection,lab}-{1366,420}.png`。
- `npm run verify:content && npm run typecheck && npm run test && npm run build` 全过；**460 passed / 47 files**；构建仅有既有大 chunk 警告。

**已知缺陷 / 下一步**：本轮改动仍在工作区，未提交、未推送、未部署；公网版本尚未包含此修复。

---

## 2026-11-29 · QoderWang2 · main 更新部署回填

**用户指令**：「帮我把main的更新部署」。核对发现 `main` 的 `770d7c8` 不含已上线的资源抽屉修复 `453131a`，用户选择「带上修复再部署」。

**范围**：把 `453131a` 的代码、验收脚本与证据合入本地 `main`，提交 `2419fe4`；保留 `main` 的 R9–R23 更新；继续发布到原个人版公网站点，访问范围保持 `public`。不 push `main`，不接入真实模型 key。

**验证**：
- L3 深度安全审查未发现安全问题。
- 四道门：`verify:content`、`typecheck`、`test` **460 passed / 47 files**、`build` 全过。
- `scripts/e2e-fix87.mjs` **12/12**：抽屉贴顶、关闭按钮与标题完整、遮罩盖页眉、焦点/Esc/窄屏全宽、控制台无应用级错误；截图 `docs/evidence/fix87-drawer-{1366,420}.png`。
- 构建入口 `index-Z5IzskGK.js`；发布后 `published: true`、`readiness: publication_completed`。
- 匿名 curl（不带 cookie，`Accept: text/html`）：`/`、`/workspace`、`/lab`、`/connection`、`/atlas`、`/guide` 全 200；线上入口包 SHA-256 `268ae07a88611fc3e87d6bd9efabce4b8ab492e7f5cfa1a8e06a0aff8e890f21`，与本地构建一致。

**已知缺陷 / 下一步**：本地描述符恢复仍报 `sites_not_found`，但云端准备与发布均已 committed，公网版本已验证；部署源码 `2419fe4` 及其文档回填提交均未推送。真实模型生成质量与公网跨域仍未实测。

---

## 2026-11-29 · QoderPeng1 · 二十三轮：修复生成讲义公式溢出＋现场生成可视化单屏自适应（已完成）

**用户指令（H）**：①「公式渲染有问题，修」——截图是学习工作台生成的讲义的截图（不是问答回答）；②「可视化实验室的图超出屏幕了，要自适应屏幕大小，用户无需滚动鼠标就能看到整张可视化图片；允许右侧栏可以滚动，修」——是新生成的可视化图片，不是样例。

**范围**：两处都是 CSS/布局修复，不改数据、零新依赖、不动模型提示词。① 生成讲义（NoteReader 阅读管线）里的宽公式溢出阅读栏；② 可视化实验室「现场生成」（shell.ts 确定性模板壳）整页未锁单屏，模型画的图超出屏幕。

**改法**：① `styles/reader.css`：`.nr-main .katex-display` 与 `.nr-co-body .katex-display` 各加 `overflow-x: auto; overflow-y: hidden; max-width: 100%`（对齐 `.answer-md .katex-display` 既有先例——宽公式在栏内横向滚动，不再溢出到旁栏/撑出页面）。② `features/lab/shell.ts` 模板壳 CSS：`#v-stage>*` 加 `max-height:100%`，svg 加 `max-width:100%;height:auto`，canvas/img 加 `max-width:100%;max-height:100%;object-fit:contain`（画布内图缩进舞台、保持纵横比）；新增宽屏媒体查询 `@media (min-width:881px)`：`html,body{height:100%;overflow:hidden}`＋`.v{height:100dvh;grid-template-rows:minmax(0,1fr)}`＋`.v-stagewrap{min-height:0}`＋`.v-side{overflow-y:auto;min-height:0}`（单屏不滚动、右栏内部滚动）；窄屏仍上下排、整页可滚。

**验证**：四道门全绿——verify:content ✓、typecheck ✓、**460 tests**·47 files ✓（原 459 +1：shell.test.ts 增「宽屏锁单屏：整页不滚动、右栏内部滚动、画布内图缩进」断言）、build ✓（仅既有 >500kB chunk 警告）。浏览器实测（vite dev + browser-use）：① 公式——demo 讲义「正交投影与最小二乘法」9 处 `.katex-display` 计算样式 `overflow-x:auto`，首处 `scrollWidth 392 > clientWidth 371` 已栏内滚动不再溢出；② 可视化——用真实 `assemblePage` 输出（临时测试落盘、验证后已删）载入：桌面视口 1300×820（宽屏 iframe）`scrollHeight=820=视口高`（整页不滚动）、`html/body overflow:hidden`、`.v-side scrollHeight 2716 > clientHeight 769` 且 `overflow-y:auto`（右栏滚动）、1600×1000 画布缩到 850×531（纵横比保持）；窄屏 423px 画布缩到 375×235、无横向溢出。截图存于会话临时目录 `lab-gen-desktop-fit.png` / `lab-gen-narrow-fit.png`。

**已知缺陷**：① 宽公式栏内横向滚动而非缩小字号（KaTeX display 本身 nowrap，与 `.answer-md` 一致，缩小需改 KaTeX 参数，超出本轮范围）；② 现场生成画布的鼠标交互若按固定像素坐标算，缩放显示后交互坐标可能错位（壳只能做显示层缩进，交互自适应靠模型按 `vein.stage` 尺寸画，提示词 §4 已引导「vein.stage 已定好尺寸」）；③ 浏览器实测用无 key 的确定性壳输出与 demo 讲义，真 key 下模型生成的页面/讲义未实测。

---

## 2026-11-28 · QoderPeng1 · 二十二轮：页码索引接到关联探索／可视化实验室／思维导图（已完成）

**用户指令（H）**：页码查看只用在关联探索、可视化实验室、思维导图三块，问答板块用已有的就好；「读整书记页码 → 取分支时按 bookKey 查回页码 → 随请求返还」——这个读整书页码是共享的：学习工作台读整书记下页码，别的板块能查；别的板块读了页码，学习工作台也能查。

**范围**：把二十一轮落进 IndexedDB 的页码索引（scanIndex）接到三个板块的「取分支」路径；问答 deskAsk 不动（仍走目录定位＋按页发图的老路）。三板块查到页码就把对应书页图随请求发给模型，查不到照旧走纯文字/纯笔记，不中断流程。零新依赖。

**改法**：① `connection/pdfPages.ts`（新模块，无环）：从 scannedPdf.ts 拆出页转图（openDoc/renderDocPages/renderPages/renderFilePages/pdfFilePages 与 ASK 常量），新增 `branchRange`（按 bookKey 查 findBookPages、页数封顶 MAX_BRANCH_PAGES=16）与 `indexedBranchPages`（loadScanIndex→branchRange→renderPages 返回书页图）；scannedPdf.ts 去掉渲染组、从 pdfPages 再导出旧路径，问答/整理/讲义三处 import 不变。② `scanIndex.ts` 加 `findBookPages` 纯函数：按查询从一本书的页码记录里定位最相关一节的页区间（节名/讲名包含关系评分＋词重合计分＋讲级兜底），本地复制 norm/qTerms/QUERY_STOP 以免引 exploreAi 成环。③ `exploreAi.ts`：`ExploreContext` 增 `scanBooks`（带「书名:大小」键），gatherContext 对扫描版 PDF 记 scanBooks，`explore()` 在 gatherContext 后 `scanBookPages` 查索引、命中就把「## 教材书页」注记＋书页图附进第一条 user 消息。④ `lab/generate.ts`：`contextText` 改返回 `{ text, pages }`，命中索引就把书页图附进计划消息。⑤ `atlas/mindGen.ts`：`MindInput` 增 `scanBooks`（collectInput 列工作区所有 PDF 教材、记「书名:大小」键，不读内容）；`generateMind` 逐枝生成前按「枝 text+focus」查 `indexedBranchPages`、命中把书页图附进该枝消息；`visibleInput` 把 scanBooks 从模型可见 JSON 里剔除（程序内部字段不进提示词）；`MapGenerate.tsx` 空态判定与材料说明纳入 PDF 教材。

**验证**：四道门全绿——verify:content ✓、typecheck ✓、**459 tests**·47 files ✓（原 447 +12：findBookPages 4、branchRange 3、gatherContext scanBooks 2、collectInput scanBooks 1、generateMind 逐枝附图/渲染失败降级 2；新增 pdfPages.test.ts）、build ✓（仅既有 >500kB chunk 警告）。

**已知缺陷**：① 书页图附进枝消息后，模型从图里抄的公式/出处没有机器可核对的原文（扫描版无文字层），checkOutput 按「保真优先」删掉这些公式——枝的结构/关系能借图，公式仍只能来自 md 笔记；② 页码索引只记页码不记页图，书不在工作区或整页重载后 file=null 时，查回页码也渲染不了书页图（同前几轮）；③ 真 key 下三板块附图后的实际质量未实测。

---

## 2026-11-28 · QoderPeng1 · 二十一轮：页码索引从工作区文件迁到 IndexedDB（已完成）

**用户指令**：问「把页码文件改为存在 IndexedDB，改动工作量大不大？」——先答工作量与取舍（A：改 IndexedDB／B：维持现状），用户选 A 后动手。

**范围**：把页码索引的存储从工作区文件 `.vein/scan-index.json` 迁到浏览器 IndexedDB（复用 `vein-workspaces` 库），不改索引的键/内容/语义（仍是「书名:大小」→ 各节页区间，仍是衍生数据、损坏返回空索引）。不做旧数据迁移：已存在于 `.vein/scan-index.json` 的记录被忽略，那本书下次重走一次整书直发重建索引。

**改法**：① `store/idb.ts`：`StoreName` 增 `'scanIndex'`、建库清单加 `scanIndex`、`DB_VERSION` 2→3。② `scanIndex.ts`：`loadScanIndex`/`recordScanBook` 由 `readJson/writeJson` 改 `idbGet/idbPut`，去掉 `store` 参数与 `SCAN_INDEX_PATH` 导出，记录以 `{ id: 'scan-index', ...index }` 存进 `scanIndex` 库。③ `deskOrganize.ts`：两处 `loadScanIndex(opened.store)`→`loadScanIndex()`、`recordScanBook(opened.store, …)` 去首参、续轮文案「页码记录（.vein/scan-index.json）」→「页码记录（本机索引）」。④ `deskLesson.ts`：一处 `loadScanIndex()` + 两处注释路径措辞。⑤ 三份测试改 mock：`scanIndex.test.ts` 改 mock `../../store/idb`；`deskOrganizeScan.test.ts` 改 recordScanBook 断言与文案断言；`deskLessonScan.test.ts` 由「readJson 按路径分发」改 mock `./scanIndex` 的 `loadScanIndex`。

**验证**：四道门全绿——verify:content ✓、typecheck ✓、**447 tests**·46 files ✓（测试数不变：scanIndex 3 条重写为 idb mock 版，deskLessonScan 那条「退回页码索引」改走 loadScanIndex mock）、build ✓（仅既有 >500kB chunk 警告）。

**已知缺陷**：① 不做旧数据迁移，升级后已有的 `.vein/scan-index.json` 被忽略，同一本书首次要走一遍整书直发（多烧一次 token）；② 索引进 IndexedDB 后不随文件夹导出，用户看不到、清浏览器数据即丢（方案 A 的既定代价）；③ 同二十轮：索引兜底只找回页码，整页重载后 `scans[0].file=null` 仍渲染不了书页图，需重拖 PDF。

---

## 2026-11-28 · QoderPeng1 · 二十轮：讲义生成读回页码索引＋整理强制逐节报页码（已完成）

**用户指令**：截图里模型问「能提供全书的章节页码索引，或重新附上书页图吗」，用户定根因＝讲义生成板块没读页码索引。

**核对**：`deskLesson.ts` 全程不 import `scanIndex`——`sectionScan` 只认 `lesson.pages[i]`＋`scans[0].file`，两者任一缺失就 `return null` 不发书页图、不给页码，模型只好问。索引（`.vein/scan-index.json`，十六轮起由整理落盘）从没被讲义生成读过；且整理提示词里 `pages` 整个字段可省略——模型首轮漏报页码，索引就记成「未记页码」，后续步骤无据可用。两个缺口互为因果：不强制报 → 索引空 → 读索引也无用。

**改法**：① `deskLesson.ts` `generateLesson` 先 `loadScanIndex`，按 `bookKey(name,size)` 取回这本书的记录；`sectionScan` 加 `index` 参数——`lesson.pages[i]` 为 `undefined`（方案缺省）时退回索引里同一讲（`file`/`title` 匹配）记下的页区间，`null`（模型明确说这节无书页）不覆盖。② `prompts/WORKSPACE_ORGANIZE.md` v1.5：附了扫描版 PDF 时 `pages` 必须逐节给出（漏报＝后续步骤拿不到页码），没附扫描件才可省略。③ `deskOrganize.ts` `followupContent` 无记录分支改诚实措辞：不再写「页码已在方案 JSON 里记过」，改「索引里没有这本书的有效页码，需要页码就写进 ask 请读者重新附图」。④ 同提示词补「目录页已随整本书页图发给你，不要请读者重拍目录页/书页图」——首轮整书直发本就含目录页，截图里模型问「拍一下目录页」正由此而来（提示词只说了目录在书页图里，没明说不许回头要）。已实现功能（续轮读回页码、重载免重发整书、四板块断点续看）全部保留。

**验证**：四道门全绿——verify:content ✓、typecheck ✓、**447 tests**·46 files ✓（原 446 +1：deskLessonScan 新增「方案 pages 缺省时退回页码索引照样发书页图」）、build ✓（仅既有 >500kB chunk 警告）。④ 为提示词规则（无测试增量），补后 verify:content 复跑 ✓。

**已知缺陷**：① 索引兜底只在文件句柄还在时能渲染书页图——整页重载后 `scans[0].file=null`，页码能找回但书页图仍渲染不了（需重拖 PDF，与十七轮同）；② 整理首轮是否真逐节报页码未真 key 实测（提示词约束，模型未必每次遵守）；③ 兜底只覆盖同名同大小（bookKey），改名/换文件视为另一本。

---

## 2026-11-28 · QoderPeng1 · 十九轮：修复页码索引读回/恢复分支的健壮性（已完成）

**用户指令**：检查修改过的整个代码，修复潜在 bug，已实现的功能不要丢。

**核对（不盲改）**：复查 `deskOrganize.ts` / `scanIndex.ts` 本次及相邻改动，找到三类潜在问题：① `loadScanIndex` 的损坏判定 `typeof raw.books !== 'object'` 放过 `null`（`typeof null === 'object'`）——索引文件若写坏成 `books: null`，`scanBookRecord` 里 `index.books[bookKey(...)]` 直接 TypeError 抛错，违反「损坏返回空索引」的模块契约；② `recordedPagesNote` 与恢复分支对索引记录字段形状无守卫——`lessons` 若是字符串（`?.length` 真、`.map` 抛错）或 `sections`/`pages` 非数组，会崩溃或输出 `undefined` 页码；③ `finish` 无条件 `recordScanBook`——续轮/恢复轮模型返回空讲义（`lessons=[]`）会用空记录覆盖索引里已有的好页码（丢「完整成果」）。

**改法**：① `scanIndex.ts` `loadScanIndex` 补 `!raw.books || Array.isArray(raw.books)` 判定；② `deskOrganize.ts` `recordedPagesNote` 加 `Array.isArray` 守卫（lessons／sections／pages），页码值加 `typeof p.from/to === 'number'` 校验；恢复分支条件 `rec?.lessons?.length` 改为 `rec && Array.isArray(rec.lessons) && rec.lessons.length`；③ `finish` 落盘条件加 `plan.lessons.length`（空讲义不覆盖旧索引）。已实现功能（续轮读回页码、重载免重发整书）全部保留。

**验证**：四道门全绿——verify:content ✓、typecheck ✓、**446 tests**·46 files ✓（原 445 +1：deskOrganizeScan 新增「重载后索引记录损坏（lessons 非数组）不崩溃照旧直发」；scanIndex.test 的 loadScanIndex 用例补 books:null／books:[] 两种）、build ✓（仅既有 >500kB chunk 警告）。

**已知缺陷**：同十八轮——① 索引只记页码不记页图，标页码不重读图，仍需书在工作区；② 重载恢复把「此前方案」直接当 prior 返还，同一本书想全新整理会被旧方案先入为主，要全新读只能换文件（改名→不同 bookKey）重走整书直发；③ 真 key 下返还索引后标页码质量／重载恢复方案质量未实测。

---

## 2026-11-28 · QoderPeng1 · 十八轮：续轮读回页码索引＋重载后凭索引免重发整书（已完成）

**用户指令**：①「页码文件写在 IndexedDB 中，这是一个完整的成果；模型需要（注意是需要，比如途中模型要求提供页码信息）读取页码文件时，要能把这个文件返还给它」；② 追问确认后「加」——重载后 history 丢、重拖书也要凭索引免重发整书。

**先核对（不盲改）**：十六轮（#95/#96）把第一次读整书记下的各节页码写进 `.vein/scan-index.json`（`recordScanBook`），但全仓 grep 确认 `loadScanIndex` 除 `scanIndex.ts` 自身与 `scanIndex.test.ts` 外**零调用方**——页码文件是「写了没人读」。`deskOrganize` 续轮走 `followupContent`，发给模型的只有内存里的 `history`（此前各轮方案 JSON），不是这份文件；整页重载 history 丢、或此前方案 JSON 里 pages 缺失时，模型拿不到页码，只能按「不编造」规则如实写「页码无法标出」。

**声明范围**：只改 `deskOrganize.ts`（续轮读回索引返还页码；重载后 history 丢但索引里有这本书时免重发整书）＋ `deskOrganizeScan.test.ts`（mock 补 `loadScanIndex`/`bookKey`，新增 4 项用例）。**明确不做**：问答/讲义/关联探索对索引的跨重载复用仍圈定外；不 push main、不部署、只改不提交、零新依赖。

**改法**：① import 增 `bookKey`/`loadScanIndex`/`recordScanBook`/`ScanBookRecord`/`ScanIndex`；把原 `recordedPagesNote(index, blocks)` 拆成 `scanBookRecord(index, blocks)`（按「书名:大小」取当前书记录）＋ `recordedPagesNote(rec)`（把 `lessons[].pages` 列成「『小节』PDF 第 from–to 页」，没记标「未记页码」）；② `followupContent` 增 `recordedPages` 参数——有记录追加「## 页码记录（.vein/scan-index.json）…现在返还给你」，无记录退回原「页码以方案 JSON 里 lessons[].pages 记的为准」；③ 续轮分支先 `loadScanIndex` 再传 `recordedPagesNote(scanBookRecord(...))`；④ 新增重载恢复分支——`prior` 空但 `scanBlocks` 有书且索引命中（`rec.lessons` 非空）时，把记下的方案（合成一条 prior：`lessons: rec.lessons`）＋页码返还给模型，`onStatus` 提示「已凭页码索引恢复…不再重发整本书页图」，跳过整书渲染。

**验证**：四道门全绿——verify:content ✓、typecheck ✓、**445 tests**·46 files ✓（原 441 +4：deskOrganizeScan 新增「索引有书→续轮返还页码」「索引无书→退回方案 JSON 提示」「重载后索引有书→免重发整书返还」「重载后索引无书→照旧整书直发」四项）、build ✓（仅既有 >500kB chunk 警告）。

**已知缺陷**：① 索引只记页码不记页图，返还页码后模型标页码不重读图，仍需书在工作区才有图可取；② 重载恢复把「此前方案」直接当 prior 返还——用户若想同一本书做全新结构的整理，模型会被旧方案先入为主，要全新读只能换文件（改名→不同 bookKey）重走整书直发；③ 真 key 下「返还索引后模型按它标页码」「重载恢复出的方案质量」均未实测。

---

## 2026-11-28 · QoderPeng1 · 断点续看：成品落盘 IndexedDB，浏览器杀页重载后恢复（已完成）

**用户指令**：①「切到别的网站再切回知脉，浏览器自己刷新，正在进行的任务消失了；DeepSeek 网页对话就不会」；② 贴出外部 AI 三条顾虑（续写烧 token／高频写盘卡顿／拼接与 JSON 灾难）后，经确认按「断点续看」方案做——只存成品、不续写半成品。

**先核对（不盲改）**：两个原因分开看——应用内切路由导致的组件卸载（外部 AI 说的原因二）已在 #99/#100 用 taskStore 修过；现在丢的是原因一：浏览器杀后台标签页 → 整页重载 → 模块级内存 Map（taskStore／dockSession）清空。这正是日志里一直记的「整页重载仍丢内存态」已知缺陷。DeepSeek 网页版不丢是因为把会话存了服务端＋本地，我们没服务端，就用浏览器本地 IndexedDB 存成品。外部 AI 的三条顾虑全建立在「恢复＝让模型接着写（断点续写）」之上，本方案是「断点续看」（done/error 那一刻把成品原样存一份、重载原样读回显示），不重发请求、不流式写盘、不重拼 JSON——三条都不成立。

**声明范围**：`store/idb.ts` 增 `tasks` 对象存储（DB_VERSION 1→2，onupgradeneeded 循环补建、既有三库不动）；`taskStore.ts` done／fail／setTaskResult 落盘、begin／stop／clear 删记录、模块加载时恢复（TTL 24h、过期顺手删除）；`deskLesson.ts` sectionScan 加空文件句柄守卫。**明确不做**：不存书／密钥（result 里 File／Blob／ArrayBuffer 一律置 null）、不续写半成品（生成中途被杀照旧重跑，与现状一致）、不把 dockSession 的草稿（PDF 句柄／附件／打开状态）持久化、不 push main、不部署、只改不提交、零新依赖。

**改法**：① `idb.ts` 复用既有 helper，加 `'tasks'` 存储；② `taskStore.ts` 增 `sanitize`（JSON 序列化时 File／Blob／ArrayBuffer→null，整体不可序列化→null）、`persist`／`forget`、`restoreTasks`（模块加载即跑，只恢复 done／error、never running；`beginTask` 同名重开先删旧记录防恢复出上一轮的旧成品）；③ `deskLesson.ts` sectionScan `!scan.file` 返回 null（恢复出的方案书句柄为 null 时优雅跳过，不崩溃）。

**验证**：四道门全绿——verify:content ✓、typecheck ✓、**441 tests**·46 files ✓（原 434 +7：新增 taskStore.test.ts 7 项——done 落盘 File→null、fail 落盘、begin／stop／clear 删、setTaskResult 重落盘、running 途中不落盘、恢复读回成品、过期记录跳过并删除）、build ✓（仅既有 >500kB chunk 警告）。

**已知缺陷**：① 只存成品不存半成品——生成中途被浏览器杀掉的拿不回来，照旧重跑（与现状一致，不做续写正是为了避免烧 token／节流／拼接三条代价）；② 恢复出的整理方案不带扫描件书句柄（书不存，file=null），要从它生成讲义需重新拖入 PDF；③ dockSession 草稿（附件、打开状态）仍内存级，整页重载仍丢；④ 真机「切标签页→杀页→切回」未实机截图（无 Chrome 环境，靠单测＋typecheck 覆盖，UI 行为待用户验证）；⑤ TTL 取 24h，跨天的成品重载后会被清掉。

---

## 2026-11-28 · QoderPeng1 · 页码索引落盘＋续轮不重发整书（已完成）

**用户指令**：①「就是第一次请求后用户补充条件，不要发起一次新的 API 请求，直接在原来的会话里对话」；②「第一次应该就把页码记录下来，包括关联探索、可视化实验、思维导图涉及读整书＋随后取分支的任务都应该这样记录」（本轮经确认圈定：**先做工作台内闭环**）。

**先核对（不盲改）**：`chat()` 无状态——每次调用收完整 `messages` 数组、无服务端会话，「多轮对话」＝重发历史（续写只在单次调用内靠 `soFar`+`CONTINUE`）。当前 `deskOrganize` 续轮走的是「整本书页图每轮重发」（#95 定下），第一次读整书记下的页码只存在当轮方案 JSON 里、**不落盘**，续轮若想「不重读整书、直接取分支」无据可依——这正是用户要的：第一次记页码，后续复用。

**声明范围**：新建 `features/workspace/scanIndex.ts`（页码索引落盘 `.vein/scan-index.json`）；`deskOrganize.ts` 第一次读完整书后把 `lessons[].pages` 落盘、续轮改走 `followupContent`（滤掉 pdfscan、只带此前方案 JSON＋新指令、不重渲染书页图）；`WORKSPACE_ORGANIZE.md` v1.3→v1.4。**明确不做**：问答／讲义／关联探索对索引的跨重载复用（圈定范围外）、lab／思维导图的页码记录、不 push main、不部署、只改不提交、零新依赖。

**改法**：① `scanIndex.ts`——`SCAN_INDEX_PATH='.vein/scan-index.json'`（走 `.vein/` 隐藏目录、SKIP 已豁免）；`bookKey=name:size`；`ScanBookRecord{name,numPages,lessons[{title,file,sections,pages}],at}`；`loadScanIndex` 容错（缺失/损坏回空）；`recordScanBook` 写书后按 `at` 降序保留最近 20 本。② `deskOrganize.ts`——`finish` 在 `scanBlocks.length` 时 `recordScanBook(...).catch(()=>undefined)` 落盘（不阻断主流程）；删 `priorLines`；新增 `followupContent`（把 `pdfscan` 附件滤掉、只发「此前方案 JSON＋新指令＋页码以方案 JSON 里 `lessons[].pages` 记的为准」）；`deskOrganize` 开头 `prior?.length` 时短路走 `followupContent`。③ `WORKSPACE_ORGANIZE.md` v1.4——整本书页图只在第一轮全发、续轮不再重发、页码以方案 JSON 记的为准，新增内容无页码写进 `stillMissing`/`ask`。

**验证**：四道门全绿——verify:content ✓、typecheck ✓、**434 tests**·45 files ✓（原 430 +4：`scanIndex.test.ts` 3 项＋`deskOrganizeScan.test.ts` 续轮改「不重发整书」＋落盘断言）、build ✓（仅既有 >500kB chunk 警告）。中途一处测试挂：mock 的 `recordScanBook` 返回 `undefined` 使 `await …catch` 报错，改 mock 工厂返回 `Promise.resolve()` 后全绿。

**已知缺陷**：① 索引只记页码不记页图，跨重载复用仍需该书仍在工作区（书没了页码无从取图）；② 问答／讲义／关联探索对索引的跨重载复用、lab／思维导图的页码记录本轮未做（圈定范围外，待后续轮）；③ 真 key 下续轮「不重读整书、按页码取分支」的质量未实测。

---

## 2026-11-28 · QoderPeng1 · 续轮「没附书页」澄清＋合并消息措辞修正（已完成）

**用户指令**：①「第一轮它就读取了书，后面还说没读取？」（附截图：续轮整理方案的 `stillMissing` 首条写「本轮没有附任何书页图，也未见此前各条消息读出的书页片段，因此四份讲义各节对应的 PDF 页码无法标出，需要补书页后逐节核对」）。

**先核对（不盲改）**：这句不是模型忘了，而是它**如实**复述了它那一轮收到的真实输入。`deskOrganize` 里「无扫描件」分支走 `mergeContent(listing, attachments, instruction, scanBlocks=[], fragmentJsons=[], prior)`——没有 blocks 就没有「## 扫描版 PDF」节、没有 fragments 就没有「## 此前各条消息读出的书页片段」节，模型收到的就是一条「只有清单+要求+（可能的）续轮对话」的纯文字消息。所以那一轮 `attachments` 里已经**没有 pdfscan**（书丢了），模型按提示词「不编造」规则如实写「没附书页、标不了页码」。根因就是上一轮的组件本地状态丢失 bug（切首页 attachments/history 被清空），上一轮已用 `dockSession` 修复。顺带发现分批合并消息措辞自相矛盾：`priorLines` 写「整本书页图这一轮照发」、`mergeContent` 又写「这一次没有重发」，两者同处一条合并消息，多批次+续轮时模型可能把「这条合并消息不再重附图」误读成「本轮没发图」。

**声明范围**：只改 `deskOrganize.ts` `mergeContent` 一处字符串，把「书页图按此前消息的分批说明读过，这一次没有重发」改为「本轮的整本书页图已在前面的分批消息里全部发过，这条合并消息不再重附图；下面的「书页片段」就是依据那些图读出的」。**明确不做**：不动续轮重发书页的逻辑（测试已证明 attachments 在时续轮照发 20 张图）；不 push main、不部署、只改不提交、零新依赖。

**改法**：见上，一处字符串。

**验证**：typecheck ✓、**430 tests**·44 files ✓（无测试改动；verify:content/build 不受影响）。真 key 下模型是否不再误报「没附书页」未实测（提示词/措辞级改动，待用户真 key 验证）。

**已知缺陷**：用户已有会话里已丢失的附件不会被追回——需重新添加一次 PDF（内存级持久化只对之后的导航生效，不回溯）。

---

## 2026-11-28 · QoderPeng1 · 整理面板切路由状态丢失修复（已完成）

**用户指令**：①「为啥我切换到知脉网站首页，正在进行的讲义整理就消失了？，检查一下代码」。

**先核对（不盲改）**：整理任务本身挂在 `taskStore`（模块级内存 Map），切路由不断、不被 stop/clear（全仓 grep 确认只有问答/图谱/实验室的 clearTask/stopTask，整理任务无人中止），所以**任务进度与结果没有丢**。真正丢的是三处**组件本地状态**：① `DeskOrganize` 的 `attachments`／`instruction`／`history` 是 `useState`，切到首页组件卸载即清空——用户放进去的资料（扫描 PDF 句柄等）没了；② `AiDock` 的 `open`／`mode` 也是 `useState`，切回来对话框收着、停在「问答」标签，用户看不到整理面板；③ 页眉 logo（`Link to="/"`）与封面入口（`to={s.path}`）都**丢掉 `?ws=`**，非示例工作区（用户自己的教材工作区）切到首页再回来会落到示例工作区，`organize:${ws.id}` 的键变了，任务连同草稿彻底对不上号。

**声明范围**：新增 `features/workspace/dockSession.ts`（内存级会话：对话框 open/mode 用 useSyncExternalStore 订阅 + 每工作区一份整理草稿 Map）；`AiDock` 的 open/mode 改为从会话初始化并同步回写、`DeskOrganize`/`DeskLesson` 加 `key={ws.id}` 使切工作区时重挂载不串资料；`DeskOrganize` 的 attachments/instruction/history 从草稿初始化并回写；`App.tsx` logo 与 `CoverPage.tsx` 封面入口补 `?ws=`。**明确不做**：不把草稿写 localStorage/IndexedDB（隐私边界：教材/PDF 句柄不进任何持久层，整页重载仍丢——与 taskStore 同哲学）；不 push main、不部署、只改不提交、零新依赖；问答/讲义/图谱等其它面板不动。

**改法**：见上。测试 +2（`dockSession.test.ts`：草稿按工作区隔离存取、open/mode 可恢复）。

**验证**：四道门全绿——verify:content ✓、typecheck ✓、**430 tests**·44 files ✓（原 428 +2）、build ✓（仅既有 >500kB chunk 警告）。

**已知缺陷**：① 草稿是内存级，整页重载（直接输网址/浏览器丢弃标签页）仍会丢——这是浏览器行为，与 taskStore 一致，未做持久化（隐私边界不让教材 PDF 进持久层）；② 真机浏览器里「切首页→切回」的恢复未实机截图（无 Chrome 环境，逻辑靠单测 + typecheck 覆盖，UI 行为待用户验证）；③ 问答面板的历史（turns）仍是组件态，切路由会丢——本轮只修用户报告的整理面板，未一并处理。

---

## 2026-11-28 · QoderPeng1 · 问答提示词：方法讲最好的、事实照讲义（已完成）

**用户指令**：①「只是学习工作台-问答模式降档吧？」（确认上轮思考降档只作用问答，是）；②「现在模型是根据书本生成的，不过很多时候教科书上的方法不是最好的……大模型参考书上的过程，然后根据它自己的知识，输出最好的结果，不一定要照搬教材」；③「你要把这个写成一个边界清晰、可实现的提示词，然后不局限于这一个问题」（附 DeepSeek 网页版截图：高斯定理用立体角推导一步到位，本应用则按教材 §1.4.2「先算特殊情形再叠加」逐条照搬）。

**先核对（不盲改）**：`prompts/WORKSPACE_ASK.md`（v1.0）只写「用读者自己的讲义回答」＋「讲义没讲到的明说」，没有「推导方法可否偏离讲义」的规则——模型看到书页就倾向逐字复述教材推导路径，即使用户知道有更一般的方法。边界在「什么必须照讲义」（结论、条件、公式、页码、出处编号——保真）与「什么可自选」（推导路径、思路、举例——讲法），两者不能混；与 AGENTS.md §1.2「保真优先于好看」一致。

**声明范围**：只改 `prompts/WORKSPACE_ASK.md` 一条提示词。**明确不做**：不动代码（deskAsk／chat／渲染均已上轮完成）、不 push main、不部署、只改不提交、零新依赖；整理／讲义／图谱等其它生成入口的提示词不在本轮范围。

**改法**：「怎么回答」新增第 7 条「方法讲最好的，事实照讲义」，原第 7 条 Markdown 顺延为第 8 条；「扫描版书页」段补第 5 条指向同一规则；版本号 v1.0→v1.1、日期 2026-11-28。规则要点：讲义给的是「什么是真的」，不是「必须这样讲」；结论/条件/公式/页码/出处编号只能来自给出段落或书页；讲解怎么得到它（推导路径、思路、举例）可用最清楚、最一般的方法，哪怕与讲义路径不同；换了方法用一句「讲义里是……，这里换一种更简单的讲法：」点明区别，让读者分清哪句来自讲义、哪句是模型自补；不许把自选方法说成讲义里写的。不指名高斯定理，不限具体问题。

**验证**：四道门全绿——verify:content ✓（内容校验含提示词）、typecheck ✓、**428 tests**·43 files ✓（本轮无代码改动，测试数不变）、build ✓。真 key 下「回答不再照搬教材」未实测（提示词改动，待用户真实模型验证）。

**已知缺陷**：提示词层面约束，模型未必每次都遵守「点明区别」；真 key 未验证生成效果；若用户认为换方法后与教材对照更费眼，可回退该条。

---

## 2026-11-28 · QoderPeng1 · 问答思考降档／公式渲染修复（已完成）

**用户指令**：①「学习工作台-问答模式AI大模型的思考程度可以降低一些，我让 deep seek-flash 去回答高斯定理推导，模型思考了四万多字才开始生成，一般 deep seek 网页版很快就出结果了」；②「公式渲染出问题，修一下」（附截图：问答回答里 `\oint_S …\tag{1-25}`、`\mathrm{d}\Phi_E=…\tag{1-17}` 两条独立公式显示成红色 LaTeX 源码，行内 `$…$` 正常）。

**先核对（不盲改）**：① DeepSeek flash 思考模式默认开启、默认强度 high，请求里 `thinking:{type:'disabled'}` 关思考、`reasoning_effort:'low'` 降强度（查官方文档与多家转售网关：deepseek-flash 支持这两参数；各家参数名不同，非 DeepSeek 不猜不发）。本仓库 `chat()` 的 `once()` 载荷目前只发 `model/temperature/max_tokens/messages/stream`，没有思考控制字段；`readStream` 已识别 `reasoning_content`（思考字数）。② 公式红字根因在渲染管线：AI 回答走 `Md`→`renderMd`（`parseMarkdown` + `renderNodes`），**没有**跑 `parseNote` 里的 `promoteDisplayMath`——模型把独立公式写成单行 `$$…$$`，remark-math 按行内公式解析，带 `\tag` 的 KaTeX 直接报错（`strict:'ignore'` 下显示成 `.katex-error` 红字源码，本地 node 实测 inline 有 katex-error、display 无）。阅读器路径（`parseNote`）早已处理单行 `$$…$$`（DEVELOPMENT_LOG 2155 行记过），唯独 AI 回答路径漏了。

**声明范围**：① `chat.ts` 的 `opts` 增 `thinking?: 'off' | 'low'`，`once()` 载荷对 DeepSeek（模型名含 deepseek 或 baseUrl 是 api.deepseek.com）才附上 `thinking:{type:'disabled'}`（off）或 `reasoning_effort:'low'`（low）；`deskAsk.ts` 三条 chat 调用（正常／扫描命中／扫描未命中）都传 `{ thinking: 'off' }`。② `parseNote.ts` 导出 `promoteDisplayMath`，`md.tsx` 的 `renderMd` 在 `renderNodes` 前调用它，把单行 `$$…$$` 提升为独立公式。**明确不做**：整理/讲义/图谱/实验室等其它生成入口不降思考（用户只提问答）；不 push main、不部署、只改不提交、零新依赖；非 DeepSeek 供应商不加思考字段（各家参数不同，不猜）。

**改法**（4 文件 + 2 测试文件，零新依赖）：见上。测试新增 4 项——chat.test.ts 3 项（DeepSeek off 带 `thinking:{type:'disabled'}`／low 带 `reasoning_effort:'low'` 且不夹带 thinking 开关／非 DeepSeek 不猜不发）；explore.test.ts 1 项（单行 `$$…$$` 带 `\tag` 渲染出 `katex-display`、无 `katex-error`）。

**验证**：四道门全绿——verify:content ✓、typecheck ✓、**428 tests**·43 files ✓（原 424，+4）、build ✓（仅既有 >500kB chunk 警告）。

**已知缺陷**：① 「关思考」只对 DeepSeek 生效，且把 `thinking`/`reasoning_effort` 两个字段原样发给官方与网关都未实测（真 key 未验，字段来自官方文档与转售网关说明）；关思考可能影响需要深度推理的难题质量，用户要硬题质量时可改回 `'low'` 或去掉；② 单行 `$$…$$` 夹在句中（前后有文字、不成独立段）时 `promoteDisplayMath` 不提升，`\tag` 仍会红字——本轮只覆盖「独占一段」的常见写法；③ 问答思考降档只改了问答三支路，整理/讲义等 JSON 步骤仍默认思考（用户未要求，如实记录）。

---

## 2026-11-28 · QoderPeng1 · 问答切片层级修复／书页降采样压缩／讲义面板用户资料入口（已完成）

**用户指令**：①「请修复 PDF 切片时的层级识别错误。目前的逻辑错误地把次级标题（如 §1.4.1）当作了与上级标题（如 §1.4）同级的边界。导致 §1.4 的子标题一出现，程序就以为该节结束了，从而把正文截断。请修改提取逻辑：只允许同级别或更高级别的标题作为当前小节的结束边界」；②「问答模块回答太慢：请在前端限制画布的分辨率（比如降采样），把图片尽量压缩，减小传输体积」；③「讲义生成模块，如果用户自己提供资料，需要有一个加载的入口」。

**先核对（不盲改）**：① 根因在问答扫描支路的 `rangeOf`——目录条目按 `to = 下一条目页码 − 1` 截区间，遇到 §1.4.1 这种相邻小节就把 §1.4 截断到只剩标题和开头一句（用户截图里模型说「你给的书页只有 §1.4 的标题和开头一句」正是此因）。② 问答书页渲染 `renderOne` 固定 1400px 长边 + `toDataURL('image/jpeg', 0.82)`，八页一次发确实偏大偏慢。③ 讲义面板 `generateLesson` 的 `sources` 只认「发现的候选 + 扫描件」，用户自备资料（笔记/网页/PDF）没有入口，`LessonPanel` 无任何文件/链接输入。

**声明范围**：① `scannedPdf.ts` 新增 `depthOf`（章=0、`1.4`=1、`1.4.1`=2、认不出编号记 −1 当最浅处理），`rangeOf` 结束边界改为只允许 `depthOf ≤ 当前深度` 的条目结束当前节——§1.4.1 不结束 §1.4（当正文继续提取），只有同层 §1.5 或更浅的第 2 章才结束。② `renderOne`/`renderDocPages`/`renderPages`/`renderFilePages` 全链加 `quality` 参数（默认 0.82 不动），新增问答专用 `ASK_PAGE_LONG_EDGE = 960`、`ASK_PAGE_JPEG_QUALITY = 0.6`，`deskAsk.ts` 问答支路改按 960px/0.6 渲染书页。③ `deskLesson.ts` 新增 `describeUserMaterial(attachments)` 帮助文本 + `generateLesson` 加 `attachments` 参数（`sources` 补 `origin:'user-import'`、`license:'读者自有资料（不公开）'`、`paraphrase-only`，binary/pdfscan 跳过），`LessonPanel.tsx` 加「添加资料」文件选择（`readScanAttachment` 每文件判扫描件）+ 网址输入（`urlsToAttachments`）+ 附件 chips + 入口文案。**明确不做**：不 push main、不部署、只改不提交、零新依赖；整理/关联探索面板不加资料入口（本轮只讲义面板）。

**改法**（2 源文件 + 2 组件/流程文件 + 3 测试文件，零新依赖）：见上。测试新增 3 项——scannedPdf.test.ts 2 项（次级标题 §1.4.1/§1.4.2 不结束 §1.4、无同层下一节时更高层第 2 章结束且子标题照跳）、deskLessonScan.test.ts 1 项（用户资料进 sources：origin/title/license、帮助文本、图片附件进 ContentPart）；deskAskScan.test.ts 断言更新为 `renderPages(..., 960, 0.6)`。

**验证**：四道门全绿——verify:content ✓、typecheck ✓、**424 tests**·43 files ✓（原 421，+3 新测试）、build ✓（仅既有 >500kB chunk 警告）。

**已知缺陷**：① 认不出编号的条目按最浅（−1）处理，会结束上一节——真实教材目录若写成不带编号的「高斯定理」这类条目标题，仍可能误截（`matchSection` 命中靠编号/词重合，`rangeOf` 的边界判断对无编号条目保守）；② 960px/0.6 是问答支路的折中值，真实供应商下的清晰度与体积平衡待用户真 key 实测；③ 讲义面板资料入口只做「读正文进 sources + 帮助文本」，扫描件 PDF 提示「先经整理步骤带出页区间」，未做资料直接参与逐节书页渲染。

---

## 2026-11-28 · QoderPeng1 · 图谱／关联探索／实验室同款迁移到后台任务仓库（已完成）

**用户指令**：「图谱关联探索实验室同款迁移，要求完成」——把 #99/#100 已做完的工作台三模式迁移，同款推广到剩下三个板块：图谱（MapGenerate 导图生成、MindAssist AI 改图）、关联探索（Explorer）、实验室（GenPanel 现场生成），全部挂进 `apps/web/src/app/taskStore.ts`，让切标签页／切路由不再中断长文本生成。

**先核对（不盲改）**：三个板块的生成入口仍是组件内 `useState` + `useRef<AbortController>`，卸载即 abort（MapGenerate/MindAssist/GenPanel/Explorer 的清理函数）或结果随卸载丢失。工作台三模式已在 #99/#100 迁到 taskStore（`ask:`/`organize:`/`lesson:` 前缀），本轮把其余三块迁齐。taskStore 的 `TaskProgress` 多步字段（`step`/`total` 给关联探索数字步、`stage`/`plan`/`tool`/`tail` 给实验室步骤名）在 #82 已扩展好，直接复用。

**声明范围**：① atlas 两入口——`MapGenerate` 迁 taskStore（`mapgen:${id}`，`beginTask(taskId,'atlas',name)` → `generateMind(...)` → `t.done({collected, result})`）；`MindAssist` 迁 taskStore（`assist:${id}`，`interface AssistResult {ask, result, diff}`，`updateMind(..., t.signal, onProgress)` → `t.done(...)`，点「应用」后 `clearTask`，差异预览从 task result 恢复）；`AtlasPage` 传 `id={workspace.id}`。② connection `Explorer` 迁 taskStore（`explore:${workspace.id}`，`interface ExploreTaskResult {turn, m}`；ask 时 `beginTask(taskId,'connection',q)`，`explore(..., t.signal, onProgress)` → `t.done({turn, m})`；fold effect 按 `turn.id` 去重后 `pushTurn`；进度 `step/total` 走 TaskProgress 数字步）。③ lab `GenPanel` 迁 taskStore（`lab:${id}`，GenProgress 的 `step`（'read'|'plan'|'code'|'repair'）映射到 TaskProgress 的 `stage`，`toTaskProgress`/`toGenProgress` 两个转换器；生成 effect 按 `taskSnapshot()[taskId]` 状态防重跑；恢复 effect 落结果；修复走 `beginTask` + `repairViz` → `done`）；`LabPage` 传 `id={wsId}`。④ taskStore 新增 `setTaskResult(id, result)`：任务已出结果后把最新结果盖回仓库。**明确不做**：不 push main、不部署、只改不提交、零新依赖；「标签页被完全丢弃后整页重载」仍会丢内存态（浏览器行为，如实记录）。

**迁移中抓出的真 bug（e2e-lab-gen 首跑当场挂「页面报错后自动修复一次并跑起来」）**：`repairViz` 复用同一 `run.id`、只递增 `repairs`，而恢复 effect 按 `id` 去重——修复结果与初始结果同 id，被当成「已应用过」跳过，页面永远停在「正在运行」。修法两处：① 恢复 effect 去重改按 `id:repairs:status` 版本串比较（`versionOf`）；② 新增 `setTaskResult`，让沙箱把 `running` 推进到 `ok`/`failed` 时同步给仓库——否则切路由回来读到的仍是任务里的旧 `running` 版，会重跑一次沙箱（GeoGebra/Pyodide 重载 CDN 要十几秒）。修后 e2e-lab-gen 16/16 全过。

**顺修**：`scripts/e2e-connection-pan.mjs` 硬编码 Chrome 路径、本机只有 Edge，改成与其他脚本一致的浏览器回退数组（测试脚本改动，非产品代码）。

**验证**：四道门全绿——`verify:content` ✓、`typecheck` ✓、**421 tests**·43 files ✓、`build` ✓（仅既有 >500kB chunk 警告）。e2e 七脚本全过：`e2e-lab-gen` **16/16**（9 浏览器工具免修复跑通＋隔离＋自动修复链＋Manim/Desmos/PhET＋刷新读回＋历史单条）、`e2e-lab-fit`、`e2e-connection-pan`、`e2e-linkage`、`e2e-tour`、`e2e-fix83` **13/13**、`e2e-scan-ask`（含切路由保活两项）。

**已知缺陷 / 下一步**：① 真实模型（用户 key）下切路由保活与断连恢复未实测（e2e 全用假模型拦截）；② 「切标签页」路径靠「不主动中止 + readStream 断连转清晰报错」兜底，浏览器内存节省器真正冻结丢弃标签页时的整页重载仍会丢内存态；③ 至此四板块迁移全部完成。

---

## 2026-11-28 · QoderPeng1 · 后台生成任务仓库：切标签页／切路由不再中断长文本生成（已完成）

**用户指令**：测试发现「切换浏览器标签页或切换网页路由再回来，长文本的生成任务就中断了」。用户把根因拆成两种：情况一（切标签页，浏览器为省电把任务暂停甚至销毁）→「请检查流式请求的保活逻辑」；情况二（切路由导致组件卸载丢任务）→「把生成任务的状态（如进度、结果）提升到全局（比如 Context 或 Zustand 里），并放到后台继续跑，这样切回来还能恢复」。我问「路由懒加载需要改吗」，答不需要；随后授权「你选择最好的方法修改」。

**先核对（不盲改）**：四个板块共 8 个生成入口，全是组件内 `useState` + `useRef<AbortController>`；其中 5 个卸载即 abort（AiDock 问答、MapGenerate、MindAssist、GenPanel、关联探索 Explorer 的 `useEffect(() => () => abort.current?.abort(), [])`），3 个不 abort 但结果随卸载静默丢失（DeskOrganize、DeskLesson）。路由懒加载不是根因——`<Routes>` 卸载/重挂组件才是。切标签页本身**不会**中断 fetch 流式请求（`chat()` 是 `reader.read()` 循环，无定时器/rAF），但浏览器内存节省器冻结/丢弃标签页会让服务端在中途断连，`reader.read()` 抛未捕获的 TypeError → 原始报错糊到界面。

**声明范围**：① 新建 module-level 后台任务仓库 `apps/web/src/app/taskStore.ts`——`Map<id, TaskState>` + `Map<id, AbortController>` + 订阅者列表，`beginTask`（同名重开先中止上一轮，返回 handle：`signal/progress/done/fail`，且只在仍是当前这轮时生效，防旧轮完成误写新轮）、`stopTask`（用户点停止）、`clearTask`；`useTask(id)` 走 `useSyncExternalStore`（按 `snapshot[id]` 引用做选择器，别的任务发进度不重渲染本组件）；`visibilitychange` 只在隐藏时把 running 任务标 `backgrounded`、切回可见还原，**绝不主动中止任何任务**；`beforeunload` 有 running 任务时弹浏览器原生确认框（文案由浏览器定，不能自定义，已向用户如实说明）。② `ai/chat.ts` `readStream` 读循环包 try/catch——中途断连（非 AbortError）转成清晰 `ModelError`「模型服务在回答中途断开了连接…」。③ 迁工作台三模式：AiDock 问答（卸载不再 abort，进度/答案挂 store，切回恢复）、DeskOrganize 整理（plan/scans 挂 store）、DeskLesson 讲义（draft/预览 changeset 挂 store，`lastDraft`/`preview` 用惰性 useState 从 store 结果恢复）。④ 只读 `taskSnapshot()` 供 e2e 验证。

**明确不做**：图谱（MapGenerate/MindAssist）、关联探索（Explorer）、实验室（GenPanel）三个板块的同款迁移**本轮不做**，列为后续轮（AGENTS.md §2.3 小步可验证、不四个板块同时开工）；不 push main、不部署、只改不提交、零新依赖；「标签页被完全丢弃后浏览器整页重载」仍会丢内存态（可恢复的只有已落盘的对话历史），这是浏览器行为，如实记录不作保证。

**验证**：四道门全绿（`verify:content`／`typecheck`／421 tests·43 files／`build`）；`scripts/e2e-scan-ask.mjs` **全过**——新增后台保活断言：问一条带 SLOWTEST 标记的问题（假模型晚 2.5 秒才回，留出切路由窗口），客户端切到图谱（组件卸载、不整页刷新）再切回，`taskSnapshot()` 读到任务 `done`、结果含原回答，真鼠标点开对话恢复出的回答与仓库一致；控制台无应用级错误。截图 `docs/evidence/bg-task-survived-{1366,420}.png` 两张目检——桌面与窄屏都显示「切到别的板块再切回来，回答照常完成」的恢复回答。既有扫描问答/整理/讲义 30 项全保持。

**已知缺陷 / 下一步**：① 图谱、关联探索、实验室三板块的同款迁移未做（同一根因，按四板块分轮）；② 「切标签页」路径靠「不主动中止 + readStream 断连转清晰报错」兜底，浏览器内存节省器真正冻结丢弃标签页时的整页重载仍会丢内存态（如实记录）；③ 真实模型（用户 key）下切路由保活未实测（e2e 用假模型）。

---


**用户指令**：贴出外部建议截图二（把 agent 的工作方式搬进代码：① 先拆再写、带前节摘要；② 小 agent 循环；③ 检查＋修复；④ agent 做的 demo 当范例放进提示词），指示「要把这种工作方式搬进代码，规定大模型工作方式」。经 A/B 确认选 **A：讲义检查＋重写**。

**先核对（不盲改）**：① 先拆再写＋前节摘要已实现——lab 三步（计划→画图核心→修复，HTML 由 shell.ts 确定性组装）、mindGen（大纲→逐枝＋检查修复轮）、deskLesson（逐节＋`prior_chapters` 前节一句话摘要）；④ 示例进提示词已有——NOTE_GENERATION §10 反模式对照。真正缺的是 ③ 对讲义的**逐节确定性检查与不合格单节重写**。

**声明范围**：`deskLesson.ts` 新增导出函数 `checkSectionDraft(md, ctx)`——① 栏目齐全：`[!problem]`/`[!focus]`/`[!training]`/`[!exercise]` 四必需块都在（认 `+`/`-` 变体，围栏代码块里的标记不计）；② 资源卡 span id 存在：`> [!res]` 必须带 span id 且在清单 `spans` 里，清单无 spans 时任何资源卡不合格；③ 无伪造出处：扫描件页码引用（《name》第 N 页）必须落在该节给定页区间，开头 frontmatter 与正文 h1 章标题不合格。`generateLesson` 每节写完后过检查；有问题的节把问题清单＋该节原文交回模型**重写一次**（多轮消息、书页图不重发），重写后再查取问题更少的一版、残余问题写进 unresolved（保真不丢内容），重写失败保留原节。

**明确不做**：lab/mindGen/exploreAi 不改（已具备拆分与修复轮）；小 agent 循环方案不采用（逐节检查等价覆盖）；契约文档不新写（检查项取自 NOTE_GENERATION R14/§3.5/§5.6）；不 push main、不部署、只改不提交。

**补记上轮漏落盘的 noContinue/8192**：JSON 五步（deskOrganize 合并/片段、deskLesson discover/读页/草稿、deskRewrite）全改 8192 输出上限＋`{noContinue:true}`——截断即报错不拼接（续写会把整个 JSON 重写一遍，拼接出两个 JSON 块必解析失败），chat.test.ts 已加 7 项、四道门全绿，此改法此前未写日志与接龙，本轮一并补记。

**改法**（1 源文件 + 2 测试文件 + 1 e2e 脚本，零新依赖）：`deskLesson.ts` 新增 `SectionCheckCtx`/`checkSectionDraft`（约 50 行），generateLesson 加清单 spans 读取（loadManifest，读不到按无片段处理）与逐节「检查→重写一次→取问题更少的一版」；deskLesson.test.ts 新增 6 项检查判定测试；deskLessonScan.test.ts 的 store/open mock 工厂补 readJson、既有 mock 讲义改栏目齐全版、新增 5 项重写流程测试（重写消息带问题清单与 span 提示、图不重发、重写合格采用、重写仍不合格保留原节＋unresolved、重写失败保留原节、span 在清单通过）；e2e 假模型首写故意漏栏目、重写才合规（isRewrite 判定取最后一条 user 消息），新增 2 项断言（两节各重写一次、预览采用重写版）。

**验证**：四道门全绿——verify:content ✓、typecheck ✓、**421 tests**·43 files ✓、build ✓；e2e `scripts/e2e-scan-ask.mjs` **33/33** 全过（含本轮新增 2 项「检查＋重写」断言：调用序列 [false,true,false,true] 两节各重写一次、预览含问题探讨/思维训练/练习与应用），截图 `docs/evidence/scan-lesson-1366.png` 等 6 张目检正常（预览弹窗显示重写后带栏目的讲义）。

**已知缺陷**：重写只在检查有问题时发生（代价＝该节多一次请求）；检查是确定性启发式（栏目/span/页码），「结构合规但写得不好」的内容质量仍靠提示词 rubric；span 校验按当前清单的 spans 判定（新发现的 web 候选没有片段，资源卡只能引用既有 spans 或改用 [!unsourced]）；真 key 下重写效果待用户实测。

---

## 2026-11-28 · QoderPeng1 · JSON 解析失败自动修复（已完成）

**用户指令**：贴出外部建议截图（针对「模型返回的 JSON 不完整或格式有误」报错逐条给修改建议），指示「修」。

**先核对（不盲改）**：截图建议里前五点本仓库已实现——① 截断续写：`chat()` 内续写循环（MAX_CONTINUE=3，已写部分作 assistant 消息回填 + user 消息续写，两 provider 单测覆盖）；② 输出上限：OUTPUT_CEILING 32K/64K、服务 400 报数字时 learnedCap 记忆回退、思考吃满上限自动放大重试；③ onDelta 全接线：exploreAi/deskLesson/mindGen 均传 onDelta 与步骤名；④ 步骤日志：logCall（step/model/finish/usage/thinking）；⑤ 429 Retry-After 退避。真正缺的只有第六点：JSON **语法损坏**（非截断）时 `extractJson` 硬失败、无修复轮。

**声明范围**：`chat.ts` 新增 `extractJsonWithRepair`——extractJson 失败且原文含花括号时，把原文发给模型按「只修语法（补括号、修转义、删 JSON 前后多余说明），不改任何字段值，不补原文没有的内容，缺失留空」修一次；修复成功用修复结果，修复失败报「模型返回的 JSON 不完整或格式有误，自动修复一次也没修好」；原文不含花括号直接抛原错（模型没输出 JSON，修不了，不浪费一次调用）。接线：deskOrganize（合并/片段 JSON）、deskLesson（discover/读页要点/草稿）、deskRewrite（重写方案）；单测补修复三态与相关 mock 工厂。

**明确不做**：截图建议已实现的五点不动；mindGen 不接（自带检查-修复轮）；deskAsk 与 scannedPdf 目录路线不接（散文非 JSON）；不 push main、不部署、只改不提交。

**改法**（2 源文件 + 3 接线 + 2 测试文件，零新依赖）：`chat.ts` 新增 `extractJsonWithRepair` 与 `REPAIR_JSON_PROMPT`；deskOrganize（finalize 改 async、片段 parseFragments）、deskLesson（discover/读页/草稿）、deskRewrite 共 5 处改用它；deskOrganizeScan/deskLessonScan 的 vi.mock 工厂补该函数；chat.test.ts 新增 4 项。

**验证**：四道门全绿——verify:content ✓、typecheck ✓（曾抓 finalize 变 async 后两处漏 await，已修）、**407 tests**·43 files ✓、build ✓；新 4 项覆盖：合法 JSON 不发起修复（fetch 零调用）、坏 JSON 修复成功（断言修复提示词与原文透传）、修复仍坏报「自动修复一次也没修好」、无花括号直接抛原错不浪费调用。

**已知缺陷**：修复调用只在解析失败时发生（代价＝一次额外小请求）；修复只做语法层（模型若在坏 JSON 里编了新内容，程序分辨不出——提示词已约束「不编内容」，但真 key 下效果待实测）；真 key 下「整理」报错场景的修复效果待用户实测。

---

## 2026-11-28 · QoderPeng1 · 扫描件简化：整理板块全书直发 + 讲义板块模型报节页码（已完成）

**用户指令**：①「整理教材这个板块把全书直接发给大模型，简化流程」；② 讲义面板定位选 **B 方案**——「页码让模型在方案里直接报，程序只验不越界」。

**起因**（三份讲义实测每章只截到开头一段）：真实教材目录条目不是「第 N 章」字面格式时（如「3　静电场中的电介质」），章级识别失效。实测：第 3 章 81–86、第 7 章 242–247、第 5 章 154、第 1/2 章 15–16/50–58——都是「章标题条目 → 目录表下一条目」的一小段，后续节因越出 uses 窄区间 0 图、按标题拟写。根因：整理指令解析 `matchChapters` 有无章条目时的编号前缀聚合兜底，但校验 uses 与逐节定位的 `matchSection` 没有——兜底只做了一半。

**声明范围**：① `deskOrganize` 去目录依赖——删 `scanTocFromFile`/`matchChapters` 调用与选章装箱，扫描件改**整书页图全发**（1100px 长边、≤40 张/条顺序分批、>40 张沿用「分批读片段 → 纯文本合并」；续轮整本书页图每轮重发、此前对话与方案随本轮重发）；`scannedPdf.ts` 删 `matchChapters`/`chapterRefs` 及相关测试；② 契约改 `lessons[].pages: [{from, to}]`（PDF 页码、与 sections 下标对齐、1≤from≤to≤numPages）替代 `uses`，`attachLessonPages` 只验不越界（越界条目置空，该节不带书页图）；③ `deskLesson` 逐节带图改读方案 pages，删 `matchSection` 定位与 uses 校验，`ScanRef` 瘦身为 `{name, file, numPages}`；④ 提示词 `WORKSPACE_ORGANIZE.md` v1.3（整书页图/分批编号/pages 契约/续轮重发，删多章选章与目录清单规则）、`NOTE_GENERATION.md` 逐节书页规则改由方案 pages 提供；⑤ 单测重写 + e2e 重造 + 四道门 + 截图。

**明确不做**：deskAsk 问答板块（仍目录定位、目录提取与 `matchSection` 全保留）；上轮说的「模型反馈缺图、程序自动补发」闭环（等全书直发实测后再议）；OCR；真实供应商 40 张上限实测；不 push main、不部署、只改不提交。

**改法**（4 源文件 + 2 面板 + 3 提示词 + 3 单测 + 1 e2e 脚本，零新依赖）：
- `scannedPdf.ts`：删 `matchChapters`/`chapterRefs` 与多章解析整段（约 60 行）——目录两条路（书签/视觉前 14 页）与 `matchSection`/`isChapterTitle`/`cn2int`/`parseToc` 只留给问答面板 deskAsk；新增 `pdfFilePages(file)`（复用 `openFileDoc` 缓存，只取 numPages 不渲染）。
- `deskOrganize.ts` 整文件重写：扫描件附件只 `pdfFilePages` 取页数；`scanRanges(numPages)` 按 40 页切批；>40 页时每批 `renderFilePages(1100px)` 渲染、消息只回「片段 JSON（fragments，range 字段）」，最后一条纯文本按片段合并；≤40 页单条直发（状态「正在发《name》整本书页图（第 1–N 页）」）；每条消息图注「第 [a]–[b] 张依次是 PDF 第 X–Y 页的书页图」+「PDF 页码 = 整本书从第 1 页连续数的页码，不是书页上印的印刷页码」；续轮 `priorLines` 整本书页图照发；契约 `lessons[].pages: (LessonPages|null)[]`（与 sections 下标对齐），`parsePlan` 取整/from≥1/to≥from，`attachLessonPages` 只验 `to ≤ numPages`（越界置 null、无扫描件清空）。
- `deskLesson.ts`：`sectionScan` 改读 `lesson.pages[i]`（`range` 与 `scans[0]` 齐备才渲染）；≤40 张内联「本节的教材书页」、>40 张先分批读要点再纯文字写正文（文案「本批用于「label」这一节」）；`ScanRef` 瘦身 `{name, file, numPages}`，`chapter`→`label`。
- `OrganizePanel.tsx`/`LessonPanel.tsx`：续轮文案改「整本书页图每轮重新发」（原「旧书页图不重发」失真）；讲义面板提示改「每节按整理方案里报的页区间发对应书页图（出处页码为 PDF 页码）」；`AiDock.tsx` 无需改（ScanRef 类型自动跟随）。
- 提示词：`WORKSPACE_ORGANIZE.md` v1.3——整书页图协议（编号/页码定义/分批片段 range/合并/续轮全发/水印），输出契约含 `pages` 示例与「宁可报小不要报大」；`NOTE_GENERATION.md` §5.6 书页来源改由方案 pages 报。
- 单测：`scannedPdf.test.ts` 删 chapterRefs/matchChapters 用例（deskAsk 用到的匹配函数保留）；`deskOrganizeScan.test.ts` 重写 7 项；`deskLessonScan.test.ts` 重写 6 项。共 32 项扫描相关单测。
- e2e `scripts/e2e-scan-ask.mjs` 重造整理/讲义支路：40 页单条直发（无目录调用）、续轮重发 40 张带此前对话、84 页 40/40/4+0 分批合并、讲义按方案 pages 逐节发书页（20/10 张）、refine 重写照带图；书签/无书签问答两条路线与水印判定保留原断言。

**验证**：四道门全绿——`verify:content` ✓、`typecheck` ✓、`test` 403/403（43 文件）✓、`build` ✓；e2e 33 项全过（含老浏览器 Map/WeakMap 补丁、目录二维码路线、水印像素断言）；截图 8 张进 `docs/evidence/`（`scan-organize-whole-1366.png`、`scan-organize-batch-1366.png`、`scan-organize-420.png`、`scan-lesson-1366.png`、`scan-lesson-420.png`、`scan-ask-vision-420.png` 等）。

**token 代价（如实）**：① 整理每次整本书页图一次发完：40 页书 1 条消息 40 张图，300 页书 ≈ 8 条页图消息 + 1 条纯文本合并；续轮**整本书页图每轮重发**（不省，这就是「简化流程」的代价，已在界面与提示词中说清）；② 讲义每节按模型所报页区间发书页图，相邻节页区间重叠时重叠页会重复发（页码以模型所报为准、程序只验不越界；「每章只截开头一段」的机制性病根移除——页区间不再依赖目录条目格式）；③ deskAsk 问答保持原样（读目录前 14 页）。

**已知缺陷**：40 张/条为占位上限（真实供应商图片数/单条上限待用户真 key 实测）；一次整理多本扫描件时页数校验按第一本书（多本校验待扩展）；无 key 时整理/讲义照旧降级为标注「示例」的预置内容。

**下一步**：用户换真 key 实测整书直发质量与单条图数上限；「模型反馈缺图、程序自动补发」闭环再议；按本轮约束只改不提交、不 push、不部署。

---

## 2026-11-28 · QoderPeng1 · 扫描 PDF 全工作台化：多章整章页图 + 续轮输入窗口（已完成）

**用户指令**：① 最终效果＝让大模型根据第 1、2、7 章生成讲义：程序先读目录，再把这几个章节的扫描图片发给大模型，大模型根据教材生成讲义——且不只这一次实验，**整个工作台**都要实现；② 大模型可能需要资料补充或进一步指令，需要用户输入窗口；③ 两份指令合并：「讲义正文生成肯定需要带上啊，难道还让用户输入两个指令吗」；④ 单请求图片上限按「1100px 长边、40 张分章」做。

**根因**（对「我要第二章的范围，怎么只截 2.1」）：目录表把「第 2 章」「2.1」「2.2」拍平成平级条目，`matchSection` 命中「第 2 章」后结尾取「下一条页码 −1」——下一条恰好是 2.1，于是只截 49–50 两页。程序里没有「章」的概念，整节范围 = 到下一个条目为止。

**声明范围**：① `scannedPdf.ts` 目录条目章级标记（书签路线带层级深度，视觉路线按「第 N 章」标题模式确定性识别），`matchSection` 章级范围修复（= 基础层，问答顺带受益）；新增 `matchChapters` 指令多章解析（第 1/2/7 章、中文数字、无章条目时按编号前缀聚合整章），多章各得整章范围；② `deskOrganize` 扫描件支路：目录页图 + 点名各章整章页图全发（1100px、单请求 ≤40 张，超出分章逐次请求、程序合并最终方案），续轮签名（历史 + 新材料，不重发旧页图）；③ 整理面板 + 讲义生成面板各加续轮输入窗口（模型按「还缺」提问，用户补指令/资料接着聊）；④ `deskLesson` 扫描接线：整理方案带章节归属（模型标 `uses`、程序按目录校验），逐节生成请求带对应章/节书页图，指令与方案从整理一路带到生成、用户不二次输入；⑤ 提示词：WORKSPACE_ORGANIZE 多章页图/分批/续轮/归属四组规则，NOTE_GENERATION 逐节书页图规则，SCAN_TOC 章级标记；⑥ 单测 + e2e + 四道门 + 截图。

**明确不做**：OCR；真实供应商图片上限实测（阈值先按 40 张写，实测待用户 key）；deskAsk 多章（仍单命中）；不 push main、不部署、只改不提交。

**改法**（4 源文件 + 2 面板 + 1 状态桥 + 3 提示词 + 2 测试文件 + 1 e2e 脚本，零新依赖）：
- `scannedPdf.ts`：`isChapterTitle`/`topNumber`/`cn2int`（中文数字 1–99）章级标记，`rangeOf` 章条目跳过自身子节、末章到书尾；`matchSection` 章级范围修复；新增 `matchChapters`（第 N 章、枚举、区间三种引用各命名章命中一次，支持中文数字与编号前缀聚合）。
- `deskOrganize.ts`：`SCAN_BATCH_IMAGES=40`、`SCAN_PAGE_LONG_EDGE=1100`；目录（书签/视觉前 14 页）+ 各章页图装箱 `packBatches`（前置图优先、按章分段）；多批时逐批发图读「片段 JSON（fragments / tocNotes）」，最后纯文本合并「按提示词合并，只输出整理方案 JSON」；每条消息图片从 [1] 起编号、`imageNumbering` 映射回 PDF 页；续轮 `prior` 签名（`## 此前的对话（续轮……）` + 读者指令 + 旧方案 JSON，旧页图不重发）；`attachLessonSources` 严格解析模型 `uses`（与目录 `matchSection` 互验）并可回退。
- `deskLesson.ts`：`sectionScan` 按节匹配目录、页数须落在 `lesson.uses` 覆盖的章区间（未覆盖不硬发）；≤40 张内联 `## 本节的教材书页`，>40 张先分批读书页要点（`workspace.lesson.i/n.read.k/m`）再把要点随正文请求发出（图不重发）；扫描件进 sources（`scan.` id、origin: user-import、license: 读者自有教材（不公开）、permission: paraphrase-only）；续轮输入进 `user_context.refine_instruction`，有旧稿 → task 改 revise。
- `AiDock.tsx`：`ScanRef`（文件名/条目表/页数）随整理方案存进面板状态，讲义 tab 读取，用户不二次输入。
- `OrganizePanel.tsx` / `LessonPanel.tsx`：各加续轮输入窗口——「补充并出方案 / 清空对话重来」与「补充指令 → 按补充重写」，续轮说明文案与 `plan.ask` 块展示。
- 提示词：`WORKSPACE_ORGANIZE.md` 多章页图五条 + 分批序言与编号契约 + 续轮契约 + `uses`（逐字章标题字符串数组）；`NOTE_GENERATION.md` 逐节书页图规则（页码按消息内编号、只转述不复制、license 对应 permission）；`SCAN_TOC.md` 章级标记；registry 同步注册。
- 单测：新增 `deskOrganizeScan.test.ts`（7 项：目录复用/章节范围/装箱/`uses` 校验与回退）与 `deskLessonScan.test.ts`（6 项：`sectionScan` 归属/uses 越界跳过/书页 source/读后写分批）。
- e2e `scripts/e2e-scan-ask.mjs` 扩到 33 项（四轮：多章、续轮、84 页跨批、讲义逐节+按补充重写）。

**验证**：
- 四道门：`verify:content` ✓／`typecheck` ✓／`test` **407 passed**（43 files，+2 扫描接线测试文件）✓／`build` ✓（仅 pdf.worker 1.18MB 的 chunk-size 警告，非错误）。
- e2e **33/33**：① 多章——「根据第 1、2 章生成讲义」调用 [14,40]：第 [15]–[34] 张＝第 1 章 15–34 页、第 [35]–[40] 张＝第 2 章 35–40 页，面板出「电磁学讲义：静电场 / 高斯定理」；② 续轮——「第 2 章再核对一遍」调用 [14,40,20]：目录按缓存复用不重读，只新发第 2 章 15–20 张，文本含「此前的对话（续轮」「读者：根据第 1、2 章生成讲义」；③ 84 页大本跨批——[14,40,40,4,0]：三条消息 40/40/4 张（第二条 [1]–[40]＝PDF 41–80 页、第三条 81–84 页），第四条纯文本合并（0 图）含「按提示词合并」+ 已读片段；④ 讲义逐节——静电场节 20 张、高斯定理节 10 张（uses 覆盖校验生效），`scan.` source 与「本节的教材书页」在位；输入「第 2 节的例题换成教材原题」后按钮变「按补充重写」，重写请求 task=revise + refine 指令 + 书页图带齐；四轮控制台零应用错误。
- 截图 6 张目检正常：`scan-organize-chapters-1366.png` / `scan-organize-batch-1366.png`（合并第 4/4 步提示）/ `scan-organize-420.png` / `scan-lesson-1366.png`（ChangePreview 新建 notes/电磁学讲义.md）/ `scan-lesson-420.png` / `scan-ask-vision-420.png`。

**已知缺陷 / 下一步**：
- 真实视觉模型（用户 key）下的目录读取、多章页图、逐节讲义与修订质量未实测——e2e 全部用拦截假模型；
- **token 代价如实记录**：讲义逐节生成每节带本节书页图，同章相邻节页区重叠部分会重发（静电场 20 + 高斯定理 10，其中 25–34 页重发一次）；>40 页的节走先读后写、书页只发一遍；续轮与目录复用靠 `tocCache`（键＝文件名+大小+修改时间）省下重复读目录；
- deskAsk 多章仍单命中（本轮只受益章级范围）；扫描件「补进笔记」出处写回仍未做；OCR 未做；
- 只改不提交（未 commit、未 push、未部署）。

## 2026-11-28 · QoderPeng1 · 修复老浏览器 PDF 报错 getOrInsertComputed is not a function（已完成）

**用户报错**（截图）：`this[#methodPromises].getOrInsertComputed is not a function`。

**根因**：pdfjs-dist 6.5.438 直接调用 `Map.prototype.getOrInsertComputed`——TC39 upsert 提案 2025 年才进浏览器，老浏览器没有这个方法。主线程 pdf.mjs 有 9 处（WorkerTransport.#cacheSimpleMethod、CanvasGraphics 渲染路径等），worker 侧 18 处。老浏览器一开 PDF，主线程当场抛这个错。

**声明范围**：① 新增按提案语义的 `Map.prototype.getOrInsertComputed` 补丁（只在没有时补，主线程与 worker 两个入口都先加载）；② pdf.js worker 从「官方 worker 文件按 ?url 资产直发」改为「自建 worker 入口（先补丁、再加载官方 worker 代码）」经 `GlobalWorkerOptions.workerPort` 接入；③ e2e 改造成先删原生方法再跑全链路（模拟用户的老浏览器，把这条回归锁死）。**明确不做**：不降级 pdfjs-dist、不部署、只改不提交。

**改法**（3 新文件 + 2 处接线 + 1 e2e，零新依赖）：
- 新增 `features/connection/map-upsert-polyfill.ts`：`'getOrInsertComputed' in Map.prototype` 检测，没有才 `Object.defineProperty` 补，语义按提案（已有值直接返回、函数只算一次）。
- 新增 `features/connection/pdf.worker-entry.ts`：worker 入口，先补丁再 `import 'pdfjs-dist/build/pdf.worker.min.mjs'`（官方 static 块在 worker 环境自动 initializeFromPort，无需其他代码）。
- `pdf.ts`：静态引入补丁；loader 改并行动态 import `pdfjs-dist` 与 `./pdf.worker-entry?worker`，设 `workerPort = new PdfWorker()`（不再设 workerSrc）。插曲：最初写成 `{ default: lib }` 解构，pdfjs-dist 没有 default 导出，dev 下 lib 是 undefined——e2e 首跑当场抓住，改回命名空间取值。
- `vite.config.ts`：`worker: { format: 'es' }`——pdf.worker 代码用到 import.meta.url（wasm 路径），iife 出包会炸。
- 单测新增 `map-upsert-polyfill.test.ts`：删掉原生方法 → 补上 → 语义正确、只算一次。
- e2e `scripts/e2e-scan-ask.mjs`：`Page.addScriptToEvaluateOnNewDocument` 在任何页面脚本前 `delete Map.prototype.getOrInsertComputed`，全部断言从此在补丁路径上跑；新增 2 项——「原生已删（has:false）」「app 补丁已接上（typeof function）」。

**验证**：
- 四道门：`verify:content` ✓ ／ `typecheck` ✓ ／ `test` **390 passed**（42 files，+1 补丁单测）✓ ／ `build` ✓。
- 产物检查：dist 里 worker 包装块 `new Worker('/assets/pdf.worker-entry-*.js', {type:'module'})`，真 worker 块开头就是补丁代码，主 bundle `workerPort=new n`。
- e2e **18/18**：老浏览器模拟（删原生方法）下，书签/无书签问答、整理支路、水印判定、页图渲染全部照常——补丁路径被整条锁住。
- 截图重拍目检正常（UI 未动）。

**补记（同日，用户二次报修 `CanvasGraphics[#pathCaches].getOrInsertComputed is not a function`）**：同一个错误换了 receiver——`CanvasGraphics.#pathCaches`（pdf.mjs:9886）与 `#operatorLists`（15498）是 **WeakMap**，worker 侧 `somCache`（43170）也是；本条目第一版补丁只补了 Map.prototype，老浏览器渲染书页图走到 `#pathCaches` 照样抛。**e2e 没抓住的根因如实记录**：老浏览器模拟只 `delete Map.prototype.getOrInsertComputed`，headless Chrome 自带原生 WeakMap 版，链路不炸、断言全过——这是模拟不彻底的假阴性。修法：补丁文件更名 `upsert-polyfill.ts` 同时补 Map 与 WeakMap（`pdf.ts` 与 `pdf.worker-entry.ts` 两个加载点不变，worker 里的 `somCache` 由同一文件覆盖）；单测改名 `upsert-polyfill.test.ts` 增 WeakMap 语义 1 项（对象键、已有值直接返回、只算一次）；e2e 老浏览器模拟改为 **Map 与 WeakMap 两个原生方法一起删**，两项断言改双检查（`{deleted,mapHas,weakmapHas}` 与 typeof 双 function）。四道门全绿（verify:content／typecheck／**391 tests**·42 files／build）；e2e **18/18** 全过。产物检查：worker 块开头即 Map+WeakMap 两段补丁，主 bundle 引用 `WeakMap.prototype`。

**已知缺陷 / 下一步**：补丁现覆盖 Map/WeakMap 两类 receiver（pdfjs 主线程与 worker 的 getOrInsertComputed 调用点已逐处核对，只有这两类）；其余同前——wasm（JPX/JBIG2 图片解码）路径打包后不可用（改前同样不可用，未见回归）；团队版线上站点要用新产物重建发布后老浏览器才生效，部署待用户授权；只改不提交。

---

## 2026-11-28 · QoderPeng1 · 扫描 PDF 四轮：去掉抹水印，改水印模板清单（判定过滤 + 提示词忽略）（已完成）

**用户指令**：①「需要把抹水印这一步取掉」；②「总结常见的水印模板（简洁），让大模型识别到水印文字时能忽略」。用户补充（经确认后执行）：扫描件判定改为「提取文字，忽略水印文字（依靠水印模板）后，计算字数」；**模板不能太宽，优先保证正文不缺失（宁漏勿杀）**；水印剔除只针对文字本身（只删短语字符），不把水印当标题剔除后面的文字；过滤只服务于判定字数统计，不动存盘/发给模型的原文；同一份模板清单两个用途（判定过滤 + 提示词忽略规则），共用一处定义避免漂移。

**为什么不再抹**（上轮代价如实记录的延续）：抹除是「区域抹平」不是「分离文字」——被水印压住的正文会一起消失，真实扫描页上这是不可接受的正文损失。改为页图原样发出、水印交给模型按提示词忽略，正文零损失。

**声明范围**：① 删除整条抹除链路（检测/缓存/矩形计算/渲染后抹平，含 #88 修过的 `textItemBox` 与其回归测试）；② `pdf.ts` 新增 `WATERMARK_PHRASES` 清单、`stripWatermarkPrefix`、`watermarkHint`，`isScan` 字数统计前先剔水印；③ 问答/读目录/整理三条提示词在 `promptFor` 后追加同一条忽略规则。**明确不做**：OCR、真实视觉模型实测、deskLesson 扫描件接线；只改不提交。

**改法**（2 个源文件 + 2 个测试文件 + 1 个 e2e 脚本，零新依赖）：
- `features/connection/pdf.ts`：`WATERMARK_PHRASES` 10 条完整水印句（仅供个人科研教学使用/内部资料，请勿外传/版权所有，翻印必究……），逐字符精确匹配、长短语在前；`stripWatermarkPrefix(line)` 只认行首/整行出现，短语后紧跟文字（`WM_WORD` 判定，如「内部资料室使用说明」）就整行不动——宁漏勿杀；命中则只删水印短语与紧跟标点（`WM_TAIL`），其余字符一律不动；`watermarkHint()` 由同一份清单生成「水印不是正文：识别到这类字样时忽略它，不要引用，不要写进回答或讲义」；`isScan` 改为 `p.split('\n').map(stripWatermarkPrefix).join('\n').trim().length >= 50` 后计数。
- `features/connection/scannedPdf.ts`：删 `pickWatermarkStrings`/`detectWatermarks`/`textItemBox` 与文档级缓存，`renderOne` 只渲染出 JPEG（渲染→cleanup→导出），页图原样发给模型。
- `features/workspace/deskAsk.ts`、`deskOrganize.ts`：`promptFor` 后 `prompt.text = \`${prompt.text}\n\n${watermarkHint()}\``——问答三分支、读目录、整理共用同一条规则，与判定过滤同源不漂移。

**验证**：
- 四道门：`verify:content` ✓ ／ `typecheck` ✓ ／ `test` **389 passed**（41 files；scannedPdf 删 7 项抹除测试，exploreAiScan 增 8 项——剔水印 4 项含「内部资料室」不动与 SAMPLE-WATERMARK 不动、判定字数 3 项、忽略规则 1 项；deskAskScan 系统提示词断言改含「水印不是正文」）✓ ／ `build` ✓。
- e2e `scripts/e2e-scan-ask.mjs` **16/16**：删「对照组找字位→实验组像素全变底色」2 项（抹除已不存在），增 3 项——页图原样发出、水印字还在图里（`renderFilePages` 出图 grid 采样 dark=23，交给模型按提示词忽略）；问答路线读目录与回答两条系统提示词都含「水印不是正文」；整理支路最后一条调用系统提示词同样含忽略规则。既有 13 项全部保持通过（书签路线只发 1 页、问答 [14,10]、整理 [14,10,14,24]、pdfscan 判定、出处映射第 25/32 页、控制台零应用级错误）。
- 截图 `docs/evidence/scan-ask-vision-{1366,420}.png`、`scan-organize-{1366,420}.png` 重拍目检正常。

**已知缺陷 / 下一步**：水印短语只认行首/整行，页中斜排水印、一行多短语、短语带页码后缀等都不剔除（宁漏勿杀，代价是这些水印字仍计入判定字数）；真实教材水印样式与真实视觉模型下的忽略效果未实测；deskLesson 扫描件接线、扫描件「补进笔记」仍待后续轮；只改不提交。

---

## 2026-11-28 · QoderPeng1 · 扫描 PDF 三轮：页图去水印 + 扫描件判定统一「一页 ≥50 字」（已完成）

**用户指令**：①「第一步：图片识别去水印」；②「第二步：条件统一使用为：一页要抽出 ≥50 个字才算有正文，否则作为图片扫描件处理」。

**根因**（对用户「不是改好了吗？先回答出现问题原因」的回答）：问答支路早用 `isScan`（≥50 字规则），所以截图里问答正常；但整理面板的 `readScanAttachment`（及关联探索的 `readAttachment`）沿用「有没有任何文字」的旧判定——电磁学.pdf 每页文本层只有「仅供个人科研教学使用！」一行水印（远不足 50 字），被当成有文字层的普通 PDF，`organizeContent` 只把前 8 页抽出的水印文字发给模型 → 模型只能答「第 1–8 页基本空白只有水印，第 9 页起完全没有可读正文」。三个判定点不一致是根因，水印文本层是触发器。

**声明范围**：① 书页渲染成图前自动检测并抹掉水印（几乎每页都出现的短文本），只把干净的页图发给模型；② 扫描件判定统一为 `isScan`（一页 ≥50 字才算有正文）——`readAttachment`、`readScanAttachment`、`gatherContext`（deskAsk 经它）从此同一条规则。**明确不做**：OCR、真实模型质量实测、deskLesson 扫描件接线；只改不提交。

**改法**（2 个源文件 + 2 个测试文件 + 1 个 e2e 脚本，零新依赖）：
- `features/connection/scannedPdf.ts`：新增导出 `pickWatermarkStrings(hits, sampled)`（抽 min(20, 总页数) 页文本层、逐页去重统计，≥80% 页出现 + 长度 2–40 + 带字母或汉字才当选）与 `textItemBox`（文本项 transform 四角纯矩阵外接矩形，旋转文本也成立）；`detectWatermarks` 按文档 WeakMap 缓存只算一次；`renderOne` 渲染后把命中水印串的文本项区域抹成本页底色（取框外一像素颜色补底，读不出文本层就不抹），抹完再 `cleanup`、出 JPEG。
- `features/connection/exploreAi.ts`：`readAttachment` 与 `readScanAttachment` 的「没有文字层」判定统一改为 `isScan(pages)`（电磁学水印款从此正确走 pdfscan）。

**验证**：
- 四道门：`verify:content` ✓ ／ `typecheck` ✓ ／ `test` **388 passed**（41 files，较上轮 +11：scannedPdf 水印挑选/外接矩形 7 项新增——含本轮补的「带字号文本不放大」回归项 + exploreAiScan 判定统一 4 项新增）✓ ／ `build` ✓。
- e2e `scripts/e2e-scan-ask.mjs` 扩到 **17/17**（合成 PDF 增标准字体对象与水印文本层，`buildPdf` 第三参）：新增 4 项——每页只有 16 字水印仍判扫描件（probe scan:true）、`readScanAttachment` 返回 pdfscan、对照组（不抹直接渲染）深色像素成片确认水印字真画得出、实验组（`renderFilePages` 出图）水印字每个深色像素都变成本底色（对照图逐像素找字位，去水印图同点位逐一核对，不再依赖文本项几何）。既有 13 项全部保持通过（问答 [14, 10]、整理 [14, 10, 14, 24] 等不变——整理支路因统一判定改走 pdfscan 分支，正是用户报的 bug 路径，现在被 e2e 锁住）。
- **e2e 抓出一个真 bug**：`textItemBox` 把 pdf.js 文本项的 `width/height`（已是文本空间尺寸、已含字号）当字形坐标套进带字号的 transform，宽高被再放大一遍——18pt 水印外接矩形算成 3528×324（实际 196×18），抹除矩形远超文字本身。合成页是纯色底所以「碰巧看不出」，**真实扫描页会被抹掉大块正文**。修复：只取矩阵方向（基线/字高单位向量），不重复乘缩放；补回归测试；e2e 对照组字盒中心采样点（1824,372）落在 300×400 画布外正是这个 bug 的读数，改为逐像素采样后锁死。
- 截图 `docs/evidence/scan-ask-vision-{1366,420}.png`、`scan-organize-{1366,420}.png` 重拍目检正常。

**已知缺陷 / 下一步**：水印抹除是「区域抹平」不是「分离文字」，被水印压住的正文一起消失（对扫描件页图喂模型是可接受代价，已记在代价注释）；几乎每页重复的页眉、短书名也会被当水印抹掉（冗余内容）；水印串每页有细微变化（页码后缀等）时只抹完全一致的串；deskLesson 逐节生成仍不读扫描件书页图（#87 已记）；真实教材水印样式与真实视觉模型质量未实测；只改不提交。

---

## 2026-11-28 · QoderPeng1 · 扫描 PDF 二轮：去 8 页上限 + 整理支路页转图（已完成）

**用户指令**：①「8 页的上限需要去掉，按照实际需求把对应章节的图片发送给大模型识别」；②「『整理』功能也要实现对 PDF 扫描件的识别」。用户同时指正：上一轮日志里「讲义生成（deskLesson，属 #81 在制品）的接线」说法不准——#82 已更正 #81 完成，deskLesson 逐节生成本体早已做完；没做的只是「把扫描件支路接进整理/讲义生成」这条线。根因核实（对用户问题的回答）：整理这条路只传文字——`readAttachment` 只抽 PDF 文本层，抽不出就当 binary 附件；`organizeContent` 从不把 PDF 页渲染成图。chat() 本身支持图片，缺的是整理这条路没构造图片消息。

**声明范围**：①去掉问答与整理里的章节页数上限（整节全发，到下一节为止，末节到书尾）；②整理面板接扫描件支路——扫描版 PDF 附件读目录（书签优先，否则视觉模型读前 14 页图）→ 发目录页图 + 命中章节整节页图（无上限）→ 讲义目录方案。**明确不做**：讲义生成（deskLesson，已由 #82 完成本体）与扫描件的接线、关联探索的扫描件支路、OCR；只改不提交。

**改法**（9 个文件，仍零新依赖）：
- `scannedPdf.ts`：删 `MAX_SECTION_PAGES`；`ScanToc` 增 `numPages` 与 `tocPages`（vision 路线复用已渲染的目录页图）；`matchSection(q, entries, numPages?)` 末节发到书尾；打开文档拆出 `openDocFromData`（按缓存键）并新增 File 源：`renderFilePages(file, from, to, longEdge)`、`scanTocFromFile(model, store, file, signal)`；导出 `TOC_SCAN_PAGES`。
- `deskAsk.ts`：`matchSection` 传 `toc.numPages`（问答同样去掉上限）。
- `exploreAi.ts`：`Attachment` 增 `pdfscan` 附件（扫描版 PDF，带原文件）；新增 `readScanAttachment`——有文字层照旧 `pdf`，无文字层标 `pdfscan`（关联探索仍用 `readAttachment`，行为不变）。
- `deskOrganize.ts`：新增扫描块流程 `buildScanBlocks`/`scanBlockText`——逐份 scanToc → 前 14 页目录图（vision 路线直接复用 `tocPages`，outline 路线现渲染）→ 整理要求经 `matchSection` 命中章节则渲染整节页图（1400，无上限）；图片接在正文后按顺序连续编号，文字块写清「第 [n] 张是 PDF 第几页」与程序读出的目录；`deskOrganize` 增 `onStatus` 进度回调。
- `OrganizePanel.tsx`：`addFiles` 换 `readScanAttachment`，chip 标「（扫描版）」，进度经 `onStatus` 显示（正在读目录/正在渲染某节书页）。
- `prompts/WORKSPACE_ORGANIZE.md` v1.1：新增「扫描版书页图」五条规则（章名以书页图与程序目录为准、页码以程序说明为准、引用按 [n]、看不清写进 stillMissing、扫描件不放进 moves 改名）；硬规则 5 改为只对加密/损坏附件说「只看到文件名」。

**验证**：
- 四道门：`verify:content` ✓ ／ `typecheck` ✓ ／ `test` **377 passed**（40 files，较上轮 +5：deskOrganizeScan 4 项新增 + scannedPdf 上限断言重写）✓ ／ `build` ✓。
- e2e `scripts/e2e-scan-ask.mjs` 扩到 **13/13**（含整理支路 4 项新断言，假模型 + 自造扫描件 PDF）：无书签问答调用由 [14, 8] 变 [14, 10]（整节 25–34 页全发）；整理支路——DOM 注入 PDF 附件 → chip 标「扫描版」→ 调用序列 [14, 10, 14, 24]（前两次是问答的；整理先 14 页目录调用，再 24 张书页调用 = 14 目录页 + 整节 10 页）→ 讲义目录显示「电磁学讲义：静电场 / 高斯定理」→ 控制台零错误。截图 `docs/evidence/scan-organize-{1366,420}.png` 目检正常（进度提示「正在渲染《电磁学.pdf》「第 1 章 静电场」的书页…」在位）。
- 上限去除后书签路线仍只发 1 页（1.4 节只有 1 页），行为不变。

**已知缺陷 / 下一步**：整节全发意味着长章节（几十页）的 token 消耗按实际节长走，真实电磁学教材上「问第 1 章」会发几十张图——用户明确要求去上限，代价如实记录；真实视觉模型（用户 key）读目录与按页问答/整理质量未实测；整理产出的讲义目录落盘后，「生成讲义」逐节写正文时 deskLesson 仍只读文字检索、不读扫描件书页图，这条接线待下一轮；「补进笔记」对扫描件出处仍给「无出处」提示；只改不提交。

**用户指令**：修改代码，让大模型能识别扫描图片。基本思路：用户提出需求时，先识别目录，找到 PDF 文档对应页码，再把对应页的图片交给大模型识别，减少识别全书所需的 token 消耗。

**声明范围**：本轮做「学习工作台 · 问答」的扫描件支路——工作区里的 PDF 抽不出文字层（扫描件）时：① 程序读目录（PDF 书签优先，没有就让视觉模型读前 14 页书页图，一次性建好「节 → 页码」表并缓存）；② 用户的问题与目录条目做确定性匹配，定位章节；③ 把该章节的书页渲染成图片（最多 8 页）随问题发给模型，出处按图片编号 [n] 映射回页码。**明确不做**：讲义生成（deskLesson，属 #81 在制品）的接线、OCR 打包、语义检索；只改不提交。

**改法**（11 个文件，零新依赖——pdf.js 已随包引入、chat() 已支持图片）：
- `features/connection/scannedPdf.ts`（新）：目录提取（`doc.getOutline()` 书签优先；没有就让视觉模型读前 14 页渲染图，正文起始页 printed→PDF 页偏移换算 + 无印刷页码条目按邻居插值）、章节匹配（编号相等 +100、编号前缀按深度加权 +40×节数、CJK 二元组重合、子串加分；阈值随问题长度 2/4）、`renderPages`（pdf.js 渲染成 JPEG 图，答案页长边 1400 / 目录扫描 1100，最多 8 页）、`parseToc` 校验（不足 2 条、无正文起始页、换算页码落出书外、全无页码 → ModelError）。文档与目录表按 `路径:hash|大小` 缓存。
- `features/connection/pdf.ts`：导出 `pdfjsLib()`，新增 `isScan(pages)`（无文字页占比阈值判断扫描件）。
- `features/connection/exploreAi.ts`：`gatherContext` 检测扫描件，`ExploreContext.scanned` 记录；`STOP` 词表导出复用。
- `features/workspace/deskAsk.ts`：三条支路——正常检索 / 扫描命中（问题+书页图，出处 [n] 映射回 PDF 页码）/ 扫描未命中（目录列表随问题发模型）；`workspace.ask.scan` / `workspace.ask.scan-miss` 两个步骤名接线。
- `prompts/WORKSPACE_ASK.md`：补「扫描版书页」回答规则（按 [n] 引用、只按程序给的映射写第 N 页、公式当数学看、「看不清」不得编造）。
- `prompts/SCAN_TOC.md`（新）+ `prompts/registry.json` + `ai/prompts.ts`：`workspace.scan-toc` 提示词注册（只给 JSON、目录条目按序、印刷页码看不清就不给）。
- `features/connection/scannedPdf.test.ts`（新，15 项）+ `features/workspace/deskAskScan.test.ts`（新，4 项）+ `explore.test.ts` 补 `scanned` 字段。

**验证**：
- 四道门：`verify:content` ✓ ／ `typecheck` ✓ ／ `test` **372 passed**（39 files，较上轮 +19：scannedPdf 15 + deskAskScan 4）✓ ／ `build` ✓。
- 新增 `scripts/e2e-scan-ask.mjs`（headless Chrome + CDP，仿 e2e-fix83，自造两份合成 PDF + 假视觉模型拦截）：书签路线（4 页、3 条书签）问「1.4 高斯定理」→ 只发 1 页图、出处 [1] 第 2 页；无书签路线（40 页扫描件）→ 第一次调用带 14 页目录图、第二次带 8 页正文图（封顶生效），出处映射回 第 25 / 第 32 页；控制台零错误。截图 `docs/evidence/scan-ask-{outline,vision}-1366.png`、`scan-ask-vision-420.png`（桌面 + 窄屏）目检正常。
- 假模型回答按 [1][8] 引用 → 界面出处 [n] 映射回页码、文件树显示 书/电磁学.pdf，全部断言 8/8 通过。

**已知缺陷 / 下一步**：真实视觉模型（用户自己的 key）读目录的 JSON 质量、真实扫描教材（电磁学）的目录匹配与公式理解未实测（无 key 不测真模型）；视觉目录与按节匹配只覆盖章节级定位，节内具体页定位（问题指向某页某图时）未做；讲义生成（deskLesson）与扫描件支路未接线，属 #81 在制品；「补进笔记」对扫描件出处（fileId 为空）目前给出「无出处」提示，扫描件问答写回讲义未做；只改不提交。

---

## 2026-11-27 · QoderWang2 · 实验室「字体不兼容」修复：模型文字改系统字体

**用户指令**：预览站点的实验室页仍存在字体不兼容问题（截图：「双纽线：两瓣从哪来」讲解页上一行混着两种字形），要求修改。

**根因**：违反本仓 R7（#83 日志：「模型生成的文字一律用系统字体」）。实测三个子集字体的 cmap：vein-text.woff（霞鹜文楷，1184 字）无「瓣、尼、卵」，vein-display.woff（小薇，1162 字）无「瓣」，vein-title.woff（1151 字）无「瓣、：」——模型文字里的「两瓣」「卡西尼卵形线」逐字回落到系统字体，与子集楷体的其余字混排。屏幕上的违例面全在 CSS：`.lab-gen-plan`（计划/讲解，整块模型文字）用 `var(--font-text)`；`.lab-bar-name`（生成时=模型标题）与 `.lab-bar-ask`（用户随手写的问题）用 `var(--font-display)`；`.lab-gen` 脚注复用 `.lab-caption`（楷体，内容=模型的 see/caveat），见 [lab.css](apps/web/src/styles/lab.css)。

**修法**（只动 styles/lab.css）：`.lab-gen-plan`、`.lab-bar-name`、`.lab-bar-ask` 三处改 `var(--font-ui)`；新增 `.lab-gen .lab-caption { font-family: var(--font-ui); }`——预置实验页脚注（人工核对文字）仍保留楷体不动。

**验证**：
- 四道门：`verify:content` ✓ ／ `typecheck` ✗（当时 3 处报错与本轮无关：工作区里 deskAsk/deskOrganize/deskRewrite 三个文件带有 APIyhf 轮次的 chat 六参数接线，本仓 chat.ts 无此签名——随同步轮补齐 chat.ts，见下条，现已转绿）／ `test` **341 passed** ✓ ／ `build` ✓。
- 新增 `scripts/e2e-fontfix.mjs`（headless Chrome + CDP，仿 e2e-fix83）：打开本地「光合作用」预置实验页，断言 `.lab-bar-name`／`.lab-bar-ask` 计算字体不再含 Vein、样式表 `.lab-gen-plan`／`.lab-gen .lab-caption` 均解析为 `var(--font-ui)`、控制台零错误；桌面 1366 + 窄屏 420 截图 `docs/evidence/fontfix-{1366,420}.png` 目检正常。

**已知缺陷 / 下一步**：模型真实生成页无法无 key 复现（GenPanel 无 key 即返回 null），生成文章区的最终观感待部署后实测；入口问候语 `.lab-bubble p` 仍用展示字体，工作区名含子集外字符时会回落，属展示设计、本轮未动；三文件与同步轮（见下条）一并解决；提交/推送/部署待用户授权（未提交）。

---

## 2026-11-27 · task/api-output-limit 剩余项 · 拆分生成 / 检查修复 / 用量日志 / 429 / 进度接线

**声明范围**：上一轮 PR #10 只改了 `ai/chat.ts`，这一轮解决问题清单里剩下的部分：
(1) 思维导图整图 JSON 拆成「先大纲、再逐枝」；(2) 核对不过的枝回喂模型修一轮；
(3) 每次调用记 finish_reason / usage / 步骤日志；(4) 429 按 Retry-After 重试；
(5) 各调用点接 onDelta 进度与步骤名。**明确不做**：思考参数开关、prompt 缓存、
便宜/强模型分工、费用上限与并发（清单「配额与成本」只做 429 重试）；只改不提交。

**改法**（17 个文件，全部留在工作区，未提交）：
- `ai/chat.ts`：每次调用一行日志
  `[vein-ai] step=… model=provider|model round=… finish=… max_tokens=… in=… out=… thinking=… chars=…`，
  key / baseUrl / 消息内容绝不出现；429 最多重试 2 次，按 Retry-After（秒数或 HTTP 日期，缺省 2s，上限 30s，可中断）。
- `features/atlas/mindGen.ts`：整图 JSON 拆成 大纲（title/rootText/branches 3–7 枝）→ 逐枝（每枝只带与本枝相关的笔记片段，BRANCH_NOTE_BUDGET 12_000）→ 合并 → checkOutput 核对 → 修复轮（违规明细回喂，一轮为限；模型改不了就按 checkOutput 的删除兜底）。`updateMind` 走单轮不改。
- 进度接线：`exploreAi`（300ms 节流，Progress 加 chars/thinking）、`deskLesson` / `deskAsk` / `deskRewrite` / `deskOrganize`（onDelta）、`MapGenerate` / `MindAssist` / `ConnectionPage` / `LessonPanel` / `AiDock` / `FileViewer` / `OrganizePanel`（展示「已写 N 字（思考 M 字）」）。

**验证**：`npm run verify:content` ✓；`typecheck` ✓；`test` **353 passed**（37 files；
`stream.test.ts` 补 finish/usage 断言，`chat.test.ts` 新增 429 重试 2 项 + 日志隐私 1 项，
`mindGen.test.ts` 端到端改为 大纲→枝→修复 三轮并新增大纲为空 / 枝无内容的失败路径）✓；`build` ✓。
**未用真实 key 实测**：拆分与修复轮的提示词效果、HTTP 日期式 Retry-After 均未实测；
进度 UI 在无模型时看不到动态效果。

**已知缺陷**：修复轮只修第一层枝的违规，枝内子树的问题靠 checkOutput 删除兜底；
无 key 路径（预置示例 / 提示接模型）未单独过 UI 截图。

**下一步**：真实 key 实测大纲→逐枝→修复全流程并截图；lab 画图核心的长 JSON 输出也改成同类拆分。

**同步进 Knowledge_Vein_Qoder-main（2026-11-27 夜，用户指令「以 APIyhf 为准，把 Knowledge_Vein_Qoder-main 和它同步」）**：本条目所述 17 个代码文件连同改动整体并入该仓工作区（涵盖下一「外部 PR」条目的 committed 改动）；Knowledge 端本轮字体修复（lab.css）、`scripts/e2e-fontfix.mjs`、`docs/evidence/fontfix-*.png` 保留，并回拷 APIyhf 使两仓工作区一致。Knowledge 复跑四道门：`verify:content` ✓ ／ `typecheck` ✓ ／ `test` **353 passed** ✓ ／ `build` ✓；`e2e-fontfix` 5 项断言复跑通过。两仓均未提交。

---

## 2026-11-26 · 外部 PR · 模型输出上限与续写（`ai/chat.ts`）

**问题**：接 API 生成长内容时常报「模型的回答太长，续写几次后仍未写完」。

**根因**：
1. Anthropic 分支一被截断就 `break` 报错，从不续写。理由「新模型不接受预填」不成立：续写追加的最后一条是 user 消息，不是预填。
2. 思考型模型（DeepSeek 思考模式、通义思考模式、Claude 新模型）的思考计入 `max_tokens`。各调用点按正文长度给 4096/8192，思考就能吃光上限：正文一个字没写就被截断，续写既没有断点，又会把思考重做一遍，三轮全耗在这上面。
3. 多数调用点没传 `onDelta`，走的是非流式，上限不敢放高。

**改法**（只改 `apps/web/src/ai/chat.ts`，调用点不动）：
- 一律流式请求；没传 `onDelta` 时进度回调为空操作。服务不理会 stream、照样回 JSON 的分流保留。
- 实际请求的上限取 `max(调用方值, OUTPUT_CEILING)`：Anthropic 64000，OpenAI 兼容 32768。调用方的值只作下限。上限只是天花板，没写出来的 token 不计费。
- 服务因上限过高回 400（正文提到 max_tokens 之类）时，按报错里给出的数字重试；找不到数字就退回调用方原值。这个上限按「provider|baseUrl|model」记在内存里，同一页面后续请求不再试错。与上限无关的 400 照旧直接报错。
- Anthropic 也走续写。
- 截断时正文为空（思考用光额度）：不续写，把上限翻倍重来；已经到了这个模型的上限，就如实报「全用在思考上」，不再空转。

**验证**：`typecheck` ✓；`test` **348 passed**（37 files；`chat.test.ts` 新增 7 项：Anthropic 续写、默认流式与上限、400 按报错数字回退并记住、无数字退回原值、无关 400 不重试、思考吃光后放大重来、到顶如实报错）✓；`build` ✓。**未用真实 key 实测**：各家对过高 `max_tokens` 的报错措辞是按公开文档推断的，回退逻辑需要用 DeepSeek、通义、Kimi 的真实 key 各跑一次确认。

**未做 / 建议下一步**：把整篇一次写完的调用（lab 画图核心、思维导图 JSON）改成「先大纲、再逐段」；JSON 输出不适合靠续写拼接。每次调用记下 `finish_reason` 和 usage，看清是哪一步超的限。

---

## 2026-11-26（夜七）· QoderWang2 · 验收修复五项交付（#83）

**用户指令**：验收单「主流程能跑通，但发布前要修：1 写入后撤销消失（严重，违 AGENTS.md §1 第 4 条）、2 预览操作栏在屏幕外（1366 宽笔记本 footer top 839px vs 可视约 800px）」；建议修「3 实验室讲解栏公式不渲染、5 示例工作区写入后文件栏看不到新文件」；第 4 条用户拍板「让 Qoder 按原决定接入博查」（搜索 key 可选、博查为默认），并指出此前「搜索引擎跨域被拦」的说法与其实测相反。6（GitHub 无令牌额度）/7（逐节重发提示词）本轮不做。用户自己修了 `styles/shell.css`（设置关闭 ✕），本轮不碰。

**根因与修法**：
1. **撤销消失**：`applyChanges → onWorkspace(replace) → ws 换新对象 → AiDock 的 store effect（deps 含 ws）重建 store → ChangePreview 检测到 store 变化重置回待确认**。`openStore` 只用 `ws.id/origin`，故 effect 改按 `[open, ws.id, ws.origin, tr, onStatus]` 重建（[AiDock.tsx](apps/web/src/features/workspace/AiDock.tsx)）；`filePath` 移入 `workspaceData.ts` 共用。
2. **操作栏出屏**：两层根因。CSS 层：grid 子项 `min-height:auto` 撑破 `max-height:84vh`，补 `min-height:0`＋`.chg-body{flex:1;min-height:0}`；**真根因**：预览遮罩 `position:fixed` 渲染在带 `backdrop-filter` 的 AI 坞里，磨砂祖先把 fixed 的包含块变成坞自己的盒子，遮罩随之出屏——`ChangePreview` 改 `createPortal(…, document.body)`（[ChangePreview.tsx](apps/web/src/features/workspace/ChangePreview.tsx)）。实测 1366×800 与 420×800 底栏均在可视区内。
3. **公式不渲染**：模板壳只转义文本。`shell.ts` 新增 `mathHtml`：`$…$`/`$$…$$` 在**组装时**经既有 katex 依赖 `renderToString`，界定符内侧要求非空白（避免「5$ 和 6$」误判），不成对原样保留；讲解、事实、see 三处接入（[shell.ts](apps/web/src/features/lab/shell.ts)）。
4. **博查接入**：先按 SYNC_AND_API §4.1 实测——**环境代理会同时干扰 curl 与无头 Chrome，须直连复测**（`--noproxy '*'` / `--no-proxy-server`），否则把「连不上」误判成「跨域被拦」；直连后无效 key 读到 HTTP 401、OPTIONS 回 `Access-Control-Allow-Origin: *`，跨域放行成立（用户的实测是对的）。新增 `ai/search.ts`（POST `/v1/web-search`，取 `data.webPages.value[]`）；prefs 增 `vein.search`（与模型 key 同一隐私规则：默认 sessionStorage、勾选才 localStorage、一键清除）；设置模型页独立搜索表单（无模型 key 也能保存）；`discoverResources` 三条路：有搜索 key→实时候选（license「待核对」、`Discovery.live`）／无搜索 key 有模型→模型候选／都无→样例；搜索失败或无命中如实说明后降级，不伪造结果。`SYNC_AND_API.md` §6 改写、`RESOURCE_DISCOVERY.md` 追加 §6。
5. **示例文件栏**：`registry.mergeWorkspaces` 原先总返回静态 `DEMO_WORKSPACE`、`syncTree` 对 demo 早退、阅读器只 fetch 静态 URL。新增 `overlayEntries/withDemoOverlay/readDemoOverlay`（[demo.ts](apps/web/src/store/demo.ts)）：保留已发布目录、只增删 `browser:true` 覆盖层条目；`listWorkspaces` 刷新时重并覆盖层；`syncTree` demo 分支走覆盖层；`FileViewer` 阅读覆盖层优先。

**边界**：`deskLesson.ts`/`LessonPanel.tsx` 含 #81 未提交在制品，只追加资源发现接线与标注，不重写逐节生成；不碰 `shell.css`；字体子集因新 UI 文案重跑（1184 字）。

**验证**：
- **四道门**：`verify:content` ✓ ／ `typecheck` ✓ ／ `test` **341 passed**（37 files：新增 search 4 项、发现三路径 4 项、shell KaTeX 1 项）✓ ／ `build` ✓。
- **e2e `scripts/e2e-fix83.mjs` 13/13**（headless Chrome 1366×800，复现用户环境）：预览底栏桌面/窄屏均在可视区；示例与新建浏览器工作区「确认写入」后撤销仍在、未重置回待确认；示例写入后文件栏见新文件、撤销后移除；设置搜索表单保存→只存当前标签页→一键清除；无效搜索 key 找资源如实报「搜索 key 无效」并降级样例；壳组装页 KaTeX 4 处（含 display）无裸 `$…$`、GeoGebra 双纽线与滑块 a 同步画出；控制台无应用级错误。
- **截图**：`docs/evidence/fix83-{preview-1366,preview-420,demo-after-write,browser-undo,settings-search,search-degrade,lab-math-1366,lab-math-420}.png`。

**已知缺陷 / 下一步**：博查真实 key 的检索质量待用户实测；真实模型生成质量沿用 #82 待用户 key；#6/#7 未做。**提交/推送已获用户授权（2026-11-26，全提交）**：`deskLesson.ts`/`LessonPanel.tsx` 里 #81 已完成的逐节生成连同其测试与提示词随本笔落盘；他 session 的日志条与 `slim-atlas-*.png` 证据、用户自修的 `shell.css` 一并提交（日志条引用了这两张截图，拆开会造成证据断链）；push 仅 `task/R3-QoderWang2`，不碰 main、不部署。

**部署（2026-11-26，用户授权「部署」，接龙 #85）**：以 `2e2fc65` 重建（入口 `index-DW4ZIHX9.js`）发布到**团队版** `vein-t0-probe-4588bqc00js.qoder.zone`（organization 需登录，内部预览），published 已验证。**公网个人版 `vein-probe-personal-dx7phlm8g8e.qoder.zone` 未更新**（仍 R3f 期 `index-BLJdGgeH.js`）：当前会话登录的是团队版账号，个人版发布须用户切换个人账号重新登录后再部署（ADR-0002：团队版不提供 public，比赛链接必须出自个人版）。匿名 curl 团队版 401 属预期；运行时证据沿用本地 e2e-fix83 13/13。

---

## 2026-11-26（夜六）· QoderWang2 · 工作台讲义生成改「逐节有界请求＋程序组装」（#81）

**用户指令**：「现在有两个并行会话在解决可视化、关联、图谱的 api-ai 接入，但是每次都是平地起高楼，导致又慢、输出上下文又不足、无法生成的问题。学习工作台应该面临的也有相同的挑战，尤其在生成整个讲义的时候，怎么解决」；担心「质量会不会保证，还是会变成一种模板化的死板的东西。不能调整接入 api 的输入输出上限吗」；认可方案「行，好」。

**根因**：与 #77 实验室同源——`deskLesson.generateLesson` 单次请求要模型从零写整篇讲义（`chapter.goal` 塞全部小节、`existing_note` 塞整篇旧文、8192 输出上限），节一多就撞 `ai/chat.ts` 续写熔断。输出上限是模型硬顶，调高只是更慢更贵更漂移，真正的杠杆是把整篇拆成逐节。

**范围**（只动 `deskLesson.ts`/`LessonPanel.tsx`＋其测试，NOTE_GENERATION 仅追加）：
- 新增确定性骨架助手 `splitSections`（按二级标题切节、保留引子）、`ensureHeading`（节标题兜底，正文一字不动）、`firstSentence`（取首句散文做下一节摘要）、`assembleLesson`（程序拼装：章引子＋逐节正文＋目录未覆盖的旧节全文）。
- `generateLesson` 改为按 `OrganizeLesson.sections` **逐节发请求**：每节只带「本节目标（`chapter.goal`）＋本节资源＋前序各节一句话摘要（`prior_chapters.takeaways`，至多 3 节）」，用契约已有字段，模型在 §3.5「固定骨架内容不固定」栏目里**自由写本节正文**（正文绝不模板化）。逐节进度回调 `onProgress`，`LessonPanel` 显示「正在写第 i/n 节：题名」。
- **修订保真**：按节定位，只把该节旧文作为 `existing_note` 传给模型；目录未覆盖的旧节由程序原样保留；单节失败不拖垮整篇（保留旧节全文或标注待补，其余节照常）。回应 #78「existing_note 不截断／保真优先」与「§5 补丁 vs 全文输出不一致留 R4 统一」。
- `prompts/NOTE_GENERATION.md` 追加 §5.5「逐节调用」说明（保留 #78 的 author 标记与 rubric 不动）。每节 maxTokens 仍 8192（逐节后单节输出体量小，无需改 `ai/chat.ts`）。

**不做**：不碰 #77 的 `features/lab/`/`VISUALIZE.md`/`lab.css`/`ai/chat.ts`；不碰 #78 的图谱/关联瘦身（mindGen/exploreAi）；不 push main、不部署、不装付费 API、不改 content/demo 来源声明。

**验证**：
- **四道门**：`verify:content` ✓ ／ `typecheck` ✓ ／ `test` **332 passed**（35 files，含本轮新增 `splitSections`/`ensureHeading`/`firstSentence`/`assembleLesson` 4 项，重点覆盖修订保真：目录未覆盖的旧节全文保留）✓ ／ `build` ✓（926ms）。
- **in-app Browser 无 key 冒烟**（localhost:5173/workspace，示例线性代数工作区）：打开 AI dock→「生成讲义」面板正常渲染（示例模式标注）→填题名「正交投影与最小二乘法」＋小节「正交投影,法方程与解的唯一性」→点生成→ChangePreview 出现「生成讲义与资源卡 / 新建 notes/正交投影与最小二乘法.md」＋「确认写入」按钮，「示例讲义」标注在位，**控制台 0 错误**。无 key 路径与 #79 已验证流程一致（逐节路径仅带 key 时启用）。

**已知缺陷 / 下一步**：真实模型（用户 key）逐节生成质量、跨节承接（R2）与修订保真须实测；桌面＋窄屏截图仍待用户打开 Browser 面板（#14 遗留）。推送/部署待用户授权。

---

## 2026-11-26（夜五）· QoderWang2 · 实验室生成重构：确定性模板壳＋模型只写核心（#77 交付）

**用户指令**：公网用 DS 模型生成「双纽线」可视化、指定 GeoGebra，近 10 分钟无果，报「模型的回答太长，续写几次后仍未写完」；「这么简单的东西都生成不完吗？？？那其他的大的可视化任务怎么办」；指派「你来」。

**根因**：旧管线让模型从零写满配单文件 HTML（双主题、阐释栏、滑块、KaTeX、无障碍、沙箱契约全赌模型记得），简单概念也要输出约 60 KB；计划＋写码两趟串行调用，写码趟撞输出上限后 `ai/chat.ts` 续写 3 趟仍撞（MAX_CONTINUE 熔断），且续写重发全文造成重复浪费。输出预算被页面壳吃掉，画图内容反而写不完——任务越大越必熔断。

**范围**：按 AGENTS.md「先确定性、后生成式」——新增 `features/lab/shell.ts`：`assemblePage(plan, cap, core, lang)` 由程序确定性生成整页（一屏布局、明暗主题、滑块/重置/步进控件、阐释栏与高亮、标题、caveat、KaTeX、键盘可达、`prefers-reduced-motion`、出错人话提示、首帧成功后自动 `veinReady`）；`slidersOf` 净化控件 key 并补默认规格；`checkCore` 核对核心代码（非空、≤60 KB、无 `</script>`、必须 `vein.onDraw`、禁存储/弹窗、只许钉版库地址）。模型只写一段 ```js 画图核心（`vein.stage/onDraw/loading/tex` 契约）。`generate.ts` 写码步改「写核心」、修复步只重发核心（旧存档无 `core` 字段时退回整页修复）；`GenRun.code` 仍是组装后的整页，沙箱/下载/历史界面零改动。`prompts/VISUALIZE.md` 升 v2.0（壳职责与核心契约分界）。Three.js 走 importmap，其余钉版库经典脚本注入。

**不做**：不 push main、不部署、不碰 R4 工作台文件；`ai/chat.ts` 流式与 `GenPanel.tsx` 进度 UI 属 #76 会话，未改。

**验证（2026-11-26 回填）**：

- **四道门**：`typecheck` ✓ ／ `test` 328 passed（35 files，含本轮新增 shell 15 项与 generate 控件规格/核心提取项）✓ ／ `build` ✓（1.01s）。
- **e2e**（`scripts/e2e-lab-gen.mjs`，假模型＋真 CDN 库＋真沙箱）：16/16 通过——9 个浏览器工具核心代码免修复跑通、沙箱隔离（存储/弹窗/越权地址被拦）、自动修复链（计划→核心→修复）、Manim 本地脚本、Desmos 替换、PhET 嵌入、刷新重载、历史单条。截图 `docs/evidence/labgen-*.png`。
- **复现用户失败案例**：双纽线＋GeoGebra 走新管线（壳组装＋手写核心经 `wrapHtml` 沙箱契约），headless Chrome 实测：曲线与焦点 F₁/F₂ 画出、拖壳滑块 a 2→3 曲线与焦点同步缩放（代数面板读数 ±1.414→±2.121）、加载提示首帧后自动隐藏、控制台零报错；桌面 1440＋拖后＋窄屏 390 三张截图 `docs/evidence/r77-lemniscate-*.png`。GeoGebra 冷加载 CDN 约需 20 秒，期间壳持续显示「正在加载……」，属预期。
- **落盘**：实现随并行会话共享提交 `b465965` 进 `task/R3-QoderWang2`（该会话声明此后不再改 lab 文件，交本会话）；本条与接龙 #80、重拍的三张双纽线截图为交付回填。

**已知缺陷 / 下一步**：真实模型（用户 key）生成质量未实测——核心代码体量已从约 60 KB 降到 15 KB 目标，续写熔断预期大幅缓解，但须实测确认；`GenPanel` 写码步标签仍写「写页面」，措辞待 #76 会话顺手改；续写额度与重复检测是否另调，视真实模型输出体量定。推送/部署待用户授权。

---

## 2026-11-26（夜五）· QoderWang2 · 长上下文瘦身：图谱 / 关联探索 / 工作台讲义（进行中）

**用户指令**：「其他几个板块好像有同样的毛病。API-AI后上下文太长模型生成不出来太慢。」——实验室（#77）之外，其余接模型的板块也要瘦身。

**实测根因**（字数为去掉维护者段落后实际发给模型的量）：

- **图谱**（`features/atlas/mindGen.ts`）：笔记按文件名序收满 48,000 字为止，相关的段落可能被不相关的挤掉；`MindAssist` 每次改图／「按资料更新」都重发全部笔记＋整张旧导图。
- **关联探索**（`features/connection/exploreAi.ts`）：学科元思考／跨学科并联逐节写作时，每节把此前全部小节全文作为「已经写好的部分」重发，第 n 节带 n-1 节全文，总量随节数平方增长；附件（文本 16k/份、PDF 24k/份）没有总量上限。
- **工作台讲义**（`prompts/NOTE_GENERATION.md`）：提示词 16,900 字全文发出（变更记录、用户原话、待确认的示例目录都没包 `<!-- author -->`）。`existing_note` 虽无上限，但**不截断**——修订走全文重写（`lessonChanges` 把模型返回的 markdown 整文件落盘），截断旧讲义会让模型看不到尾部、写回时丢内容。

**范围**：图谱笔记按相关度（图谱节点标题/别名、kb 标题、本次请求）排序选取，预算 32k、单段截断 2400，更新路径只送相关 12k（「按资料更新」例外：按原序收满预算，否则新材料会被旧图主题挤掉）；关联探索旧小节改「标题＋开头」摘要回传（最近一节保留全文），附件文本加 32k 总量上限；NOTE_GENERATION 维护者段落包 author 标记（16,908 → 15,960 字）。补测试。

**不做**：不动 #77 实验室重构、不重写 #76 的 R4 文件（只定点小改）、不 push main、不部署、不覆盖并行会话未提交在制品。提示词的质量规则正文（rubric、版式、文风）不删——瘦身只去重复与无关材料，不降质量底线。

**验证**：四道门全绿（`verify:content` / `typecheck` / 35 文件 328 tests / `build`）。`e2e-connection-pan` 全过（四种探索模式＋工作区文件树＋讲义图与公式＋无控制台错误），证据截图重拍。图谱生成面板无头自点（一次性脚本，跑完已删）：新建浏览器工作区→写笔记→`/atlas` 生成面板，新文案「与图谱越相关越优先」在位、1440/390 两档 overflowX 0、无控制台错误；证据 `docs/evidence/slim-atlas-gen-1440.png` / `-390.png` 目检。新增测试：图谱相关度选取/单段截断/预算丢弃/更新路径（mindGen.test.ts 16 条）、摘要回传与附件总量上限（explore.test.ts 49 条）。

**已知限制 / 下一步**：①讲义修订走全文重写，`existing_note` 不能截断（截断会丢旧讲义尾部）；`NOTE_GENERATION.md` §5「修订只输出补丁」与 `deskLesson` 的全文输出契约不一致，留给 R4 后续统一。②摘要回传后跨节引用（「用到前一节的结果」）的质量权衡须真实模型实测。③真实模型生成质量仍须用户 key 实测（沿用 #69）。

---

## 2026-11-26（夜四）· QoderWang2 · R4：工作台 AI 生成与维护（进行中）

**用户指令**：对照愿景列出工作台 AI 欠账（一键补进笔记、对话历史持久化、联网找资源、生成教材体讲义、AI 维护笔记均未做），定「先生成讲义，后编辑」，四步：①对话框收资料（文本/PDF/网页/截图）→AI 整理方案+讲义目录→确认落盘；②逐节联网搜资源做旁栏资源卡→逐节写教材体讲义存 notes/；③问答一键补进笔记+对话历史存 .vein/；④AI 改写选中段落先看差异、确认后写入、能一步撤回。「快，现在开始完成」「说中文。开始干」。

**范围**：续用 `task/R3-QoderWang2`（起点 `bb8cb94`）。新增 `features/workspace/` 的 changes（ProposedChange 写入闸门+before 快照撤销）、ChangePreview（差异预览）、deskHistory（.vein/desk/threads.json）、deskOrganize（步骤1）、deskLesson（步骤2）、deskPatch（步骤3）、deskRewrite（步骤4）；提示词登记 workspace.organize / note.generate / workspace.resources / workspace.rewrite。复用 `connection/exploreAi` 的 readAttachment/readUrl/gatherContext、`connection/pdf` 的 pdfText、`atlas/maps` 的 mapWriter、`connection/bridge` 的 before 快照撤销范式、NoteView 既有块级 undo。

**不做**：不 push main、不部署公网、不装付费 API、不改 `content/demo` 第三方来源声明、不覆盖并行会话未提交的 deskAsk 在制品（只追加）。

**搜索口径**：按 `SYNC_AND_API.md` §6 路线1——浏览器不能直连搜索引擎，资源由模型按 `RESOURCE_DISCOVERY.md` 提候选（带 uri/许可/局限，status=candidate），用户采纳后写 `resources/manifest.json`，讲义只引用不搬运；真实联网搜索（路线2 用户搜索 key / 路线3 本机伴随程序）仍待实测，不伪造搜索结果。

**硬约束**：AI 一切写入走提案→差异预览→确认/拒绝→可撤销；无 key 时生成降级为标注「示例」的真实样例，定位/补入/撤销等确定性能力完整可用；私人教材/PDF/截图/个人笔记只落用户自己的工作区存储，不进 Git、不上公网。

**验证（2026-11-26 回填）**：

- **四道门**：`verify:content` ✓ ／ `typecheck` ✓ ／ `test` 328 passed（35 files，含本轮新增 changes 10 / deskHistory 4 / deskOrganize 6 / deskLesson 6（含 ajv 校验 manifest.schema）/ deskPatch 7 / deskRewrite 5）✓ ／ `build` ✓（1.00s）。
- **浏览器端到端实测**（in-app Browser，`localhost:5173/workspace`，无 key 默认态，结构检查＋脚本驱动交互）：
  - 步骤1 整理：放资料面板（文件/网页/要求）→「给出整理方案」得标注「示例」的方案＋讲义目录＋「还缺」→「预览并落盘」开差异（新建 `notes/正交投影与最小二乘法.md`）→确认「已写入 1 处」→「撤销」回退、提示「已撤销刚才的写入」。
  - 步骤2 生成：选一节→「找资源」得 2 张资源卡（许可／可信理由／局限＋采纳勾选）→采纳后「生成讲义」开差异（新建讲义＋修改 `resources/manifest.json`）→「已写入 2 处」→撤销回退。
  - 步骤3 补进笔记：预置问答→「补进笔记」开差异（修改 `notes/2.1-列空间中的最近点.md`，插入带日期与「出处：[1]…[2]…」的讲解）→「已写入 1 处」→撤销；对话历史「记录」列表刷新后仍在（落 `.vein/desk/threads.json` 覆盖层）。
  - 步骤4 改写：选中正文浮出「AI 改写」浮标→无 key 点击诚实提示「改写需要接入你自己的模型……定位、补入与撤销不需要 key」（不伪造生成）；带 key 的差异/确认/一步撤销由 `deskRewrite.test.ts` 与 ChangePreview controller 覆盖。
- **实测中发现并修复两处缺陷**：① 在「整理/生成讲义」模式收起对话框后，唯一的重新入口（问答输入栏）只在该模式渲染，导致 dock 整个消失无法重开——收起时重置回问答模式（`AiDock.tsx`）。② 示例工作区文件不带 `path`，「补进笔记」按 `f.path` 定位失败——新增 `filePath()` 从原文地址 `/demo/<ws>/…` 推出存储路径（`AiDock.tsx`）。
- **截图**：in-app Browser 面板当前隐藏（`NATIVE_BROWSER_VIEWPORT_UNAVAILABLE`），桌面＋窄屏两张交互截图待用户打开本会话 Browser 面板后补；以上为结构＋脚本实测证据。

**已知缺陷 / 下一步**：真实模型生成质量与真实联网搜索（路线2/3）未实测；带 key 的改写差异/撤销仅单测覆盖，未做真实模型端到端；工作区导出（#68）仍欠。**已提交 `b465965`**（共享切片落盘，供 #77 在已提交代码上重构实验室模板壳）；本会话不再改 `features/lab/`、`prompts/VISUALIZE.md`、`styles/lab.css`、`ai/chat.ts`；推送/部署待用户授权。

---

## 2026-11-26（夜三）· QoderWang2 · R3f：删除无预置结果的单摆示例入口

**用户指令**：截图指实验室「单摆从小角度到大角度，周期怎么变」这条没做，删掉，提交、更新、部署，快一点。

**改动**（`features/lab/LabPage.tsx`）：`PRESETS` 移除 `result: null` 的单摆条（点了只回「示例模式只准备了这几道题」的死入口，#62/#65 遗留待定项就此结案）；随之 `PRESETS` 类型去掉 `| null`、入口卡「示例」签不再条件渲染、提示语列表去掉 `.filter(p => p.result)`。背景图版的单摆示意属装饰画，不动。

**验证**：四道门全绿（256 tests）；`e2e-lab-fit` 全过；公网无头实测 `/lab` 入口 3 条、全带「示例」签、不含单摆；线上 bundle `index-BLJdGgeH.js` 与本地一致。实现笔 `2487a33` 已 push、已部署（接龙 #74）。

---

## 2026-11-26（夜二）· QoderWang2 · R3e：重跑字体子集修「一行两字体」

**用户指令**：两张截图（入门大标题「知脉 · 入门文档」、正文「切换到英文界面」）指出「这里的字体不一好丑」，改完提交、更新、部署。

**根因**：标题 / 正文用子集字体（站酷小薇 / 霞鹜文楷 / Noto Sans SC，见 `styles/fonts/NOTICE.md`），子集自首个提交 `1c89f23` 后没重跑。R3 起新增的界面字不在子集里：`vein-title` 缺「入门文档英换」等 6 字、`vein-text` / `vein-display` 缺「英」，这些字回落系统黑体，与其余楷体 / 小薇混排成一行两字体。

**改动**

- `scripts/fonts/build_fonts.py`：标题子集字符集从手工 `TITLE_TEXT` 清单改为 `collect_with_content()`（界面源码 + 示例 kb/graph 现取），与 display/text 同口径，手工清单漏字的缺陷类不再复发；`TITLE_TEXT` 保留作兜底注释。
- 重跑三个子集（源字体为 OFL：站酷小薇、霞鹜文楷 v1.530、Noto Sans SC VF，下载到临时目录、不入库）：`vein-title.woff` 1147 字 / 441 KB、`vein-text.woff` 1147 字 / 290 KB、`vein-display.woff` 1127 字 / 193 KB。cmap 复核「知脉入门文档英文界面换到需要你点一下授权这个工作区打不开」缺字 0（标题个别数学符号 ⊥⇔ 小薇本就没有，回落属预期）。

**验证**

- 四道门：`verify:content` ✓、`typecheck` ✓、26 文件 / 256 tests ✓、`build` ✓。
- `e2e-tour.mjs` 16 项全过。
- 无头截图两张目检：`docs/evidence/r3e-guide-{top,lang}.png`——大标题整行站酷小薇、正文「英文」回霞鹜文楷，`document.fonts` 三套均 loaded。

**已知缺陷 / 未验证**

- 子集变大（标题 57→441 KB）：换来全覆盖不再漏字；首屏多约 0.5 MB 字体，属可接受代价。
- 源字体文件不入库（OFL 允许子集再分发，子集 woff 已带许可声明）；下次改界面文案仍须重跑脚本。

---

## 2026-11-26（夜）· QoderWang2 · R3d：封面导览按钮改磨砂玻璃归位四签之下、入门标题与目录艺术化、拓印装饰

**用户指令**：两张截图（入门目录栏、入门页首）＋四条——①「第一次来跟着导览走」放回四大按钮下面，按键要苹果式半透明磨砂感；②目录栏目做得艺术一点；③大标题就写「知脉 · 入门文档」；④入门页加拓印装饰。**本轮未获 commit / push / 部署授权**，收尾时询问。

**范围**：同一本地分支 `task/R3-QoderWang2`（HEAD `cf01e8b`）。**不做**：改导览站点内容、动九节结构、合并 main、部署。

**改动**

- **封面导览按钮**（`app/CoverPage.tsx`、`styles/cover.css`）：DOM 移回四张标本签 `</nav>` 之后；样式改磨砂玻璃胶囊——半透明纸色底（surface 52%）+ `backdrop-filter: var(--blur)`（saturate 180% blur 20px）+ 内侧高光 + 发丝描边，hover 提亮微浮、箭头右移；删掉 R3c 的宽屏 fixed 底部吊舱媒体块（用户改主意，不再要页面中心）。
- **入门标题对调**（`app/GuidePage.tsx`）：h1 = 「知脉 · 入门文档 / Vein · Field guide」，朱砂 overline = 「从一节讲义开始 / Start from one lesson」。
- **目录艺术化**（`styles/guide.css`）：目录做成标本签纸卡——双细框（外 1px 墨 70% + inset 4px/5px 发丝线）、3px 直角圆角、半透明纸底；「入门」标题改朱印小签（seal 底、纸色字、0.18em 字距）；编号改等宽字体，hover 朱砂 + 右移 2px；卡右下角压一枚叶脉拓片（opacity .45）。
- **拓印装饰**（`app/GuidePage.tsx`、`styles/guide.css`）：页首右上角大蛛网拓片（200px、tilt 12、opacity .3、absolute、pointer-events none，窄屏 ≤899px 隐藏防横向溢出）；四个工作空间 dt 右侧各带本板块标本小拓片（40px，feather/nautilus/web/leaf，dt 改 flex 仅作用于 data-space，FAQ 不受影响）。

**验证**

- 四道门：`verify:content` ✓、`typecheck` ✓、26 文件 / 256 tests ✓、`build` ✓。
- `e2e-tour.mjs` 16 项全过（入门九节、英文汉字 5、窄屏 overflowX 0、控制台无错误）。
- 无头 Chrome 截图四张目检：`docs/evidence/r3d-{cover-glass,guide-top,guide-spaces,guide-narrow}.png`。结构检查：按钮在 nav 之下、backdrop-filter 生效、圆角 999px；h1/overline 文案对调正确；目录卡 1px 边框 3px 圆角、hero/toc 拓片在位、四枚 space 拓片；1440 与 390 两档 overflowX 均 0，窄屏 hero 拓片 display none。

**已知缺陷 / 未验证**

- 磨砂玻璃依赖 `backdrop-filter`；不支持的旧浏览器回落为半透明纸色底（仍可读，无白屏风险）。
- 本轮改动已随 `3539516` 提交、push `task/R3-QoderWang2`、部署公网（见接龙 #73 与 R3e 验证段）；main 仍 `68b280b`，合并由用户定。
- 沿用缺口：工作区导出缺失（#68）、真实模型 / 真实仓库未实测（#69）。

---

## 2026-11-26（晚）· QoderWang2 · R3c：导览递归修复、力学样例下沉、封面导览入口与入门文档视觉重做

**用户指令**：五张截图反馈——①导览第 10/22、11/22 两站把整站递归套进实验室 iframe；②力学思维导图应作为记忆图谱「选一个工作区」层的样例、右上角标 demo，而不是现在的地图类型签形式；③封面导览入口不显眼，做成好看按钮，随后追加「能不能更醒目？比如放在页面中心」；④入门文档太单调，参考整站风格重做美工（装饰、板块、按钮）；⑤问最新是否合并 main（答：没有）。开工时未获 commit / push / 部署授权；收尾时用户勾选授权三项，均已执行（见验证段与接龙 #71）。

**范围**：同一本地分支 `task/R3-QoderWang2`（HEAD `ef66d2e`）。**不做**：合并 main、改力学导图数据与挂载规则、动 `content/demo` 来源声明。

**改动**

- **导览递归修复**（`app/tour/Tour.tsx`、`features/lab/LabPage.tsx`、`styles/lab.css`）：根因链＝托管 SPA 回退把静态实验页地址解析成站点本身 → 同源 iframe 共享 sessionStorage 的导览进度 → iframe 内导览把 iframe 导航到站点路由 → 无限嵌套。两层防御：导览只在顶层窗口渲染（`IN_FRAME`，node 环境安全写法）；lab iframe onLoad 检测 `contentDocument` 里出现 `#root` 即判回退，显示说明与「重新加载」（换 nonce 重挂 iframe）。
- **力学样例下沉**（`features/atlas/AtlasPage.tsx`、`styles/atlas.css`）：地图类型签只留思维导图 / 个人记忆图谱；力学导图改为工作区选择层的示例卡（仅示例工作区在列时显示），右上角金色 DEMO 签（`.pick-card.art > span.pick-badge`，优先级压过 art 卡的 span 定位），深链 `?ws=&map=mechanics` 不变；力学页内不再渲染类型签与「更新」按钮，面包屑用正式题名。
- **封面导览入口**（`app/CoverPage.tsx`、`styles/cover.css`）：文字链接改实色胶囊（locate 图标 + 问句 + 箭头）。宽且够高（≥1200px 且 ≥801px，封面恰好一屏不滚动）用 fixed 吊在页面底部正中，纸环光晕托离地形图；其余档位回落为左栏通栏按钮、位置提到四张标本签之前。DOM 里按钮移到 entries 之前，窄屏第一屏可见。
- **入门文档视觉重做**（`app/GuidePage.tsx`、`styles/guide.css`）：hero 点阵底 + 朱砂 overline「知脉 · 入门文档」；目录与九节标题编号（decimal-leading-zero / 朱砂节号 + 发丝线）；四个工作空间各带矿物颜料菱形点与「打开……→」动作链接；FAQ 朱砂问号圆签；快捷键表头填底。hero 是 header 不是 section，九节结构不变（e2e 校验沿用）。

**验证**

- 四道门：`verify:content` ✓、`typecheck` ✓、26 文件 / 256 tests ✓、`build` ✓。
- `e2e-tour.mjs` 16 项全过（含入门九节、英文汉字 5、窄屏 overflowX 0、控制台无错误）。
- 无头 Chrome 截图八张目检：`docs/evidence/polish-{cover,atlas-pick,mechanics,guide}-1440.png`、`polish-guide-{spaces,faq}-1440.png`、`polish-{atlas-pick,cover}-414.png`。结构检查：1440×900 胶囊中心 x≈720（页面正中）、与记录卡 / 索引 / 页脚零重叠；选择层三卡含「力学思维导图 [demo]」；力学页类型签 0、思维导图页 2；窄屏 overflowX 0。
- 公网复核：`/visualizations/photosynthesis.html?embed=lab` 返回真实静态页（curl 带 `Accept: text/html`），iframe 内无 `#root`、导览卡仅 1 张——用户截图的递归态在当前线上复现不出，修复属防御性（回退是真实边界故障）。
- 部署后公网验收（用户授权 commit/push/部署后）：五个深链 curl 带 `Accept: text/html` 全 200，线上 bundle `index-KwxyK02S.js`；无头自点六张 `docs/evidence/public-r3c-*.png` 目检＋结构检查：胶囊 fixed 且中心 x=720、导览 10/11 站 iframe 内无 `#root` 且 0 张卡、顶层 1 张（递归断掉）、选择层 demo 卡在位、入门九节、窄屏通栏胶囊 overflowX 0、控制台 0 错误。实现笔 `6ba836b` 已 push `task/R3-QoderWang2`，发布 published committed。

**已知缺陷 / 未验证**

- 递归根因是托管回退的瞬态；防御修复未能在公网复现原故障态下回归（只能构造回退条件单测式验证）。
- 封面胶囊 fixed 档依赖「封面恰好一屏」；矮屏 / 窄屏回落通栏按钮，位置与宽屏不同（有意）。
- 力学导图仍是整图示例、不参与挂载（沿用 #58 口径）；真实模型 / 真实仓库未实测（沿用 #69）。
- 本轮改动已提交 `6ba836b` 并 push `task/R3-QoderWang2`、部署公网；`ef66d2e` 此前已部署但未 push，随本轮 push 一并进远端。main 仍 `68b280b`，合并由用户定。

---

## 2026-11-26（下午）· QoderWang2 · R3b：实验室现场生成、提示词审查与修正、GitHub 同步

**用户指令**：「可视化的其他工具能否正常和高质量调用以及呈现？各个板块的内置 prompt 是否写得好、高质量？API 的 AI 读的是内置 prompt 还是去 GitHub 读？工作区 GitHub 的功能也需要实现」。用户同意提供测试用的模型 key 与测试仓库（经环境变量），**截至本条写完仍未设置，真实模型与真实仓库均未实测**。仍不得 commit / push。

**范围**：同一本地分支 `task/R3-QoderWang2`。**不做**：接入工作台问答、整理资料、生成讲义、图谱助手、出题这五个位置（审查结论：提示词都还不能直接接）；工作区导出为本地文件夹；流式输出。

**现状回答（查证后）**

- 提示词在**构建时**经 Vite `?raw` 打进网站代码，运行时不去 GitHub 或站上读；工作区 `.vein/prompts/<位置>.md` 可覆盖同名位置（共用底线不可覆盖）。
- 改之前实验室**没有任何生成路径**：工具按钮是摆设，预置之外的问题只回一句「示例模式只准备了这几道题」；登记表 `lab.visualize` 写着「提示词未写」。

**改动**

- **实验室现场生成**（`features/lab/generate.ts`、`GenPanel.tsx`、`toolCaps.ts`，提示词新建 `prompts/VISUALIZE.md`，从 `visualization-demo` 训练成果 v3.0 蒸馏）：计划 JSON → 单文件 HTML（或本地脚本）→ 沙箱运行 → 报错或白屏时自动修一次 → 仍不行如实显示错误原文与「再修一次」。工具分四类且只写实测事实：网页内运行（GeoGebra、JSXGraph、Plotly、D3、Matter.js、3Dmol、Three.js、Matplotlib/Pyodide、原生 WebGL）、嵌入 PhET（50 个模拟地址逐个核实 200，模型只能从清单挑）、本地代码（Manim、MATLAB、PyTorch、Mathematica、VPython、Blender）、要授权的换替代并写明原因（Desmos→JSXGraph、Falstad→D3、JSmol/ChemDoodle→3Dmol、BioDigital/Z-Anatomy→Three.js）。生成结果存工作区 `.vein/lab/runs/<id>.json`，地址 `?run=` 可读回，会话历史一问一条。
- **沙箱隔离**：页面以 `data:` 地址放进 `sandbox="allow-scripts allow-same-origin allow-downloads"` 的 iframe——data: 文档来源匿名、与本站不同源。最初用 srcdoc + 无 allow-same-origin，实测 GeoGebra 访问不了自己建的内层框架（SecurityError），据此改。外壳注入内容安全策略（只放行实测过的 CDN）、内存版 localStorage / cookie 替身（GeoGebra 读 cookie，在 data: 页面会抛错导致白屏）、报错与「画完了」回报。
- **提示词审查**（单独做了一轮审读，逐条对照代码核实后修）：分步写作时后续小节看不到已有节点 id（图块解析时已剥掉）→ 每步附「已有节点」表；节名与说明分开传；收尾一步的图块不再丢；`generalizes` 方向统一为特例 → 一般（示例 meta.md 的 g-op 翻向，rev 6→7）；动机不画线（原来画成 `applies-to`，读者看到「应用于」）；`assumptions` 必填、出处格式、`track` 规则写明；取消「每篇至少一张配图」（模型只能输出文字，会编造图片路径）；去掉三层重复的编号清单与模型读不到的文件引用；碎片串联模式文件里的线性代数例子与易错点改为只给维护者。打包新增 `forModel()`：`<!-- author -->` 段落不发给模型，`<!-- only:位置 -->` 只发给指定位置。`chat()` 加截断续写（最多三次）——碎片串联一次写完约 1.4 万字，常见服务单次只出 8K token。未接入的五份提示词审查结论为「不能直接接」，本轮不接。
- **GitHub 同步**（`store/github.ts`、`features/workspace/GithubSync.tsx`，文件栏「同步 GitHub」）：沿用对齐文件夹的三份指纹，指纹改用 git blob SHA-1（与 `git hash-object` 一致，有单测），不下载就能判断远端变没变；推送是一次 Git Data API 提交，比较之后再核对一次远端提交号、分支更新 `force:false`；冲突逐个选、不自动合并、不删文件；空仓库先用 Contents API 建第一个提交。令牌只在页面内存。
- **验收脚本**：新增 `e2e-lab-gen.mjs`、`e2e-github.mjs`（设了环境变量就测真实仓库）、`e2e-real-model.mjs`（真实模型，待跑）。**更正上一条（R3）**：`e2e-tour.mjs` 与 `e2e-linkage.mjs` 当时没有开启 `Runtime.enable`，「控制台无错误」收不到任何事件，是空检查。本轮补上后重跑，两份均通过；另给几份脚本的 `evaluate` 加了页面跳转中的重试。

**验证**

- 四道门：`verify:content` ✓、`typecheck` ✓、26 文件 / 256 tests ✓、`build` ✓（入口 `index-C-iz4eQZ.js`）。
- `e2e-lab-gen.mjs` 16 项全过：9 个浏览器工具的真实库**不经修复**在沙箱里跑起来（假模型返回手写的最小调用页）；隔离攻击页（读父页面、读顶层地址、原生 localStorage / cookie、向本站发请求）全部被拦；报错后自动修复；Manim 给本地代码；Desmos 换 JSXGraph 并写明原因；PhET 嵌入；刷新后不接模型也能读回；历史一问一条。截图目检：GeoGebra 中文界面、滑块与函数可见；Matplotlib 出图。
- `e2e-github.mjs`（假 GitHub）10 项全过：推、拉、冲突选边、令牌错误提示、令牌不进存储与地址、控制台无意外错误。单测另用内存里的假 GitHub 跑了「比较后被抢先提交 → 拒绝推送」。
- 重跑 `e2e-tour` 16 项、`e2e-linkage` 9 项、`e2e-lab-fit` 105 项，均通过。

**已知缺陷 / 未验证**

- **真实模型的生成质量完全未测**（实验室与关联探索都是）；**真实 GitHub 仓库的推拉未测**。脚本已备好，等用户设环境变量。
- 「页面报告画完了」不等于「看得见」：GeoGebra 先回报再抛错时会被判成功。现在会把运行中的错误列出来并给「修一下」，但不自动判失败（库里无害的报错会误伤）。
- 生成页面的视觉质量取决于模型；提示词只有蒸馏版，训练成果里的 33 项自检没有全部搬进来。
- `apps/web/dist` 已是本轮构建，含全部未提交改动。

**下一步**：用户设好环境变量后跑 `e2e-real-model.mjs` 与真实模式的 `e2e-github.mjs`，审读生成结果后再调提示词。

---

## 2026-11-26 · QoderWang2 · R3：联动、BYOK、英文界面、聚光灯导览、入门文档、README 与帖子草稿

**用户指令**：「API，联动，英文模式，帖子，引导使用，更新一下仓库的 readme，还有入门文档的更新和撰写」；导览形式用户选「聚光灯逐步提示」，路线原话「首先进入主封面，然后挨个体验工作区→可视化→关联（三个功能都要）→图谱（两种图谱都要），每一个导览都要解释清楚当前页面的功能」。**不得 commit / push**（用户明确）。

**范围**：本地分支 `task/R3-QoderWang2`（从 `origin/task/R2-L4-lab-QoderWang2` 拉出，已解除上游追踪，防误推到别人的分支）。**不做**：提交、推送、部署、GitHub 同步（L7）、工作区整体导出、示例课程内容英译、字体子集重建。

**改动**

- **联动（TASK_R2_LINKAGE L4–L6）**：`app/links.ts`（去处拼法只写一处：讲义对应处 / 拿去探索 / 在导图里看）+ 单测；导图主题详情新增「打开讲义对应处」「拿去关联探索」（`mindCanvas` 的 `goOf` 钩子，地址由 `AtlasPage` 拼）；图谱认 `?focus=`（知识点 id 或主题 id 均可）；讲义标题旁常驻「在导图里看」（`features/workspace/headingLinks.ts` + `NoteReader` 的 `headingLinks`）；实验室结果页的主题名可点回导图。`verify-content` 新增「图谱节点的 `noteAnchor` 必须指向讲义里真实存在的标题」，当场抓到 `graph.json` 一处悬空锚点，修的是数据。
- **BYOK**：服务清单抽到 `ai/providers.ts`，只写实测结论——2026-11-26 无头 Chrome 带无效 key 调对话接口：DeepSeek / 通义千问 / Kimi / 硅基流动 / OpenRouter 读到 401（跨域放行）；智谱 GLM 被拦；OpenAI / Anthropic 未实测。设置面板：选服务即填地址，「测试连接」只要地址与 key，测通后模型名变成下拉候选；填了被拦的地址当场提示；网络错误按服务给出不同提示。方法与证据写进 `SYNC_AND_API.md` §4.1。
- **英文界面**：`prefs.tsx` 加 `lang` 与 `useT()`，同步 `<html lang>`；页眉「EN / 中」切换，设置「外观与语言」里的 English 接通。覆盖页眉、封面、设置、入门文档、导览、四个板块入口层、全局提问栏、错误页；示例课程内容、导图编辑器与阅读器内部仍为中文（设置里写明）。实验室的预置问题保持中文：程序按问句原文匹配预置结果与历史。
- **聚光灯导览**：`app/tour/stops.ts`（22 站，按用户路线；改导览只改这张表）+ `Tour.tsx`（跳到站点地址 → 等目标出现 → 滚进视野 → 压暗四周、留亮洞 + 说明卡；←/→/Esc；进度存 sessionStorage，刷新接着走；窄屏卡片贴底；页面慢时卡片先居中、元素出现后补高亮，15 秒才放弃）+ `styles/tour.css`。入口：封面「第一次来？跟着导览走一遍」、入门文档顶部按钮。说明里写到的每项功能都逐条对过代码，过程中更正一处：关系的按钮叫「收进图谱」，不叫「接受」。
- **关联探索**：同一示例已打开过且未续问时，再点直接回到那条对话，不在历史里堆重复（导览每走一遍都会点它）。
- **入门文档**重写为中英双语九节：新增「四个工作空间的关联」（跳转表）、「English 界面」；模型清单直接读 `providers.ts`；删掉已不存在的「封面笔记卡片」快捷键；如实写出「尚未提供：工作区整体导出、GitHub 同步」。设置「存储」里「可以改用导入与导出」改为「用『导入文件夹』」——工作区级导出并不存在。新增两节标题的措辞只用标题字体子集里已有的字（源字体不在本机，没重建子集）。
- **阅读器窄屏缺陷（导览截图发现，与导览无关）**：≤767px 时「问题探讨」正文被挤成每行三四个字。病因：窄屏的 `display:block` 选择器优先级低于桌面那条 `:has(> :first-child img)` 网格规则，230px 图片列一直没撤。窄屏规则改用同样具体的选择器。
- **README** 重写：在线地址、五步路径、四个板块（含不接模型时的边界）、BYOK、英文范围、尚未提供、本地运行与验收脚本、「边必须有理由」、数据流、目录、读哪一页、隐私。**未改**第二行「版权所有，侵权必究」——它与 `LICENSE`（MIT）矛盾，待用户定。
- **帖子**：新建 `docs/CONTEST_POST.md` 九段草稿；第 1、3、7 段涉及本人信息与经历，只给提示不代写；第 5 段只列日志里有据可查的事件，归属待本人确认。`CONTEST_SUBMISSION.md` §2 顶部注明以草稿为准、旧示例步骤已过期。
- **验收脚本**：新增 `scripts/e2e-tour.mjs`；它与 `e2e-linkage.mjs` 的收尾改为经调试协议 `Browser.close` 关浏览器——`chrome.kill()` 只杀启动器，真正的浏览器留着占住调试端口，下一次跑会连到旧浏览器、读到旧状态（本轮因此误报三次）。启动时若端口上已有浏览器，先关掉它。

**验证**

- 四道门实跑全绿：`verify:content` ✓、`typecheck` ✓、22 文件 / 229 tests ✓、`build` ✓（入口 `index-t_TpCvsz.js`）。
- `e2e-tour.mjs` 16 项全过：22 站逐站到站且都高亮了目标、说明卡始终在视口内且不挡目标（1440）、刷新停在同一站、「完成」后关闭、示例对话不重复入历史、Esc 结束、英文导览、窄屏卡片贴底、窄屏「问题探讨」最窄段落 302px、窄屏无横向溢出、入门文档九节齐全、文档按钮能启动导览、英文文档仅 5 个汉字（界面里仍为中文的按钮名）、窄屏文档无溢出、控制台无错误。
- `e2e-linkage.mjs` 9 项全过（本轮改动后重跑）。
- 证据：`docs/evidence/tour-*.png`（7 张）、`guide-*.png`（3）、`en-*.png`（6）、`byok-settings*.png`（2）、`linkage-*.png`（3），已目检。

**已知缺陷 / 未验证**

- `apps/web/dist` 已是本轮构建，**含本轮全部未提交改动**；Qoder Sites 从本地 dist 打包，现在发布就会发出这些改动。
- 真实 key 下的生成质量仍未实测；OpenAI / Anthropic 的浏览器直连未实测。
- 工作区整体导出不存在，AGENTS.md §0 的「导出再导入」一步走不通——比赛闭环里唯一缺的一环。
- 414 宽下页眉四个板块按钮被截（中英文都有，本轮之前就存在），未处理。
- 公网站用 curl 测深链要带 `Accept: text/html`，否则得到 404（资源请求不回退，ADR-0002 早有记录）；本轮曾据此误判一次，已核实线上正常。

**下一步**：用户决定提交 / 推送 / 发布；补帖子的本人段落；工作区导出是否赶在 11-30 前做。

---

## 2026-11-25 · QoderWang2 · 本目录入库：新建 task 分支推送 GitHub，不开 PR

**用户指令**：「GitHub 上面新建分支，把这个文件夹推送到新建分支上，不要 PR」。

**范围**：只做入库与推送。**不做**：PR、合并 main、部署、改任何功能代码。

**过程与事实**

- 本目录此前不是 Git 仓库（#62–#65 如实标注）。本轮 `git init`，remote 与 `branch-mindmap` 克隆同为 `https://github.com/Thalya4138/Knowledge_Vein_Qoder.git`；基线取 `origin/main`（`68b280b`）。当时直连 GitHub 不通，基线对象从本地 `branch-mindmap` 克隆已 fetch 的 `refs/remotes/origin/main` 取，未碰该克隆的工作区（它有别人在制品）。
- 新分支 `task/R2-L4-lab-QoderWang2`（沿用 `task/*` 约定，不 push main）。一笔提交 `8653a5d`：219 文件、+22381/−1102，即 #58–#65 的全部累积成果。提交前扫描：无密钥模式命中；`.gitignore` 排除 node_modules/dist/私有库；唯一 PDF 为 MIT OCW 公开讲义（content/demo 已带来源声明）；`visualization-demo/` 两份原创 prompt 训练稿随目录入库。
- 推送波折：直连 443 失败；常见本地代理端口无监听；读系统代理被安全策略拦截（未绕过）。用户接通网络后直连推送成功，`git ls-remote` 与本地 commit 一致。**用户在问答里贴了一枚 ghp_ 令牌：本轮未使用（认证走既有凭据）、未写入任何文件/配置/URL；已提醒用户该令牌在对话中暴露、应去 GitHub 撤销重发。**
- 未开 PR（用户明确不要）。合并 main 由用户另行决定。
- 本条日志与交接 #66 的文档笔推送时网络再次中断（连接被重置 / 443 不通），改为挂后台监视等网络恢复自动补推。**补推已完成**：监视触发后 `960cc82` + `ae589ad` 两笔文档提交进远端，`git ls-remote` 核对 `task/R2-L4-lab-QoderWang2` = `ae589ad…`，本地与远端一致、工作区干净。收尾更正见交接 #67（随同推送）。

**验证**：`git ls-remote origin task/R2-L4-lab-QoderWang2` 先核对主笔 `8653a5d…`、补推后核对 `ae589ad…`，均与本地一致；推送后工作区干净；四道门对推送内容在推送前已全绿（217 tests）。

---

## 2026-11-25 · QoderWang2 · 实验室顶栏只留视图操作、起点区移除、历史按钮立页面右缘

**用户指令**（三张截图）：①顶栏「夜间 / 在新窗口打开 / 挂到主题上」三个按钮不需要；②入口页「当前工作区的起点」整区去掉；③历史按钮要像关联探索（图三）那样放在页面右边。

**范围**：实验室两视图的按钮布局与入口页内容。**不做**：改预置实验画法、改存储与深链契约、提交与部署。

**改动**

- `LabPage.tsx`：顶栏 `.lab-bar-end` 只剩「折叠右栏 + 历史」；昼夜切换归页眉（外壳与 iframe 经 `vein.theme` 同步的机制不变）。「在新窗口打开 / 挂到主题上」移入窗口脚注文字链接（`lab-foot-open` 全视口可见、新增 `lab-foot-attach`，挂载仍走 AttachViz 预览→确认→可撤销，L5 不丢）。入口页删 `.lab-start` 整区与 `collectWorkspaceFormulas` 调用（`formulas.ts` 模块与测试保留，仍是契约里的确定性收集器）；历史按钮改为 `.lab` 的直接子级，绝对定位立页面右缘、与起手气泡同行（`right: calc(50% - 50vw + 16px)` 把 1080 内容列的按钮送到视口右缘，窄屏落在列右缘），结果页历史在顶栏最右。删 `.lab-entry-end`。
- `styles/lab.css`：`.lab` 加 `position:relative`；入口历史按钮右缘定位（窄屏 `top: var(--s-16)` 不压气泡）；脚注链接 `white-space:nowrap` 修跨行断词；删 `.lab-start` / `.lab-fml*` / `.lab-entry-end` 全部样式；窄屏不再隐藏「新窗口」（已不在顶栏）。
- `scripts/e2e-lab-fit.mjs`：新增「顶栏只留视图操作」「挂载移到脚注仍可用」（点开 AttachViz 再关）「入口页历史按钮立页面右缘」「窄屏入口历史按钮右置不压气泡」；昼夜检查改点页眉按钮；入口检查改为「示例入口仍在、起点区已移除」；历史计数选择器改 `.lab-history-btn`。

**验证**

- 四道门实跑全绿：`verify:content` ✓、`typecheck` ✓、19 文件 / 217 tests ✓、`build` ✓。
- e2e headless 四视口全部通过：顶栏按钮实测 `["折叠右栏","历史 1"]`、0 链接；脚注两链接在且挂载对话框可开可关；入口历史按钮距视口右缘 24px（窄屏 16px）、与气泡零重叠；历史 3→还原→刷新→删 2 同步链路不变；控制台无错误。
- 证据七张重拍目检：入口页右缘历史按钮与图三同位、无起点区；结果页顶栏一条六元素、脚注「在新窗口打开 挂到主题上」单行不断词。

---

## 2026-11-25 · QoderWang2 · 实验室结果全铺整屏、操作收进一条顶栏、会话历史跟工作区同步

**用户指令**（三轮看图迭代，接续上一条）：①「可视化实验室工作区覆盖整个页面，周围的空间不要留给背景」；②「图一中的操作按钮放在图二所示的工作区顶栏位置，否则页面看起来太扁」——结果页页首、窗口标题、iframe 页内顶栏三层叠带压成一条工作区顶栏；③「会话历史里面的数据也要同步」——历史要真存、跟地址参数与刷新/换页同步。

**范围**：实验室结果页的布局与顶栏、两张预置实验页的嵌入态、会话历史持久化。**不做**：改预置实验的画法与内容、改 `VisualizationRun` 契约、提交与部署。

**改动**

- `styles/lab.css` + `LabPage.tsx`：结果页 `.lab-full` 锁成一屏（`height: calc(100dvh - var(--header-h))`、`overflow:hidden`），iframe `flex:1; min-height:0` 吃掉剩余高度；外壳装饰图版在结果页隐藏（`.shell:has(.lab-full) .plate-backdrop{display:none}`），入口页保留。三层标题带合并为一条 `.lab-bar`：返回实验室 + 工具名 + 来源签（预置实验/可操作/示例）+ 实时计算/恒定签 + 问句胶囊 + 右端操作组（折叠右栏、白天/夜间、历史、在新窗口打开、挂到主题上）。删 `.lab-result-head` / `.lab-context`。
- 嵌入态：iframe 走 `?embed=lab`，两张实验页 `html.embedded` 隐藏页内顶栏；右栏开关由顶栏经同源 `postMessage`（`vein-lab` ⇄ `vein-viz`）遥控，页内回报状态，顶栏按钮文案随之翻转；昼夜走 `vein.theme`（localStorage + `storage` 事件），外壳与 iframe 同翻。窄屏（≤719）顶栏两行：右栏遥控与「在新窗口打开」让位（折叠会藏掉整列阐释；新窗口移到窗口脚注）。
- `features/lab/history.ts`（新增）+ `LabPage.tsx`：会话历史存工作区 `.vein/lab/threads.json`（示例工作区走只读原件 + IndexedDB 覆盖层，与关联探索 `threads.ts` 同一套存储口径），KEEP 60、按 `viz|node|q` 去重只更新时间。地址参数即会话状态（`asked` 直接派生自 `?q=`）：问句、深链、历史条目、刷新互为镜像；入口页与顶栏都有历史按钮与计数，抽屉可点回结果、可单条删除。
- 竞态修复：记录 effect 原先在 `loadLabHistory` 读回前就拿着空列表落盘，把上一轮会话覆盖掉（headless 连跑只攒出 1 条）。改为旧历史读回后才放行 `histStore`，记录与读取不再互踩。

**验证**

- 四道门实跑全绿：`verify:content` ✓、`typecheck` ✓、19 文件 / 217 tests ✓、`build` ✓。
- `scripts/e2e-lab-fit.mjs`（headless Chromium，1440×900 / 1280×800 / 1024×768 / 414×800）全部通过：外壳零纵滚零横溢、工作区左 0 铺满客户区宽、顶栏桌面一条（49px）窄屏两条（77px）、页内顶栏确认隐藏、内外主题一致、窗口高度自适应（580–638px）、photo 右栏前三卡首屏可见、缩放/一览原位阅读/画布说明/顶栏遥控右栏 false→true→false/顶栏昼夜内外同翻、入口页 12 条公式与示例签仍在、投影页三窗可拖；历史段：入口计数 3 → 抽屉 3 条 → 点「光合作用的全过程」还原结果与地址 → 深链刷新后仍 3 条 → 删 1 条剩 2 → 入口计数同步 2；控制台无错误。
- 证据七张（本轮重拍）：`docs/evidence/lab-fit-{photo-1440,photo-1024,photo-414,quadric-1440,entry-1440,projection-1440,history-1440}.png`，逐张目检顶栏与抽屉无裁切。
- 已知限制：headless 默认深色，浅色态以昼夜切换检查覆盖，未另拍浅色截图。

---

## 2026-11-25 · QoderWang2 · 实验室示例入口化、公式渲染成数学式、结果独立成页

**用户指令**（三轮看图迭代）：①示例要像关联探索那样有点击入口；②要改的是公式的 LaTeX 源码串（渲染成数学式），来源标签保留（第一版误删了标签，已改回）；③点入口后不要向下滚动，要像刷新出一个新网页，且那一屏不带公式地址列表。

**范围**：实验室页的入口、公式起点呈现与结果页结构。**不做**：改预置题内容、改 `VisualizationRun` 与深链约定、改可视化页内部逻辑、提交与部署。

**改动**

- `features/lab/LabPage.tsx`：示例问题渲染为 `.lab-try` 入口卡（描边 + 落影 + 右侧「示例」签，与关联探索 `.cx-try` 同一套写法）；有预置结果的三条带签，单摆那条是无签入口。公式起点用 `tex(f.latex, true)`（复用 `mindCanvas` 的 KaTeX 缓存渲染）渲染成数学式，来源标签 `导图 · / 讲义 ·` 恢复显示。入口页与结果页拆成两屏：`asked || vizParam` 时只渲染结果页页首（返回实验室 + 问题/深链上下文）与结果窗口，输入框、工具键、示例卡、公式起点整段不出现；切换时 `window.scrollTo({top:0})`，返回时清掉 `q/viz/node` 参数。删掉上一版的滚动定位效果。
- `styles/lab.css`：`.lab-try` / `.lab-result-head` / `.lab-back-icon` 新增；公式行改 `.lab-fml-math`（KaTeX display 左对齐、行内横向滚动、细滚动条按本页配色画）+ `.lab-fml-src`；删 `.lab-fml span`、`.lab-output`、`.lab-stage.asked`。窄屏溢出修复保留：`.lab-fml li` `min-width:0`，数学式容器 `max-width:100%` + `overflow-x:auto`，414 视口下网格列 367px、卡片不出屏。

**验证**

- 四道门：`verify:content` 通过；`typecheck` 通过；19 个测试文件 / 217 项通过；`build` 通过。
- 浏览器（dev，localhost:5179，示例工作区；面板隐藏，以 `evaluate_script` 读宿主 DOM）：入口页 12 条公式全部 `.katex`、0 个 `.katex-error`、来源标签齐全；点「光合作用」→ 无 `.lab-stage` / `.lab-start` / `.lab-presets`，页首「光合作用的全过程」+「返回实验室」，iframe 指向 photosynthesis.html，`scrollY=0`；返回 → 参数清空、入口页与 4 张卡恢复；点「最近点」→ 三扇结果窗 + 可拖 SVG（2 个手柄）；单摆 → 示例提示页含三条示例链接，点其中「二次曲面」可换结果；深链 `?viz=viz.photosynthesis&node=n.solvability` → 页首带「从导图主题「相容性判据」打开」、挂载按钮可用。最长公式在行内横向滚动 15px，页面无横向溢出；控制台无错误。
- 已知限制：内置浏览器面板隐藏，`take_screenshot` 报 `NATIVE_BROWSER_VIEWPORT_UNAVAILABLE`，本轮无新截图，视觉以 DOM/计算样式核对为准。

---

## 2026-11-24 · QoderWang2 · 可视化接入标准化：VisualizationRun、工作区公式起点与主题挂载

**用户指令**：网页接入要符合 `docs/DOMAIN_MODEL.md`、`docs/TASK_R2_LINKAGE.md` 中「底层联通、工作区打通」的约定。

**范围**：把上一轮的三张静态页接入从「示例工作区的展示卡」改造成符合 `VisualizationRun` 与 L5 的联通切片：任意工作区可进实验室、公式作为起点、主题 ↔ 可视化的双向跳转、挂载写入可撤销。**不做**：可视化页内部逻辑、力学页转 `MDoc`、L6 讲义 ⇄ 图谱、Git 提交与部署。

**对齐的契约**

- `VisualizationRun`：`id / tool / inputRef / params / resultRef / status / noteAnchor?`；`status` 只取 `real | pre-rendered | example | failed`，实验室标题旁如实标注（两张预置页标「预置实验」，不写成实时计算）。见 `apps/web/src/features/lab/tools.ts`。
- 工作区约定：沿用全站 `?ws=`；新增 `?viz=<工具 id>&node=<主题 id>` 深链，缺 `ws` 时落到示例工作区。
- L5：实验室从当前工作区的导图 `f` 与讲义 `$$…$$` 收集公式作为起点；可视化可挂到导图主题（`MNode.viz`），图谱主题「去可视化」回到实验室，实验室「挂到主题上」回到图谱；两处写入都先展示受影响主题、确认后写 `maps/mind.json`，写完可撤销。

**改动**

- `features/lab/tools.ts`：重写注册表为稳定 id（`viz.photosynthesis`、`viz.quadric-surfaces`），增加 `VisualizationRun`、`RUN_STATUS_LABEL`、`vizRun()` 与 `labHref()`；`runStatus` 与 `status` 分开，页面可用不等于结果实时。
- `features/lab/formulas.ts`（新）：`formulasFromMind`（遍历 `f`）、`formulasFromMarkdown`（只取独立公式，>240 字跳过）、`dedupeFormulas`（忽略空白/花括号/LaTeX 命令差异，限 12 条）、`collectWorkspaceFormulas`（最多读 6 份 `.md`，报告实际读到的份数）。
- `features/lab/AttachViz.tsx`（新）：`role="dialog"`，按层级缩进列出全部主题并标出已挂载；这一屏就是写入前的预览。
- `features/lab/LabPage.tsx`：改为按工作区装载 store / maps / formulas，处理授权与读失败；`?q=`、`?viz=` + `?node=`；非示例工作区隐藏正交投影题；结果窗口显示来源标签与「从导图主题…打开」；挂载写入前取快照，失败不改本地状态，成功给「撤销」。
- `features/atlas/mindDoc.ts`：`MNode` 增加可选 `viz`；新增 `attachViz`（重复挂载/无需取消时返回 false）与 `nodesWithViz`。
- `features/atlas/mindCanvas.ts`：`CanvasIO` 增加 `vizOf`；详情栏在有 `viz` 时显示实验名与「去可视化」深链，并给「取消挂载」（走同一套 snapshot/undo/自动保存）。
- `features/atlas/MindEditor.tsx`、`AtlasPage.tsx`：把 `vizOf` 接到 `labHref({ws, viz, node})`；未注册的 viz id 显示为纯文本，不伪造链接。
- 真源登记：`schemas/map.schema.json` 的 `topic` 增加 `viz`（字符串，说明它不写知识关系）；`docs/GLOSSARY.md` 新增「可视化挂载 `viz`」。按 `HANDOFF.md` §3，真源改动应单独提交，本轮所在目录不是 Git 仓库，未提交。
- 样式：`styles/lab.css` 增加起点公式表、上下文行、通知条与挂载对话框；`styles/atlas.css` 增加 `.me-viz*`。

**验证**

- 四道门：`verify:content` 通过；`typecheck` 通过；19 个测试文件 / 217 项测试通过（新增 `formulas.test.ts` 8 项、`mindDoc.test.ts` 挂载 3 项）；`build` 通过。
- 浏览器（dev，localhost:5173，示例工作区）：`/lab?ws=linear-algebra` 显示 12 条去重后的公式，来源标「导图 · 列空间」等，报告读了 1 份讲义。
- 深链 `?viz=viz.photosynthesis&node=n.solvability`：标题「光合作用 · 单画布」，来源标签「预置实验」，上下文「从导图主题「相容性判据」打开」，iframe 指向 `/visualizations/photosynthesis.html`。
- 挂载：对话框列出 24 个主题 → 点「挂上」→ 通知「已把「光合作用 · 单画布」挂到「相容性判据」上」并可撤销；回到 `/atlas?ws=linear-algebra&map=mind` 选中该主题，详情栏出现「光合作用 · 单画布 · 去可视化」，href 为 `/lab?ws=linear-algebra&viz=viz.photosynthesis&node=n.solvability`；点击后实验室还原同一上下文。详情栏「取消挂载」后该节消失，工具栏「撤销」可恢复。
- 已知限制：① 示例工作区的写入落在浏览器覆盖层（demo store 的既定行为），没有改 `content/demo`；② 力学导图仍是随站发布的整图示例，不读当前工作区、不参与 `viz` 挂载；③ 本轮浏览器面板仍为隐藏态，截图不可用，验证以 `evaluate_script` 读取宿主 DOM 为准；④ 非示例工作区的手动流程未在浏览器里跑（未在本机创建额外工作区），由单元测试覆盖 `collectWorkspaceFormulas` 的任意 store 与无导图分支。

---

## 2026-11-24 · QoderWang2 · 实验室接入光合作用与二次曲面、记忆图谱接入力学导图

**用户指令**：把 visualization 的光合作用网页与 quadric-surfaces 的二次曲面网页接入可视化实验室；力学导图接入记忆图谱板块；接入方式参考关联探索示例的接入方式与交互接口。

**范围**：三张自包含静态页随站发布；实验室增加两个预置结果；图谱增加一张示例导图卡。**不做**：把力学页转换成 `maps/mind.json`（MDoc）、从工作区收集公式、改可视化页内部逻辑、提交与部署。

**接入方式**（与关联探索示例同一套约定）

- 静态页放 `content/visualizations/`，由 `vite.config.ts` 的 `publicDir = ../../content` 直接服务（讲义样张 iframe 用的同一条路）。
- 地址携带状态：实验室沿用 `?q=` 预填问题、图谱沿用 `?ws=` `?map=`，结果可深链。
- 生成能力仍按「示例结果」标注，页面内交互由页面自己完成，宿主不注入假数据。

**改动**

- `content/visualizations/photosynthesis.html`：取 `visualization-demo/光合作用/光合作用单画布可视化v4-第17轮原版.html`（用户所称「第七轮原版」；源目录无第七轮文件，取最新的「原版」而非「改动前」）。
- `content/visualizations/quadric-surfaces.html`：取 `visualization-demo/quadric-surfaces/index.html`。
- `content/visualizations/mechanics-mindmap.html`：取 `visualization-demo/力学导图/力学思维导图 v2(2).html`（约 2.3 MB，打开该卡时才加载）。
- `features/lab/tools.ts`：注册 `photosynthesis`、`quadric-surfaces` 两件真实实验，计入封面「真实实验」统计。
- `features/lab/LabPage.tsx`：预置题与结果解耦（`Result` 联合类型）；`?q=` 初始化与写回；`VizWindow` 用 `<iframe class="lab-frame">` 承载并标「示例结果」、给「在新窗口打开」；未命中时列出三个示例。
- `features/atlas/AtlasPage.tsx`：`MAPS` 增加 `mechanics`（`demoOnly`），示例工作区出现「力学思维导图」卡；`?map=mechanics` 可直接打开；复用画布全屏；非示例工作区不显示该卡。
- `styles/lab.css`（`.lab-frame`、`.lab-note-asks`）与 `styles/atlas.css`（`.atlas-embed*`）。

**验证**

- 四道门：`verify:content` 通过；`typecheck` 通过；18 个测试文件 / 206 项测试通过；`build` 通过，产物含 `apps/web/dist/visualizations/` 三份页面。
- 浏览器（dev，localhost:5173）：`/lab` 显示四个预置；「光合作用的全过程」iframe 加载成功、页内 SVG 存在、标题为「光合作用 · 单画布呈现过程之间的联系」；「二次曲面的标准型与截线」iframe 加载成功、参数区可见；`?q=` 未命中时列出三个示例按钮；正交投影实验仍是真交互（读数 |b−p| 2.17、|b−q| 2.93、r·a 0.00）。
- `/atlas?ws=linear-algebra&map=mechanics`：选择页出现「力学思维导图」卡；打开后 iframe 加载、正文含「牛顿运动定律」「理论骨架」，页内 SVG 存在，示例说明与新窗口链接可见。
- 已知限制：本轮浏览器面板处于隐藏态，`take_screenshot` 返回 0×0（与 `HANDOFF.md` §6 的环境限制一致），因此以 `evaluate_script` 读取宿主 DOM 与 iframe 内的 `contentDocument` 验证，未新增截图；力学页较大，窄屏下靠 iframe 内部滚动。

---

## 2026-11-24 · QoderWang1 · 关联导图全屏可编辑与可读（#56）

**用户指令**：关联探索的导图界面全屏之后还得可编辑、可读。

**范围**：全屏关联图的阅读缩放、画布与节点编辑、关系详情交互及浏览器回归。**不做**：私人 `workspace/`、部署、新建站点、访问范围、`main` 与真实 API key 质量评测。

**交付状态**：本地实现与验收完成，实现提交 `495d50c`；日志与证据随本轮文档提交，未部署。

**根因与修复**

- 原全屏按宽高整体适配，1440×900 下缩放为 `0.614`，节点实际只有 `9.2px`。全屏改为保底 `1:1`，画布两个方向可滚动/拖动；图大于视口时通过平移查看，不再为塞进窗口牺牲字号。
- 全屏对话框虽为 `position: fixed`，但仍处在 `.main` 的 `z-index: 1` 层叠上下文内，工具条被 `z-index: 300` 的页眉遮住；单改对话框 `z-index` 无效。改用 `createPortal` 挂到 `document.body`，对话框置于页眉之上。
- 全屏切换会重挂载工具条，焦点可能落到对话框外，导致仅在对话框上监听的 Esc 失效。进入全屏时聚焦对话框，退出时恢复焦点；Esc 改为文档级监听，并锁定/恢复页面与根元素滚动。
- `ArgGraph` 的 `fit="both"` 更名为语义准确的 `fit="fullscreen"`；正常侧栏缩放行为不变。

**浏览器回归**

- 扩充 `scripts/e2e-connection-pan.mjs`，在全屏状态检查实际字号、对话框覆盖、工具条坐标与 `elementFromPoint` 命中、页面滚动锁，避免“按钮存在但被遮住”的假通过。
- 1440×900 真实鼠标验收：节点字号 `15.0px`；拖动节点、双击改名、加节点、删除节点、点关系看理由、背景平移全部通过；Esc 退出后改名仍保留。
- 375×812 窄屏全屏：节点字号 `15.0px`，工具条均在视口内且实际可命中，无页面横向溢出，Esc 可退出。
- 切换预置示例的等待条件增加“URL 已变化且目标标题已渲染”，消除同文档查询参数切换时旧页元素造成的加载竞态。
- 既有四个预置、工作区六张讲义图与主讲义桌面/窄屏验收继续通过；应用控制台、运行时异常与资源错误均为 0。
- 新截图：`docs/evidence/r2-explore-fragments-fullscreen.png`、`r2-explore-fragments-fullscreen-detail.png`、`r2-explore-fragments-narrow-fullscreen.png`，已人工查看。

**最终四道门**

- `npm run verify:content`：内容校验通过。
- `npm run typecheck`：通过。
- `npm run test`：18 个测试文件、206 项测试全部通过。
- `npm run build`：463 个模块，`✓ built in 924ms`，入口 `apps/web/dist/assets/index-BC-iDKjR.js`。

**已知限制 / 下一步**

- 大图在全屏中默认保持原始字号，不会一次显示全图；需要拖动画布查看。没有新增缩放/总览控件。
- 浏览器脚本依赖本机固定 Chrome 路径与端口，不是跨平台测试框架。未部署、未改访问范围、未碰 `main`；提交与推送仅限当前 `task/R2-L4-connection-QoderWang2` 分支。

---

## 2026-11-24 · QoderWang1 · 讲义配图契约、demo 图示与关联导图拖拽

**用户指令**：教材必须为抽象概念配恰当图示，把该要求写进讲义书写规则并更新 demo；关联探索导图要能用鼠标拖动画布。

**范围**：讲义生成契约与质量门、现有讲义/探索 demo 的解释性图示、关联图背景平移与回归测试。**不做**：私人 `workspace/`、重复部署、新建站点、合并 `main`、真实 API key 质量评测。

**交付状态**：本地实现与验收完成，实现提交 `c713f19`；日志与证据随本轮文档提交，未部署。公网仍是 #52 / #53 发布版本。

**改动**

- `prompts/NOTE_GENERATION.md`、`prompts/CONNECTION_EXPLORER.md`、`prompts/QUALITY_BAR.md`：把“每节至少一张解释性图、核心定义/关键推导/对象映射首次出现处必须配图”写成硬要求；图须在正文就地引用，有连续编号、具体图注、可核对来源与许可、具体 alt，SVG 还须有 `title` / `desc`。`docs/QUALITY_GATES.md` 新增 A14 与对应手测项。
- 主讲义补齐图 2-1～图 2-5：最近点、残差正交到法方程、最佳直线、参数不唯一、投影矩阵。四个探索示例分别补 1 / 3 / 1 / 1 张图，覆盖统一投影模型、向量组即映射、四个子空间、换基、机械臂奇异位形、生物连续动力学与人工静态映射。新增 8 张本项目原创 SVG（MIT），并给既有 SVG 补无障碍标题与描述；没有用装饰图凑数，也未引入 Mermaid 或新依赖。
- `content/demo/linear-algebra/rendered/src.html` 与 `index.html` 同步，用仓库已有 KaTeX 重新生成静态样张；工作区文件树登记问题图与图 2-1～2-5，清除已改名的 `2-2.svg` 死链。
- `ArgGraph.tsx` 给关联图容器补 Pointer Events 背景平移：记录起始 client 坐标与 `scrollLeft/scrollTop`，拖动时更新滚动偏移；显式排除节点、按钮、输入框与链接，因此节点拖拽和控件点击不走画布平移。CSS 增加 `grab/grabbing` 状态。
- 阅读器窄屏修复：图片所在段落原继承正文 `text-indent: 2em`，满宽图被右移并裁切；仅为图片段落取消缩进，并让图片块级居中、自适应宽度。

**确定性回归**

- 新增 `apps/web/src/content/demoVisuals.test.ts`（15 项）：覆盖主讲义与四个探索文档，检查至少一图、编号连续、正文引用、具体 alt、本地文件存在、SVG `title` / `desc`、原创与 MIT 图注。
- 扩充 `demoNote.test.ts`（23 项）：五张图的编号/位置、静态样张 `src.html` 与 `index.html` 同步、文件树六个图片地址均编码正确且指向真实文件。针对性命令 `npx vitest run src/content/demoNote.test.ts src/content/demoVisuals.test.ts`：38 项通过。
- 新增 `scripts/e2e-connection-pan.mjs`：用 Node 内置 WebSocket 驱动本机无头 Chrome，不增加依赖；真实鼠标拖动背景 180px 后 `scrollLeft 677 -> 497`，节点坐标不变；另拖节点 45×20px，节点坐标改变。

**浏览器验收**

- 脚本按预置问题文本选择示例，并断言标题、图源与图数，避免同模式选错示例。最终四个预置均通过：碎片 1 图 / 143 组公式，元思考 3 图 / 253 组，机器人 1 图 / 78 组，生物神经 × AI 1 图 / 51 组；KaTeX 错误 0，桌面 1440×900 与窄屏 375×812 图片均加载且不越出纸张，页面无横向溢出。
- 工作台文件树六张讲义图逐张真实打开成功；主讲义 5 图 / 193 组公式同样通过桌面与窄屏检查。应用控制台、运行时异常与资源错误均为 0（仅排除浏览器自动请求且应用未声明的 `/favicon.ico`）。
- 截图：`docs/evidence/r2-explore-{fragments,meta,cross,cross-bio}-{desktop,figure,narrow,narrow-figure}.png`、`docs/evidence/r2-note-2-1-{desktop,figure,narrow,narrow-figure}.png`。已人工查看桌面与窄屏关键截图，生物神经图显示连续状态到离散更新/发放与人工静态映射的对照。

**验收过程中修正的问题**

- 首轮浏览器脚本只点击首个 `.cx-try`，`cross-bio` 实际重复打开了机器人示例；截图复查发现后，改为按问题文本选择并核对标题/图源，最终生物神经示例的 51 组公式与新图才被真正验收。
- 最终 `typecheck` 曾报测试中未使用的 `KB_URL`，已删除；四道门随后全绿。

**最终四道门**

- `npm run verify:content`：内容校验通过（节点 / 关系 / 引用完整性 / 讲义链接 / 资源来源 / 覆盖矩阵 / 布局与证据）。
- `npm run typecheck`：通过。
- `npm run test`：18 个测试文件、206 项测试全部通过。
- `npm run build`：463 个模块，`✓ built in 818ms`，入口 `apps/web/dist/assets/index-TqAXAoQ5.js`。

**已知限制 / 下一步**

- 本轮全部图示为本项目原创 SVG；没有新增网络图片，因此不依赖外部图片服务。真实 API key 的生成质量仍未实测，自动检查不能证明模型以后会主动配恰当的图。
- 既有 `generalizes` 方向冲突（#47）未在本轮处理。浏览器脚本依赖本机固定 Chrome 路径与 4174/9338 端口，适合当前环境复验，不是跨平台测试框架。
- 未部署、未改访问范围、未碰 `main`；提交与推送仅限当前 `task/R2-L4-connection-QoderWang2` 分支。是否把本轮构建发布到现有公网站点，由用户后续明确。

---

## 2026-11-24 · QoderWang2 · R2-L4 生物神经网络 × AI 示例：提交、推送与公网发布

**用户指令**：「不把demo放网页里吗」。授权范围是当前任务分支与既有个人版公开站点；不推送 `main`、不新建站点、不改变现有公开访问范围。

**提交与推送**

- 将 #51 的 8 个文件提交为 `17bed90`（`feat: 新增生物神经与 AI 跨学科探索示例`），共 352 行新增、11 行删除；提交包含新的 `cross-bio.md`、预置注册、测试、提示词、产品规格与当时的过程记录。
- 推送 `17bed90` 到 `origin/task/R2-L4-connection-QoderWang2`，推送后分支与上游一致、工作树干净。**更正 #51 的「未提交 / 未 push / 未部署」状态：代码已提交、已推送并已发布。**
- 发布前复核 `apps/web/dist`：入口 `index-BONNVgzf.js`，`ConnectionPage-C92u2DAy.js` 含 `cross-bio` 与新标题；无 source map，私钥 / 常见 API key 模式扫描无命中。

**部署**

- 当前会话根目录不是站点源目录，因此由原站点所属的既有部署会话在 `C:\Users\Wang\Desktop\QODER` 执行发布；没有复制源码、切换站点或新建项目。
- 复用 projectId `01a1ce04-6ca0-7221-9e4a-22dfca5a7d65`，以当前变化的 `dist` 新建 action `1c88e539-e7f9-49ba-8814-49731d3fdd54`，`webDirectory: dist`、`spa: true`；静态发布无 Function / 数据库依赖。
- `publish_site` 后 `published: true`，operation `01a20d4e-6cd4-77f1-b818-7e9a2bb80f16` 为 `succeeded/committed`，`readiness: publication_completed`；deployment `01a20d4e-2b83-7a9f-ac66-1cf39bf40533`，release `01a20d4e-6cd4-77ae-a07f-a0182c816392`。
- 站点保持 `active` / `public`，backend disabled，地址仍为 `https://vein-probe-personal-dx7phlm8g8e.qoder.zone`；Desktop 已用同一 action 打开发布确认。

**线上验收**

- 部署会话实际打开线上 `/connection`，切到「跨学科并联」后可选择并运行「生物神经网络 × 计算机科学/AI」；正文《神经元不是一个会学习的加权求和》完整，10 个章节、51 组 KaTeX，关联图 SVG 为 1651×732，五类 epistemic 图例齐全。
- 本会话再次以匿名 Node HTTPS 请求实测：`/`、`/connection` 与任意不存在路径均返回 200 + 应用外壳，入口均为 `index-BONNVgzf.js`；线上 `/assets/ConnectionPage-C92u2DAy.js` 返回 200、`application/javascript`、143,046 B，且含 `cross-bio` 与新标题。
- `Accept: */*` 的深链 404 是 ADR-0002 已记录的请求头相关回退行为；带文档请求头的匿名深链为 200，本次不是回退缺陷。

**已知限制 / 下一步**

- 内置浏览器面板仍不可见，指针与截图不可用；线上切换经脚本触发并做结构检查，**未宣称桌面视觉 / 截图 QA 通过**。
- 控制台只有可选历史文件 `threads.json` 的一条预期 404（空历史路径，非本次引入）。
- 未用真实 API key 生成；自动测试与示例审读不能替代真实模型质量实测。下一步由用户判断线上示例是否与机器人示例一样“点通”。

---

## 2026-11-24 · QoderWang2 · R2-L4 关联探索追加示例：生物神经网络 × 计算机科学/AI

**用户指令**：「跨学科可以像刚刚那样再做一个生物神经网络*计算机科学/AI的demo吗」。

**范围**：保留现有机器人示例，新增一个同模式的生物神经网络 × 计算机科学/AI 预置 demo；同步预置注册、测试与必要说明。不改三种模式的领域契约、图谱 schema 或现有示例。**本轮不做提交、推送或公网部署。**

**认领与当前状态**：已从干净的 `3797e25` 开始，交接接龙 #50 记录认领。本轮内容已完成并通过本地验证；改动仍在本地工作树，**未提交、未推送、未部署**。

**改动**

- `content/demo/linear-algebra/explore/cross-bio.md`：新增《神经元不是一个会学习的加权求和》，从生物与人工网络各自的问题出发，覆盖 Hodgkin–Huxley 膜动力学、连续时间到数值离散化、漏电发放与速率读出、动态阈值、反向传播与信用分配、Hebb / STDP / 奖励调制、预测误差与加权最小二乘、神经形态能耗边界，以及四类可失败的最小验证。关联图 30 个节点、34 条关系；C1 / C2 分开，5 条类比边均写失效边界，并复用已有正交补与最小二乘节点。
- `apps/web/src/features/connection/presets.ts`：注册 `cross-bio` 为第二个 `cross` 预置；原有机器人示例与现有按模式筛选的 UI 不变。
- `apps/web/src/features/connection/explore.test.ts`：跨学科 C1 / C2 不变量改为覆盖全部跨学科预置；保留机器人专属断言，新增生物神经 × AI 的模型边界、实验条件、资源锚点与残差类比断言。
- `prompts/EXPLORE_CROSS.md` → v5.1、`prompts/registry.json`：补充生物神经 × AI 的第二种入口，强调动力系统对应、梯度算法与生物机制的区别、局部学习与全局信用、稀疏事件的能耗条件；仍不把示例当作固定章节模板。
- `docs/PRODUCT_SPEC.md`：说明示例工作区现有两篇相互独立的跨学科示范，可迁移的是推导强度、证据分层与可失败验证，不是标题或公式清单。

**科学审读与修正**

- 只读审读覆盖 HH、LIF、STDP、反向传播递推、预测误差梯度、能耗论断、三条 DOI 与 C1 / C2 标注。审读确认核心公式与来源无误，指出并已修正：LIF 基本公式不自动包含不应期；预测精度矩阵须固定且正定；资源卡改锚到 HH 与反向传播正文；残差联系改为 C2 类比并限定线性最小二乘最优点和加权内积；数值验证限定光滑轨迹并插值脉冲时刻；速率验证明确等时间平均输入及同任务、读出、损失。
- 可选澄清也已采纳：HH 外向电流符号约定写明；非线性模型一般只在最优点满足加权切空间正交。

**验证**

- 最终实跑 `npm run verify:content`、`npm run typecheck`、`npm run test`、`npm run build` 全部通过；17 个测试文件、188 项测试通过，463 个模块完成生产构建，最终入口 `index-BONNVgzf.js`。
- 本地生产预览实际选择“生物神经网络 × 计算机科学/AI”：正文、三张资源卡、51 组 KaTeX 与 34 条关系正常显示，KaTeX 错误 0、控制台消息 0、页面横向溢出为否；596×620 视口可完整操作预置切换与关系详情。
- 点开“反向传播梯度 → 生物神经元”和“预测误差 → 正交补中的残差”，C2「类比 / 借来的视角」、前提与不适用情形均显示；后者明确写出加权切空间边界。
- 截图接口返回 `NATIVE_BROWSER_VIEWPORT_UNAVAILABLE`（报告视口 596×620，但页面 surface 不可见），**未取得截图，桌面视觉与截图证据未验证**；本次结构、溢出与交互检查不冒充视觉验收。

**已知限制 / 下一步**

- 未用真实 API key 生成；自动测试与人工示例审读不能替代真实模型质量实测，也不能证明生物大脑执行人工算法。
- 用户需判断这篇示例是否与机器人示例一样“点通”；如需上线或提交，须另给明确指令。本轮不 push、不部署，线上仍是 #49 版本。

---

## 2026-11-24（夜）· QoderWang2 · R2-L4 关联探索第六轮：提交、推送与公网发布

**用户指令**：「推送，提交，部署」。授权范围是当前任务分支与既有个人版公开站点，不含推送 `main`、合并 PR 或新建站点。

**提交与推送**

- 按依赖、功能、文档拆为三笔：`5b1b275`（PDF / PPT 依赖）、`81e6508`（关联探索三种模式、核对、导出与网络接入）、`5503acb`（第六轮演进、验收证据与交接状态）。
- 推送 `task/R2-L4-connection-QoderWang2` 到 `origin`，上游跟踪已建立；推送前工作树干净，未纳入私人课程材料或凭据。
- 这三笔包含 #43–#48 的全部工作。**更正 #43–#48 的「未提交 / 未 push」状态：均已完成。**

**部署**

- 发布前复核 `apps/web/dist/index.html`：入口为 `index-yujg0S_A.js`，样式为 `index-Cclu6rWC.css`；无 source map，未发现凭据 / 私钥模式。站点仍为静态、无 Function 或数据库依赖。
- 首次 `prepare_site` 被当前会话根目录拒绝（`sites_current_session_required`），未生成 draft 或 publication。随后由工作目录正确的既有部署会话重试**同一 action 与同一组输入**，没有新建 action 或站点。
- `prepare_site` 复用 projectId `01a1ce04-6ca0-7221-9e4a-22dfca5a7d65`，action `0a30eb98-0032-44e6-9faf-58da502245f1`，`webDirectory: dist`、`spa: true`。草稿 `artifactReady=true`、`dependenciesReady=true`、`canPublish=true`，无 blocker。
- `publish_site` 后 `published: true`，operation `01a20d01-687f-7aa6-bd0c-9a627b22d919` 为 `succeeded/committed`，`readiness: publication_completed`；deployment `01a20d01-0c5d-70e5-b44b-ecff880f897b`，release `01a20d01-687f-7a41-bde3-e0f381014e87`。
- 站点 `active` / `public` / 静态，backend disabled，公网地址仍为 `https://vein-probe-personal-dx7phlm8g8e.qoder.zone`。Desktop 已用同一 action 打开发布确认。

**线上验收**

- 匿名 curl（不带 cookie，`Accept: text/html` + `Sec-Fetch-Dest: document`）：`/`、`/connection`、`/workspace`、`/atlas`、`/guide` 与任意不存在路径均 200 + 应用外壳，入口全部为本次构建的 `index-yujg0S_A.js`。
- JS / CSS 资源均 200 且 content-type 正确，大小分别为 289,179 B / 25,059 B。
- **未做**视觉 / 移动端 QA，也未用真实 API key 生成；沿用第六轮已记录的限制。线上路由与资源验收不等于真实模型质量验收。

---

## 2026-11-24（夜）· QoderWang2 · R2-L4 关联探索第六轮：碎片串联证明共同模型，跨学科并联按差异分叉生长

**范围**：只继续修缮碎片串联与跨学科并联的规范、运行时阶段提示、金样例、测试与用户流程说明。学科元思考本轮未改；`features/lab/` 未动。

**用户反馈**：不要找到一个共同口号就停笔。碎片串联要还原每个原问题，形式化共同模型，完整证明核心等价，再继续统一求解、唯一性、反例、边界与可迁移动作；对象唯一与参数唯一不能混为一谈。跨学科并联不能只是“共用一个数学接口”，要从两边自己的对象、问题、方法、约束与成功标准出发，探索知识、机制、能力、思维、方法、创造、反向与多向迁移，让差异和局限长出新的研究问题；不强制一个中心公式或一个贯穿案例，证明、实验、模型推断、类比与猜想必须分开。

**根因**：上一版碎片示例虽已直接给判断，但仍停在“同一个投影定理”，缺少原问题还原、充要证明、统一求解与两类唯一性。跨学科示例则主要沿雅可比一个入口推进，容易让读者误以为跨学科发现就是找到一个共享公式。运行时目录也仍按单线续写，没有给分叉、对照与回头细化留出明确空间。

**改动**

- `prompts/CONNECTION_EXPLORER.md` → v7.0：三种模式各自规定学习结果与推进方式；碎片串联为“发现 → 形式化 → 证明 → 求解 → 区分唯一性 → 边界 → 接回网络”；跨学科并联为七个迁移镜头、差异驱动发现、多条生长路径与 C1/C2 证据分层。明确“当且仅当 / 等价 / 充要”两个方向都证，以及“功能相同、算法相同、实现相同”是不同判断。示例只作质量规范，不是可套用的章节模板。
- `prompts/EXPLORE_FRAGMENTS.md` → v5.0：先拆研究对象、变量、条件、目标与机制，再定统一模型的强度；对应表改为可选；补统一求解、对象 / 参数唯一性、四个基本子空间、数值稳定性、反例、推广与网络接点。明确加权内积须对称正定、法方程条件数平方、QR / SVD 的选择条件、平行线、ℓ¹、弯曲集合、函数空间闭性、傅里叶归一化与 Gauss–Newton 的局部地位。
- `prompts/EXPLORE_CROSS.md` → v5.0：从两门学科自身的问题与证据标准出发；七类迁移是镜头而非固定章节；每条实质联系交代来源、对应、改变了什么、暴露了什么差异、可迁移到哪里、如何验证；允许分叉、对照、回头细化，不强制中心公式或贯穿案例。
- `prompts/QUALITY_BAR.md` 与 `prompts/registry.json`：同步两种模式新的输出与完成标准。
- `apps/web/src/features/connection/exploreAi.ts`：碎片阶段明确要求形式化共同模型、双向证明、统一求解与两类唯一性；追问须接回已有讲义、关系或此前对话。跨学科目录改为可生长的探索图，新增 `cross` 小节引导与专门的收尾阶段，不再要求每节接住上一节留下的问题。
- `content/demo/linear-algebra/explore/fragments.md` rev 5 → 6，重写为《三种最短距离，同一个垂直条件》：把点到平面、异面直线与最小二乘还原成仿射投影问题；证充分性与必要性，并给不用微积分的一阶变化证明；用 Moore–Penrose 伪逆统一写解、残差与距离；分清拟合点和参数唯一性；算三个例子；补四个子空间、数值稳定性、加权 / ℓ¹ / 曲线 / 函数空间 / Gauss–Newton 的边界，以及可迁移的四步动作和两仿射集之差的后续问题。关联图 22 个节点、23 条关系，补齐连通边以支持导图转换。
- `content/demo/linear-algebra/explore/cross.md` rev 4 → 5，重写为《机械臂的每一个瞬间是一个矩阵》：从非线性正运动学到精确瞬时速度，再分叉到切空间、子空间的物理意义、瞬时与有限自运动、静力对偶、奇异位形、逆速度与正则化；由差异继续走向 SO(3)、李代数、质量 / 坐标度量、反向传播和有限自运动。补可失败的小步长实验，分开数学推导、实验、优化推断、类比与猜想，并接回已有讲义的残差结构。关联图 29 个节点、24 条关系，C1 / C2 分开，类比边只在 C2。
- `apps/web/src/features/connection/explore.test.ts`：新增碎片统一模型 / 双向证明 / 两类唯一性断言、金样例公式与四子空间断言、跨学科 C1 / C2 与差异分支断言；目录测试从“单线推进”改为“元思考成网、跨学科可分叉对照回头”；布局断言随新的图层语义更新。
- `docs/PRODUCT_SPEC.md`、`docs/UX_AND_FLOWS.md`、`docs/CONTEST_SUBMISSION.md`：同步新流程与可选对应表，避免旧版单线 / 必填表行为从说明文档回流。

**验证**

- 最终实跑 `npm run verify:content`、`npm run typecheck`、`npm run test`、`npm run build` 全部通过；17 个测试文件、183 项测试通过，462 个模块完成生产构建。
- 两个示例都经浏览器实际打开：KaTeX 红字 0、正文裸露段落锚点 0；碎片图显示 23 条关系，跨学科图显示 24 条关系。点开跨学科“阻尼最小二乘 → 关节力矩”的类比边，原因、前提与不适用情形均显示。
- 控制台只有 Vite 连接和 React DevTools 提示，无错误或警告。当前 Qoder 内置浏览器视口为 0×0，无法做截图、桌面 / 移动端视觉与横向溢出验收，**这部分未验证**；没有把结构性 DOM 检查说成视觉检查。
- 未用真实 API key 生成；提示词与示例的自动测试不能替代真实模型质量实测。

**已知缺陷 / 下一步**

- `generalizes` 的方向在 `CONNECTION_EXPLORER.md` 与 `DOMAIN_MODEL.md` 两处仍相反，沿用 #47 记录，本轮未改。
- 用户需判断两篇新示例是否真正“点通”；随后用真实 key 各问一次，检查模型是否套示例、跳过证明或混淆证据层级。
- #43–#48 均未提交、未 push、未部署；本地 `apps/web/dist` 已是本轮最终构建。提交与发布须等用户明确指令。

---

## 2026-11-24（夜）· QoderWang2 · R2-L4 关联探索第五轮：学科元思考从「一条叙事链」改成「几类对象 × 三个动作」

**范围**：只动学科元思考（示例、模式提示词、分步写作的阶段文本）。用户明确：「其他两个功能先不动」——碎片串联与跨学科并联的示例、提示词、生成路径本轮未改。不动 `features/lab/`。

**用户反馈**：用户读完上一版示例《一个线性映射，七个问题》后转来一份逐条评审，结论是「不合格」：它构造了一条看起来连贯的叙事线，却没有建立起这门课的知识生成体系。要点归纳如下（原文不入库）：

1. 把叙述顺序当成了生成逻辑。「后一个问题总是前一个答案留下的缺口」把四种不同的联系混成了一种：依赖、等价、推广、动机。
2. 「研究对象只有一个：线性映射」过窄。文中自己发现了接缝（映射与二次型不同类），却没有回头改框架。
3. 跳过了线性组合、张成、线性相关性、基、维数，直接从矩阵讲起。
4. 四个基本子空间讲浅了，通篇谈「这张图」却没有画出来。
5. 不变量与完全不变量没有分开；「换法越少留下越多」只在有包含关系时成立。
6. 十余处为了叙事顺畅而不严谨的说法（缺「方阵」条件、行列式的符号、旋转的特征方向、伪逆的唯一性、条件数是相对误差等）。
7. 原则：「提纲挈领不等于压缩知识，而是用更高层次的结构组织丰富的知识。」

**根因**：缺陷写在我们自己的规则里。`prompts/EXPLORE_META.md` v4.0 明文要求「研究的对象……尽量只有一个」「全篇是一条推进的链」，并把「并列的分类」列为反例；分步写作的目录提示也写着「目录是一条推进的链：后一节的问题是前一节的答案留下的缺口」。示例是照这条规则写的，换一门课会犯同样的错。所以这一轮示例与规则一起改。

**没有照搬的一处**：评审建议改成八条并列的主线。我们没有采用。八条并列的主线是高一层的分类，清单总能「覆盖」一切，但覆盖不等于生成；其中「分解」与「分类」两条是同一个定理读了两遍（每个标准形都是一次空间拆分）。新稿用的是「几类对象 × 同一套动作」，八条主线的内容都落在这张表的格子里。这个取舍已向用户说明，由用户判断。

**改动**

- `content/demo/linear-algebra/explore/meta.md` rev 5 → 6，整篇重写为《一种运算，四类对象，三个动作》。旧稿另存在仓库外。
  - 开头：线性组合是唯一的运算；对象四类（空间、映射、算子、双线性型）；动作三个（生成、表示、分类）。随后一段写明四种联系的区别。
  - 「一组向量就是一个映射」：补回线性组合、张成、相关性、基、维数；用「系数 ↦ 组合」这个映射把向量组与方程组并成一件事（表 1）；维数是第一个完全不变量；秩–零化度是一次清点，方阵条件写明。
  - 「列在生成，行在测量」：四个子空间是 A 与 Aᵀ 的像和核；左零空间给出无解的证明（3b₁−b₂=0）；行秩等于列秩用 A=CR 证；**图 1 新画**（`explore/figures/四个子空间.svg`）；写明定义不需要内积，图上的直角需要。
  - 「给空间一把尺子」：内积是被选中的一个双线性型；⟨Ax,y⟩=⟨x,Aᵀy⟩ 推出两个正交补；法方程；Nul(AᵀA)=Nul(A) → 秩相等 → 半正定、列无关时正定；各列相关时最短的最小二乘解与伪逆（算到 (0.08, 0.16)）。「无解 → 最小二乘」标明是动机，不是依赖。
  - 「同一张数表，三样东西」：同一张表按映射、算子、型三种换基规则变；用行列式做试验（只剩是否为零 / 只剩符号 / 数值保留）；表 2 是对象 × 允许的换基 × 完全不变量 × 最简形；I 与 [1 1;0 1] 说明特征值不是完全不变量；相似与正交相抵互不包含的一对例子；最简形即一次空间拆分；谱定理处相似与合同重合；奇异值分解按任意 m×n 实矩阵陈述，并指出它把图 1 细化一层。
  - 「只有算子可以反复作用」：不变子空间；Bᵏ 算到数；90° 与 180° 旋转；若尔当块带来 k 的多项式；微分方程解集是核。
  - 「把表里没写的东西放进去」：小振动简正模（尺子换成质量矩阵）、低秩逼近（中心化、平方和误差两个前提）、条件数（可逆方阵、相对误差）；留一格给读者（只许行变换时什么不变）；三处管不到的地方（多线性、无限维、数值代价）。
  - 关联图 20 → 28 个节点，25 → 41 条线，分六层。动机类的线用 `applies-to` + 「教学归纳」虚线，说明里写「这是动机，不是推出」。
- `prompts/EXPLORE_META.md` v4.0 → v5.0：三层（知识点 / 联系 / 生成想法），上层管下层；对象不强行并成一个，出现接缝就回头改框架；不跳过基础概念；四种联系及各自的画法；一节「严谨」自查清单（全称判断找反例、每个结论带条件、一张数表记的是哪种对象、不变量与完全不变量、可比性、前后一致）；该有图的地方画出来。
- `apps/web/src/features/connection/exploreAi.ts`：新增 `STAGE_OUTLINE_META`（目录是一张网，每项写明与前面各节是哪一种联系，第一项从最基础的概念讲起）；`stageSection` 增加可选参数，元思考的小节不再要求「接住上一节留下的问题」。跨学科并联仍用原来的文本，行为不变。
- `prompts/registry.json`：`connection.meta` 的输出与状态说明更新。
- `explore.test.ts`：元思考的断言改为新规则（基础概念在、对象不止一类、完全不变量、配图存在、图上只有一个枢纽、四种联系分开、动机线不是前提或推出）；新增阶段文本的测试（元思考不再要求单线，跨学科不变）。

**没有做的决定**：没有新增第 12 种关系类型「动机」。关系类型是全站共用的领域模型（图谱、封面、校验脚本、导图都依赖），为一篇示例扩枚举的代价大于收益；动机用已有类型如实表达，并用认知状态「教学归纳」加文字区分。若日后多篇内容都需要它，再走 `DOMAIN_MODEL.md` 的变更。

**验证**

- `npm run verify:content` 通过；`npm run typecheck` 通过；`npm run test` 181/181；`npm run build` 通过。
- 端到端（无头 Chrome，4174 端口，35 项）35/35：含「旧历史打开时换成新版示例、之前的不认同保留」。
- 逐屏截图核对新稿：KaTeX 253 处，红字 0；两张表、一幅图、四张资源卡正常；窄屏 390 无正文溢出。配图初稿有两处文字被线或面板遮住，已改。
- 证据：`docs/evidence/r2l4e-meta-1440.png`、`r2l4e-meta-figure-1440.png`、`r2l4e-meta-table-1440.png`、`r2l4e-meta-graph-full-1440.png`、`r2l4e-meta-390.png`。

**已知缺陷 / 未验证**

- 真实模型按 v5.0 提示词写出来的质量**未实测**。规则改了不等于模型做得到；尤其「严谨」一节靠自查，没有确定性的核对手段。
- 新示例的数学由编写者逐条核对并用同一个 2×2 例子验算过，**没有第三方审读**。
- 关联图 41 条线，侧栏里偏密；全屏可读。没有为它改图的布局。
- `prompts/CONNECTION_EXPLORER.md` §6 写「`generalizes` 的 from 更一般」，`docs/DOMAIN_MODEL.md` 写「特例 → 一般」，两处方向相反。三篇示例都按前者画。本轮未处理，记在这里。
- #43–#47 均未提交、未部署；本地 `apps/web/dist` 已是本轮构建。

**下一步**：用户读新稿，判断「几类对象 × 三个动作」是否立得住；随后拿真实 key 在学科元思考里换一门课问一次，与示例并排比较。

---

## 2026-11-24（晚）· QoderWang2 · R2-L4 关联探索第四轮：三种模式是三种任务；示例是规范，不是模板

**用户反馈（原话摘录）**：「碎片串联我很多时候……就是看到了几个题或者几个概念我觉得他们有关系，我就甩给你。这个时候很显然并不能遵照这个讲义的格式去写。而是应该先就事论事，提纲挈领讲明白关联，然后挨个阐述他们每一个怎么体现关联，最后再给一些更高维的东西」；「你的本质的分析说的非常的不好」（并给出一份用户认可的讲法：三种模式分别是找知识之间的内在联系、找一门学科的生成逻辑、找不同学科之间可以迁移的底层结构，三者不该共用一套模板）；「demo 是作为规范，但是不是作为模板。它绝对不可以成为公式化的套作……我要的就是你去点化我启发我让我 aha 的感觉」；「那个显示不认同的是干啥的我还是没看懂」。

**根因**
- 上一轮把「表 1 关系一览 → 按关系类型分节」定成三种模式共用的骨架。分类回答的是「这是哪一种关系」，读者问的是「这个关系是怎么来的」；骨架相同，三种任务也就被写成了同一种。
- 碎片串联沿用了讲义的教学栏目（问题探讨、本节聚焦、练习与应用）。读者要的是一个回答，不是一堂课。
- 提示词把示例的节名与栏目顺序当作示范骨架写了进去，`checkResult` 还会对「缺少问题探讨」报警——程序在强制套作。
- 「显示不认同的」按钮在没有任何不认同的线时也出现，点了没有变化。

**改了什么**
- **三份示例按各自的任务重写**（rev 5 / 5 / 4），三篇没有一个相同的节名：
  - 碎片串联「三种最短距离，同一个垂直条件」：第一段直接给判断（三个都是在平的集合里找最近点，最近等价于垂直）；再逐个落实到可以动手验证（异面直线化成点到平面；最小二乘的三个数据点就是 ℝ³ 里的一个点到一个平面，两种算法得到同一个 1/√6）；最后讲它靠什么成立（ℓ¹ 距离、圆、平行线三个反例）与同一句话还能说到哪里。不用任何教学栏目。图 14 节点 15 条线。
  - 学科元思考「一个线性映射，七个问题」：一条推进的链，后一问是前一答留下的缺口；全篇用同一个 2×2 矩阵；照实指出框架的接缝（一张数表既记映射也记二次型）；收尾拿条件数、主成分分析、y″+y=0 来试这张图。图 20 节点 25 条线，唯一的根是线性映射。
  - 跨学科并联「机械臂的每一个瞬间是一个矩阵」：先说线性是从求导来的，再沿机器人自己的问题走；「末端走不了的方向，恰好是结构能白白顶住的方向」一处把两个现象并成一次降秩；一张表给每条联系定性（同一个对象 / 可推导 / 借用的工具 / 类比）；两个方向都走，并留一个可检验的猜想。图 24 节点 19 条线。
- **提示词 v6**（`CONNECTION_EXPLORER.md` v6.0，三份模式文件 v4.0）：目标从「列全」改为「讲通」（一句可检验的话、成立的条件与反例、能安放没讲过的东西）；动笔前的思考顺序与文章结构分开；教学栏目降为可选的写法；三份模式文件各写各的推进方式；写明示例是规范不是模板，并给出自查办法（节名换一个题目还能原样使用，就是套来的）。
- **程序不再强制栏目**：`exploreAi.ts` 的分步说明去掉「必须带表 1」「收尾写练习」；`explore.ts` 去掉「缺少问题探讨」的警告。
- **「不认同」按钮**：只有存在不认同的线时才出现，写成「找回不认同的 n 条」，展开后是「收起不认同的」。
- **关联图初始位置**：侧栏放不下四列时，打开先停在最右一列（全图的枢纽），不再把它裁在视野外。
- **规范**：`DESIGN.md` §13 补一段「规范，不是模板」。

**怎么验证的**：`verify:content` 通过；typecheck 通过；`npm run test` 179 项通过（新增一项：三篇示例不共用任何节名、第一段是正文、碎片串联不含教学栏目）；构建通过。无头 Chrome 35 项全过（`%TEMP%/vein-e2e/drive-cx2.mjs`，新增三项：直接回答、无不认同时不出现找回按钮、枢纽在视野里）。1440 与 390 截图人工看过，无 KaTeX 红字、无横向溢出。截图 `docs/evidence/r2l4d-*.png` 四张。

**已知缺陷 / 下一步**：真实 key 下模型能否不套示例、写出各自的结构，**未实测**——这是本轮最大的未知，单元测试只能守住示例本身。示例是否达到「点通」只能由用户判断。DESIGN §13 列出的四项版式仍未对齐。

---

## 2026-11-24（傍晚）· QoderWang2 · R2-L4 关联探索第三轮：对齐验收样张、以关系为主体重写

**用户反馈（原话摘录）**：「你这个 UI 是参照讲义的格式的，但是很显然你的规范已经发生了偏移，请你自己去重新看讲义的 demo 的格式……不仅格式发生了偏移，你的语言表达上也发生了偏移」；「格式上还是有点怪怪的……把这些计入规范」（截图：没有旁栏的段落主栏左移）；「格式好丑……关联探索，重点在全面的关联，本质的关联，有逻辑的人思考的关联」（截图：问题探讨里一个独立成行的矩阵把句子截断）。

**根因**
- 版式偏移：阅读器后来加的样式没有逐项对照验收样张（`content/demo/linear-algebra/rendered/`）与参照教材，列表被 `base.css` 的全局重置吃掉、栏目里的换行被合并、没有旁栏的行用了另一套网格。
- 内容偏移：上一轮的三篇示例是「讲一个主题」的讲义（四个基本子空间、微分运动学），关系散在叙述里。关联探索交付的应当是关系本身：先列全对象和关系，再按关系的类型讲清每一类的共同原因。

**改了什么**
- **阅读器对齐样张**（`NoteReader.tsx`、`reader.css`）：页眉、「第 N 节」两行标题、主栏位置固定（没有旁栏也不左移，整宽块单独放宽）、问题探讨图标与楷体蓝字加波浪线、本节聚焦圆点、相关信息与批判性思维楷体、单句提问段楷体、图表编号「▲ 图 / ▼ 表」、思维训练与思考·讨论蓝底两栏、练习与应用虚线标题两栏、栏目内软换行。资源卡支持外链（`[!res] 视频` + 正文里的链接，渲染成可点的卡片）。
- **规范**：`docs/DESIGN.md` 新增 §13「讲义版式（以验收样张为准）」，13 条核对清单 + 偏移的根因 + 尚未对齐的项（（　　）右对齐、选项两栏、表头合并、分页）。其中一条：栏目里只用行内公式。
- **三份示例以关系为主体重写**（rev 4 / 4 / 3）：
  - 碎片串联「最近点问题的统一处理」：表 1 六条关系；节为同一个形式 / 同一个判据 / 同一个唯一性条件 / 两种算法的分工 / 只有欧氏距离才这样吗（ℓ¹ 反例）。图 11 节点 13 条线。
  - 学科元思考「线性代数的整体结构」：问题探讨用各章给出的可逆条件；表 1 五类关系；节为等价 / 推出 / 推广 / 对偶 / 特征值与奇异值是一回事吗（似是而非）。图 17 节点 20 条线。
  - 跨学科并联「刚体运动与微分运动学中的线性代数」：表 1 十组对应；节为同一个对象 / 同一个线性映射 / 同一组子空间 / 同一个秩条件 / 同一种方法 / 两边关心的不同；弹簧类比放进批判性思维栏目。图 19 节点 15 条线。
  - 正文中文引号统一为全角。
- **提示词 v5**（`CONNECTION_EXPLORER.md` v5.0，三份模式文件 v3.0）：先列全对象与关系（表 1「关系一览」），再按等价、推出、推广与特例、对偶、同一机制、似是而非分节，每类讲出能用一条定理或一个事实说清的共同原因；示范骨架改为新示例。分步写作的目录一步必须带表 1、节名不编号、按关系类型分节；收尾一步写思考·讨论、练习与答案解析。禁用表补「下文」「人们往往 / 教材通常」「走向……的一步」。

**怎么验证的**：`verify:content` 通过；typecheck 通过；`npm run test` 178 项通过；构建通过。无头 Chrome 32 项全过（`%TEMP%/vein-e2e/drive-cx2.mjs`，按新示例更新了节点数、线数与资源卡断言）。三篇示例在 1440 宽度逐屏截图人工对照样张，无 KaTeX 红字。截图 `docs/evidence/r2l4c-*.png` 四张。

**已知缺陷 / 下一步**：DESIGN §13 列出的四项版式未对齐；真实 key 下模型能否按「关系一览 → 按类型分节」写，未实测；侧栏关联图在 17 节点以上需要横向滚动。

---

## 2026-11-24（下午）· QoderWang2 · R2-L4 关联探索第二轮：讲义体回答、内容重写、导出与 PDF

**用户反馈（2026-11-24，原话摘录）**：「存在好几处这种渲染问题」（截图：`\begin{psmallmatrix}` 显示成红字）；「语言表达上怪怪的，不易读，非常 AI……防御性太重」；「关联……表述不够专业，不够本质，不够全面。线代本身内容体量就相当庞大了，你为啥产生出的就那么少……和机器人运动学的联系……写的乱七八糟」；「『已拒绝』啥意思」；「讲解栏目……和右边的导图之间的空隙太大了……东一榔头西一棒槌……UI 上太单调，丑。线代的元思考应该至少会基于 Gilbert 的四大子空间说开来去……很多语言的表述都不是说给人听的，只是你自己检验的东西……不要放进来」；「给出的拓展资源请直接附上可以点开的链接」。关于导出：「PPT 导出要，读 PDF 正文要。前者可以选择是导出到本地还是直接放到工作区，可以选择是导出关联导图还是导出左边的文字解释，可以是导出成独立文件，也可以……复制一下，然后原格式导入到……讲义里去（这里尤其请注意导图的 UI 呈现）」。

**根因（逐条对照了上一轮的产出）**
- 红字：上一轮已在示例源文件改掉 `psmallmatrix`，但对话历史存的是当时的副本，打开历史看到的仍是旧版本。
- AI 味与防御性：上一轮让每条关系在正文里列「成立条件 / 何时不成立」，回答前挂「核对：删掉 3 处」、后挂「模型自己承认没做到」，还有「下面按……顺序展开」这类元话语——这些是核对机制，被当成内容给读者看了。
- 单薄与零散：上一轮给元思考设了 3000 字、14 个节点的上限（担心模型输出被截断），一门课被压成几条要点。
- 版式：仓库已有教材式讲义阅读器（栏目、旁栏、编号图表），关联探索却另做了一套聊天气泡样式；阅读列限宽 760px 居中，于是与关联图之间空出一大块。

**改了什么**
- **回答改为讲义体**：模型直接写与工作台讲义同一种 Markdown 方言（问题探讨、本节聚焦、相关信息、知识链接、表、批判性思维、思维训练、练习与应用），文末一个 ```vein-graph 关联图块；页面用工作台的 `NoteReader` 渲染，可就地编辑。核对改到幕后：只在确有线没画出或做过自动修正时，文末一行说明，可展开。
- **提示词 v4**（`CONNECTION_EXPLORER.md` + 三份模式文件 v2）：文风直接引用 `NOTE_GENERATION.md` §6 / §6.5 的教材腔与禁用表，新增「不写自我辩护与检验清单」；取消字数上限；学科元思考要求先找学科公认的主干（线性代数：四个基本子空间）；跨学科要求沿应用一侧的工作流程走、用一个贯穿全文的小例子算到底；链接只给确定存在的稳定地址。
- **分步写作**：学科元思考与跨学科并联先写开头与目录（同时规划整张图）→ 逐节写（每节看得到目录和上一节结尾，可以补图）→ 收尾（回收问题探讨、思维训练、练习）；进度条显示第几步。碎片串联与追问一次写完。
- **示例全部重写**（`content/demo/linear-algebra/explore/*.md`，讲义体）：「最近点问题的统一处理：最小二乘与两类距离」；「线性代数的整体结构：四个基本子空间」（五节：四个子空间与基本定理 → 方程组 → 五种分解与 SVD → 特征值 → 换基与不变量，三张表）；「刚体运动与微分运动学中的线性代数」（六节，平面两连杆贯穿全文：正运动学、雅可比、四个子空间的物理意义、$\det J=l_1l_2\sin q_2$、伪逆与阻尼最小二乘、可操作度）。所有链接用带 Chrome UA 的请求逐个验证可打开（维基百科在本机网络超时，未使用）。
- **关联图块**（`content/veinGraph.ts`）：讲义、页面、Word、PPT、图片共用一套布局与线型；阅读器管线里把 ```vein-graph 换成 SVG 图（在白名单之后，图只用数字与文本节点生成）。**粘贴或接到讲义里的关联图，在工作台里显示为一幅编号的图**。布局改为按列宽排列（长标签不再被裁掉）+ 重心法排序（交叉明显减少）。
- **导出与复制**（`exporting.ts` + `ExportDialog.tsx`）：内容（讲解与关联图 / 只要讲解 / 只要关联图）× 去处（复制 / 下载到本地 / 存进工作区某文件夹 / 接到讲义末尾）× 格式（Markdown、Word、PPT、PDF 打印、PNG、SVG）。复制同时放讲义 Markdown 与网页格式两种；PPT 讲解按小节分页、表格是 PPT 表格、关联图是可编辑的 PPT 形状、参考答案单独一页；接到讲义末尾时标题降一级，写入路径与工作台保存一致（示例讲义写本机草稿，浏览器工作区写 IndexedDB，本地文件夹写回硬盘）。
- **PDF 正文**（`pdf.ts`，按需加载 pdf.js）：PDF 附件按页抽文字，出处锚点 `文件.pdf#page=N`；工作区里的 PDF 也参与检索。扫描版没有文字层，如实说明。
- **其他**：对话历史里的示例按版本号自动换成新版本（保留对线的态度；示例改版后旧的拖动位置不再带过去）；KaTeX 不认的 `psmallmatrix` 等写法在核对时自动改写；节点与线上的字支持 `$公式$`；裁决的说法改为「收进图谱 / 先放着 / 改一改 / 不认同」，「已拒绝」开关改为「显示不认同的」；侧栏关联图最小缩放 0.72、放不下横向滚动；阅读器的「问题探讨」只在以图片开头时用左右两栏（之前没有图时第一段会被挤进右栏，工作台讲义同样受益）；`NoteReader` 新增可选的 `wikiHref`（工作台行为不变）。
- **新依赖**（用户 2026-11-24 批准）：`pptxgenjs`、`pdfjs-dist`，都拆成按需加载的独立包，不进首屏。`npm audit` 报 pptxgenjs 依赖的 `image-size` 有高危项（读取恶意图片时拒绝服务），它只在 Node 端读图片文件尺寸时使用，本站只传入自己生成、带尺寸的图片，不经过这条路径；KaTeX 的审计项是此前就有的。

**怎么验证的**：`verify:content` 通过；typecheck 通过；`npm run test` 17 文件 178 项通过（`explore.test.ts` 改写为 36 项：示例零删改与无禁用说法、示例与图上每个公式能渲染、链接是 https、元思考覆盖四个子空间、**讲义阅读器把关联图块渲染成 SVG 而不是 JSON**、旧历史升级、拆分模型输出、目录解析、核对规则、PPT 块序列、LaTeX 转文字）。无头 Chrome 32 项全过（脚本 `%TEMP%/vein-e2e/drive-cx2.mjs`）：旧版历史打开后无红字且保留不认同；讲义体渲染（栏目、旁栏、表、119 处公式、可点链接）；讲解与关联图间距 24px；收进图谱写 `graph.json`；PPT（解压核对 16 页文字）、Word（含关联图图片）、PNG 存进工作区；接到讲义后在工作台里关联图是一幅图；PDF 附件按页带锚点发给模型；假模型下三条不合格的线没画、`psmallmatrix` 自动改写；追问带不认同的理由；跨学科四次调用（目录、两节、收尾）拼成一篇、图合并；390 宽度无横向溢出；无未捕获异常。截图 `docs/evidence/r2l4b-*.png` 九张。

**已知缺陷 / 未验证**：真实模型的产出质量**仍未实测**（分步写作只用假模型验证了流程）；Word 里的公式是 LaTeX 源码；PPT 里的公式转成文字（矩阵写作 `[1 0; 0 1]`），复杂公式可读性有限；PDF 只认文字层；学科元思考的关联图有 20 条线，侧栏里仍偏密，要全屏看；分步写作中途失败时已写的部分不保留（会报错，可重试）；本地文件夹工作区的写入未在真实授权下测。

**下一步**：用户拿自己的 key 三种模式各问一次，与示例并排比较，不达标先改 `prompts/EXPLORE_*.md`；图谱侧「拿去探索」入口。

---

## 2026-11-24 · QoderWang2 · R2-L4 关联探索：三种模式接入、论证核对、逐条裁决与图谱联动

**用户要求（2026-11-24，原话）**：「我的朋友那边正在完成 QODER 的可视化部分的 demo 训练，我们这边完成一下关联探索的 part 吧……基于我们之前所有的讨论和……对我的任务构想和愿景的全部了解放手去做」。需求原文见 `VISION.md` 第三部分 ③：输入可以是文字、网页、文件、截图；返回像 chat 一样的回答，同时返回可拖动、可编辑、可建立联系的关联图；结果能原格式复制进笔记、拖进认知与记忆图谱、导出成文件；三种模式的区别「本质在给 API 接口的模型的 prompt 和约束不同」；「最大的两点不是这些功能本身的实现，而是真真正正的做出高质量的东西」。

**范围**：关联探索板块，以及它与图谱的联动（`TASK_R2_LINKAGE.md` L4）。**不做**：可视化实验室（并行进行，本轮未改 `features/lab/`）；PPT 导出（需新依赖）；PDF 附件读正文（需 pdf.js）；网页跨域抓取代理。

**设计判断**
- **一份结果，多种呈现。** 模型只产出一份结构化的论证（`ExploreResult`：正文、对应表、分节长文、不能统一处、边界、检验问题、关联图、出处、自检）。对话正文、关联图、Markdown / Word、导图分支都从它渲染，复制进笔记和拖进图谱拿到的是同一个论证。
- **先核对，再给人看。** 模型输出先过确定性核对（`checkResult`）：关系类型不在规定集合（如「相关」）、理由不足 12 字、没有成立条件、类比或猜想没写失效处——删掉；跨学科里把视角启发（C2）写成事实的降级为类比，C1 里混进的类比移到 C2；标「有出处」却没有真实出处的降级；工作区里没有的节点 id 去掉；套话与黑话标出。删了什么、改了什么，在回答上方逐条列出。
- **每条边由人裁决。** 接受（写进工作区 `graph.json`，status = accepted，可撤销）/ 待探索 / 修改（四问仍须齐全）/ 拒绝并写原因（追问时一并告诉模型）。手画的「我的连线」理由选填、不进知识图谱（ADR-0006）。

**改了什么**
- 提示词：`prompts/CONNECTION_EXPLORER.md` 升 v3.0（共用纪律 + 界面直接消费的 JSON 契约 + 关系类型与可信度表 + 「横向层级、纵向逻辑」的画图规则）；新增 `EXPLORE_FRAGMENTS.md` / `EXPLORE_META.md` / `EXPLORE_CROSS.md`，各有合格与不合格的对照示范、必须交付表、体量上限。系统提示 = 质量底线 + 共用契约 + 模式文件；工作区 `.vein/prompts/connection.<模式>.md` 只能替换模式文件。
- 示例结果（无 key 时展示，标「示例结果」）：`content/demo/linear-algebra/explore/{fragments,meta,cross}.json`——最小二乘与两类最短距离（异面直线距离可逐字写成以 $[\mathbf u,-\mathbf v]$ 为系数矩阵的最小二乘）、线性代数的骨架（四种换坐标下的完全不变量与标准形）、线性代数 × 机器人运动学（SE(3)、雅可比的四个基本子空间、伪逆与阻尼最小二乘、可操作度椭球；「虚拟弹簧」单列为 C2）。它们与模型输出走同一道核对，测试要求零删改，所以同时是三份提示词的金样例。
- `features/connection/`：`explore.ts`（类型、核对、分层布局、导出 Markdown / 导图大纲）、`exploreAi.ts`（附件读取：文本读原文、截图转图片随消息发送、网页尽力读正文并如实说明读不到；从工作区笔记按词切片确定性检索相关段落；追问附上一轮的结论与拒绝原因）、`bridge.ts`（加入思维导图：生成树进主题笔记与角标，放不进树的边变成带理由的连线，可一步撤回；接受关系写 `graph.json`，缺的知识点一并加入）、`threads.ts`（对话历史存工作区 `.vein/explore/threads.json`）、`ArgGraph.tsx`（画板：拖动只改位置、双击改字、连线模式、加节点、自动排列、全屏；认知状态用颜色 + 线型 + 文字三重区分；线上的字避让节点与彼此）、`Inspector.tsx`（四问与裁决）、`TurnView.tsx`（回答与导出：复制 Markdown / 复制为导图大纲 / 存进工作区「探索/」/ 下载 .md、.doc / 打印为 PDF）、`ConnectionPage.tsx`（对话、历史、追问、无 key 降级、本地文件夹授权）。
- `ai/chat.ts`：用户消息可带图片（OpenAI 兼容用 data URL，Anthropic 用 base64），纯文本调用不变；模型不支持看图时给出人话报错。`ai/prompts.ts`：新增三个位置与共用约束层。
- `features/atlas/maps.ts`：示例工作区也先读本机覆盖层里的 `graph.json`，在探索里接受的关系回到图谱能看到。
- 删去旧的 `LinkGraph.tsx`。`styles/connection.css` 按 `DESIGN.md` §11–§12 重写（键帽、墨边面板、点阵画板、牌式节点）。

**怎么验证的**：`verify:content` 通过；typecheck 通过；`npm run test` 17 文件 167 项通过（新增 `explore.test.ts` 25 项：三份示例零删改、示例里每个公式都能被 KaTeX 渲染、坏输出逐类被拦、布局、导出、导图分支、检索、追问内容）；build 通过。无头 Chrome 30 项全过（示例三种模式、接受写进 `graph.json`、拒绝带原因、拖动后存盘、加入导图后在图谱里看到新分支、历史、无 key 不冒充、假模型下核对删 3 条改 2 处并标出套话、追问带拒绝原因、跨学科 C2 降级、存进工作区、无未捕获异常）。截图 `docs/evidence/r2l4-*.png` 十张（1440、390、夜间）。

**验收中发现并修掉的问题**
1. 编造的笔记锚点 `notes/编造的.md#第三节` 因含「第三节」被当成文献放行 → 长得像文件路径的引用只认本次真的送去的片段（加测试）。
2. 新版 Chrome 的 `scrollIntoView` 返回 Promise，effect 里 `return` 它，React 把它当清理函数调用，整页崩溃 → 改写，代码里注明。
3. 回答与图上的文字用了字符子集字体，未收录的字回落成另一种字形，一块一块的 → 模型生成的文字一律用系统字体。
4. 390 宽度横向溢出：外层 grid 的隐式列被公式撑宽 → `minmax(0, 1fr)`。
5. KaTeX 不支持 mathtools 的 `psmallmatrix`，示例与提示词示范里都用了（提示词里用了，模型就会照抄）→ 改为 `\left(\begin{smallmatrix}…\end{smallmatrix}\right)`，并加了「示例公式全部能渲染」与反向测试。

**已知缺陷 / 未验证**：真实模型的产出质量**未实测**（只用假模型验证了管线与核对）；多数网站不允许跨站读取，网页附件通常只发地址；PDF 读不了正文；截图需要模型支持看图；Word 导出的公式是 LaTeX 源码；PPT 未做；单次输出上限 8192 token，跨学科长文可能被截断（会明确报错，不会静默截断）；本地文件夹工作区下的写入（`graph.json`、`探索/`、`.vein/explore/`）只走了接口，未在真实文件夹授权下测；关联图节点多时侧栏里缩得较小，要全屏看；390 宽度页眉溢出（既有）。本地 `apps/web/dist` 已是本轮构建，而本轮改动未提交——发布前须先提交。

**下一步**：用户拿自己的 key 每种模式各问一次，与示例并排比较（`QUALITY_BAR.md` §1），不达标先改 `prompts/EXPLORE_*.md`；图谱选中主题「拿去探索」（关联探索已支持 `?q=` 预填，图谱侧入口未加）；L5 实验室接入。

---

## 2026-11-24 · QoderPeng1 · 第 18 轮：事实决定画法（转化箭头触酶＋物质去圆圈）＋注解徽标修复（本轮）

- **目标**：用户两条指示（附教材光反应图）：①物质转化箭头必须与酶接触、由反应物指向生成物
  （因为催化发生在酶的活性位点），此类转化中物质不加圆圈，生成物参与后续反应直接由箭头自标签引出；
  举一反三范围为页内一切酶催化转化（CO₂ 固定触 Rubisco、C₃ 还原、RuBP 再生、C4/CAM 固定与脱羧、
  光呼吸加氧；多反应物各箭头汇于酶再指向生成物）；圆圈只许给酶与腔/液泡等真实存在的物体作依托；
  "图怎么画由事实决定"须跨学科写入 prompt，且本轮犯错与纠错过程本身作为学习例子入 prompt；
  ②"注"徽标点不开的缺陷修复；③行动前先汇报理解（已汇报，用户确认并推广后才动手）。
  顺序：先改 prompt（v2.7）→ 就地改 v4 页。**明确不做**：不接原站不改原站、不新增依赖、
  不 push、不部署；教材图不进 Git。
- **做了什么**
  1. **prompt v2.7 就地修订**（`可视化泛化Prompt架构v2.md`）：R28 事实决定画法四款
     （一转化一有向箭尾反应物头生成物且触酶／多反应物汇酶再指生成物／物质纯文字标签、
     形状只给现实物体（酶·区室·细胞·细胞器·膜载体·结构），过程与状态词也不加圈／
     生成物链条自标签起箭、回路以回流边闭合物质环／跨学科迁移：化学催化剂触点、物理力作用点、
     电路引脚、地理汇流）；C30 审计（路径 ≥20 采样触酶 bbox、物质 id ∩ circle.body = ∅、
     端点距标签 ≤30、via 非空、点击须可见反馈）；§0/§4.4/§5 计数改 C1–C30／≥26/30；
     §7.10 犯错→纠错档案（第 17 轮误读"式图一体"为表面邻接之错例与纠正流程）；
     §10 教材范本＋画图三问（转化在哪里物理发生／物体还是名字／生成物去哪）＋跨学科迁移＋错例档案；
     JSON 增 drawing_policy、nodes.kind（label|enzyme|protein|carrier|compartment|organelle|structure）、
     conversion_edges.via；§9.1 旁注锚点改催化酶（h2o 锚 PSII 左上方基质侧空隙）。
  2. **v4 HTML 物质层重构**（`光合作用单画布可视化v4.html`）：24 个物质节点去 circle.body
     改纯标签 `.slabel`（主标签＋副标签、同底色 halo）；圆圈仅留 PQ/PC 膜载体与过氧化物酶体/线粒体
     细胞器；酶统一 chip（Rubisco／再生酶系／还原酶／PEP 羧化酶×2／脱羧酶×2）；
     区室 `.compartment` 框（叶肉细胞／维管束鞘细胞／液泡）；全部转化边加 via：
     单反应物一箭穿酶（h2o 穿 PSII、fd_nadph 穿 Fd、atpsyn 穿 ATP 合酶、cam_night/cam_mal 等），
     多反应物汇酶再指生成物（co2_rub+rubp_rub→Rubisco→fix→C3；red+atp_go+nadph_go→还原酶→red_out→G3P；
     reg1+reg2→再生酶系→reg3→RuBP；C4 三箭头汇 PEP 羧化酶/脱羧酶）；回流边 adp_ret/nadp_ret
     指回 ADP/NADP⁺ 反应物标签闭合物质环；C4 补 PEP 底物标签与丙酮酸标签＋耗 ATP 回流；
     CAM 苹果酸入液泡框；光呼吸分支自 Rubisco chip 起；光抑制为纯标签因果箭（非酶转化，无 via）。
     图例增"转化箭头 · 触酶"行。
  3. **注解徽标修复**：showGloss 增 revealCard 滚动定位＋flash 朱砂高亮 1.6s＋折叠时 setRail(false)
     自动展开；徽标 g 增 role=button/tabindex=0/aria-label 与透明命中圆 r12；glossDef aria-live=polite；
     GLOSS 补还原酶/再生酶系/脱羧酶三条泛指酶类（来源标"拓展注解 · 泛指酶类"）。
  4. **几何修正**（扫掠驱动）：NADPH 标签 (508,318)→(496,320) 避 ATP 合酶头圆；C4 展开标题改右对齐
     避叶肉细胞标签；副标签行距 13→15（消窄屏主/副标签 1.1px 叠）；ATP 合成旁注 ay288→294；
     C4 标签 y182→180 使副标签留叶肉框内；nadph_make 引线端点 (456,334)→(452,336) 避徽标。
- **验证**（本轮实跑：主世界注入断言＋headless Edge 三宽度扫＋八截图目检）
  - C30：contactN=30、contactFail=[]（每条 via 边 24 采样点落入酶 bbox+2px）；
    circleIds=[PQ,PC,Perox,Mito]、circleOK=true、labelN=24；endFail=[]（via 边端点距标签 ≤30px）；
    glossDef/glossVisible/glossFlash/glossExpand/glossVisible2 全 true（含折叠态自动展开与二次揭示）。
  - 回归：48 配置（步 [0,1,4,5,6,8,9,15] × 6 参数配置）形状级 bbox 两两扫在 1574/1024/492
    三宽度均 0 碰撞；noLedger/noFooter=true、计数 grep=[]、noEqband=true；annCount=6 全在 #scene，
    锚距 {h2o:16, nadph_make:50, atp_make:11, atp_use:63, nadph_use:0, co2fix:67} 均 ≤80、引线 3；
    步映射 step1=[h2o]、step6=[atp_use,nadph_use]；旁注点击跳步 4；导出克隆含 6 旁注＋13 纯标签
    且无 vp transform；ratio3 光呼吸边宽 3.5、强光防御关光子边宽 2.8→1.52/不透明度 0.48；
    scrubPure=true、gateMsg=true、播放自停 step15、zoom 1.9、docW==winW、控制台 errs=[]；
    node --check SYNTAX_OK。
  - 截图八张复截并逐张目检：desktop-full／desktop-coupling／tablet／mobile／rail-collapsed／
    mobile-collapsed／zoom／**gloss（新增：徽标点击后注解卡揭示＋朱砂高亮）**。
    窄屏 pan-hint 实测位于首屏折线之下（y846..888），但拖动指引已含于顶部单画布说明文字、
    折叠 minibar 实测 807..844 在首屏内，判无缺陷；gloss 截图首版因 headless 虚拟时间下
    smooth scroll 不收敛而未露卡，改即时滚动重截（真实浏览器仍保留 smooth）。
- **已知缺陷**：无新增。窄屏首屏不见全画布为既定取舍（字号保真优先、拖动平移查看）。
- **下一步**：待用户下一轮指示。

---
## 2026-11-24 · QoderPeng1 · 第 17 轮：学科定量边界＋方程式旁注一体＋页底阐述清理

- **目标**：用户两条指示：①按学科特点选择定量描述——生物不在侧栏描述物质间比例
  （系数只留在方程式），删除"物质 · 能量读数（累计至当前步）"面板，散文只讲物质种类与转移路径；
  ②方程式与过程图示融为一体（参照教材光反应图：2H₂O→O₂+4H⁺ 在 PSII 旁、NADPH 合成在 Fd 旁、
  ATP 合成在 ATP 合酶旁）；③删除页底整段阐述。顺序：先改 prompt（v2.6）→ 就地改 v4 页。
  **明确不做**：不接原站不改原站、不新增依赖、不 push、不部署；教材图不进 Git。
- **做了什么**
  1. **prompt v2.6 就地修订**（`可视化泛化Prompt架构v2.md`）：R25 学科定量边界（系数仅方程式、
     无累计读数面板、参数滑杆豁免）、R26 方程式与过程图示一体（旁注锚定＋halo＋引线＋点击跳步＋
     随缩放/导出、无独立方程式带）、R27 页底阐述清理（保真声明收敛为图元处一行）；C27–C29 审计；
     §0/§4.4/§5 计数改 C1–C29／≥25/29；§7.9 反例→律；§9.1 锚点列与单轨计量、§9.2 旁注契约、
     §9.5 新增定量/页底契约；JSON 契约删 ledger、equations 增 anchor/ax/ay/lead。
  2. **v4 HTML 就地改**（`光合作用单画布可视化v4.html`）：
     - 删 LEDGER／ledgerOf／全部 deltas 与读数卡；**删整个 footer**；模块标题改"只改显示，不改过程"；
       步叙述/联系卡/来龙去脉/读图行/parChips/GLOSS 全量去数字（系数仅存六方程式）。
     - 方程式带改六处画布旁注 `g.eqann`（名称/式/条件三行、同底色 halo、按步 aria-current、
       点击跳步、距锚点 >20 加虚线引线 eqlead）；置于 #scene 内随缩放、入导出；
       来源声明收敛为画布右上的一行 complab。
     - 几何修正（形状级 bbox 两两扫驱动）：ATP 合成旁注移 (560,214)、NADPH 生成移 (380,170)＋引线、
       水的光解旁注整体移至叶绿体框外下方 (60,590)＋引线接 O₂；膜结构句移 (240,600)；
       腔标签 y448、泵 H⁺ y470、捕光效率下降 y560、白昼脱羧 y470、夜间 CO₂ 进入 (1020,440)、
       丙酮酸·耗 ATP y186；C4 收起 chip 移 x1180 并重绘连接边；**气孔开闭弧方向矫反**
       （原夜间两弧相交似闭，改为夜开昼闭），气孔标签移弧下、注徽章下移；
       光抑制展开区标题右对齐避水的光解旁注；旁注行距 ay+37。
- **验证**（本轮实跑：主世界注入断言＋headless Edge 三宽度扫＋七截图复截）
  - 定量/页底：noLedger=true、noFooter=true、侧栏＋页眉可见文本计数 grep=[]、noEqband=true。
  - 旁注：annCount=6 全在 #scene；锚距 {h2o:49, nadph_make:66, atp_make:7, atp_use:28,
    nadph_use:1, co2fix:67} 均 ≤80；引线 4；步映射 step1=[h2o]、step6=[atp_use,nadph_use]；
    旁注点击跳步 4；导出克隆含 6 旁注且无 vp transform。
  - 几何：步 [0,1,4,5,6,8,9,15] × 6 参数配置（c3 收起／c3 全展开／c4+ratio3／cam 夜／cam 昼／
    强光防御关）＝48 配置，形状级 bbox 两两扫（circle.body／protein rect+circle／chipbox rect／
    eqann text／elab／complab／zonelab／legend text／气孔 text+弧，除注徽章）在 1574/1024/492
    三宽度均 0 碰撞；无横向溢出（docW==winW）。
  - 引擎抽查：step5+ratio3 ⇒ pr_branch 活跃 3.5px；ph680 2.8px（光1）→1.52px/op0.48（光2.4 防御关）；
    scrub 往返 scene 串相同；光 0 门控消息在；播放到末步 15 自停（playing=false）；控制台 0 消息；
    node --check 通过。
  - 交互态：折叠 minibar 桌面 bottom16／窄屏 bottom44 与 pan-hint 不相交（843.6<845.6）；
    缩放 190% 旁注随场景同缩放。
  - 七截图复截：vis-v4-{desktop-full,desktop-coupling,tablet,mobile,rail-collapsed,
    mobile-collapsed,zoom}.png；窄屏截图改取 headless 最小布局宽 492（window 518），
    避免 390 截幅造成的裁切假象。
- **已知缺陷**：headless Edge 布局宽下限 ~492，真 390 布局无法截图复现（窄屏证据为 492 布局，
  断点与交互逻辑同 390）；自带有 rel 的步回到无 rel 的步时联系卡保留上一次选择
  （阅读面板语义，第 12–16 轮既有行为，本轮未动）。
- **下一步**：如用户再供参照或学科定量要求，按 R25–R27 继续就地修订；团队共用本 prompt
  为定量边界与旁注契约的单一来源。

---
## 2026-11-24 · QoderPeng1 · 第 15–16 轮：方程式带＋右栏阐释一览／折叠＋画布缩放

- **目标**：第 15 轮用户供光反应教材图（图不进 Git）：①图文并茂，物质转化要有方程式
  （来源＝教材正文／图／旁批，如水的光解、ATP⇄ADP、NADPH⇄NADP⁺）；②文字阐释做成链接放右栏，
  一眼看到（不翻页）。第 16 轮：右栏可折叠、图片可缩放、提升交互感受。
  顺序：先改 prompt（v2.5）→ 就地改 v4 页。
  **明确不做**：不接原站不改原站、不新增依赖、不 push、不部署；教材图不进 Git。
- **做了什么**
  1. **prompt v2.5 就地修订**（`可视化泛化Prompt架构v2.md`）：R21 方程式（来源三件套＋页码未核对、
     不编造配平）、R22 右栏阐释一览（不翻页）、R23 右栏可折叠（折叠不丢操作）、R24 画布缩放平移
     （导出恒完整画布）；C23–C26 审计；§0/§4.4/§5 计数改 C1–C26／≥22/26；§7.8 第 15–16 轮反例→律；
     **新增 §9 设计契约**（9.1 六方程式表与步映射、9.2 方程式带、9.3 一览目录、9.4 折叠/缩放契约）；
     JSON 契约增 equations／equation_band／explain_directory／view 字段。
  2. **v4 HTML 就地改**（`光合作用单画布可视化v4.html`）：
     - 方程式带 `.eqband`：六 chip（水的光解／NADPH 生成／ATP 合成／ATP 水解／NADPH 氧化／CO₂ 固定），
       条件置于箭头上方，按步 aria-current 高亮，点击跳对应步；带标题注明
       "依据教材正文／图／批注（页码未核对）"；footer 说明双计量口径（方程式最简比 vs 账本每 3CO₂ 倍数）。
     - 右栏一览 `.card.directory` sticky 顶：11 链接（6 联系＋5 来龙去脉），点击原位阅读＋滚动定位，
       aria-current 随步/联系同步（render 与 showRel 双调用 syncDir）。
     - 折叠：页眉"折叠右栏"（aria-expanded），桌面右栏列宽 0，折叠态浮 minibar
       （◀ 播放 ▶ 步数 展开右栏），状态入深链 rail=0；代码不自动折叠。
     - 缩放：`<g id="vp">` 包 scene+pulses；滚轮锚点缩放 0.5×–6×、拖拽平移、双指捏合、
       双击/f/百分比钮复位、键盘 +/−/f；导出 exportClone() 剥离 vp transform → PNG 恒完整画布。
     - 窄屏 ≤700：stage 改 flex 竖排，zoombar 入流左对齐，svg min-width 1000 以拖拽平移代原生滚动，
       minibar 左对齐＋按钮 nowrap 防竖排。引擎（账本/门控/并行/反馈）未动。
- **验证**（本轮实跑：主世界注入断言＋headless Edge 四视口＋三交互态截图，15:48 复截）
  - 方程式：6 chip 全在首屏（rowScroll==rowClient 1120）；步映射
    ["","h2o","","nadph_make","atp_make","co2fix","atp_use,nadph_use","","atp_use","nadph_make,atp_make",…]；
    chip 点击跳步正确；条件与名称无重叠（裁剪图目视）。
  - 一览：directory 为 panel 首卡、sticky 滚动后 top0、11 链接全可见（高 167）；
    点击联系链接后散文更新且 aria-current=true。
  - 折叠：stage 宽 1144→1528、panel display none、minibar 可见且 ◀▶/播放可用、hash 含 rail=0、
    展开复原 1144；窄屏 minibar 单行标签、右缘 337<390、位于方程式带之上。
  - 缩放：滚轮锚点漂移 0、百分比同步、clamp 6/0.5、拖拽 dx≈112.6、双击复位、键盘 1.25×/复位、
    捏合 k=2；zoom 态下 exportClone().#vp 无 transform。
  - 引擎复查：全步账本 24/6/3/24/6/9/3/6/6/3/1/3/6/9；c4 6/3、cam 3/3；门控光 0 归零；
    反馈 2.8→1.52px；抑制 2.5→1.80769px；scrub/模块开合纯函数；
    几何 step0/6/9/15 × c3/c4/cam bbox 两两扫＝0 碰撞。
  - 深链 #step=11&plant=cam&light=2&ratio=3&defense=0&rail=0 复原且 UI 同步；键盘 ←→；
    播放至 step15 自停；1574/998/492 无横向溢出；控制台 0；node --check 通过；C21/C22 清单 grep＝0。
  - 截图 7 张：vis-v4-{desktop-full,desktop-coupling,tablet,mobile,rail-collapsed,zoom,mobile-collapsed}.png。
- **已知缺陷／测量边界**：headless Edge 窄屏把布局视口钳到 ~492px（截图仍 390），右锚绝对元素会被裁
  → 窄屏控件改入流左对齐规避；应用内浏览器隐藏 tab 视口报 0×0，布局断言均走 headless；
  tick dt 上限 0.05，播放到底测试需 ~480+ 次手动 tick。方程式页码未核对（UI 已注明来源三件套）。
- **下一步**：如用户供带页码教材原件，补方程式页码；团队共用 prompt v2.5 为图文/交互契约单一来源。

---
## 2026-11-24 · QoderPeng1 · 第 14 轮：第二/三章结构语体 / 推论链

- **目标**：用户补充参照＝必修2 PDF（`introduction to 知脉/资料/参照教材学习.pdf`，**PDF 不进 Git**）
  第2章（基因和染色体的关系）／第3章（基因的本质）。学习其**结构描述与推论链**语体，
  修改 prompt 与网页；沿用第 13 轮要求（禁口语、默认禁比喻）。
  提取方式：pdftotext 中文不可恢复（CID 字体），改用 PyMuPDF 逐页取文本（ch2＝pdf25–48、ch3＝49–70）。
  **明确不做**：不接原站不改原站、不新增依赖、不 push、不部署；PDF 与课本图不进 Git。
- **做了什么**
  1. **prompt v2.4 就地修订**（`可视化泛化Prompt架构v2.md`）：新增 R20（结构描述与推论链语体：
     由…组成／构成／按…方式／排列在外侧内侧／交替连接／通过…连接成…／称作叫作；推论用
     由此推论／也就是说／因为…平行关系／说明了；区分假说与实验证据）；C22 结构语体审计；
     §0/§4.4/§5 计数改 C1–C22／≥18/22；§7.7 第 14 轮反例→律；§8 标题 v2.2/v2.3/v2.4；
     **新增 §8.4** 收录萨顿推论／基因线性排列／DNA 双螺旋三特点／5'3'端逐字范本＋
     结构口语/比喻清单（排成/搭在/堆在/外圈/内圈…）＋四组结构口语→书面语改写对照。
  2. **v4 HTML 就地改**（`光合作用单画布可视化v4.html`）：膜结构句改 ch2/ch3 结构语体——
     画布 complab 与 footer 改"类囊体膜由磷脂双分子层构成基本骨架，蛋白质镶嵌其中（流动镶嵌模型）"；
     GLOSS PQ 改"于磷脂双分子层中横向移动"；footer 新增必修2 第2/3章结构语体来源行。引擎未动。
- **验证**（本轮实跑：主世界注入断言＋headless Edge 四截图复截 14:45）
  - 语体：可见文本（header/.stage-sub/.card/footer/#scene）对 C21 口语/比喻＋C22 结构口语清单 grep＝0。
  - 几何：step0/5/9/13/15＋cam 全开 bbox 两两扫＝0 碰撞（膜标签加长后仍无重叠）；无横向溢出；控制台 0。
  - 引擎抽查：step5+ratio3 ⇒ pr_branch 活跃；全步账本 24/6/3/24/6/9/3/6/6/3/1/3/6/9 不变。
  - node --check 通过；四截图 vis-v4-{desktop-full,desktop-coupling,tablet,mobile}.png 复截。
- **已知缺陷**：PDF 为必修2（遗传），与本页光合（必修1）内容不同；本轮只借其**结构/推论语体**，
  不搬遗传内容；结构语体对膜/骨架/区室的迁移已落地，其余分子连接句本页较少。
- **下一步**：如用户再供参照，继续按 R19/R20 语体准绳就地修订；团队共用本 prompt 为单一语体来源。

---
## 2026-11-24 · QoderPeng1 · 第 13 轮：教材书面语 / 禁口语 / 默认禁比喻

- **目标**：用户给出课本页（人教版必修1 第5章第4节「光合作用与能量转化」页 97，图不进 Git），
  要求学习教材语言风格：禁口语（"多花 2 个 ATP""哪一边停了，另一边缺了底物，也跟着停"）、
  默认禁比喻（"重新充电"）。第 12 轮矫 AI 腔时滑向讲课口语，本轮矫回**书面语**。
  顺序：先理解 → 改 prompt（v2.3）→ **就地改** v4 HTML。
  **明确不做**：不接原站不改原站、不新增依赖、不 push、不部署；课本图不进 Git。
- **做了什么**
  1. **prompt v2.3 就地修订**（`可视化泛化Prompt架构v2.md`）：新增 R19（教材书面语准绳、
     因果连接词因此/可见/说明/由此/从而、条件精确、推断留分寸、默认禁比喻、比喻须"（比喻）"标注）；
     C21 语体审计；§4.4 增 C21 断言；§5 计数改 C1–C21／≥17/21；§7.6 第 13 轮反例→律；
     §8 标题改 v2.2/v2.3；§8.1 改写对照改为书面语；**新增 §8.3** 收录页 97 逐字范本＋
     口语清单／比喻清单（C21 grep＝0）＋五组口语→书面语改写对照。
  2. **v4 HTML 就地改**（`光合作用单画布可视化v4.html`）：标题/页眉/mode-tag/stageSub/pan-hint/
     各 h3/label/parEmpty/滑杆 note/模块标题/STEPS 全部 t+d+gate msg/REL 六卡 prop+prose+fig/
     WHY 五链/parChips/边标签/LEDGER grp/GLOSS 把→将/footer（新增页 97 语体来源行）全量书面语化。
     引擎（S/params/model/parallel/gateOf/ledgerOf/edgeD/渲染宽度/setStep/hash/键盘）未动。
     修复一处因标签加长导致的碰撞：cam_sto「夜间 CO₂ 进入」ly 428→414。
- **验证**（本轮实跑：主世界注入断言＋headless Edge 四截图）
  - 语体：数据全串＋可见文本（header/.stage-sub/.card/footer）对 §8.3 口语/比喻清单 grep＝0。
  - 同时性：step5+ratio3 ⇒ pr_branch 与 fix 同帧活跃（3.5px）；step2+light2.4+防御关 ⇒
    pi_eff 与电子传递同帧，eff0.64 不可逆。
  - 反馈渲染值：ph680 computed 2.8px（光1）→2.224px/op0.77（光2.4 防御关）。
  - 抑制：c3+ratio3 分支 3.5px vs c4+ratio1 1.81px 且 share0.077<0.08 不活跃。
  - 账本：全步 24/6/3/24/6/9/3/6/6/3/1/3/6/9；模块 c4 6/3、cam 3/3、pr 1/1/1；门控光0/CO₂0 归零；
    scrub 与展开/收起纯函数不变。
  - 几何：step0/5/9/13/15＋cam＋c4 全开 bbox 两两扫＝0 碰撞；无横向溢出；控制台 0 消息。
  - 交互：键盘 → 步号+hash 同步；深链 #step=12&plant=cam&light=2.4&ratio=3&defense=0 冷加载
    同步滑杆/selector/防御开关；播放至末步自停（step15、playing=false）。
  - 四截图复截：vis-v4-{desktop-full,desktop-coupling,tablet,mobile}.png（13:10）。
- **已知缺陷**：in-app 浏览器隐藏态 rAF 节流，播放自停改用手动驱动 tick 验证（逻辑与第 12 轮一致）。
- **下一步**：第 14 轮以必修2 第2/3章为结构描述语体参照（见下条）。

---
## 2026-11-24 · QoderPeng1 · 第 12 轮：人类用语 / 联系优先于形式 / 第四版新建

- **目标**：用户两条质问＋一条示例——①"乘捕光边宽与相对速率，出处在哪？？？"：该句**无出处**，
  是本页示意模型的可视化 mechanics 被误写进生物学叙述，本轮承认并分离；②"学习重点是概念之间的联系，
  不是机械地复制板块形式"：物理四槽卡（理论动机/前提/机制推导/为什么这是连接点）与点链 why 模板
  不适用于生物（生物没有物理式公理化体系），"水分预算"等非学科用语清除；③按用户给的 CAM 示例段落
  （沙漠干旱→白昼失水→**夜间无光无法光合**→夜捕碳存苹果酸→昼释放光合）补全缺失因果环。
  顺序：先改 prompt（人类用语、去 AI 味）→ **单独新建第四版 HTML**，不覆盖 v3。
  **明确不做**：不接原站不改原站、不新增依赖、不 push、不部署；引擎（步进/门控/账本/深链）沿用已验证实现。
- **做了什么**
  1. **prompt v2.2 就地修订**（`可视化泛化Prompt架构v2.md`）：R15 来龙去脉因果散文（CAM 必须含
     "夜间无光→光反应无法进行→捕获的 CO₂ 须先储存"一环）；R16 散文联系卡（关系命题＋2–3 段连续散文
     ＋单独"读图"行＋出处＋交叉引用，禁跨学科槽位搬运）；R17 人类用语禁 AI 味（禁语清单：乘捕光/边宽/
     相对速率/反馈乘/eff/onset/deltas/selector/挂点/闭环/份额=/有效比/浓缩因子/水分预算/槽位标签/叙述中的⇒；
     量化只允许出现在"示意模型读数"与"读图"行）；R18 联系优先于形式；C19 grep 审计 / C20 散文独立可读；
     §8.1 收录用户示例原文与三组改写对照。
  2. **新建 `光合作用单画布可视化v4.html`**（cp v3 后全量改写叙述层，引擎不动）：
     - 联系卡改散文体：6 张卡各 3 段教师口吻连续散文＋"读图"行＋出处行＋交叉引用按钮；
       CAM 卡首段即用户示例因果链（含夜无光环）；光抑制卡明写"阈值与效率公式为本页示意模型，无文献出处"。
     - why 链改"来龙去脉 · 它为什么存在"散文卡（5 板块各 3 段＋出处），删除点链与前提/后果/适应/代价槽标签。
     - 16 步标题与描述、门控提示、并行 chips、滑杆注记、账本分组、边标签、页脚全部改自然语言
       （"耦合·ATP 去"→"ATP 送往卡尔文循环"；"反馈·效率↓"→"效率下降拖累捕光"；"反应门控"→"这一步停下了"…）。
     - 几何修正（本轮实测发现）：气孔开度读数原与"夜 CO₂ 入"边标签重叠（stomata 的 g 无 .node 类，
       ns 落回 start 锚）→ 读数改为 CAM 区底状态行"气孔开度 N%"（区高 250→258），气孔标签居中、
       注 badge 移glyph 右下；"光强超出利用限度"边标签右移躲超额光能节点标签。
- **验证**（本轮实跑：in-app 浏览器主世界注入断言＋headless Edge 四张复截）
  - 散文卡：6 张 rel 卡各 3 段＋读图行＋出处＋xref（2–3 个）；5 张来龙去脉卡各 3 段＋出处；
    xref 点击同步 S.rel 与焦点 selector；CAM 卡与第 12 步描述均含"夜间没有光(照)"环。
  - 禁语审计：可见 UI 文本（header/舞台注/卡片/页脚）不含 理论动机/为什么这是连接点/机制推导/⇒/
    水分预算/浓缩因子/有效比/反馈乘/selector；全文 grep 残留仅代码标识符与注释（已改注释）。
  - 引擎回归全绿：step5+ratio3 竞争边同帧活跃 3.5px；ratio0.2 关闭 1.75px / ratio4 3.79px；
    step2+light2.4 光抑制同帧（展开后 pi_dmg active）；光2.4防御关 ph680/ph700 computed 1.52px（eff0.20 不可逆）
    vs 光1防御开 2.8px；scrub 8→15→3→8 账本不变；模块收展账本不变；光0 门控 photons=0；
    满步账本 24/6/3/24/6/9＋3/6/6/3/1/3/6/9；模块累计 c4 6/3、cam 3/3、pr 1/1/1；
    播放到末步即停（step15 playing=false）；深链 #step=12&plant=cam&light=2.4&defense=0 回同步滑杆/开关；
    键盘 → 步号与 hash 同步；全展开场景文本两两 bbox 碰撞 0；无横向溢出；控制台零消息。
  - 证据四张复截：`evidence/vis-v4-desktop-full.png`（1440×900，#step=13&ratio=3）、
    `vis-v4-desktop-coupling.png`（#step=8&light=2.4&defense=0）、`vis-v4-tablet.png`（1024×768，#step=12&plant=cam）、
    `vis-v4-mobile.png`（390×844，#step=5），目视复核 CAM 区读数不再重叠。
- **已知缺陷 / 限制**：示意模型（浓缩倍数、光抑制阈值/效率）仍无文献出处，界面与卡内均已明写"示意/无文献出处"；
  视频音频转写仍未获得（环境无 ASR，记未验证）；≤700px 横向平移保字号；v3 与第 10 轮存档保持原样未动。

---
## 2026-11-24 · QoderPeng1 · 第 11 轮：并行联系 / why 链 / 关联卡片 / 学科语言

- **目标**：用户三条修正举一反三——①禁止自造专名（"CO₂亏"式缩写），语言＝学科专名＋自然语言阐释；
  ②概念间联系转化必须可见（光呼吸与卡尔文是**竞争**、光抑制与光能传递**同时**发生，
  反对"各板块依次轮播"）；③分支要有前提 why 链（CAM＝干旱→白昼开孔失水→夜吸碳→时间分离），
  用户材料只给单板块时可视化要补全局联系；联系表达参考《力学思维导图.html》关联卡片样例。
  顺序：先理解 → 改 prompt → **就地改** HTML（本轮允许覆盖第 10 轮文件）。
  **明确不做**：不接原站不改原站、不新增依赖、不 push、不部署；思维导图只借联系表达不借布局。
- **做了什么**
  1. **prompt v2.1 就地修订**（`可视化泛化Prompt架构v2.md`）：R13 学科语言 / R14 同时性与竞争 /
     R15 前提 why 链＋单板块补全局 / R16 关联卡片；S2b 全局联系补全（联系表→关联卡四槽→why 链→
     并行流表→替代 selector）；C15–C18 自检；§7 反例→律对照与思维导图 ecard 学法；
     本轮末补**渲染层契约**（CSS 不得覆盖语义 stroke-width/stroke 属性；反馈/抑制/高亮用
     getComputedStyle 验渲染值）与深链带参契约（`#step=&plant=`＋非默认 `light/co2/ratio/defense=0`）。
  2. **单画布 HTML 就地改 v2.1**（`光合作用单画布可视化.html`）：
     - 并行条件流：活跃流＝当前步焦点流 ∪ {并行流 | step≥onset ∧ condition(params)}。
       光呼吸自固定步（5）起与主链同帧、份额=有效比÷(有效比+3) 调分支宽；光抑制自电子传递步（2）起
       同帧，eff 反馈乘捕光边宽/不透明度与相对速率；C4/CAM 为 selector 切换的**替代**入口，
       浓缩因子（C4×4 / CAM 昼×3）除环境比 → 竞争分支可见变窄。步 10–15 改为联系/焦点步（deltas 空）。
     - 关联卡片（力学思维导图法）：6 张关系命题卡（核心耦合 / 竞争 / C4 抑制 / CAM 时间分离 /
       光抑制反馈 / C4CAM 两解），四槽＝理论动机/前提/机制推导/为什么这是连接点＋交叉引用按钮；
       画布联系边与"此刻同时发生"chips 均可点开。
     - why 链卡：5 板块前提→后果→适应→代价链（CAM＝沙漠干旱→失水→夜储酸→昼脱羧→时间分离），
       焦点 selector 与关联卡/selector 联动。
     - 学科语言审计：清除 CO₂亏/碳泵/H⁺腔/昼释/夜储/泵送/C3回收/亏碳亏能/脱羧供/夜·固定 等缩写，
       节点与账本改完整表述（腔·H⁺ 积累、CO₂ 释放、C3 回卡尔文循环、夜间固定/白昼脱羧…）。
     - 渲染层修复（本轮实测发现）：`.edge.active`/`.protein rect`/`.chipbox rect` 的 CSS
       stroke-width/stroke 覆盖属性 → 反馈变细与 changed 高亮"属性在、渲染不在"；改独立 changed 类；
       边标签加同色 halo；竞争标签移空白带躲气孔开度读数；深链带参冷加载回同步滑杆/开关。
- **验证**（本轮实跑：in-app 浏览器注入断言＋headless Edge 截图；隔离世界问题用主世界注入脚本绕过）
  - 同时性：step5+ratio3 ⇒ pr_branch 与 fix 同帧活跃；step2+light2.4 ⇒ pi_eff 与电子传递链同帧；
    "此刻同时发生"chips 列耦合/竞争/光抑制三项。
  - 反馈渲染值：ph680  computed strokeWidth 2.8px/op1（光1）→ 1.52px/op0.48（光2.4 防御关，eff0.20 不可逆）。
  - 抑制渲染值：c3+ratio3 分支 3.5px vs c4+ratio1 分支 1.81px 且 pr 不活跃（share0.077<0.08）；CAM 昼 conc×3。
  - 纯函数：scrub 前进-后退-前进累计一致；四模块全收起累计不变（收起时联系边落 chip 不断链）；
    光0/co20 门控归零；CAM 上下文门只遮画面（supply op0.10）累计不变（模型瞬时读数随相位变属语义正确）。
  - 关联卡四槽非空＋3 交叉引用可点（xref 点击同步 rel/焦点/why 链）；why 链 CAM 6 条含代价；
    植物 selector 切换开模块＋同步 hash；键盘 ArrowRight 实按键生效；播放/暂停按钮生效；
    深链 `#step=8&light=2.4&defense=0` 冷加载滑杆/开关同步；控制台零消息；390/1024/1440 无横向页溢出。
  - 证据四张复截（11:19；desktop-full 于 11:23 线粒体副标改完整表述后复截）：`evidence/vis-uni-desktop-full.png`（step13+ratio3 竞争宽分支）、
    `vis-uni-desktop-coupling.png`（step8+光2.4 防御关：捕光箭头变细变淡＋光抑制同帧）、
    `vis-uni-tablet.png`（step12 CAM 昼）、`vis-uni-mobile.png`（390 平移布局），目视复核无文字重叠。
- **已知缺陷 / 限制**：浓缩因子与光抑制损伤/修复仍为**示意模型**（界面标注）；视频转写未验证沿用第 10 轮；
  关联卡"为什么这是连接点"正文在 900px 高面板需内滚可见（sticky 动作行取舍）；≤700px 横向平移保字号。
- **下一步**：六概念泛化验收（S0–S4＋C1–C18，耦合族必须 D-D）。
- **存档补记（11:37）**：本轮就地改动前未留备份；应询问从会话记录恢复第 10 轮原版为
  `光合作用单画布可视化-第10轮原版.html`（769 行、语法与 headless 渲染复验 OK）与
  `可视化泛化Prompt架构v2-第10轮原版.md`（v2.0 全文）。证据截图同路径复截，第 10 轮旧图未留档（二进制不可恢复）。

---
## 2026-11-24 · QoderPeng1 · 单画布论证重建 + prompt v2 + 视频样例通道探针

- **目标**：把第 9 轮四条修正（作图严谨 / 课本终极参照 / 物质能量耦合 / 单画布看见依赖前提分支）
  从"例子"泛化进工作流；第 10 轮要求从三个 bilibili 视频（光呼吸 / 光系统电子传递 / 卡尔文循环）
  学习可视化角度方法与工具调用，内容作参考不必全收。**新建** prompt v2 与单画布 HTML，
  **不覆盖**旧文件。**明确不做**：源–库–流、不接原站不改原站、不新增依赖、不 push、不部署；
  视频与探针临时产物只放系统 temp，不进 Git。
- **做了什么**
  1. **视频通道探针**（环境无 ffmpeg/ffprobe/cv2/av）：同源 localhost HTTP + 浏览器 seek +
     canvas 接触表（45 帧 + 密集探针 + 讲者机位裁剪）+ mp4 box 遍历（moov/trak/hdlr/stsd）+
     decodeAudioData → 16k 单声道 WAV。结论：三条视频的**视觉通道＝静态封面＋教师 talking head**，
     无板书/示意图帧、无字幕轨；System.Speech / SAPI 多条 ASR 路线在本环境全部失败 →
     **转写未获得，记未验证**。探针协议本身沉淀为 prompt v2 铁律 R12 与可复用工具链。
  2. **新建 `可视化demo开发/可视化泛化Prompt架构v2.md`**：R8–R11 四条反例铁律
     （结构同构 / 课本注解 / 耦合闭环 / 单画布论证）+ R12 样例通道验证；S0–S4 工作流
     （S0 硬输入探针先行）、C1–C14 自检与自动重写 ≤2 次、JSON 输出契约；骨架 D-D 单画布 +
     步进引擎契约 + ≥7 控件下限 + 机器断言；六个未见概念验收表。
  3. **新建 `可视化demo开发/光合作用单画布可视化.html`**：单画布论证图——核心＝光反应膜
     （磷脂双分子层：两层脂质头尾 glyphs 8px 间距、跳过蛋白跨段；5 个跨膜蛋白＋PQ/PC 移动载体）
     ＋卡尔文环常驻；ATP/NADPH 去流与 ADP+Pi/NADP⁺ 回流构成**耦合闭环**；C4/CAM 为可点开模块区、
     挂在 CO₂ 入口（收起时保留虚线 chip 连接边，**永无孤岛**）；光呼吸/光抑制为前提分支区
     （前提 chips＋进/回/亏物质交换标签＋C3 回收、效率↓ 依赖边）；21 条课本外名词"注"注解；
     16 步步进、累计读数、反应门/上下文门、≥7 控件、PNG 导出、键盘、深链、昼夜阻尼相位。
- **验证**（本轮实跑：in-app 浏览器断言 + headless Edge 截图）
  - 断言全 OK：满步 ledger 24 光子/6 H₂O/3 O₂/24 H⁺/6 NADPH/9 ATP＋卡尔文 3/6/6/3/1/3/6/9＋
    模块 6/3/3/3/1/1/1；模块 union 自动展开；收起/展开 ledger 不变；光=0 门控归零；
    scrub 纯函数；不可逆 eff 0.20 / 防御 1.00；分支宽度随 O2/CO2 比变化；注解点击、键盘、
    播放到末步即停；标签几何复核（效率↓ 与膜标题、C4 区标题与 PEP 圆、丙酮酸标签与 PEP 圆
    距 28.5>26）修正后复截；控制台零消息；无横向页溢出。
  - 证据四张：`可视化demo开发/evidence/vis-uni-desktop-coupling.png`、`vis-uni-desktop-full.png`
    （1440×900）、`vis-uni-tablet.png`（1024×768）、`vis-uni-mobile.png`（390×844），目视复核。
- **已知缺陷 / 限制**：视频**音频转写未获得**（环境无可用 ASR），样例学习限于视觉通道探针＋
  教材图方法源，已在 prompt v2 §1.2 与页脚记"未验证"；浓度倍率/光抑制为示意模型（界面标注）；
  ≤700px 横向平移保字号；headless rAF 帧数限制 → 冷加载落收敛相位。旧 v1 HTML 与 v1 prompt 未改动。
- **下一步**：用 prompt v2 跑六个未见概念验收（≥16/20）；若用户提供字幕文件或可用 ASR，
  补视频音频通道后再修订 R12 的方法源清单。

---

## 2026-11-23 · QoderPeng1 · 光合作用过程可视化单页 · 知脉白天风格

- **目标**：用户给两张教辅图（光合作用原理页；C3/C4/CAM + 光呼吸/光抑制专题页），要求把静态图里的
  物质与能量传递做成**逐个步骤展示变化过程**的单页可视化，知脉站点风格、白天模式。
  **明确不做**：源–库–流（用户暂不想了解）、不接入原站、不改原站任何文件、不新增依赖、不 push、不部署；
  教辅原图与裁剪块不进 Git（裁剪临时块只放系统 temp 目录）。
- **做了什么**（`可视化demo开发/光合作用过程可视化.html` 单文件，七视图：
  总览 / 光反应 / 卡尔文循环 / C4 / CAM / 光呼吸 / 光抑制）
  1. 步进引擎：状态 = (参数, 步号) 的纯函数；读数 = ≤当前步 deltas 的累计，滑杆来回 scrub 不漂移；
     每步高亮 changed 节点 + 朱砂色活跃流 + 物质/能量珠；六类载体颜色+形状+文字三重编码。
  2. 门控语义：反应门（光=0、CO2=0）deltas 归零且隐藏流；CAM 昼/夜为**上下文门**——只遮画面，
     夜步确实发生过、计入累计（本轮实测发现并修复的语义错误）。
  3. 可变参数：光照强度、CO2 浓度、O2/CO2 比（光呼吸分支宽度随之变化）、CAM 连续昼夜相位
     （气孔开度 = 1−相位，rAF 阻尼过渡）、光抑制超额光强 + 防御开关（损伤/修复/效率模型，
     不可逆区间明确标注）。
  4. 布局：≥1200×620 单屏（右面板内滚 + 动作行 sticky）；<1200 纵向滚动、舞台全宽；
     ≤700 横向平移看全舞台（svg min-width 900）+ 图例改静态流内 + 平移提示。
  5. 深链 `#view=&step=` + hashchange 监听；冷加载直接落收敛相位（headless rAF 帧数限制的对策）。
  6. 键盘 ←/→ 单步、空格播放、0 重置；prefers-reduced-motion 跳过脉冲；页脚诚实声明
     （页码未核对不伪造引用、流量为教学计量比、浓度倍率/抑制效率为示意模型、源库按要求排除）。
- **验证**（本轮实跑：in-app 浏览器断言 + headless Edge 截图）
  - 断言全 OK：光反应满步 8 光子/2 H₂O/1 O₂/8 H⁺/2 NADPH/3 ATP；卡尔文 3CO₂/9ATP/6NADPH/
    1 三碳糖出/3 RuBP 再生；C4 每 CO₂ 额外 2ATP；CAM 夜步计入累计、昼相位收敛 1.00 气孔 0%；
    光呼吸每 2 C₂ 释 1 CO₂、回收 3 C、耗 1 ATP；光抑制无防御不可逆 eff 0.2、有防御 0.87；
    光=0 自动暂停且读数归零；卡尔文 CO₂=0 全环停；scrub 纯函数（前进-后退-前进读数一致）；
    键盘 ArrowRight 生效；总览证据卡 ≥4；419×403 无横向页溢出。
  - 控制台零消息；播放逐步推进、到末步立即停（修复多停一拍的缺陷）。
  - 证据五张：`可视化demo开发/evidence/vis-photo-desktop-light.png`、`vis-photo-cam-day.png`、
    `vis-photo-photoinh.png`（1440×900）、`vis-photo-tablet.png`（1024×768）、
    `vis-photo-mobile.png`（390×844）；桌面光反应（类囊体膜带）、CAM 昼态、窄屏平移布局已目视复核。
- **已知缺陷 / 限制**：浓度倍率与光抑制损伤/修复为**示意模型**（界面已标注，非实测数据）；
  headless virtual-time 下 rAF 只走 2–3 帧，故 CAM 深链冷加载直接落收敛相位（真实浏览器阻尼动画正常）；
  ≤700px 需横向平移看全舞台（保字号的取舍）；教辅页码未核对，页脚声明不伪造引用。
- **下一步**：用户决定是否接入原站可视化实验室；接入时沿用本页 token 与步进引擎契约。

#### 2026-11-21 ·QoderPeng1· 二次曲面实验室 · 截口贴面 / 单屏自适应 / 退化全覆盖（本轮）

- **目标**：落实用户四条改动——①截口曲线必须落在曲面上；②去掉网格密度滑杆并取最密；
  ③整页一屏显示、画面自动取景，免用户手调；④k 的量程覆盖退化时刻（一点 / 直线 / 空集）。
  **明确不做**：不接入原站（用户自行接入）、不改原站任何文件、不新增依赖、不 push、不部署。
- **做了什么**（`quadric-surfaces/index.html` 单文件）
  1. 贴面：网格高度取 `max(H, 截口包围球)`，双曲抛物面 / 抛物柱面的矩形域再按截口 |x|、|y|
     扩展；截口长大时触发网格重建，曲线不再悬空。
  2. 取景：`Rfit = max(网格包围球, 截口包围球)` 决定单位比例与相机距离，滚轮改为缩放系数
     （0.4–3），双击 / `0` 复位；网格、坐标轴、平面幽灵片随 Rfit 缩放。
  3. 单屏：≥980×620 时 `100dvh` 网格布局，控制栏改为贯通舞台与底栏的右轨（内部滚动、
     动作行 sticky 兜底），底栏读数 / 方程对照 / 方法三窗各自内滚；矮屏与窄屏有降级布局。
  4. 退化：k 量程 ±`kMax()` 且对齐 0.01 步长网格（此前无理数 min 使 k=0、±a、±c 被步长
     吸附偏移，退化点取不到——本轮实测发现并修复）；`sectionR()` 补椭球 c 与双叶 c√−t 项。
  5. 性能：闭合曲面（椭球 / 双叶 / 椭圆柱）背面剔除 +  shading/fog 颜色 LUT + 描边色提常量
     + dpr 上限 1.5；headless 软件渲染下空闲帧率 6.5 → 38 fps。
- **验证**（本轮实跑，in-app 浏览器脚本 + headless Edge 截图）
  - 32/32 截痕分类断言与手算一致：九种曲面 + 连续族在轴对齐与任意 θ/φ 下的
    椭圆 / 双曲线 / 抛物线 / 两平行直线 / 两相交直线 / 一条直线 / 一点 / 空集。
  - 交互：扫描推进并止于 kMax、滚轮缩放、双击复位、方向键 / +− / 0、重置、随机、
    导出 PNG（dataURL 552KB）、昼夜主题；8s 扫描 + 旋转 soak 后控制台零消息。
  - 布局：1280×800 / 1280×900 无页滚且控制栏全可见；1280×640 / 1000×700 单屏 + 内滚 +
    sticky 动作行；800 / 407 窄屏纵向降级无横向溢出。
  - 证据：`docs/evidence/vis-quadric-desktop.png`、`vis-quadric-dark-family.png`、
    `vis-quadric-mobile.png`、`vis-quadric-tablet.png`、`vis-quadric-saddle-tilt.png`
    （马鞍 θ37°/φ52° 截口贴面、遮住段虚线）。
- **已知缺陷 / 限制**：headless Edge 默认深色且 virtual-time 会冻结入场动画，截图需
  `still=1` 关动画（真实浏览器与 in-app 实测动画正常）；<980px 宽仍为纵向滚动页
  （单屏放不下全部控件，属自适应降级）；族参数 t 取无理数时退化点不在 0.01 网格上，
  只能逼近（分类仍诚实显示微小椭圆）。
- **下一步**：用户自行把单页接入原站可视化实验室；接入时沿用本页 token 与键帽语言。 2026-11-20 · QoderWang2 · 讲义块级编辑 + 叠加层批注 + Obsidian 兼容 + 文件树

**用户要求（2026-11-20，原话摘录）**：「工作区讲义在编辑模式下就变成了源代码……不是说过在什么形式下编辑吗？」「笔啊、颜色啊、字体啊、加粗、淡化、字号、便签啊、荧光啊……都没有」「打开了本地的文件夹，它并没有保留我本地文件夹的分层，而是直接一股脑把所有的文档平铺了出来，而且 obsidian 能渲染的很多代码框、提示框、荧光笔、公式 etc 都无法正常渲染」；随后：「赶紧修好就是。叠加层做一下呗」，并指认 r4 方向样张里的批注样式。

**查到的原因**
- 编辑：11-16 `9720aa5` 有在渲染态编辑的工具栏（execCommand 改 HTML），11-19 `c8c2abd` 换新阅读器时删掉、改成源码文本框，交接文档没记。改 HTML 难以无损写回 Markdown，是被删的技术原因。
- 平铺：数据模型只有「一级目录 → 文件」两层，更深的被压成「a / b / 文件名」；超过 3 层的目录、超过 400 个的文件**静默跳过**。
- 渲染：提示框白名单只认教材栏目；`==荧光==`、`![[嵌入]]`、`%%注释%%`、`#标签` 不认；代码无着色；`![](附件/图.png)` 只按笔记目录找；脚注定义单独成块时**正文整个丢失**、id 重复加前缀。

**改了什么**
- `content/obsidian.ts`：解析前逐行改写（`%%` 注释抹掉、`\[ \]`/`\( \)` → `$$`/`$`，不动代码块与 `\\[4pt]`，行号不变）；行内 `==荧光==`、`![[嵌入]]`、`#标签`；Obsidian 提示框类型表（按家族着色，不报诊断）。
- `content/highlight.ts`：不加依赖的轻量代码着色（注释 / 字符串 / 数字 / 关键字 / 函数名）。**`npm install rehype-highlight` 被权限拦下，未安装**。
- `content/render.ts`：脚注定义按引用补进块里渲染、修重复前缀；嵌入按 Obsidian 规则找文件（相对笔记 → 相对库根 → 按文件名全库找）。
- `features/workspace/FileTree.tsx`：按 `file.path` 重建真实层级、可折叠、数字按大小排；数据模型不动。`localFolder.ts`：深度上限 20、文件上限 3000，跳过的按原因逐条报告。
- `reader/BlockEditor.tsx` + `NoteReader`：阅读视图下「编辑」= 块级编辑（点一段只改这一段的 Markdown，工具栏：加粗 / 斜体 / 删除线 / 荧光 / 代码 / 公式 / 双链 / 链接 / 标题 / 列表 / 引用；「+」在下面插入；空着保存删除该段）；整篇撤销 / 重做。「源文件」视图下编辑仍是整篇文本框。
- `reader/annotations.ts` + `AnnotationLayer.tsx` + `annotationStore.ts`：叠加层六种笔——藤黄荧光、花青划线、淡化、朱砂批改（删除线 + 应为）、石绿核对、便签；TextQuote 锚定；失去锚点的保留在列表并标红点；存 `.vein/annotations/<讲义路径>.json`，不写进讲义。
- 讲义纸在夜间仍是白纸：纸张范围内钉住白天的颜色变量。
- 追加（用户反馈「荧光笔的颜色咋是棕色的，黄色啊」「希望可以编辑改字体颜色」）：荧光统一改用荧光黄 `--hl-yellow`（藤黄是颜料色，压在白纸上发棕）；编辑工具栏加「字色」（七色 + 清除），写成 `<span style="color:#…">`，sanitize 只放行 `color: #十六进制`，其余内联样式过滤（新增 2 项测试）。浏览器验收：字色正文显示为朱红、写进草稿、荧光计算色为 rgba(255,221,64,0.62)，原 20 项回归全过。

**怎么验证的**：typecheck 通过；`npm run test` 16 文件 140 项通过（新增 `obsidian.test.ts`、`FileTree.test.ts`；`edgeCases.test.ts` 里拿 `[!warning]` 当未知类型的例子改为 `[!zzz]`，测试意图不变）；build 通过。无头 Chrome 验收 20 项全过（Obsidian 渲染 8 项、块级编辑 5 项、批注 5 项含刷新后仍在、失去锚点 1 项、无未捕获异常）。

**已知缺陷**：本地文件夹无法在无头浏览器授权，文件树层级只有单元测试、未用真实 Obsidian 库实测；「对齐文件夹」会把 `.vein/` 一起同步，未测；代码着色是简化版；Obsidian 的笔记嵌入（`![[另一篇笔记]]`）显示为链接，不做内容嵌入；字体 / 字号未做（Markdown 无标准写法，待定是否做成阅读设置）；字色已做。

**下一步**：用户用自己的 Obsidian 库实测；公式若仍有坏的，要一份样例。

---## 2026-11-20 · QoderWang2 · 讲义块级编辑 + 叠加层批注 + Obsidian 兼容 + 文件树

**用户要求（2026-11-20，原话摘录）**：「工作区讲义在编辑模式下就变成了源代码……不是说过在什么形式下编辑吗？」「笔啊、颜色啊、字体啊、加粗、淡化、字号、便签啊、荧光啊……都没有」「打开了本地的文件夹，它并没有保留我本地文件夹的分层，而是直接一股脑把所有的文档平铺了出来，而且 obsidian 能渲染的很多代码框、提示框、荧光笔、公式 etc 都无法正常渲染」；随后：「赶紧修好就是。叠加层做一下呗」，并指认 r4 方向样张里的批注样式。

**查到的原因**
- 编辑：11-16 `9720aa5` 有在渲染态编辑的工具栏（execCommand 改 HTML），11-19 `c8c2abd` 换新阅读器时删掉、改成源码文本框，交接文档没记。改 HTML 难以无损写回 Markdown，是被删的技术原因。
- 平铺：数据模型只有「一级目录 → 文件」两层，更深的被压成「a / b / 文件名」；超过 3 层的目录、超过 400 个的文件**静默跳过**。
- 渲染：提示框白名单只认教材栏目；`==荧光==`、`![[嵌入]]`、`%%注释%%`、`#标签` 不认；代码无着色；`![](附件/图.png)` 只按笔记目录找；脚注定义单独成块时**正文整个丢失**、id 重复加前缀。

**改了什么**
- `content/obsidian.ts`：解析前逐行改写（`%%` 注释抹掉、`\[ \]`/`\( \)` → `$$`/`$`，不动代码块与 `\\[4pt]`，行号不变）；行内 `==荧光==`、`![[嵌入]]`、`#标签`；Obsidian 提示框类型表（按家族着色，不报诊断）。
- `content/highlight.ts`：不加依赖的轻量代码着色（注释 / 字符串 / 数字 / 关键字 / 函数名）。**`npm install rehype-highlight` 被权限拦下，未安装**。
- `content/render.ts`：脚注定义按引用补进块里渲染、修重复前缀；嵌入按 Obsidian 规则找文件（相对笔记 → 相对库根 → 按文件名全库找）。
- `features/workspace/FileTree.tsx`：按 `file.path` 重建真实层级、可折叠、数字按大小排；数据模型不动。`localFolder.ts`：深度上限 20、文件上限 3000，跳过的按原因逐条报告。
- `reader/BlockEditor.tsx` + `NoteReader`：阅读视图下「编辑」= 块级编辑（点一段只改这一段的 Markdown，工具栏：加粗 / 斜体 / 删除线 / 荧光 / 代码 / 公式 / 双链 / 链接 / 标题 / 列表 / 引用；「+」在下面插入；空着保存删除该段）；整篇撤销 / 重做。「源文件」视图下编辑仍是整篇文本框。
- `reader/annotations.ts` + `AnnotationLayer.tsx` + `annotationStore.ts`：叠加层六种笔——藤黄荧光、花青划线、淡化、朱砂批改（删除线 + 应为）、石绿核对、便签；TextQuote 锚定；失去锚点的保留在列表并标红点；存 `.vein/annotations/<讲义路径>.json`，不写进讲义。
- 讲义纸在夜间仍是白纸：纸张范围内钉住白天的颜色变量。
- 追加（用户反馈「荧光笔的颜色咋是棕色的，黄色啊」「希望可以编辑改字体颜色」）：荧光统一改用荧光黄 `--hl-yellow`（藤黄是颜料色，压在白纸上发棕）；编辑工具栏加「字色」（七色 + 清除），写成 `<span style="color:#…">`，sanitize 只放行 `color: #十六进制`，其余内联样式过滤（新增 2 项测试）。浏览器验收：字色正文显示为朱红、写进草稿、荧光计算色为 rgba(255,221,64,0.62)，原 20 项回归全过。

**怎么验证的**：typecheck 通过；`npm run test` 16 文件 140 项通过（新增 `obsidian.test.ts`、`FileTree.test.ts`；`edgeCases.test.ts` 里拿 `[!warning]` 当未知类型的例子改为 `[!zzz]`，测试意图不变）；build 通过。无头 Chrome 验收 20 项全过（Obsidian 渲染 8 项、块级编辑 5 项、批注 5 项含刷新后仍在、失去锚点 1 项、无未捕获异常）。

**已知缺陷**：本地文件夹无法在无头浏览器授权，文件树层级只有单元测试、未用真实 Obsidian 库实测；「对齐文件夹」会把 `.vein/` 一起同步，未测；代码着色是简化版；Obsidian 的笔记嵌入（`![[另一篇笔记]]`）显示为链接，不做内容嵌入；字体 / 字号未做（Markdown 无标准写法，待定是否做成阅读设置）；字色已做。

**下一步**：用户用自己的 Obsidian 库实测；公式若仍有坏的，要一份样例。

---

## 2026-11-20 · QoderWang2 · 美工：博物图鉴 · 拓印（四色颜料、标本拓片、三张背景图版）

**用户要求（2026-11-20，原话摘录）**：「我的意思不是整个网站的大背景颜色改变啊……你看看我的个人网站，不是让你学习风格，但是配色、贴纸 etc」；随后：「没让你风格全盘抄袭人家美式复古风，可以去学学比如博物图鉴拓印机理风」「可视化、关联和记忆图谱的页面背景都很丑，能不能基于风格改一改」。

**范围**：点缀层 + 三个板块的背景。底色、版式、封面地形图、讲义阅读区、导图编辑画板不动。**不做**：`DESIGN.md` §14 正文（待用户认可）。

**过程**：① 撤回上一轮未完成的「蓝晒」整站换色（机器重启时中断、未提交），保住 #40 的改动；② 中间做过一版「四色色块 + 白边贴纸 + 彩条」，用户指出那是照搬个人站的美式复古，已整版替换，`ui/Sticker.tsx` 删除。

**改了什么**
- `tokens.css`：四个板块各一种矿物颜料——赭石 / 藤黄 / 花青 / 石绿（`--c-*`），朱砂 `--seal` 只用于印章与图钉；拓片与刻线的浓淡变量。夜间一组提亮的值。
- `ui/plate/rub.tsx`：拓印滤镜（细噪声 × 粗噪声决定着墨，低频位移让轮廓毛糙）；所有拓片共用。
- `ui/plate/Specimen.tsx`：四件程序生成的标本——羽毛笔（工作台）、鹦鹉螺剖面（实验室，对数螺线）、蛛网（关联探索）、叶子（图谱）；朱砂白文印「知脉」。
- `ui/plate/venation.ts`：叶脉「空间殖民」生长，从搁置的封面代码抽出、与叶形解耦。
- `ui/plate/Backdrops.tsx` + `styles/plate.css`：三张背景图版，在 `App.tsx` 按板块挂一次，钉在视口里。实验室＝鹦鹉螺拓片 + 对数螺线作图 + 正交投影与单摆两幅铜版示意（对应示例题）；关联探索＝标本台纸，三件标本挂「最小二乘 / 点到平面的距离 / 异面直线的距离」标签，丝线汇到问题框下的图钉；记忆图谱＝整片叶脉拓片。删去旧的轨道椭圆、透视网格与汇聚线。
- 封面四个入口改为标本签（细双线框、拓片、图版号）；字标旁的朱砂印按用户反馈（「不好看」）已删，`Seal` 组件一并删除；页眉当前项与工作区方块用板块颜料。

**怎么验证的**：`verify:content` 通过；typecheck 通过；`npm run test` 14 文件 125 项通过；build 通过。无头 Chrome 截图：封面 / 实验室 / 关联探索 / 图谱选择页 / 图谱选图页，白天 + 夜间 1440，封面与关联探索 390；无未捕获异常。修过两处：图钉类名与封面地形的 `.pin` 冲突导致偏移；截图脚本路由含 `=` 时切分错误。

**已知缺陷**：390 宽度页眉导航横向溢出（本轮之前就有）；拓印滤镜只在 Chrome 验证，Firefox / Safari 未验证。

**下一步**：用户看效果；认可后把规则补进 `DESIGN.md` §14、登记 HANDOFF 接龙。

---

## 2026-11-20 · QoderWang2 · 对齐文件夹 + 导图 AI 对话 / 按资料更新 / 全屏 + 封面跳动修复 + 美工方向样张

**接龙 #40**。**用户要求（2026-11-20，原话摘录）**：导入的工作区「可以同步给本地文件夹，也可以根据本地文件夹的更新而更新……有一个功能按键（命名上不要像我表达的这样）」；
导图页「有一个类似『同步』『sync』这样的功能，可以在工作区更新后手动选择同步更新」「需要让 AI 可以帮我更新和编辑导图，而且这个步骤是可以撤回的」「那个页面里是需要一个AI的对话框」「一个全屏的阅读、编辑模式」；
美工：「首页那个类似放大镜+地图的东西，它在我鼠标挪到不同的地方的时候图标会形状大小跳跃」「可视化的那个背景我觉得有点单调」「关联探索的那个……好多条线交于一点的那个也太丑了」「色彩上……稍微加一点其他的颜色来点缀……贴纸、图标以及类似我的个人网址的那种背景里动态的小东西」。

**范围**：上面的功能全部做；美工**只做方向样张**（`docs/samples/r4-direction.html`），按用户的既有要求「先给一页样张，认可后再铺开」。
**明确不做**：样张未铺进站点；可视化 / 关联探索的功能实现、工作台与关联探索的真实 AI、引导功能（排下一轮）。不提交、不部署。

**做了什么**

- **对齐文件夹**（工作台文件栏「对齐文件夹」，浏览器工作区与导入的工作区才有）：`store/link.ts` 三份指纹（这里 / 文件夹 / 上次对齐时）定方向——只有一边改过就照那边，两边都改过列为冲突逐个选「留这里的 / 留文件夹的」；
  先列清单再点「对齐」；**不删除任何一边的文件**；可断开。`FolderAlign.tsx` 面板。Chrome / Edge 可用，其他浏览器说明原因。
- **导图 AI 对话框**（`MindAssist.tsx`，取代导图页的示例输入条）：提问只回答；要改图时模型给整张修改后的导图，经 `checkOutput` 核对（原有公式 / 出处 / ref 视为已认可，新增的照旧必须有原文出处；保留主题须沿用原 id，记忆练习才不断；「我的连线」原样保留）→
  `diffDocs` 列出新增 / 删去 / 改动 / 移动 → 「应用这些修改」→ `MindCanvas.applyDoc` 作为**一步**入历史：Ctrl+Z 或提示里的「撤回这次修改」一下整体撤回。
- **按资料更新**（导图页头）：同一条路，要求固定为「对照笔记最新内容更新」；没有要改的只回答。示例工作区的 AI 现在读得到示例讲义（`demoStore` 列出随站发布的讲义）。
- **全屏**（导图页头「全屏」，Esc 退出）：浏览器全屏，浏览器不给时退回铺满窗口。
- **封面跳动**：根因是右下卡片高度随条目变（「为什么」长短不一）→ 等高带取卡片上沿 → 指针掠过图钉换条目时整张地形重画、图钉移位、放大镜里的图跟着变。修法：所有条目叠在同一网格格子，卡片高度恒为最高一条。
- **方向样张**（`docs/samples/r4-direction.html`，双击打开）：颜料盒四色（花青 / 朱砂 + 新增藤黄「新的、AI 提议」、石绿「已核对、已对齐」）、关联探索的碎片相逢场、实验室向量场背景与工具收成一行、原创贴纸六张。截图 `docs/evidence/r4-sample-{light,dark}.png`。

**怎么验证的**

- 四道门：`verify:content` 通过；`typecheck` 无输出；`test` **14 个文件、125 项全过**；`build` 通过。新增测试：`store/link.test.ts`（方向判定）、`mindGen.test.ts` 更新 / 差异 / 只回答三项。
- 浏览器端到端（无头 Chrome，4174）**18 / 18**：封面扫过全部 8 个图钉卡片高度与图钉位置不变；对齐面板首次列出「读入 1 + 冲突 1」、选「留这里的」后文件夹被覆盖、新笔记进工作区、文件夹再改只剩「读到这里」；
  AI 改图先预览（公式已排版）→ 应用多一个主题且落盘 → 「撤回」与 Ctrl+Z 各一步撤回且落盘；按资料更新带最新笔记、无改动只回答；全屏画板变大、退出复原；示例工作区 AI 读到示例讲义。全程无未捕获异常。
- **模型仍是拦截请求的假回答**；本地文件夹用 OPFS 目录句柄代替原生选择框。真实模型的改图质量、各家服务的跨域都未实测。
- 截图：`docs/evidence/r3-{cover,align,assist-preview,sync-reply,mind-full}-1440.png`、`r3-mind-1024.png`、`r3-mind-390.png`。

**已知缺陷 / 限制**

- 封面卡片高度恒定后，短条目下方留白（卡片取最高一条的高度），铺开美工时一并处理。
- AI 修改是「整体接受 / 不要」，还不能逐条勾选；按资料更新不区分「用户改过的主题」，靠差异预览与一步撤回兜底。
- 对齐不处理删除（一边删了的文件会被另一边补回来），这是有意的安全取舍。

**下一步**：用户看样张定方向 → 铺开美工（tokens、关联探索、实验室、封面卡片留白、贴纸进空状态）→ 可视化与关联探索功能 → 工作台 / 关联探索接真实 AI 并联动 → 引导。

---

## 2026-11-20 · QoderWang2 · R2-L L0 补全 + L3 导图落进工作区 + R3 最小切片（导图生成）

**范围**（HANDOFF 接龙 #38）：
1. 把导图与记忆练习从写死的 localStorage 键挪进**每个工作区自己的** `maps/mind.json`、`maps/memory.json`；
2. 补完 L0：示例 / 浏览器 / 本地文件夹三种工作区走同一个 `WorkspaceStore`，全站一个入口 `openStore()`；
3. 按用户裁决接上「从工作区资料生成第一张导图」：BYOK 模型调用 + 内置 `prompts/MINDMAP.md` + 输出核对 + 预览确认后写入；
4. 零碎：工作区改名入口、「导入文件夹」入口（任何浏览器）、浏览器工作区相对图片。

**明确不做**：L4 关联探索写导图、L5 实验室挂主题、L6 讲义 ↔ 导图深链、L7 GitHub；已有导图的「AI 更新」（要走 `ProposedChange` 差异预览，另排）；
关联探索 / 实验室对非示例工作区仍是空态；不装新依赖；不提交、不 push、不部署（部署由用户在 Qoder 中执行）。

**用户裁决（2026-11-20，原话）**：
- R2-L §4 ①②：「导图是基于工作区的各种数据库，经由类似demo制作的时候的精确的呈现结果和令人满意的内容质量的（这是不是涉及后面API的实现，以及内置prompt）存进文件夹。」
  → ① 选 C（按工作区资料、走模型 + 内置提示词生成，质量对齐示例）；② 存进工作区文件夹。
  → 没有模型时**不退回目录导图**（目录导图达不到「令人满意的内容质量」），只给「接入我的模型」与「从空白导图开始」两个明确动作。
- ③ 截止前做到哪一步：用户本轮未答，仍开放。

**做了什么**

- **存储层（L0 补全）**：新增 `store/folder.ts`（File System Access 读写，路径拒绝 `..`）、`store/demo.ts`（示例原件只读 fetch + 本机覆盖层）、
  `store/open.ts`（`openStore(workspace)` 与 `readText / readJson / writeText / writeJson`）、`store/tree.ts`（文件分类、分组、显示名，本地扫描 / 导入 / 新建笔记 / 写导图共用一份）。
  `localFolder.ts` 改用这些共用规则。
- **导图进工作区（L3）**：`features/atlas/maps.ts` 读写 `maps/`。示例工作区第一次打开时把旧 localStorage 键（`vein.mind.linear-algebra.v2`、`vein.memory.linear-algebra`）
  **一次性搬进** `maps/`，搬成功后删旧键。`MindCanvas` 不再碰 localStorage，存到哪里由外面传入（`CanvasIO`）；写入串行，旧版本不会后落盘。
  `MemoryMap` 的答案判定改用当前工作区 `graph.json` 的别名。浏览器工作区写 `maps/` 时登记进文件栏，工作台能看到 `mind.json` / `memory.json`。
- **生成第一张导图（R3 最小切片，位置 `atlas.mindmap`）**：`ai/chat.ts`（OpenAI 兼容 + Anthropic，浏览器直连，key 只在请求头）、
  `ai/prompts.ts`（内置提示词随站发布；工作区 `.vein/prompts/atlas.mindmap.md` 可覆盖，但 `QUALITY_BAR.md` 永远附在前面）、
  `features/atlas/mindGen.ts`：笔记按标题切片并记锚点（单次上限 48,000 字，超出的段落计数告诉用户）→ 拼输入（kb / 图谱节点与已接受关系 / 笔记片段）→ 调模型 → **逐项核对**：
  公式必须能在笔记原文里找到、出处必须是真实片段锚点、`ref` 必须是图谱里的节点、id 去重、不收模型画的连线；核对改掉的地方原样展示给用户。
  `MapGenerate.tsx`：材料统计 → 生成 → 预览（大纲 + 核对结果）→「确认，写入 maps/mind.json」/ 重新生成 / 放弃；没有模型时「接入我的模型」/「从空白导图开始」。
- **零碎**：工作区栏「改名」（只改站内显示名；本地文件夹重扫时保留改过的名字）、「导入文件夹」（`webkitdirectory`，复制成浏览器工作区，跳过隐藏目录 / node_modules / 不支持的文件）；
  浏览器工作区 Markdown 的相对图片能显示了；打开工作区默认进第一份笔记而不是 `maps/` 里的数据文件；工作区栏底部两个入口各占一行（之前挤在一行被截成半个字）。
- **顺手修的既有缺陷**：思维导图的**撤销 / 重做、导入 JSON、恢复示例之后不存盘**（刷新后被撤掉的内容回来）——现在都会存。
- **改了真源**：新增 `schemas/map.schema.json`（`maps/mind.json` 与 `maps/memory.json`，有测试用 ajv 校验示例导图 / 空白导图 / 练习状态）；`GLOSSARY.md` 给 `PersonalEdge` 补别名「我的连线」。

**实现中发现并修掉的问题**

- **单页应用的托管站对不存在的路径回 200 + 首页 HTML**（本地 `vite preview` 与 Qoder Sites 都是）。示例工作区读 `maps/mind.json` 时覆盖层没有 → 回退去站上 fetch → 拿到首页 HTML 当 JSON → 报错。
  单元测试抓不到，浏览器验收抓到。修法：非 `.html` 路径收到 `text/html` 视为文件不存在（`store/demo.ts`，有测试）。
- **标题字体是子集**（只含界面源码出现过的字），新标题「给「工作区名」生成第一张导图」一半标题体一半回落。工作区名是用户内容，任何子集都覆盖不了 →
  标题改为子集里全有的「这个工作区没有导图」，名字留在面包屑；授权 / 报错页用正文字体标题。字体文件未重建（源字体不在本机）。

**怎么验证的**

- 四道门：`npm run verify:content` 通过；`npm run typecheck` 无输出；`npm run test` **13 个文件、119 项全过**（基线 9 / 95）；`npm run build` 通过。未装新依赖。
  新增测试：`store/tree.test.ts`、`store/demo.test.ts`、`features/atlas/maps.test.ts`（含 schema 校验）、`features/atlas/mindGen.test.ts`（切片、核对、OpenAI / Anthropic 请求形状、401 / 截断 / 跨域的报错、工作区覆盖提示词）。
- **浏览器端到端**（无头 Chrome，`vite preview` 4174，全新 profile）**25 / 25 通过**：新建工作区与笔记 → 图谱进生成页（材料统计来自真实笔记）→ 设置面板填模型 → 生成 →
  预览显示「1 条公式 / 1 处出处 / 1 处指向」被核对删掉 → 确认写入 → 画布状态栏「已保存到工作区 maps/mind.json」→ 加主题落盘 → 撤销也落盘 → 记忆图谱读同一张导图、练习写 `maps/memory.json` →
  刷新仍在 → 工作台文件栏出现 `mind.json` / `memory.json` 且默认打开笔记 → 改名刷新后仍在 → 示例旧 localStorage 导图迁移、旧键删除 →
  本地文件夹（OPFS 目录句柄，与原生选择框同一套 File System Access 接口）进生成页 →「从空白导图开始」→ 文件夹里真的出现 `maps/mind.json` → 工作台重扫看得到。全程无未捕获异常。
- **模型是拦截请求返回的假回答**（同源 `/mockai/`，回答里故意夹了编造的公式、出处、ref）。所以验证的是链路与核对，**没有验证真实模型的生成质量，也没有验证真实服务的跨域**。
- 截图：`docs/evidence/r2l3-generate-nokey-1440.png`、`r2l3-preview-{1440,1024,390}.png`、`r2l3-mind-1440.png`、`r2l3-memory-1440.png`、`r2l3-workspace-{1440,390}.png`。

**已知缺陷 / 限制**

- 真实模型的导图质量**未实测**：要用户接自己的 key 生成一次，与示例导图并排比（`QUALITY_BAR.md` §1「比样本差就不上线」）。DeepSeek / 通义千问等的浏览器跨域也未实测。
- 已有导图后没有「重新生成 / AI 更新」入口；按 `MINDMAP.md` §2，更新必须是差异预览，不能覆盖用户改过的主题。
- Windows 原生目录选择框仍未自动化验收（同 #37）。本地文件夹两个同名文件夹会撞同一个工作区 id（`local:<文件夹名>`，既有设计）。
- 导图标题与中心主题若是用户内容，标题字体子集同样会回落（既有设计，归视觉层）。
- `apps/web/dist` 已是本轮构建：**Qoder Sites 从本地 dist 打包**，部署即发布本轮全部改动。

**下一步**：用户用真实 key 跑一次生成并评质量 → L4「加入思维导图」（差异预览 + 可撤销）→ L6 讲义锚点 ↔ 导图主题（`src` 已带「文件 § 标题」）→ L5。

---

## 2026-11-19 · QoderPeng1 · R1b 阅读器 + R2-L 工作区打通（开工声明）

**范围**（HANDOFF 接龙 #36 认领）：
1. T1-2 阅读器 UI：主栏+旁栏二维版式、左侧资源抽屉（两层，视频不内嵌，ADR-0007）、图表编号、折叠、窄屏旁栏内联；视觉基准 `content/demo/linear-algebra/rendered/index.html`，样式遵守 `DESIGN.md`（讲义是"纸"，夜间不反色）。
2. T1-3：标题锚点跳转与复制链接。
3. #35 缺陷①：本地 `.md` 默认排好版的阅读视图，可切源文件。
4. R2-L L0–L1：`store/` 存储层 + IndexedDB 工作区注册表，修缺陷②（刷新即失）③（无删除入口，移除不删磁盘文件）。
5. L2/L3 尽量：工作台与图谱读同一注册表，`?ws=` 统一。

**明确不做**：L4–L7、AI 接入、批注/高亮/渲染态编辑（§3.7 另排）、不装新 npm 依赖、不改 `content/demo` 内容与 prompts、不 push（由用户决定）。
非示例工作区的图谱形态（R2-L §4 ①②③）用户尚未拍板：先给引导空态。

**验证计划**：四道门实跑；浏览器过阅读器与抽屉交互（QUALITY_GATES §2.5 逐条）；1440/1024/390 截图。

（以下为开工声明，实现与验证结果见本条目末尾回填。）

**完成回填（2026-11-19）**：

- **R1b 已交付并提交 `c8c2abd`**：`NoteReader` 将同一份解析结果接成主栏 + 旁栏；资源抽屉支持引文、PDF 预览与详情深链，视频只给外链接；图表编号、折叠、标题锚点跳转 / 复制均已接入，窄屏旁栏改内联。实测阅读、源文件、抽屉开合、PDF 与锚点交互，截图 `r1b-reader-1440.png`、`r1b-reader-1024.png`、`r1b-reader-390.png`、`r1b-drawer-1440.png`、`r1b-drawer-390.png`。
- **#35 三个缺陷已修**：本地 `.md` 与浏览器笔记统一走 `parseNote → NoteReader`，公式、callout、相对图片和源文件切换可用；`src` 白名单补 `blob`，否则本地 Blob 图片会被 sanitize 剥掉。注册表、浏览器文件 Blob 与本地目录句柄均进 IndexedDB；本地恢复完成前不挂载 FileViewer，避免句柄尚未填充就误报授权。非示例工作区可移除，只清站内记录、句柄和浏览器副本，不删磁盘文件。
- **R2 本轮切片**：`store/types.ts` 定义统一 `Workspace / WsFile / WorkspaceStore`，`browser.ts`、`registry.ts`、`idb.ts` 实现浏览器工作区与注册表；`WorkspaceProvider` 提升为跨路由唯一注册表状态，全站以 `?ws=` 和页眉切换器共用当前工作区。工作台、实验室、关联探索、图谱都识别同一工作区；非示例工作区没有 graph / maps / 实验数据时显示真实名称、文件数与回工作台动作，**不冒充线性代数示例，也不自动生成知识关系**。
- **实现中修正**：注册表更新按 id 去重并保留最新记录；新建笔记 / 工作区后重新读注册表再跳转；本地恢复与工作区切换避免重复授权；长讲义 Grid 主区补 `min-height: 0`，使页面保持视口高度、底部「打开本地文件夹」不被长文推出屏幕。
- **四道门实跑**：`npm run verify:content` 通过；`npm run typecheck` 无输出；`npm run test` 为 **9 个文件、95 项全过**；`npm run build` 通过。未安装新依赖。
- **浏览器工作区端到端实测**（5175）：新建工作区 → 新建 Markdown → 阅读 / 编辑 / 保存 → 刷新仍在 → 图谱等另外三个板块识别同一工作区 → 移除后注册记录与文件清空。页眉下拉切换也已实测，URL、选中项与工作台内容同步更新。
- **本地目录核心链路实测**：Windows 原生目录选择框在自动化可见 Edge 中持续返回用户取消，**没有把它写成已通过**。改用真实 OPFS `FileSystemDirectoryHandle` 走同一套 IndexedDB 句柄恢复代码：打开带 KaTeX 与相对 SVG 的 Markdown → 默认排版阅读 → 源文件编辑并写回 → 再刷新仍保留且无需重新授权 → 移除注册记录和句柄，原文件仍在且含保存内容。权限查询与恢复均为 `granted`；尚未自动操作 Windows 系统目录选择框。
- **视觉验收**：`r2-workspace-1440.png`、`r2-workspace-1024.png`、`r2-workspace-390.png`。三视口无页面级横向溢出；1024 两侧栏正常收起，390 隐藏工作区切换器、原顶部导航可横向滚动，长讲义在主区滚动。
- **边界 / 下一步**：本轮不是完整 R2。完整 `demoStore / folderStore` 适配、`useWorkspace() → { kb, graph, notes, maps, store }`、`maps/mind.json` / `maps/memory.json`、L4 关联写图谱、L5 公式与实验互挂、L6 深链、L7 GitHub 均未做。R2-L §4 的种子图谱与 maps 落盘策略仍待用户拍板。测试工作区与 OPFS fixture 已清理。

---

## 2026-11-19 · QoderWang1 · 思维导图回炉（R5b）

- **目标**：用户 11-16 登记的「思维导图回炉」待办；**明确不做**：关系过滤器、导图写入工作区 `maps/*.json`（等 R2 存储）、AI 生成导图（`prompts/MINDMAP.md` 已写，未接入）、提交与发布。
- **用户原话要点**：「原本的那个 html 的 UI 审美也缺乏进步」；给出两张参考界面，「它那个思维导图的审美和渲染，以及功能的操作，以及操作按键，都做的好看一些」；「可以学习 WPS……做出来的思维导图我是可以继续编辑的（内置 latex），然后 WPS 思维导图增加子标题、同级标题等是有快捷键的」；看过力学样张后：「不错……放进 QODER 里面去」。
- **过程**：先对照用户四份手作导图与笔记（生物、微观经济学、语文、高中物理；私人材料）与一份自动生成的力学导图，找出差距（见 `prompts/MINDMAP.md` §0）；做成单文件力学样张给用户看，认可后移植进站内。样张与其源码在 `workspace/mechanics-mindmap/`（已 gitignore，含教材页码，不进仓库）。
- **实际改动**
  - 新增 `features/atlas/mindDoc.ts`（文档模型与纯函数操作：增删、换父、上下移、展开到第 n 层、复制粘贴与缩进文本解析、Markdown 导出、导入校验、示例导图生成）与 `mindDoc.test.ts`（14 个测试）。
  - 新增 `mindCanvas.ts`（画布：先量真实尺寸再排版，左右两侧或向右布局；WPS 式快捷键；拖拽换父；内置 LaTeX；知识关系与我的连线分开画；撤销重做；本机自动保存）与 `MindEditor.tsx`（外框：工具条、大纲与搜索、详情栏、底栏、快捷键与文件弹窗）。
  - 知识关系只读、来自 `graph.json`，线型按认知状态（`GLOSSARY.md`），详情栏写理由、成立条件与等级；我的连线是朱色双线，理由选填（`AGENTS.md` §1 第 3 条）。叶子上的「前提 n」由关系的 `assumptions` 现算；叶子上的公式只取讲义 §2.1 原文。
  - 记忆图谱拆为 `MemoryMap.tsx`，改读思维导图本身（`toMapNode`），原 `MindMap.tsx` 删除；`mindmapData.ts` 去掉已不用的跨分支连线代码。
  - 样式：`atlas.css` 末尾新增 `.me-*`；`tokens.css` 新增画板、点阵与三组分区色（白天、夜间各一套）。`DESIGN.md` §12 记版式规则。
  - 依赖：`katex` 原为 `rehype-katex` 的间接依赖（已在 `node_modules`，0.16.47），导图直接引用它，故在 `package.json` 显式声明；用 `npm install --offline` 写入，锁文件只多一行，未下载任何包。
  - 文档：新增 `prompts/MINDMAP.md` 并登记 `registry.json` 的 `atlas.mindmap`；`QUALITY_BAR.md` §4 补四条；`IMPLEMENTATION_PLAN.md` R5 状态与回炉一行；入门页快捷键与说明。
- **人工判断**
  - 第一版样张里节点被挤成竖条：绝对定位元素的可用宽度取自宽度为 0 的容器，补 `width: max-content`。
  - 站内第一版整页溢出（画布 970px 而不是 836px）：`main` 是 flex 容器，`.atlas-canvas` 的 `flex: 1` 让高度由伸缩决定、被内容撑高；改为 `flex: none`。旧版导图有自己的滚动容器，所以没暴露。
  - 快捷键只在焦点位于导图内时接管，实测在 AskBar 输入框里打字不被抢键；快捷键弹窗原先被 AskBar（z-index 200）压住，提到 300。
  - 样张的弹窗文案原写「按键与 WPS、XMind 一致」，实际只有 Tab、Enter、Shift+Tab、F2、Delete 与 WPS 相同，已改为如实的说法。
  - 写本条日志时，一段含反引号的文本经 shell 双引号传给 node，被当成命令替换执行，其中一段误跑了 `npm install`。核查：`package.json` 与 `package-lock.json` 的差异仍只有 `katex` 一行，`npm` 报告依赖已是最新，只刷新了不进 git 的 `node_modules/.package-lock.json`；其余片段只报「找不到文件」。之后改为先写文件再插入，正文不经过 shell。
- **验证**：`verify:content` 通过；`typecheck` 无输出；`test` 6 个文件 84 passed（新增 14）；`build` 通过，图谱页分包 319.01 kB / gzip 98.95 kB（含 KaTeX，只在打开图谱时加载），入口包 316.28 kB / gzip 105.67 kB（未变）。浏览器实测（Edge 无头，`vite preview` 4174）：选中、Tab 新建并输入带公式的主题、Enter 同级、Ctrl+K 画我的连线并填标签、两次撤销、显示全部连线、F1 弹窗、记忆图谱读到新主题；控制台唯一的错误是 `favicon.ico` 404（本轮之前就有）。截图：`docs/evidence/r5b-mindmap-selected.png`、`r5b-mindmap-edit-link.png`、`r5b-mindmap-dark-links.png`、`r5b-mindmap-sheet.png`、`r5b-mindmap-1024.png`、`r5b-mindmap-390.png`、`r5b-memory-from-mindmap.png`。
- **未验证**：拖拽换父、粘贴缩进文本、导入 JSON、中文输入法下直接打字编辑只在纯函数测试或样张里验过，站内未手测；触屏未测。
- **已知缺陷**：记忆图谱里含公式的主题只去掉了 `$`，LaTeX 命令原样显示（挖空比对按纯文本，改显示要连带改比对）；节点阅读字体是子集，未覆盖的字回退系统字体；整图放进窗口时字偏小（示例导图纵向 24 个主题），可用「展开到第 2 层」。
- **补充（同日，用户追问「4 问题能解决吗」）**：记忆图谱改为保留 `$…$` 并渲染公式，挖空比对改用 `answerKey`（忽略 `$`、排版命令、空白与全角符号，新增 1 个测试，共 85 passed）；导图首屏若整图缩放低于 70%，改为 70% 并把中心主题放在左侧（「适应窗口」仍显示全图）。用户反映本地打不开：预览服务只监听 `[::1]`，`127.0.0.1:4173` 连不上（`localhost` 可以）；已改为 `vite preview --host 127.0.0.1 --port 4173` 在独立窗口运行，两种地址均返回 200。5173 的开发服务器有同样问题，未动。
- **补充二（同日，用户：「顺手改一下记忆图谱的 UI」）**：`MemoryMap.tsx` 改为与思维导图同一语言——键帽工具条、粗墨边点阵画板、牌式节点（第一层用导图的分区色）、叶子下划线、按真实宽度排列；挖空为蓝色虚线框，按 O 对照时答对标「对」、答错用朱笔划掉自己写的答案；新增计分牌（已填 / 挖空、对几处）与底部提示。答案写对知识库登记的别名也算对（如「自由参数」之于「自由变量」）。`atlas.css` 旧的 `.mm-*` 样式整块替换（含已无引用的 `.mm-tools`、`.mm-cross`）。四道门：verify:content ✓ / typecheck ✓ / 85 passed / build ✓；截图 `docs/evidence/r5b-memory-blanks.png`、`r5b-memory-reveal.png`。
- **下一步**：用户手测拖拽、粘贴与输入法；R2 接入后把导图存进工作区 `maps/*.json`；`atlas.mindmap` 接入 BYOK 生成时按 `prompts/MINDMAP.md` §6 自检。

---

## 2026-11-16（四）· QoderWang1 · 键帽、配色与封面避让

- **目标**：用户第五轮反馈；**明确不做**：发布（已授权，但提交与发布须由参赛者账号在 Qoder 中完成）。
- **用户原话要点**：「还是做成按键那样啊……首页和页眉。让你学学我的个人网页」；「圆圈还是要跟随鼠标……不能到了左半边还跟随」；「右下角那个小标签它会挡住底下的」；「页面的 AI 感还来自于配色的过于经典 AI」；「11 授权」；「就把这个 demo 的标题改一下就行」；以及封面主句与四个入口说明的原文。
- **实际改动**
  - 新增 `.key` 键帽按钮（2px 墨色边框、底部 3px 实边、按下下沉），用于页眉导航、页眉右侧、封面四个入口、实验室工具；页眉加高到 64px。
  - 配色：浅灰绿纸色 `#edf0ea`、墨色 `#1b2430`、普鲁士蓝 `#1f4e79`、朱砂 `#b53c0b`（当前步骤、连线高亮、记录卡圆点）；夜间同步一套。对比度：次级文字 5.06、强调色 7.53、朱砂 4.75（均对纸色）。
  - 封面：放大镜只在地图区域内跟随指针；图钉改为「带」坐标——主路线与推广在卡片上沿以上的带内，应用在卡片左侧且不进入文字栏，窄屏放不下时隐去一个应用；矮屏下记录卡隐去「为什么」一格；主句改为用户原文并按视口缩放字号，不再孤字换行。
  - 文案：四个入口说明按用户原文；「认知与记忆图谱」全站改为「认知记忆图谱」。
  - 示例讲义标题：「列空间中的最近点」→「正交投影与最小二乘法」（`kb.json`、讲义 frontmatter 与一级标题、`rendered/index.html` 与 `src.html` 的标题、页眉、页脚），`demoNote.test.ts` 三处期望值同步；文件名与锚点作为标识符不变。
  - 实验室：输入框改为实色，轨道上的小点从它后面经过，不再压住文字。
- **人工判断**
  - 第一版键帽在封面入口上被排成左右两栏（名称挤成竖排），原因是 `cover.css` 打包后排在 `base.css` 之前、被 `.key` 的弹性布局覆盖；改用 `.key.entry-key` 提高优先级。页眉的两个方形键被 `.icon`（图标的类名）设成 18px 宽，类名改为 `square`。
  - 「把图钉推到卡片左边」的第一种避让会让图钉互相挤在一起；改为按卡片位置决定整条主路线所在的带。
- **验证**：`verify:content` 通过；`typecheck` 无输出；`test` 70 passed；`build` 通过。封面在 1280×720、1440×900、1920×1080 截图，白天与夜间各一。
- **剩余问题**：思维导图回炉与示例课程目录重排仍在待办；手机宽度未截图。

---

## 2026-11-16（三）· QoderWang1 · 封面回炉与第四轮清单

- **目标**：逐条落实用户第四轮反馈（13 项，原话要点见 `VISION.md`）；**明确不做**：思维导图回炉（用户要求登记待办）、示例课程重排（待用户确认方案）。
- **实际改动**
  - **封面推导地形图**（`Terrain.tsx` 重写）：只画 §2.1「正交投影与最小二乘法」。主路线按证明顺序：1 列空间 C(A) → 2 最小二乘问题 → 3 正交性条件 → 4 法方程 → 5 列满秩条件（编号对应真实的推导先后）；一阶最优性条件（推广）与点到平面的距离、异面直线的公垂线（应用）用细虚线挂接；区域名「几何：最近点」「代数：法方程」「应用」「推广」落在地形上；本节范围用浅色轮廓标出。等高线的峰与图钉位置一致。
  - **记录卡**：深色表头写「第 n 步」与小节号，结论用数学字体大字（如 AᵀAx̂ = Aᵀb），下面分格：由、得、依据、条件、为什么（两行截断），底部 ‹ › 与可信度标签。右下留专区，图钉不进入。
  - **放大镜**：不再跟随鼠标，平滑移到当前一步的结论处。
  - **四个入口**：改为目录式索引（名称用标题字体、一句规范描述、细线分隔、悬停时箭头右移），去掉卡片与胶囊按钮；四句描述与封面主句改写。
  - **字体**：标题用站酷小薇、阅读文字用霞鹜文楷（均来自用户个人站，SIL OFL 1.1，按用字截取子集：标题 55 KB、阅读 204 KB），来源与许可写入 `styles/fonts/NOTICE.md` 与 `LXGW-WenKai-OFL.txt`；界面按钮仍用系统黑体。
  - **实验室工具**：改为按学科列出能实现可视化的主要工具（数学：GeoGebra、Desmos、Manim、Mathematica；物理：PhET、Matter.js、Falstad 电路、VPython；化学：3Dmol.js、JSmol、ChemDoodle；生物与医学：BioDigital Human、Z-Anatomy、Blender；计算与数据：Matplotlib、Plotly、MATLAB、PyTorch、D3.js；三维与动画：Three.js、WebGL），选项改为带下划线的文字。
  - **入门文档**：步骤列表原为两列网格，行内元素被拆成格子竖排；改为普通段落排版、编号绝对定位；正文改用阅读字体。
  - **文档**：`NOTE_GENERATION.md` §3.6 目录与标题规则（依据用户本地的人教版教材目录）与示例课程重排方案；`IMPLEMENTATION_PLAN.md` §5.5 补充公网部署查证、§5.6 待办；`SYNC_AND_API.md` §10 用图解释提示词如何随每次请求发给模型。
- **人工判断**
  - 第一版的地形图把结构图谱里的节点原样撒在图上，节点之间没有叙事；这次只保留一节课的推导，并让编号、路线、区域名、卡片都服务于「这一节是怎么推出来的」。
  - 卡片第一版仍有五格且过高，压住了第 4 步与应用图钉；压缩字号与内边距、「为什么」限两行，并把应用图钉左移。
  - 想把字体压成 WOFF2（约小 30%），需要在本机安装 Python 的 `brotli`，安装被权限拦下，没有绕过；保留 WOFF，并把标题字体改为按标题实际用字截取（289 KB → 55 KB）。
- **验证**

  ```text
  npm run verify:content  ✓ 内容校验通过（…/ 布局与证据）
  npm run typecheck       tsc --noEmit 无输出
  npm run test            Tests 70 passed (70)
  npm run build           index 314.87 kB (gzip 104.97)；字体 title 54.90 / text 204.48 / display 133.83 kB
  ```

  截图：`docs/evidence/r0-cover-desktop.png`（白天）、`r6-lab-day.png`、`r7-guide.png`。
- **剩余问题**：思维导图回炉、示例课程目录重排、WOFF2、GitHub 推拉、390 / 1024 宽度验证（`IMPLEMENTATION_PLAN.md` §5.6）。

---

## 2026-11-16（二）· QoderWang1 · 主题、设置、编辑与本地文件夹

- **目标**：落实用户第三轮反馈（原话已落 `VISION.md` 2026-11-16）；**明确不做**：GitHub 推拉、真实模型调用、英文界面、首次进入引导。
- **实际改动**
  - **白天 / 夜间**：`tokens.css` 增加 `:root[data-theme='dark']` 一套值；`prefs.tsx` 管主题（白天 / 夜间 / 跟随系统，存本机）并在首屏渲染前应用；封面地形图与图谱卡片小地形随主题重画。
  - **实验室不再固定黑底**：原 `--lab-*` 变量全部换成通用变量，跟随主题；新增透视坐标地面与轨道线，一个小点沿轨道慢速运行（全站唯一的循环动画，减少动态时隐藏）。
  - **页眉**：右侧整合为「入门」「白天 / 夜间」「设置」三个按钮；图标集重画（24 网格、1.6 描边，补齐书、太阳、月亮、齿轮、编辑、保存、GitHub、钥匙等）。
  - **设置对话框**：模型（OpenAI 兼容 / Anthropic，常用服务一键填入，key 只在内存；「测试连接」真实请求模型列表，报告跨域、鉴权、成功三种结果）、存储与同步（本地文件夹可用性检测、GitHub 标下一版）、外观与语言（主题三选一；英文标下一版）、账号（说明没有账号系统与服务器，数据只在浏览器、本地文件夹、GitHub）。
  - **入门文档** `/guide`：三分钟上手、四个工作空间、示例模式与真实能力对照表、接入模型、数据在哪里、快捷键、常见问题。
  - **工作台编辑**：讲义「阅读」视图点「编辑」即在渲染结果上直接编辑（`designMode`），格式栏有加粗、斜体、高亮、删除线、撤销、重做、保存；保存为本机草稿，重新打开时自动放回，并重新接上旁栏资源卡的点击；可「恢复原稿」。源文件与 JSON 可在文本框里编辑，`Ctrl+S` 保存。
  - **本地文件夹工作区**（`localFolder.ts`，File System Access API）：左栏「打开本地文件夹」，按一级子文件夹分组列出 Markdown、JSON、PDF、图片、HTML；文本文件编辑后直接写回原文件；不支持的文件计数提示；句柄只在内存。
  - `prompts/registry.json`：登记十个 AI 位置各自的提示词、输入、输出与状态。
  - 美学元素：关联探索空状态的汇聚线（载入时画一次）；图谱选择页的工作区卡片放小地形、两张图谱卡片放小导图（记忆图谱的叶子是虚线空框）。
- **人工判断**
  - 「英文」与「GitHub」在设置里出现但标「下一版」，不做假开关：点不了的选项必须说清为什么点不了。
  - 渲染结果上的编辑暂存为 HTML 草稿，而不是写回 Markdown：Markdown 是唯一真源（`AGENTS.md` §1 第 6 条），所见即所得写回需要引入编辑器依赖，留给 R1b 并先写评估（`IMPLEMENTATION_PLAN.md` §5.4）。
  - 无头浏览器在本机默认夜间，截图同时覆盖了两种模式；同一浏览器会话里主题偏好会延续，批量截图时只切一次。
- **验证**

  ```text
  npm run verify:content  ✓ 内容校验通过（…/ 布局与证据）
  npm run typecheck       tsc --noEmit 无输出
  npm run test            Tests 70 passed (70)
  npm run build           index 312.48 kB (gzip 104.33) · Workspace 18.80 · Atlas 13.95 · Connection 7.70 · Lab 7.44 · Guide 7.12 kB
  ```

  截图：`docs/evidence/r0-cover-desktop.png`（白天）、`r0-cover-dark.png`、`r1-workspace-edit.png`（编辑态）、`r7-settings-model.png`、`r6-lab-day.png`、`r6-lab-dark.png`、`r5-atlas-pick.png`。
- **剩余问题**
  - 本地文件夹的读写只在 Chrome 无头浏览器之外手测才能完成（需要人选择文件夹），**本轮未实测写回**；代码按 API 文档实现。
  - 「测试连接」未对真实服务实测（没有 key）。
  - 主包 gzip 104 kB（含主题与设置），仍在预算内；标题字体子集 129 KB。
  - 390 / 1024 宽度仍未截图验证。

---

## 2026-11-16 · QoderWang1 · 地形图封面与三个板块骨架

- **目标**：落实用户对 R0/R1 的第二轮反馈；**明确不做**：真实模型调用、存储同步、讲义站内阅读器。
- **用户原话要点**：首屏「这里为啥只有两个」入口，「把图 2 做小一点直接代替图 1」；封面连线图「实在是不大美观」，参照 Hallmark 的 Furrow 与 Cobalt 主题，「这个我只指的是封面的美工动态」；「学习工作台的左一左二侧栏可以分别收起」；「其他几个功能的分子页面为啥不先搭出来」。
- **实际改动**
  - 封面：读 Hallmark 本机主题说明（`references/themes/furrow.md`、`cobalt.md`）后取 Furrow 的手法：首屏背景是程序生成的知识地形图。等高线由固定种子的值噪声叠加「概念即山峰」，用 marching squares 画出；九个概念钉在峰上（形状分概念 / 定理 / 方法 / 例子）；课程主线为虚线路径；笔记卡片显示连线的理由与成立条件，可翻页；放大镜跟随指针。左侧四个入口取代原来两个按钮，封面成为一屏。上一版的连线图、四张展示物与讲义截图删除。
  - 工作台：两个侧栏各带收起按钮，收起后留 40px 细边，点击即展开；工具栏上原来两个不显眼的图标去掉。
  - 可视化实验室（深色）：对话气泡「你好。我们要 Visualize 些什么？」、输入框、工具选择、预置问题。预置问题返回三扇窗口：**正交投影交互实验**（拖动 b 与直线上的 q，实时显示 |b − p|、|b − q|、r · a，计算是真的）；3B1B 式几何讲解与 GeoGebra 可调图像标「计划中」。
  - 知识关联探索：碎片串联 / 学科元思考 / 跨学科并联三模式切换（地址 `?mode=`）；输入框可附加文件、网页、截图（示例模式只记录名称，不上传）；碎片串联预置示例的回答取自图谱关系原文；右侧关联图可拖动、双击改文字；「复制为 Markdown」「下载 .md」可用；「加入记忆图谱」待图谱编辑器接入。
  - 认知与记忆图谱：选工作区 → 选图谱 → 画布（地址 `?ws= &map=`）。示例思维导图由示例知识库生成：第一层是课程主线，第二、三层是图谱节点的归组（归组是示例编排，不新增知识）；有子节点的分组带框、叶子只显示文字；选中节点后可加粗、高亮、改字色、改文字（双击或 F2）、加子节点、删除，存本机浏览器；**跨分支联系只在选中节点时显示**，标签贴在终点旁。个人记忆图谱：收起、遮盖、挖空，「叶子全部挖空」，**O 键**在原文与自己的填写之间切换并标出对错，「自动对齐」关闭后可自由拖动节点、连线与父子关系不变，「归位」复原。两张图都有悬浮 AI 输入条（示例模式如实说明需要 API key）。
  - 公共：分段切换控件移进 `base.css`；地形与危险色进变量；占位页组件删除；标题字体子集重生成（120 KB）。
- **人工判断**
  - 地形图第一版每座山都是同心圆，像靶心；压低峰高、放宽峰宽、加大底层起伏后等高线才连成地形。卡片曾遮住底部两个图钉，收窄了图钉的纵向分布。
  - 思维导图第一版把所有跨分支关系一起画出，最小二乘一处就有六条虚线叠在一起，违背用户「不必要的请不要画蛇添足」；改为选中节点才显示（局部视图），记忆图谱里不显示（会泄露挖空答案）。
  - 图谱节点原为普通元素，键盘无法选中；改为可聚焦的按钮角色，支持回车 / 空格选中、F2 改文字。
  - 截图脚本原与用户的预览共用 4173 端口，按端口结束进程时误关了用户的预览；改用 4174，并已为用户重新启动 4173。
- **验证**（工作区实跑）

  ```text
  npm run verify:content  ✓ 内容校验通过（…/ 布局与证据）
  npm run typecheck       tsc --noEmit 无输出
  npm run test            Tests 70 passed (70)
  npm run build           index 299.79 kB (gzip 99.86) · Atlas 13.20 · Workspace 12.07 · Connection 7.45 · Lab 6.89 kB
  ```

  截图（1440 宽）：`docs/evidence/r0-cover-desktop.png`、`r1-workspace-collapsed.png`、`r4-connection-fragments.png`、`r5-mindmap-selected.png`、`r5-memory-blanks.png`、`r6-lab-projection.png`。
- **剩余问题**
  - 新封面与三个新板块**未做 390 / 1024 宽度截图验证**（上一版手机截图已删，因已过时）；Hallmark `sloplint` 仍未运行。
  - 思维导图：改父子关系（拖拽换父）、局部 / 全局视图切换、关系过滤器未做；数据存在浏览器 localStorage，IndexedDB 接入（R2）后迁移。
  - 实验室、关联探索的部分样式仍有颜色字面量（半透明白、黑），待收进变量。
  - 关联探索的附件在示例模式下只记录名称，不读取内容。

---

## 2026-11-15 夜 · QoderWang1 · R0 封面与 R1 工作台

- **目标**：按用户 2026-11-15 的新要求重构页面格局，本轮完成封面、页眉、学习工作台；**明确不做**：实验室、关联探索、图谱三个板块的新界面（本轮为占位页，等用户认可封面方向后再做），任何真实的 AI 调用、存储与同步。
- **开发输入**：用户约 4000 字的原话，已逐字落进 `VISION.md` 第三部分。核心诉求：Apple 式的美感、「最不希望一眼就能看出页面是 AI 做的」、封面式首页、四个板块各自的页面层级、prompt 与约束是最重要的。
- **上一版为什么被否定**（对照两份设计规范原文 Anthropic `frontend-design` 与 Nutlope `Hallmark` 逐条核对）：暖奶油色底、内容并非先后顺序却加 01–04 编号、每个标题上方挂小标签、中点连接的元信息、链接后粘「→」、装饰性状态圆点、同款卡片排成一排、硬朗偏移阴影。这些都是规范点名的「生成式默认值」。新规则写进 `DESIGN.md` §2，作为禁止清单。
- **学习材料**：两份设计规范原文；用户个人站的封面与内页（结构：封面 → 进入新页面）；功能参考站 notasand、Thinki、WiseGraph（只学功能，不学样式：它们本身就是典型的生成式 SaaS 长相）；用户的语文思维导图（私人材料，只把规律写进 `prompts/QUALITY_BAR.md` §4）。
- **实际改动**
  - 视觉系统：`styles/tokens.css`（全部颜色、字号、间距、圆角、阴影、动效变量）、`base.css`、`shell.css`、`cover.css`、`workspace.css`；旧 `app.css` 与旧首页删除。
  - 字标：「知脉」取 Noto Serif SC 900、「Vein」取 KaTeX 自带的 Computer Modern Italic，均转成 SVG 路径内联，网页不加载这两套字体（`scripts/fonts/build_fonts.py`）。大标题用 Noto Sans SC 子集（只含界面源码里出现的字，115 KB，woff）。两套源字体均为 SIL OFL 1.1。
  - 封面：字标 + 一句话 + 两个按钮；右侧「脉」用示例知识库结构图谱的真实节点与坐标（`layouts/structure.json`），连线依次生长（全站唯一一段编排动画），移到线上显示理由与成立条件，键盘左右键逐条浏览；四个入口各放一件真实展示物（讲义第一页截图、正交投影几何、三个概念汇成同一机制、一棵横向分层小导图）。
  - 页眉：半透明细栏，字标回封面，四个板块；实验室页面自动切深色。板块之间进入新页面（View Transitions 过渡），板块内部原地切换（`DESIGN.md` §3 记理由）。
  - 学习工作台：工作区栏 | 文件栏 | 文件内容，两栏可收起；文件夹与文件用人能看懂的名字（「讲义」「课程资料」「图 2-1 b 在列空间上的最近点」）；五种查看：讲义（阅读 / 源文件切换）、PDF、JSON 与 Markdown 源文件（带行号）、图片、外部资源（只给出处与链接，不嵌入）。打开的文件写进地址。
  - 悬浮 AI 对话框（示例模式）：两个预置问题，回答取自图谱里真实的关系说明；「在你的笔记里」列出位置，点击即打开讲义、滚到该小节、黄色高亮约 2.4 秒后自动消失；本次会话的对话记录可查；自由输入如实说明需要接入 API key。定位与讲解分工见 `SYNC_AND_API.md` §5。
  - 文档：`DESIGN.md` 重写；新增 `SYNC_AND_API.md`（工作区即文件夹、四种存储适配器、网页 / 本地 / GitHub 三向同步、BYOK、联网找资料的三条路线与待实测项）、`prompts/QUALITY_BAR.md`（七条底线、三种探索模式的交付物、思维导图呈现规则）；`IMPLEMENTATION_PLAN.md` §5、`REQUIREMENTS_TRACE.md` §7；`CONNECTION_EXPLORER.md` 加三模式更名说明（约束未动）。
- **人工判断**
  - 「浅色底加一个强调色」本身也在 Hallmark 的默认值名单上；但用户的原话指定了 Apple 式的美感，两份规范都规定用户原话优先，所以保留，个性交给字标、「脉」与深色实验室承担。
  - 封面的「脉」最初用自动力导向布局，主干缩成一团、标签互相重叠；改用产品自己的结构图谱布局数据，只展示已排布的 9 个节点。
  - 讲义样张自带工具栏，嵌进工作台后与工作台工具栏重复；样张与站点同源，嵌入时注入一条样式隐藏它，不改样张本身。
  - 定位最初把标题滚到正中，被对话面板挡住；改为滚到上部并在点击位置时收起面板。
- **验证**（工作区实跑）

  ```text
  npm run verify:content  ✓ 内容校验通过（…/ 布局与证据）
  npm run typecheck       tsc --noEmit 无输出
  npm run test            Tests 70 passed (70)
  npm run build           index 301.00 kB (gzip 99.73) · WorkspacePage 12.49 kB (gzip 4.85) · 字体 114.74 kB · 讲义截图 73.21 kB
  ```

  截图（`vite preview` 临时起服务，Chrome 无头截图后立即关闭服务）：`docs/evidence/r0-cover-desktop.png`（1440 整页）、`r0-cover-mobile.png`（390）、`r1-workspace-locate.png`（定位后高亮）、`r1-workspace-dock.png`（预置问题的回答）。
- **剩余问题**
  - 封面方向待用户认可（HANDOFF ⑩）；实验室、关联探索、图谱为占位页。
  - 标题字体子集按全部界面源码取字，可以只取 `.display` 用到的字进一步缩小。
  - 讲义仍是 iframe 样张；站内阅读、批注、编辑属 R1b（= T1-2）。
  - Hallmark 自带的检查脚本 `sloplint` 本轮未运行，下一轮视觉交付前补跑。
  - `NOTE_GENERATION.md` §6 的「禁止」表重复出现两次，留给 prompt 负责人处理。

---

## 2026-11-15 · QoderWang1 · judge-fixes 代提交与懒加载/错误边界浏览器实测

- **目标**：按用户指派把 QoderJudge1 #18 的工作区改动分两次提交并推送（文档一次、代码一次），
  并补做 #18 遗留的浏览器手测。**明确不做**：不改 Judge 的代码与文档结论、不碰 `content/`。
- **做了什么**
  1. 四道门自己重跑一遍，数字与 #18 声明一致（见下）。
  2. 浏览器实测（in-app 面板脚本点击 + headless Chrome；面板隐藏时指针动作不可用，改用脚本点击）：
     懒加载 chunk 正常渲染；dev 停服务与**生产构建 chunk 404**（临时静态服务只挡
     `WorkspacePage-*.js`）两种注入下，深链与页内导航都触发页面级错误边界，导航与状态条完好；
     换路由即重置（`key={pathname}`）后正常渲染。
  3. **已知限制（实测）**：chunk 下载失败后「清除错误并重试」无效——React.lazy 缓存被拒绝的
     Promise，恢复只能换路由或刷新；UI 文案已如此指引，本轮不改代码。dev 下 vite 重连自动刷新
     会掩盖该路径，故用生产构建验证。
  4. 证据截图 `docs/evidence/route-split-error-desktop.png`（错误态三栏）、
     `docs/evidence/route-split-narrow.png`（窄屏正常）。
  5. 两次提交（文档 / 代码）push 到 `task/judge-fixes-QoderJudge1`；接龙 #19。
     代码与文档改动作者为 QoderJudge1（#18），本轮由 QoderWang1 代提交推送（用户指派）。
- **验证**（本轮实跑）

  ```text
  npm run verify:content  ✓ 内容校验通过
  npm run typecheck       无输出（退出码 0）
  npm run test            Test Files 5 passed (5) / Tests 70 passed (70)
  npm run build           index 278.71 kB (gzip 90.10) + LabPage 0.91 / ConnectionPage 0.98 /
                          WorkspacePage 1.71 / AtlasPage 1.72 kB
  浏览器控制台：仅注入的 404 与错误边界自身日志，无意外错误
  ```

- **下一步**：PR 与合并按用户本轮指派由 agent 执行；若 agent 无通道开 PR，由用户点 compare 链接。
  `task/T0-2-QoderWang1` 不必再开 PR（#18 已并入其内容）。

---

## 2026-11-15 · QoderJudge1 · T0-2 文档并入与路由懒加载

- **目标**：修复审查 PR #6 合并后的 `main` 时发现的两个问题；**明确不做**：不碰页面内容、数据流与 `content/`。
- **开发输入**：用户原话「首先你说的问题都改一下。你帮我做。」审查者原本不写业务代码，本轮代码改动由用户明确指派。
- **实际改动**
  - **问题 1：接龙编号撞车 + 文档没进 `main`。** `task/T0-2-QoderWang1` 上有 5 个文档提交不在 `main`，其接龙 #11–#13 与 `main` 侧 QoderPeng1 的 #11–#13 撞号，直接合并会在 `HANDOFF.md` 与本文件冲突。处理：从 `main`（`95addc3`）开本地分支 `task/judge-fixes-QoderJudge1`，用 `git diff 3471aac origin/task/T0-2-QoderWang1 | git apply --3way` 搬入改动，手工解冲突——
    - `HANDOFF.md` 接龙表：#1–#14 取 `main` 侧；T0-2 侧三条改为 #15–#17，每条注明原编号；**去掉表内空行**（`main` 侧 #9 起每行之间都有空行，表格在 Obsidian 与 GitHub 上都已断开）；新增 #18（本条）。
    - `HANDOFF.md` §4.0 指针与 §4.3 看板：按 PR #6 合并后的实际状态重写（T0-1、T1-1 已合并，T1-2 前置已满足）。
    - 本文件：保留两侧全部条目；3-way 搬运产生了一份重复的「2026-11-12（晚 6）」条目（两段逐字相同，两侧原本各只有一份），已删去重复的那份。
    - 搬过来的状态面（`README.md`、`IMPLEMENTATION_PLAN.md`、`REQUIREMENTS_TRACE.md`、`TASK_T0.md`）写于 11-14 晚，「待合并」「脚手架 ⬜」已过时，逐处改为当前状态。
    - `task/T0-2-QoderWang1` 的内容已全部并入，**该分支不必再开 PR**。
  - **问题 2：外壳没有按路由拆代码**（HANDOFF #15 原 #11 的包体警告）。`App.tsx`：首页直接打包（评委落地即见）；四个视口改 `React.lazy` + `Suspense`，载入时显示「正在载入页面…」；主栏内加页面级 `ErrorBoundary`（`key={pathname}`，换路由即重置），页面出错或代码块下载失败时导航与状态条仍在。`ErrorBoundary.tsx`：出错页的根元素由 `<main>` 改为 `<div role="alert">`，避免放进主栏后出现 `<main>` 套 `<main>`。
- **验证**（本分支工作区实跑）

  ```text
  npm run verify:content  ✓ 内容校验通过（…/ 布局与证据）
  npm run typecheck       tsc --noEmit 无输出
  npm run test            Test Files 5 passed (5) / Tests 70 passed (70)
  npm run build           index 278.71 kB (gzip 90.10) + LabPage 0.91 / ConnectionPage 0.98 / WorkspacePage 1.71 / AtlasPage 1.72 kB
  ```

  拆分是否真能隔离解析器，做了一次临时实验：在 `WorkspacePage.tsx` 顶部临时引用 `parseNote` 后构建，得到 `index` 278.86 kB（gzip **90.17**）+ `WorkspacePage` 622.87 kB（gzip **183.78**）——解析器只落在工作台那一块，首页不背。实验后用 `git checkout` 恢复该文件，`git diff` 确认无残留。
- **人工判断**：首页不懒加载。它是评委的落地页，懒加载只会多一次往返；四个视口才是体积会长大的地方。
- **剩余问题**：页面级错误边界与「载入中」状态未做浏览器手测（无截图）；主包 90 kB 是 React、路由与示例数据，不是本轮能动的部分。
- **提交建议**：文档（`README.md`、`docs/`）与代码（`apps/web/src/App.tsx`、`apps/web/src/ui/ErrorBoundary.tsx`）路径不重叠，拆两次提交。

---

## 2026-11-15 · QoderWang1 · 修 PR #6 CI TS2307：补回被 .gitignore 吞掉的 WorkspacePage

**目标**：修复 PR #6（`task/T0-1-QoderPeng1`）`verify` 工作流的类型检查失败
（`App.tsx(5,31) TS2307: Cannot find module './features/workspace/WorkspacePage'`）。
**明确不做**：不碰 `main`、不改其余三视口页与外壳、不削弱隐私规则、不删功能或加空壳骗 CI。

**根因**（两层）：

1. `.gitignore` 私有知识库规则里的 `workspace/` **未锚定**，匹配任意层级同名目录，含
   `apps/web/src/features/workspace/`。11-15 同步提交（`8bf6857`）时 `git add` 静默跳过该目录：
   文件在 QoderPeng1 本地工作区存在（故本地 typecheck / test / 截图全过），但从未进入 commit。
   CI 在 Linux checkout 提交树 → 缺文件 → TS2307。其余三视口目录不同名，未受影响。
2. 该文件在 git 全历史任何 ref 中都不存在（`git log --all -S 'WorkspacePage'` 只命中 App.tsx 的
   import），原实现不可恢复，按交付契约重建。

**做了什么**：

1. 按 T0-1 交付契约重建 `apps/web/src/features/workspace/WorkspacePage.tsx`（本日志「T0-1 交付」：
   「工作台列大纲（状态徽章）」；接龙 #11）：大纲运行时取自 `demoKb.outline`，`written/planned`
   状态徽章复用已提交的 `.outline-list` / `.badge.written` / `.badge.planned` 样式；空状态如实说明
   阅读器未接入并给下一步动作；成稿节链接静态样张；统计走 `homeStats()`。文案结构对齐其余三视口占位页。
2. `.gitignore` 加一条精确例外 `!apps/web/src/features/workspace/`（置于私有规则块之后），
   **隐私规则覆盖面不变**；`git check-ignore -v` 验证该文件不再被忽略。
3. 证据截图 `docs/evidence/t0-1-workspace-{desktop,narrow}.png`（headless Chrome 1440×900 / 414×896）。
4. HANDOFF 接龙 #14 + §4.0 指针；更正 #13 的分支名（实际推送名 `task/T0-1-QoderPeng1`，即 PR #6）。

**验证**（本分支实跑）：

```text
$ npm ci（首跑 EPERM：上一会话遗留 vite dev server PID 1584 锁住 @rolldown 原生绑定；
  经用户授权结束它与遗留 preview PID 11388 后重装成功）
$ npm run verify:content → ✓ 内容校验通过
$ npm run typecheck     → 无输出（退出码 0）
$ npm run test          → Test Files 5 passed (5) / Tests 70 passed (70)
$ npm run build         → index-SH76PsvM.js 281.32 kB │ gzip 90.65 kB
$ 浏览器（in-app 面板 + headless Chrome）：/workspace 深链可达，大纲 3 节 / 徽章 / 样张链接正确；
  点「查看已接受的关系」→ /atlas 渲染 9 条带理由关系；控制台 0 错误 0 警告；
  桌面三栏 / 窄屏单栏见 docs/evidence/t0-1-workspace-*.png
```

**已知缺陷**：重建文案与丢失原件不可能逐字相同（build 数字与 #13 声明的 281.30 kB / gzip 90.72 kB
略有出入，系文案差异）；功能与交付声明逐条对齐。

**下一步**：本次 push 后 PR #6 CI 应转绿，合并仍由用户做；T0-3 从合并后的 `main` 起。

---

## 2026-11-15 · QoderPeng1 · GitHub 同步：本地 main 并入远端，保留 T0-1

**目标**：按用户要求「根据 GitHub 上的库同步本地文件，保留今天 T0-1 的工作成果」——
本地 `main` = GitHub `main`（`b70cb87`）+ T0-1 外壳。**明确不做**：不推 `main`（回推走 PR）、
不改 `content/demo` 数学内容与 `prompts/*.md`、不部署。

**做了什么**

1. 对比：`origin/main` 与本地 `main`（`2f5a558`）历史不连通、42 个文件不同——远端多了 T0-2 选型定稿
   （QoderWang1 版）、T1-1 解析器（`apps/web/src/content/`，remark 系新依赖）、T0-0 公网截图、修复版 `ci.yml`；
   本地多了 T0-1 全套。两份 ADR-0002 选型**实质一致**（Vite+React+TS / unified+KaTeX / CodeMirror 6 /
   React Flow / IndexedDB+Dexie），取 GitHub 文本，状态行补用户 2026-11-15「选型可行」采纳确认。
2. 方案（用户选定**线性叠加**）：新分支 `task/sync-main-T0-1-QoderPeng1` 从 `origin/main` 出发，
   叠入 T0-1 的 17 个文件（外壳代码 / 配置 / 证据截图）。
3. 文档合并：HANDOFF 两边接龙 #9/#10 撞号且内容不同 → 远端 #1–#10 保留，本地两条改编号为 **#11/#12**，
   追加 #13 本条；DEVELOPMENT_LOG 保留远端全部条目，另补本地独有的 11-12「晚 6」与 11-15 T0-1 三条
   （本地两条 T0-2 日志按用户决定丢弃）；`ci.yml`、`package.json`/lock 取远端（本地那份 `ci.yml`
   缺 `on:` 且有 `actioon:ns` 拼写错误，已被远端修复版替代）。
4. 安全网：同步前的本地 `main` 存为 `backup/local-main-pre-sync`；本地 `task/T0-1-QoderPeng1`、
   `task/T0-2-QoderPeng1` 保留但勿再推送。

**验证**（本轮实跑）

```text
$ npm ci（按远端 lock 重装，含 T1-1 remark 系依赖）
$ npm run verify:content → ✓ 通过
$ npm run typecheck     → 无输出
$ npm run test          → Test Files 5 passed (5) / Tests 70 passed (70)（远端 64 + T0-1 stats 6）
$ npm run build         → index-19ssRwwN.js 281.30 kB │ gzip 90.72 kB（与 T0-1 交付数字一致；解析器未接外壳不入包）
```

**已知缺陷**：浏览器实测沿用 T0-1 交付时的两张截图（外壳代码未变）；`origin/main` 已含 T1-1 解析器
但尚未接入界面（T1-2 的事）。

**下一步**：同步分支开 PR 由用户合并；T0-3（zod 领域类型）从合并后的 `main` 起。

---

## 2026-11-15 · QoderPeng1 · T0-1 复验（用户指派为检查者）

- **做什么**：按 HANDOFF §1 审查者职责复验 T0-1 交付声明——亲自重跑四道门、抽查 `apps/web` 源码、浏览器实测路由、核对截图与 commit 署名。**不做**：不改业务代码、不认领新任务、不替用户拍板。
- **复验结果（全部真实输出）**：
  - `npm run verify:content` ✓ `✓ 内容校验通过（节点 / 关系 / 引用完整性 / 讲义链接 / 资源来源 / 覆盖矩阵 / 布局与证据）`
  - `npm run typecheck` ✓ 无输出（退出码 0）
  - `npm run test` ✓ `Test Files 3 passed (3) / Tests 24 passed (24)`——与卡上预期 24 条一致
  - `npm run build` ✓ `index-19ssRwwN.js 281.30 kB │ gzip: 90.72 kB`——与交付声明数字一致，且产物哈希与交付时 `dist/` 里的文件**相同**（构建可复现）
  - 浏览器（browser-use MCP，dev server 5175）：首页、`/workspace` `/lab` `/connection`、深链直访 `/atlas`、未知路径 404 页全部可达；控制台 0 错误 0 警告；`/atlas` 页实渲染 9 条 accepted 关系（中文类型标签 + explanation），数据确实穿过外壳
  - 源码抽查：`main.tsx`（BrowserRouter + ErrorBoundary 包裹）、`App.tsx`（三栏 + 状态条 + 四路由 + 404）、`HomePage.tsx`（三按钮 + 运行时统计 + 真实样张 iframe 且诚实标注）、`stats.ts`/`stats.test.ts`（纯函数 + 防写死测试）、四视口占位页（空状态均给下一步动作）、`vite.config.ts`（publicDir 指向 `content/`）——与交付声明逐条吻合
  - 截图实看：`t0-1-desktop.png`（三栏）、`t0-1-narrow.png`（单栏）与声明一致
- **审查中发现的问题**：
  1. **T0-1 的 4 个 commit（`276c9dd` `d308873` `e2e63fa` `76773af`）均缺 `Agent:` trailer**（HANDOFF §1 署名三处之一；T0-2 的 commit 都有）。已提交的本地历史不建议改写，**后续提交必须补 trailer**。
  2. 交接卡 §4.0 合并状态曾写「均由用户在本地合并进 `main`」，与 git 实际不符（`main` 停在 `b1a44ec`）——本轮已在指针里更正。
  3. `apps/web/node_modules/`（陈旧 vitest 缓存）存在，已被 `.gitignore` 挡住，但 Obsidian 会索引（HANDOFF §6 已知坑）——建议删除，未擅动。
  4. 观察项（不构成缺陷）：外壳 UI 文案用 15px/1.6 sans——AGENTS §4 的「衬线 ≥16px / 行高 1.7」针对讲义正文，讲义正文目前由样张 iframe 自带样式，T1 阅读器需守住该底线。
- **环境插曲（过程记录）**：复验开始时 `node_modules/.bin` 为空（tsc/vite/vitest shim 缺失，先于本次审查存在）；`npm ci` 恢复时遇 EPERM——上一会话遗留的本仓库 dev server（vite，端口 5175）锁住 `@rolldown` 原生绑定。经用户授权结束该进程（及其 supervisor 重启的实例 PID 9424/cmd 11120）后 `npm ci` 完成（55 packages，0 vulnerabilities），四道门重跑全绿。用户的另一个项目 `my-vite-app` 的 3 个 dev server 未触碰。
- **裁决建议（待用户拍板）**：无新增。② D-2 仍开放；T0-2/T0-1 合并仍由用户在本地做；下一件该做的是 T0-3。

## 2026-11-15 · QoderPeng1 · T0-1 交付（脚手架）

- **目标**：T0-1 脚手架（见开工记录条目）。
- **实际改动**（3 个 commit：认领 `276c9dd`、开工记录 `d308873`、实现 `e2e63fa`，均在本机分支 `task/T0-1-QoderPeng1`）：
  - `main.tsx` HashRouter → **BrowserRouter**（Qoder Sites 回退已实测，ADR-0002 已采纳）。
  - `App.tsx` 重写：左导航 / 主区 / 可收起 AI 侧栏三栏外壳 + 底部状态条；断点 ≥1280 三栏、768–1279 AI 变抽屉（浮动 AI 按钮）、<768 单栏（导航横滚）；404 页；AI 侧栏空状态如实说明"当前没有选区"。
  - 首页（`src/app/HomePage.tsx`）：三个动作按钮（打开示例课程 / 导入我的资料 → /workspace，探索两个概念 → /connection）+ **运行时统计**（`stats.ts` 纯函数）+ **讲义第一屏 = 真实样张 iframe**（`/demo/linear-algebra/rendered/index.html`，可滚动可操作，非截图）。
  - `vite.config.ts` `publicDir: '../../content'`：`content/demo` 是样例数据真源，整目录作静态文件服务（不复制进 `src/`），讲义样张、资源等运行时直接访问；`tsconfig.json` 开 `resolveJsonModule`。
  - 四视口占位页（`features/{workspace,lab,connection,atlas}/`）：空状态均给下一步动作；工作台列大纲（状态徽章）；图谱页列出 9 条 accepted 关系（中文类型标签 + explanation），证明数据穿过外壳。
  - `probe/` 保留但不进路由；错误边界文案通用化。
- **统计口径**（UX §8，全部运行时）：讲义节数 = `kb.json` `status:"written"`；节点数 = `graph.nodes`；关系数 = `status:"accepted"`；实验数 = 工具注册表（`features/lab/tools.ts`，当前空）中 `status:'real'`。首页显示 1 / 15 / 9 / 0。
- **验证**（四道门，全部真实输出）：
  - `verify:content` ✓ 校验通过；`typecheck` ✓ 无输出
  - `test` ✓ 3 文件 24 条全过（新增 stats 6 条：计数逻辑 + "与独立计数一致"防写死）
  - `build` ✓ JS 281.30 kB / gzip 90.72 kB（比基线大 ~10 kB：路由外壳；另外 publicDir 使 dist 含 demo 内容 ~1.1 MB）
  - 浏览器（browser-use MCP，dev server）：首页 / 四路由 / 深链 `/atlas` 直访 / 404 全部可达；控制台无错误；截图 `docs/evidence/t0-1-desktop.png`（1440×900，三栏）、`t0-1-narrow.png`（414×896，单栏）；1000px 两栏抽屉临时截图已人工确认（AI 面板默认收起、浮动按钮可见），未入库。
- **已知缺陷 / 取舍**：① 讲义第一屏用静态样张 iframe，Markdown 阅读器（真源渲染、旁栏、折叠）是 T1，届时要替换掉这里并保留"阅读器尚未接入"的诚实标注；② AI 侧栏只有空状态，追问链路未接；③ 状态条声明"本地持久化未接入"，等 T6 接入后再改文案；④ 桌面端 AI 侧栏收起/展开只做了视觉确认（截图），未做脚本化交互测试。
- **下一步**：T0-3 zod 领域类型与数据加载（`TASK_T0.md` §3）；交接卡 §4.4 第 2 步预期数字已更新为 24 测试 / 281.30 kB / gzip 90.72 kB。

## 2026-11-15 · QoderPeng1 · T0-1 开工记录（脚手架）

- **本轮做什么**：T0-1 脚手架——BrowserRouter + 四个一级路由（`/workspace` `/lab` `/connection` `/atlas`）；三栏外壳（左导航 / 主区 / 可收起 AI 侧栏）+ 底部状态条；错误边界；首屏三按钮有动作；首屏统计**运行时从 `content/demo/linear-algebra` 的 `kb.json` / `graph.json` 算出**（UX_AND_FLOWS §8），不写死。
- **明确不做什么**：T0-3 的 zod 领域类型与加载器；四个视口的功能（只放带"下一步动作"的空状态页）；IndexedDB 持久化（T6）；AI 调用（无 Key 一律示例模式并明标）；探针代码（`src/probe/` 保留但不进路由，已部署的探针站不受影响）。
- **关键取舍**：`main.tsx` 探针注释已预告"改动只在这一行"→ HashRouter 换 BrowserRouter（Qoder Sites 回退实测过）。统计口径：讲义节数 = `outline[]` 中 `status:"written"`；关系数 = `graph.relations` 中 `status:"accepted"`；实验数 = 工具注册表中 `status:'real'`（当前 0）。`tsconfig.json` 需开 `resolveJsonModule` 才能直接 import JSON。
- **目录结构**（新文件）：`src/app/stats.ts`（纯函数）+ `stats.test.ts`；`src/features/{workspace,lab,connection,atlas}/` 各一占位页；`App.tsx` 重写为真外壳；`app.css` 按 UX §4 断点扩展。
- **验证方式**：四道门 + 桌面/窄屏两张截图（`docs/evidence/t0-1-*.png`）。
- **已知矛盾**：无。

---

## 2026-11-14（晚）· QoderWang1 · T1-1：讲义 Markdown 解析器

**目标**：把 `notes/2.1-列空间中的最近点.md` 解析成阅读器、检索、锚点跳转共用的结构，并能把每块内容渲染成
带 KaTeX 的 HTML 树。与 T0-1 外壳并行开发，因此**只做纯函数，不碰界面**。
**明确不做**：不接路由、不写 React 组件、不改 `content/demo`、不改 `verify-content.mjs`。

**做了什么**

1. `apps/web/src/content/`：`parseNote()` 产出块 / 栏目 / `^锚` / 旁栏对齐 / 版式行 / wiki link / 行号 / 诊断；
   `renderNodes()` 走 remark-rehype → rehype-raw → rehype-sanitize → rehype-katex。接口与限制见该目录 `README.md`。
2. 旁栏对齐按样张取规则：没写 `@` 的"本节聚焦"前面没有正文段，与**后一段** `^p-intro` 同行——
   规格原文只写了"对齐前一段"，样张补全了这个边界。
3. **发现并修复一处方言差异**：讲义的独立公式都写成单行 `$$…$$`，Obsidian 视为独立公式，
   remark-math 却按行内公式解析——全篇 9 个独立公式会挤进行内，带 `\tag{2-1}` 的直接报错。
   解析器把"独占一段的 `$$…$$`"提升为公式块，测试按样张逐一对数（9 个 `katex-display`）。
4. 白名单合并：GitHub 默认 schema 对 `<a>` 已有一条 `className` 规则，追加第二条不生效，
   wiki link 的 class 会被清空；改为合并成一条。
5. 防漂移测试：callout 白名单、锚点集合与 `verify-content.mjs` 逐项比对；资源卡 span 必须在 manifest 里且带 `why`。
6. 新增依赖（均为 ADR-0002 §2 已定的 remark 系）：`unified` `remark-parse` `remark-gfm` `remark-math`
   `remark-frontmatter` `remark-rehype` `rehype-raw` `rehype-sanitize` `rehype-katex` `vfile`；
   开发依赖 `@types/mdast` `@types/hast` `hast-util-to-html`（测试里把 hast 转成字符串比对）。

**验证**（本轮实跑）

```text
$ npm run verify:content → ✓ 通过
$ npm run typecheck     → 无输出
$ npm run test          → 4 files / 64 tests passed（新增 46：demo 讲义 20 + 边界与反例 26）
$ npm run build         → JS 271.42 kB │ gzip 88.10 kB（外壳尚未引用解析器，包体不变）
解析器单独打包         → 801.4 kB min / 195.4 kB gzip
```

**已知缺陷**：解析器单独就占单路由预算（gzip ≤ 300 kB）的三分之二，T1-2 必须懒加载；parse5（`rehype-raw`）
只为 `<details>` 服务，若预算吃紧可评估改为只放行 `<details>`/`<summary>` 的轻量处理。
`verify-content.mjs` 尚未改为调用本模块，两边靠测试对齐。其余限制列在 `apps/web/src/content/README.md`。

**下一步**：T1-2 阅读器 UI 接 `doc.rows`（等 T0-1 外壳合入后开工）；T1-3 锚点跳转直接用 `headings[].slug` 与 `anchors`。

---

## 2026-11-15 · QoderJudge1 · AI 分层与评委路线

- **目标**：把两项用户裁决和一项待设计事项写进交接卡；**明确不做**：不改代码，不改契约真源（`PRODUCT_SPEC.md` 与 ADR 留给实现者在 T4 落地时写）。
- **用户原话**：
  - 「最终收工的时候我觉得我们还可以写一个入门文档和介绍（有点像很多现在的中转站的文档）就是介绍功能。并且呢要设计出来一条能够让裁判快速体验上手和感受到我们产品的全部能力和强大功能的flow」
  - 「这个网站的API和非API的功能怎么划分？……不能大规模需要API，不然别人还得自掏腰包？」
  - 裁决：「1、做。按你倾向的来。23我想的是，在demo的情况下，评委可以选择几个我们提前预制的问题看到它离线的答案。然后说明链接自己的API立刻就能够真实使用智能。」
- **实际改动**：`HANDOFF.md` §1 收尾职责加第 3 项（入门文档 `/guide`）；§4.2 新增 ⑧（评委路线落地设计，待用户）与 ⑨（AI 三层与 BYOK，已裁决）；§4.5 追加 #13；§4.0 指针更新。
- **人工判断**：
  - 「快速上手」与「展示全部能力」互相冲突。处理方式是让路线只证明一个主张，其余能力沿路出现，避免做成功能墙。
  - 评委路线不能等到收尾再设计：它决定实现者先做通哪条路径。所以记为现在待定的 ⑧，入门文档才放到收尾阶段。
  - 「要不要 API」重述为「AI 的工作放在构建时还是运行时」：预置层的 AI 工作在构建时由我们完成并人工审核，评委不需要付费。
- **剩余问题**：⑧ 待用户设计；⑨ 剩三个待定点（预置问题数量、浏览器直连各家 API 的 CORS 实测、无 key 时自由输入框的处理）。

---

## 2026-11-15 · QoderWang1 · 全仓状态面核对：把"已交付"标回计划与现状文档

**目标**：用户指出 `IMPLEMENTATION_PLAN.md` 没标已完成；排查全仓所有带状态的表与清单并补齐。
**明确不做**：不改代码；不提前勾 `QUALITY_GATES.md` / `CONTEST_SUBMISSION.md` 的待验证项；
不混提 QoderJudge1 的职责块（它单独提交为 `ed2f17d`；接龙 #12 行当时也随该提交进了仓库，本条是其补记）。

**做了什么**

1. `IMPLEMENTATION_PLAN.md` §1 时间表与 §2 任务加 ✅ / ◐ / ⬜：**只标交付，合并状态仍看 HANDOFF**；
   T0-0 / T0-2 / T1-0 / T1-1 ✅，T0-4 ◐，T0-1 标为下一件并带上路由懒加载警告。
2. `TASK_T0.md` §2 现状改写：`npm run dev` 不再是占位（跑探针页）；应用代码 = 探针 + 待合并的解析器。
3. `ARCHITECTURE.md` 顶部改"选型已定稿"，HashRouter 临时措施段改为 BrowserRouter 实测结论。
4. `README.md` 状态块与目录补解析器；**测试数与包体数不再写死**（会随合并过期，改为指向 CI 与 ADR-0002）。
5. `REQUIREMENTS_TRACE.md` §0 与 1.7：解析器待合并、未进界面，矩阵"应用代码"格仍记 `—`。
6. `HANDOFF.md` §4.4 基线注明"main 18 条 / T1-1 合入后 64 条，以实跑为准"；接龙 #12。

**验证**：纯文档轮；`verify:content` 复跑通过。每个标记的依据是 HANDOFF #3 / #7 / #9 / #10 / #11
与 T1-1 worktree 的实跑输出，不是记忆。
**已知缺陷**：这些标记下次合并后还会过期一次——#12 已约定每轮交付顺手核对自己动过的状态面。
**下一步**：T0-1 外壳。

---

## 2026-11-14 · QoderWang1 · ⑦ 收尾：Obsidian 排除 + 公网截图补证

**目标**：把交接卡 ⑦ 的两件"人类专属收尾"做掉。**明确不做**：不删团队版站点、不重新部署、不动 `main`。

**做了什么**

1. Obsidian：确认进程未运行后，直接写 `.obsidian/app.json` 的 `excludedFiles`
   （`node_modules/**`、`apps/web/dist/**`），JSON 校验通过；`.obsidian/` 在 `.gitignore` 里，不进仓库。
2. 截图：in-app 面板打开公网探针页 `/atlas`，整页截图存 `docs/evidence/t0-0-sites-atlas.png`
   （四项"通过"与证据文字都在画面里）。
3. Desmos：agent 的整页/元素截图都是**空白**——跨源 iframe 抓不到；面板隐藏后截图接口直接报
   `NATIVE_BROWSER_VIEWPORT_UNAVAILABLE`。**用户目视确认坐标系已画出并提供截图**，存
   `docs/evidence/t0-0-sites-desmos.png`。这条限制写进 `HANDOFF.md` §6，ADR-0002 iframe 格补视觉证据。

**验证**：两张 PNG 落盘且内容核对（四项结论文字 / Desmos 坐标系与工具栏）；`app.json` 用 node 解析通过。
**已知缺陷**：Desmos 那张的证据来源是用户截图，不是 agent 亲手截的（与 #7 的 CI 截图同口径，已标注）。
**下一步**：T0-1 外壳。

---

## 2026-11-14 · QoderWang1 · T0-2：ADR-0002 五项选型定稿

**目标**：按 `TASK_T0.md` §3 把框架 / Markdown / 编辑器 / 图谱 / 存储五项连同被排除方案写进 ADR-0002，
让 T0-1 外壳有据可依。**明确不做**：不装 CodeMirror / React Flow / Dexie，不写业务代码，不部署，不动 `main`。

**做了什么**

1. ADR-0002 从"选型仍待填"改为"已定稿"：五项各写"选择 / 为什么 / 被排除方案 / 验证方式"，
   外加共同前提（来自探针实测）、"尚未验证的假设"清单和"何时重审"。
2. 三条关键取舍：**编辑器选 CodeMirror 6 不选 Tiptap**（Markdown 是真源，富文本回写会丢 callout /
   details / wiki link，踩 A7 红线）；**图谱选 React Flow**，判据是能编辑而不是能展示；**Markdown 选
   remark 系**，因为检索与锚点跳转需要源码行号（`node.position`）。
3. `ARCHITECTURE.md` §2 顶部加指针：与 ADR-0002 冲突时以 ADR 为准。
4. 包体预算首次写死：首屏 gzip ≤ 300 kB、单路由懒加载块 ≤ 300 kB、整包 ≤ 2 MB——超了先查重复打包。

**验证**（本轮实跑）

```text
$ npm run verify:content → ✓ 通过（节点/关系/引用/讲义链接/资源来源/覆盖矩阵/布局与证据）
$ npm run typecheck     → 无输出
$ npm run test          → 2 files / 18 tests passed（388 ms）
$ npm run build         → JS 271.42 kB │ gzip 88.10 kB（26 modules，168 ms）
```

**已知缺陷**：五项里真正实测过的只有栈本身与托管能力；React Flow 300 节点性能、CodeMirror 移动端、
Dexie 打包体积都**未测**，ADR 已把它们单列成"未验证"。本轮纯文档，无新依赖。

**下一步**：T0-1 外壳（BrowserRouter、四路由、三栏 + 状态条、错误边界、统计数字运行时算）。

---

## 2026-11-13 晚 · QoderWang1 · 资源抽屉升格为规格（ADR-0007，补记）

> 本条按 `HANDOFF.md` §4.5 #8 补记，不是当轮日志原文；当轮漏写日志已在 #8 的"已知缺陷"里认过。

**内容**：抽屉两层交互从样张 `app.js` 升格为规格与验收清单——ADR-0007（左侧抽屉、视频不内嵌、
`unavailable` 不得退化成资源主页链接）、`UX_AND_FLOWS.md` §3/§7、`QUALITY_GATES.md` §2.5 九项手测、
`IMPLEMENTATION_PLAN.md` T1-2 验收口径改为"逐条点过"。**当轮门**：`verify:content` 与 `typecheck`
实跑通过；`test` / `build` 未跑（纯文档 + 样张一行 CSS 的滑出方向）。

---

## 2026-11-12（晚 6）· QoderWang1 · 复查推送状态时发现 PR #1 已合并

**目标**：回答"都 push 过了吧"——不靠记忆，用 `git fetch` + 比对本地/远端。
**明确不做**：不 rebase（分支已 push，重写历史会影响别人）、不动 `main`、不再部署。

**发现（我上一条卡写错了）**

```text
$ git branch -vv
  main   883ea7a [origin/main: behind 5]        ← 本地 main 落后，说明远端动过
$ git log --oneline origin/main -1
08af8e8 Merge pull request #1 from Thalya4138/task/T0-0-QoderWang1
$ git log --oneline HEAD..origin/main
08af8e8                                        ← 本分支缺那个 merge commit
```

**PR #1 已经被合并**：晚 5 之前的四个提交（8 条裁决 + schema/校验器 + 探针代码 + 日志）已进 `main`。
而我在 §4.0 与 ④ 里写的是"`main` 还停在 `883ea7a`、整条分支待合并"——**过期结论写进了权威文件**。

**处理**

1. `git merge origin/main` 进本分支（merge 而非 rebase：分支已 push，不能重写别人可能拉走的历史）。
2. §4.0 指针更正为"部分已合并，剩第二个 PR（部署与实测 13 个提交）"。
3. §4.2 ④ 按接龙规则**追加更正**，原文不删；并提醒 CI 首跑结果没人确认过，别默认它是绿的。
4. §4.5 追加 **#5 更正 #3/#4**，把这次的错判写成一条历史记录而不是抹掉。

**教训（接上一条）**：卡里凡是"远端现在处于什么状态"这类断言，必须是**刚 fetch 过的**结果；
`main` 是共享分支，别人（或用户）随时会推进它。写"停在某个 commit"就等于埋了一颗过期雷——
更好的做法是像 ④ 那样给出取法命令。

**验证**

```text
$ git merge origin/main → Merge made by the 'ort' strategy（无内容冲突）
$ git status --short --branch → ahead 2
$ npm run verify:content / typecheck / test / build → 通过（18 tests）
$ git log --oneline HEAD..origin/main → 空（不再分叉）
```

**剩余问题**：④ 变成"开第二个 PR + 确认 CI 首跑"；②⑤⑦ 不变。

---

## 2026-11-12（晚 5）· QoderWang1 · ⑥ 结案；交接卡改为接龙结构

**目标**：把用户确认的"⑥ 那个个人账号就是我"落进卡里；按用户指出的方式把交接卡从
"逐轮改写同一行"改成 **append-only 接龙**。**明确不做**：不改代码、不再部署、不动 `main`。

**实际改动**

- `docs/HANDOFF.md`：新增 §4.0 当前指针 + §4.5 接龙表（#1–#4，详情一律指向日志/ADR/§，不复述）；
  §4.2 ⑥ 结案（保留原判断，标注"换账号再发布时要重新确认"）；§4.4 第 4 步改为"已确认，不用再做"；
  §2 第 6 步与 §5 写入接龙规则（**只加行；更正写成"更正 #N"，不删别人条目**）；
  §4.0 里顺手把 ④ 抄来的 commit 数换成命令现取
- 旧版逐轮改写的表格保留在 §4.0 末尾作存档，不删

**人工判断（对我的批评）**

我前面三轮每次都在**重写自己那一行**——状态从"阻塞"改成"待合并"、HEAD 一路换、待人拍板一格反复改写。
这正是"覆盖式交接"：非本地的合作者看不到中间状态，也就无法追溯"哪一轮从阻塞变成待合并"。
用户指出后改成接龙：历史条目不动，当前状态由 §4.0 指针 + 最后一条接龙给出。
另外本轮我第三次犯同一个错——用 Edit 插入新条目时把相邻的标题吞了两次
（`## 5. 交接卡填写规则`、上一轮是 `## 2026-11-12（晚 3）` 条目标题），每次都靠 `grep '^## '` 复查补回。
**教训：往 Markdown 里插章节后必须立刻跑一次标题结构检查**，别相信编辑成功的返回。

**验证**

```text
$ grep -n "^## \|^### 4\." docs/HANDOFF.md   → §1–§6 与 §4.0–§4.5 齐全，无标题丢失
$ awk 检查 §4.2 表格列数 → ①–⑦ 每行 4 列一致
$ npm run verify:content / typecheck / test / build → 通过（18 tests，JS 271 KB / gzip 88 KB）
```

**剩余问题**：与 §4.2 未结案项一致——② D-2、④ 合并与 CI 首跑、⑤ 团队版站点处置、
⑦ 补截图 + Obsidian 排除目录。代码与文档无新增欠账。

---

## 2026-11-12（晚 4）· QoderWang1 · 个人版账号发布，匿名公网实测四项通过

**目标**：执行路径 ①——换个人版账号重新发布探针，把 `access_mode` 放开成 `public`，
用**匿名**请求复测四项能力并回填 ADR-0002。
**明确不做**：不改探针源码（上一轮的测法修正已够用）、不删团队版那份站点、不动 `main`。

**授权记录**：用户明确要求"1 你现在试一下"，路径 ① 的目的就是匿名可访问；
`update_access_policy` 的 `mode: public` 带 `confirmPublic: true` 是在该授权下执行的。

**实际改动**

- 新站点（个人版账号）：`prepare_site` 新 action + `createNewSite: true` + slug `vein-probe-personal`
  + `spa: true`，不带 `projectId` → `publish_site` → `update_access_policy(public)`
- `docs/DECISIONS.md`：ADR-0002 能力表全部换成**匿名**实测结果；访问模式一节改为已解决，
  并记下"比赛链接必须出自个人版账号"这条结论 + 两份站点对照表 + 平台注入水印的事实
- `docs/HANDOFF.md`：③ 标为已解决；卡行状态/接手第一步换成新地址；看板 T0-0；
  §6 新增三条（换账号的规定动作、匿名性要用不带 cookie 的 curl 证明、水印注入）

**人工判断**

- 换账号后先做**身份判定**再动手：`list_sites(owned)` 返回 0 个项目 + 旧 action 报 `sites_forbidden`
  ⇒ 确认是账号切换而不是 Sites 服务故障（服务正常才会两者同时成立）。
  这一步不能跳——在团队版账号上 `createNewSite` 只会再产出一个不能匿名的站点。
- `public` 一可选我就放开，但**匿名结论只用 curl 作证**。浏览器恰好带着 Qoder 会话，
  它"能打开"证明不了 `public` 生效，所以四项自检与匿名性是两组独立证据，文档里分开写。

**验证**

```text
# 身份判定
list_sites(owned) → total_size 0            # 当前账号名下没有站点
get_publish_status(旧 action) → sites_forbidden
get_site_access(新 siteId) → available_modes 含 public（requires_confirmation: true）
                              selected 不再要求同组织  ⇒ 个人版

# 发布与放开
prepare_site → artifactReady true、canPublish true、blockers []
publish_site → succeeded、committed true、published true
update_access_policy(public, confirmPublic) → mode: public、auth_integration_status: not_required

# 匿名 curl（不带 cookie，Accept 两种各测一遍）
/                       text/html → 200 text/html 57460B 含 #root      | */* → 200
/atlas                  text/html → 200 含 #root                       | */* → 404
/no-such-route-abc123   text/html → 200 含 #root                       | */* → 404
/probe/large.txt        → 200 text/plain 262144B（两种 Accept 一致）
/probe/build-info.json  → 200 application/json 394B

# 浏览器四项自检（https://vein-probe-personal-dx7phlm8g8e.qoder.zone/atlas）
1 深链      通过  应用从 /atlas 直接启动
2 静态资源  通过  整包 523.9 KB；256 KB 下载完整 439 ms
3 iframe    通过  Desmos load 3.2–6.0 s
4 IndexedDB 通过  首次 04:31:00 不变，重载后累计 2 次、内容完整
```

**顺带测到的新事实**：托管站把 418 B 的 `index.html` 扩成约 57 KB 输出，多出来的是
`<qoder-sites-badge>`（`id="qoder-sites-watermark"`，独立 shadow root、`:host{all:initial}`、`position:fixed`）。
样式不会串进来，但它是页面上的固定浮标——T1 的视觉验收要把它算进画面，也别去删它。

**剩余问题**

- [ ] 截图 `docs/evidence/t0-0-sites-*.png` 仍缺：in-app Browser 面板隐藏
      （`take_screenshot` 报 `NATIVE_BROWSER_VIEWPORT_UNAVAILABLE`，viewport 0x0 / attached false）。
      本轮证据是 curl 原文 + 探针文本 + 网络面板，图像证据待面板打开后补。
- [ ] 包体/单资源**上限**仍未测；IndexedDB"会不会被清理"要隔天再访问才知道。
- [ ] ADR-0002 的**选型本身**（框架 / Markdown / 编辑器 / 图谱 / 存储 + 被排除方案）仍未填 —— 现在能力表齐了，可以填。
- [ ] ② D-2 待拍板。团队版那份站点保留但不再是公网入口。
- [ ] **本会话到此结束**（用户 2026-11-12 收线）。下一位从 `HANDOFF.md` §4.4 上手清单开始；
      待拍板项集中在 §4.2 的 ②④⑤⑥⑦，其中 **⑥ 公网链接的账号归属**要先确认——
      那份 `public` 站点挂在"当时登录的个人版账号"下，不一定是参赛者本人的。

---

## 2026-11-12（晚 3）· QoderWang1 · 探针修正与登录态实测四项

**目标**：用户登录后重跑四项能力，把 ADR-0002 的能力表填成真结果。
**明确不做**：不改选型结论本身（框架/编辑器/图谱/存储仍待填）、不动访问策略（`public` 不在可选档里）、
不 push `main`、不换托管平台。

**实际改动**

- `apps/web/src/probe/checks.ts`：`probeSpaFallback` → `probeDeepLink`。判据从"fetch 一个不存在的路径"
  换成"应用是从哪个 `pathname` 启动的"，并保留一条 fetch 对照证据，标明它**不决定**深链
- `apps/web/src/probe/ProbePage.tsx`：该项卡片加「从 /atlas 重新加载（整页导航）」按钮
- `docs/DECISIONS.md`：ADR-0002 能力表全部改为实测结果 + 测法踩坑记录 + HashRouter 临时决定的更新
  （**T0-1 外壳可以直接用 BrowserRouter**；探针页保持 HashRouter 不动）
- `docs/HANDOFF.md`：卡行状态改「待合并」、③ 更新（a 已执行完、b/c 待办）、部署须知执行结果、
  看板 T0-0/T0-2、§6 新增"深链只能用导航测"

**人工判断（本轮最重要的一条）**

第一版探针在部署站上把深链判成 **失败**（`fetch('/atlas') → 404`），而浏览器导航 `/atlas`
拿到的是应用外壳。查明差异是**回退只给文档请求**（`Sec-Fetch-Dest: document`），资源请求一律 404。
也就是说：**如果照第一版的自动结论填 ADR，我们会写下"必须用 HashRouter"，那是错的**。
修正判据后重发一版（新 action，`spa: true` 不变）才测出通过。这条已进 §6 已知坑。

**验证**

```text
$ npm run typecheck → 通过   $ npm run test → 2 files / 18 tests   $ npm run build → 271.42 kB │ gzip 88.10 kB

# 发布（修正版）
prepare_site（新 action，projectId 复用，spa: true）→ artifactReady true、canPublish true、blockers []
publish_site → operation succeeded、committed true、published true
site.access_mode → organization（用户登录后从 private 变了；available_modes 仍无 public）

# 公网地址实测：https://vein-t0-probe-4588bqc00js.qoder.zone/atlas
1 深链        通过  location.pathname = /atlas，应用直接启动
              对照：fetch 不存在路径 → HTTP 404 不含 #root（资源请求行为，不决定深链）
2 静态资源    通过  整包 523.9 KB / 4 文件；probe/large.txt 256 KB → HTTP 200 实收 262144 B，456 ms
3 iframe      通过  Desmos load 437 ms；网络面板 https://www.desmos.com/calculator?lang=zh-CN → 200 text/html
4 IndexedDB   通过  写 200,000 字符；跨 4 次加载首次时间戳 04:04:51 不变、内容完整；配额显示 ~162 GB
```

**剩余问题**

- [ ] 截图 `docs/evidence/t0-0-sites-*.png` **没有**：in-app Browser 面板隐藏，`take_screenshot` 报
      `NATIVE_BROWSER_VIEWPORT_UNAVAILABLE`。上面是结构与网络证据，不是图像证据。面板打开后补拍即可。
- [ ] ③ 匿名可访问仍未解决：`access_mode: organization`，评委需要 Qoder 登录才能打开。
- [ ] ADR-0002 的**选型本身**（框架 / Markdown 解析器 / 编辑器 / 图谱库 / 存储 + 被排除方案）还没填。
- [ ] IndexedDB 的"会不会被清理"要隔天再访问才知道；大小上限没探到边界就不能写。

---


## 2026-11-12（晚 2）· QoderWang1 · T0-0 探针部署到 Qoder Sites

**目标**：按 `HANDOFF.md` §4.2「部署须知」把探针发布出去，用公网地址实测四项能力，结果回填 ADR-0002。
**明确不做**：不改选型结论（四项没测到就不填）、不开 Function/数据库、不动访问策略（`public` 不在可选档里，
放开匿名访问需要用户单独授权）、不 push `main`。

**开发输入**：用户授权部署 + QoderJudge1 的「部署须知」五条与提交拆分建议。

**实际改动**

- `docs/DECISIONS.md` ADR-0002：能力表由"待验证"改为实测结果 + 实测条件（commit、地址、`spa: true`）；
  表外记下这次真正的收获 —— 访问模式只有 `private`/`selected`/`organization`，**没有 `public`**
- `docs/HANDOFF.md`：我的卡行改状态与接手第一步；待人拍板新增 **③ 探针能否匿名可访问**（三条路 a/b/c）；
  部署须知写明 #1 #2 #4 已照做、**#3 未做到**及原因；看板 T0-0 / T0-2 状态更新；
  §6 新增三条坑（登录墙在路由之前、`.qoder.site` 是 host-local、`descriptorStatus: pending` 的正确处理）
- `.gitignore`：新增 `*.qoder.site`

**人工判断**

- 探针页发布时 `spa: true` 是我主动开的（这个开关本身就是待测能力），并在 ADR 里写明"主动开启"，
  不让它看起来像默认行为。
- 没有把本地 preview 的四项通过结果搬进 ADR。须知 #4 要求"测不出的格子写未验证（原因）"，
  四项就照这么写，只把"整包 523 KB 上传通过"记成**部分**结论。

**验证**

```text
# 从已提交 commit 构建（须知 #1）
$ git rev-parse --short HEAD
942412e
$ npm run build → 271.33 kB │ gzip 88.05 kB，✓ built in 163ms
$ dist 清单：index.html / assets/*.css / assets/*.js / probe/large.txt / probe/build-info.json（5 个文件）

# 发布链路（工具返回，逐条核对）
prepare_site → artifactReady true、dependenciesReady true、blockers []、canPublish true
publish_site → operation succeeded、committed true、published true
readiness    → publication_completed
地址         → https://vein-t0-probe-4588bqc00js.qoder.zone（access_mode: private）
descriptor   → descriptorStatus: written（重试同一 action + 同入参后写出）

# 公网实测（须知 #3）—— 五项全部被登录墙挡住
$ for p in / /atlas /no-such-route-abc123 /probe/large.txt /probe/build-info.json; do curl …; done
/                        HTTP 401 | application/json | 69 bytes
/atlas                   HTTP 401 | application/json | 69 bytes
/no-such-route-abc123    HTTP 401 | application/json | 69 bytes
/probe/large.txt         HTTP 401 | application/json | 69 bytes
/probe/build-info.json   HTTP 401 | application/json | 69 bytes
body: {"code":"sites_gateway_login_required","message":"login is r…

# 浏览器同一地址：标题「登录后即可访问」，跳转 qoder.cn/users/sign-in（未代用户登录）
# get_site_access → available_modes: private / selected(≤50, 同组织) / organization   ← 无 public
```

**证据缺口**：`docs/evidence/t0-0-sites-*.png` **没有**。探针四项在公网地址上一次都没跑起来，
截图只会是登录页，那不是能力证据。按须知 #5 的状态处理：卡里写"阻塞"，不绕路换托管平台。

**剩余问题**

- [ ] ③ 未拍板：`public` 档能否开。比赛要求"公网可用、匿名可访问"，这条不解决就不是"部署完成"。
- [ ] ADR-0002 四项能力仍"未验证（原因）"。若用户先在浏览器登录一次，我可以在登录态下重跑并回填（那是 a 路）。
- [ ] CI 仍未经远端验证（本轮只 push 分支，`ci.yml` 的 job 只在 push main / PR 时跑）。

---


## 2026-11-12（晚）· QoderWang1 · T0-0 探针 + 8 条裁决落地

**范围**：把用户对 8 条矛盾的裁决写进契约、schema 与数据；补上没人守的布局 schema；搭 T0-0 部署探针。
**明确不做**：阅读器 / 检索 / 图谱 / 实验（T1–T5）、接 LLM、推远端、部署公网（探针部署待用户确认）。

**开发输入**：用户裁决。其中 #1 与 #8 合并成一个死结——ADR-0002 要实测结果，实测要能部署的东西，
所以"先写完 ADR 再开工"这句被废止，顺序改为 **T0-0 探针 → ADR-0002 → T0-1 外壳**。
#5 是产品决策：手绘边不受 ADR-0003 强制，但必须与知识关系视觉可分、且只待在个人视图。

**实际改动**

- **文档规则改写**（类 A 的根因）：文档只写"为什么"和"以谁为准"，
  字段清单与统计数字一律指向 `schemas/` 与 `content/demo/` —— 见 AGENTS §5、DOMAIN_MODEL 表头、
  QUALITY_GATES §8、UX_AND_FLOWS §8（首页四个数字改为运行时计算，并写清统计口径）
- 新增 `schemas/layout.schema.json`、`schemas/evidence.schema.json`
- 修 schema↔数据漂移：`kb.schema.json` 的 `id` → `kbId`（另两个 schema 本来就用 `kbId`）、声明 `integrity`；
  `graph.schema.json` 的 `if/then` 补 `type`（否则 ajv 严格模式直接拒绝编译）
- `layouts/learning.json` → `evidence/learning.json`（`PRODUCT_SPEC` 早就是这么规定的，是数据放错了）；
  `structure.json` 注释 `course.outline` → `kb.json 的 outline`
- `verify-content.mjs` 新增 A10–A12：`layouts/` 只许三视图、`positions`/`layers`/`groups`/`hyperEdges`/`personalEdges`
  引用的节点必须存在、超边必须与 `relationGroups` 同 id、手绘边不得进入客观视图、
  逻辑视图六档 `epistemic` 线型齐全且弱断言必须带文字标签、学习证据 `score` 三件套分开记
- 裁决入文档：ADR-0002 前置条件改写 + 新增 **ADR-0006**；AGENTS 第 3 条限定适用范围、
  §4 "五类 `epistemic`" 改六类（与 GLOSSARY 一致）；GLOSSARY 增 `PersonalEdge` 与 `kbId`；
  PRODUCT_SPEC §6.1 增两实体对照表；TASK_T0 / IMPLEMENTATION_PLAN / QUALITY_GATES 同步
- **新代码**：`apps/web` T0-0 探针（Vite 8 + React 19 + TS 7 + Vitest 5 + ajv 8）。
  HashRouter；四项自检各带"结论 / 证据 / 这个结论会怎么骗人"；Desmos 实嵌区供肉眼确认；
  结论可一键复制成 ADR-0002 表格。`domain/math.ts` + `math.test.ts`（A8）+ `schemas.test.ts`（A13）

**人工判断**

- `manifest.json` 有 `kind: "video"` 而 schema 枚举只有 `video-course`：判数据为准，补 `video`
  并写明"单条视频 vs 整套课程"不许合并（定位方式不同：时间戳 vs 章节）。
- 探针第一版有两处不诚实：dev 模式下把 HTML 回退当 JSON 解析而抛异常；把 vite dev 服务器的
  history 回退写成"BrowserRouter 可用"。改为按 content-type 判定并如实标注来源 ——
  本地结论不能冒充托管站结论。

**验证**

```text
$ node scripts/verify-content.mjs
✓ 内容校验通过（节点 / 关系 / 引用完整性 / 讲义链接 / 资源来源 / 覆盖矩阵 / 布局与证据）

$ npx vitest run
 ✓ src/domain/math.test.ts (7 tests)
 ✓ src/domain/schemas.test.ts (11 tests)
 Test Files  2 passed (2)
      Tests  18 passed (18)

$ npx tsc --noEmit        # 无输出，通过

$ npx vite build
apps/web/dist/assets/index-DdnsdOkZ.js   271.33 kB │ gzip: 88.05 kB
✓ built in 109ms
```

反向测试（在 `$HOME` 下的临时副本破坏 6 类，仓库内不留产物）：9 条错误全部命中，退出码 1；
真实仓库退出码 0。破坏项含：学习证据放回 `layouts/`、手绘边进结构视图且标签为空、
`analogy` 线型缺标签、超边 id 对不上 `relationGroups`、证据指向不存在节点、`score.apply` 缺失。

浏览器实测（`npm run build` + `vite preview`，来源 `http://localhost:4173`）：

| 探针 | 结果 | 关键证据 |
| --- | --- | --- |
| SPA 深链 | 通过（限本机来源） | `GET /no-such-route-… → 200 text/html`，含 `#root` |
| 大静态资源 | 通过 | 产物合计 523 KB；取回 256 KB 用时 5 ms |
| 外部 iframe | 通过 | Desmos `load` 事件 521 ms；`?lang=zh-CN` 返回 200；坐标系确实画出（见截图） |
| IndexedDB | 通过 | 写 200,000 字符 → 重载后首次时间不变、累计次数递增 |

截图：`docs/evidence/t0-0-probe-build.png`（四格结论）、`docs/evidence/t0-0-desmos-embed.png`（Desmos 真渲染）、
`docs/evidence/t0-0-probe-desktop.png`（首版，已过时，保留作迭代痕迹）。
dev 模式另测一次：`#/atlas` 深链可达，静态资源项如实返回"无法判定"。

**剩余问题**

- [ ] **探针还没上 Qoder Sites**：ADR-0002 的能力表仍是"待验证"。本地 preview 只证明代码能跑，
      不证明托管站的回退、大小上限与 CSP。部署需要用户确认。
- [ ] 窄屏 375px 未截图：本轮只有探针页，三栏外壳与断点在 T0-1。
- [ ] D-2 仍未拍板：用户在逻辑视图手写推导时 `epistemic` 的默认值（PRODUCT_SPEC §6.1 末尾）。
- [ ] 探针页没有设计系统，T0-1 外壳会重做它；`domain/` 的 zod 类型（T0-3）未开始。
- [ ] `.github/workflows/ci.yml` 已从"只跑内容校验"改写为 `npm ci → verify:content → typecheck → test → build`，
      但**未验证**：CI 只在 push 到远端后才跑，本轮没有 push。

---

## 2026-11-11 · 仓库重构

**背景**：初版仓库有 23 个 Markdown 文件、零行代码。
问题：契约不可执行、无数据实例、四板块被重复描述、prompt 不可调用。
本次重构目标是**让开发能无歧义地开工**，不是写更多文档。

**做了什么**

- [x] 重写 `README.md`：改为"按数据流组织"，去掉功能卡片堆砌
- [x] 重写 `AGENTS.md`：加入七条不可协商 + 每轮开工协议
- [x] **新增 `docs/GLOSSARY.md`**：统一命名（此前同一个概念有 3–4 个叫法）
- [x] 重写 `docs/PRODUCT_SPEC.md`：确立"最小单位是被回答的问题"这一第一原理
- [x] 重写 `docs/DOMAIN_MODEL.md`：名词表 → 带不变量的契约表
- [x] 重写 `prompts/NOTE_GENERATION.md`：散文 → I/O JSON + 二元 rubric（R1–R10）+ 反模式对照
- [x] 重写 `prompts/CONNECTION_EXPLORER.md`：加入对应表强制、C1/C2 分离、候选硬规则
- [x] 重写 `prompts/GRAPH_ASSISTANT.md`：加入"整理任务必须给双方案"与冲突报告
- [x] **新增 `prompts/SMART_SEARCH.md`**：此前"问题式学习"只有一句描述，不可实现
- [x] 重写 `docs/ARCHITECTURE.md`、`docs/UX_AND_FLOWS.md`、`docs/QUALITY_GATES.md`、`docs/IMPLEMENTATION_PLAN.md`
- [x] **新增 `schemas/*.json`**：把"每条边必须有理由"从文档话变成 CI 可执行约束
- [x] **新增 `scripts/verify-content.mjs`**：校验引用完整性、讲义链接、提纲化风险
- [x] **重写 `content/demo/linear-algebra/`**：3 节讲义 + 9 节点 + 9 条关系 + 3 份布局
- [x] **新增 `LICENSE`**（MIT）
- [x] `.gitignore` 增补 workspace/inbox/zip 等

**验证证据**

```text
$ node scripts/verify-content.mjs
✓ 内容校验通过（节点 / 关系 / 引用完整性 / 讲义链接）
```

校验器在首次运行时抓到两个真实错误并已修复：
1. `course.json` 引用了不存在的节点 `n.optimization-first-order`（实为 `n.first-order-cond`）
2. 讲义 `[[法方程]]`、`[[列空间]]` 无法解析到节点（节点缺少中文别名）

**未验证 / 已知缺口**

- [ ] **没有任何应用代码**。`apps/web` 尚不存在，`npm install / npm run dev` 目前不可用。
      README 中"30 秒跑起来"的描述是**目标状态**，不是现状 —— T0-1 完成前它不成立。
- [ ] `schemas/*.json` 尚未接入 CI（目前只有手写的 `verify-content.mjs` 在跑，
      尚未用 ajv 做 JSON Schema 校验）
- [ ] `content/demo` 只有线性代数一个知识库；缺中文人文社科样例（用于验证讲义风格的跨学科适配）
- [ ] 未在 Qoder Sites 上验证任何能力（ADR-0002 待填）

**下一步**

基于用户需求，我们需要先完成 T0 地基，见 `docs/TASK_T0.md`。

---

## 2026-11-12 · 澄清三点边界

用户澄清了三处会被实现误读的地方：

1. **网页是"渲染器"，不是生成器。** 讲义生成走 BYOK / 本地，网页负责渲染、检索、编辑、
   图谱、导出。这排除了"必须内置生成才能用"的误解。
2. **知识库粒度由用户决定**：可以是一个学科、一门课、或一个专题。
   → `course.json` / `course.schema.json` 重命名为 `kb.json` / `kb.schema.json`，
   新增 `level`（discipline/course/topic）、`parentKbId`、`childKbIds`。
   旧的 `course.*` 已移到仓库外（`../_qoder_archive/`），不再被任何代码或文档引用。
3. **整个平台就是一个网页。** 不拆桌面端；四板块是同一页面的四个工作区。

**验证**

```text
$ node scripts/verify-content.mjs
✓ 内容校验通过（节点 / 关系 / 引用完整性 / 讲义链接）
```

**未做**：比赛 demo 的知识库仍是 `course` 级。学科级只保留在 schema 层与 UI 说明里，
不额外开发——这是刻意的取舍。

---

## 2026-11-12 · 逐条审计用户的原始需求（发现 6 处真缺口）

用户提出"详细的功能这些都落实了吗"，要求不给屎盆镶金边。逐条核对结果如下，
**只看文件实际内容，不凭记忆**：

| 用户原话 | 审计结果 | 处理 |
| --- | --- | --- |
| "你去帮我整合"资源 | ❌ **只有"需用户勾选"一句，无产出契约** | 新增 `prompts/RESOURCE_DISCOVERY.md` |
| "导航+关联资源库（需要一个汇总）" | ❌ 完全缺失，全文搜"资源库"零命中 | 新增 `PRODUCT_SPEC` §3.6 + `UX_AND_FLOWS` 二级导航 + `schemas/manifest.schema.json` |
| "练习可以展开和折叠" | ⚠️ 3 个折叠块全是"拓展"，**没有一个真练习** | `notes/02` 新增 3 道分级练习（算/条件/理解），答案折叠 |
| "生成一份报告文件" | ⚠️ 只有一句"可生成报告"，无格式无契约 | 新增 `prompts/REPORT_WRITER.md` + `Report` 实体 |
| "三种视角…我希望都是可以编辑的" | ⚠️ 只详述了个人视图，逻辑视图的编辑没定义 | `PRODUCT_SPEC` §6.1 补三视图编辑对照表 + 逻辑视图四种编辑动作 |
| "可追问" | ⚠️ 只在流程里出现过一次，无实体 | 新增 `Thread` 实体 |
| "显示进度与先修" | ⚠️ 只有一句，无数据模型 | 新增 `ChapterProgress`；明确 `read ≠ 掌握` |

**审计中发现并修正的错误**：练习 1 里原先写了一段"先算错、再验算发现错误"的过程，
但真实数值是对的，那段"错误"是虚构的。这种**演出来的纠错**正是本项目要杜绝的。
已改为正确推导 + 真实自检（`Aᵀr = 0`），并用 numpy 验证：
`s = [4/3, 7/3]`，`Aᵀr = [-2.2e-16, -4.4e-16]`（机器精度 0）。

**验证**

```text
$ node scripts/verify-content.mjs
✓ 内容校验通过（节点 / 关系 / 引用完整性 / 讲义链接 / 资源来源 / 覆盖矩阵）
```

校验器新增了资源清单检查：origin 三态、discovered 必须有 uri、span 必须指向真实资源、
coverage 必须覆盖每一章、无来源的章必须带 warning。

---

## 2026-11-12（晚）· 讲义重写：从"说明文"改成真正的笔记

**用户反馈**：demo 讲义"不懂什么叫笔记"，看了样本却学不到东西。

**上一版错在哪（如实记录）**：
上一版读了 notebrick 样本，提炼了六条特征，结果写成了一篇**关于笔记的评论**——
有散文的外形，没有散文的信息密度；也没有手写笔记的结构骨架。**两头不靠。**

真正的问题是：把 notebrick 当成了唯一范本。而用户实际记的笔记（线代 50 页、数分 45 页）
是另一种形态：编号推进、红框锁结论、页边批注方法、句句可背。

**改了什么**

1. **重写全部四章**，改为"第一章 线性方程组 → 最近点 → 法方程 → 三种最近"的完整链条：
   - `01-线性方程组.md`（新）：相容性判据、自由变量、解集 = p + N(A)、线性相关四等价
   - `02-最近点.md`：残差正交的反证、左乘 Aᵀ 为何不是推导
   - `03-法方程.md`：三处必检条件、三层错法的练习（算/条件/理解）
   - `04-三种最近.md`：六行对照表、"是否需要参数化"作为唯一性根源、就地展开的 MIT 链接
2. **确立两种声音**（写进 `NOTE_GENERATION.md` §6）：
   - 干货（编号、判据、可背、无修辞）≈ 50–60%
   - 人话（有主语、解释为什么、可以比喻但交代边界）≈ 40–50%
   - 明确禁止第三种"说明文腔"
3. **资源链接就地化**（新增 §7.5）：链接紧贴起作用的那句话，说明它补了什么，
   值得展开就展开 2–4 句；文末不堆参考列表。
4. **章节重编号**：旧 `01-列空间` / `02-法方程` / `03-三种最近` 变成弃用占位文件
   （内容已拆入新四章），并从 `kb.json` 移除引用。
5. 图谱新增 6 个节点（相容性判据、自由变量、零空间、仿射集、线性相关、正交投影）
   + 4 条关系，全部带 `explanation` / `assumptions` / `epistemic`。

**结构指标**（自动测）

```text
01-线性方程组  段落24 列表3 块9 折叠1 字数3607
02-最近点      段落20 列表4 块6 折叠1 字数2812
03-法方程      段落27 列表5 块6 折叠4 字数3829
04-三种最近    段落23 列表7 块4 折叠0 字数3182
```

段落数远多于列表项数 —— 说明是叙述而非提纲。

**校验器在这一轮抓到 3 处问题**（这就是它存在的价值）：
- `::: tip` 不在白名单 → 已改为 `::: note`
- 新增关系的 `assumptions` 为空 → 补上条件
- `coverage` 缺 `ch.04` → 补上

**未做**
- 语文导图与 ADS 课件尚未提炼（前者是"边没理由"的反面教材，后者与线代链条无关）
- 手写笔记的**内容**一律未使用，只提炼了结构写法

---

## 2026-11-12（上午）· 信息架构回顾：把样张放回全貌里

**触发**：用户认可 `preview/textbook-demo`，并提醒"这只是第一个功能的部分 demo"。

**发现的三个缺口**（都是"最新进展没回写到真源"）
1. 样张在任何文档里都不存在 —— 开发时无从得知它是验收标准。
2. **规格与样张冲突**：`UX_AND_FLOWS` §3 写"宽屏不用两栏正文"，而样张正是主栏+旁栏。
   照规格做会做出用户否决过的一维流。已改，并规定冲突时以样张为准。
3. 样张的版式规则（栏目系统、旁栏对齐、资源卡 `why`）不在生成契约里 ——
   手写的 HTML 和生成器之间没有桥。

**改了什么**
- 新增 `preview/README.md`：样张是什么、在 IA 里的位置、证明了什么 / 没证明什么、第三方许可
- 新增 `docs/REQUIREMENTS_TRACE.md`：用户全部需求 → 规格 → P0/P1/P2 → 任务 → 现状；开放决策 D-1（比赛版要不要一次真实生成）
- 新增 `docs/REFERENCES.md`：7 个参照站点实际抓取后的事实 + 借/不借
- `NOTE_GENERATION.md` 新增 §3.5 教材版式（栏目表、`^锚` / `@锚` / `[!res] s.id` 语法、资源卡硬要求）
- `SourceSpan` 新增 `text-fragment` 定位类型、`end`、`why`（schema + 校验器 + DOMAIN_MODEL，均为可选字段）
- `IMPLEMENTATION_PLAN` 新增 T1-0，T1 验收改为"与样张并排截图"；README / T0 任务说明指向样张与对照表

**验证**

```text
$ node scripts/verify-content.mjs
✓ 内容校验通过（节点 / 关系 / 引用完整性 / 讲义链接 / 资源来源 / 覆盖矩阵）
```

**未做**
- demo 讲义 md 尚未改写成 §3.5 语法（列为 T1-0）
- 参照站点 Thinki 只拿到 meta 描述（JS 应用）

---

## 2026-11-12（中午）· 教材范本写进 prompt；愿景原文落库；可编辑/批注入规格

**用户确认**
- `preview/` 的 demo 是学习人教版《生物学 必修2》的版式、语言、内容产出做出来的，要写进 prompt。
- demo 后期要可编辑、可批注、可高亮。
- 愿景长文需要固定在仓库里，作为需求的唯一原文 → 落库。
- D-1（动态生成）推迟到平台搭起来后。

**做了什么**
- 精读教材第 1 章（第 1、2 节 + 本章小结 + 复习与提高），全书栏目用目录核对 → 新增 `docs/TEXTBOOK_STYLE_ANALYSIS.md`（15 种栏目、9 条语言规律、内容产出规律、不照搬的部分，均带 PDF 页码）
- `NOTE_GENERATION.md` v2.1：§3.5 栏目表扩成完整 14 栏 + 章级小结；新增 §6.5 教材腔 L1–L9；R14–R17；
  §6 人称规则改为"'你'只出现在任务里"——**原规则允许正文说'你'，与样张（主栏'你'出现 0 次）和教材都冲突**
- `PRODUCT_SPEC.md` §3.7 编辑 / 高亮 / 批注；`DOMAIN_MODEL.md` 新实体 `Annotation`（sidecar 存储、TextQuote 锚定、失锚不丢）
- 新增 `docs/VISION.md`：愿景原文 + 用户补充 + 按日期追加区；README / AGENTS / T0 任务说明均指向它
- `REQUIREMENTS_TRACE.md` 新增 1.13–1.15；D-1 记为"用户决定推迟"

**验证**

```text
$ node scripts/verify-content.mjs
✓ 内容校验通过（节点 / 关系 / 引用完整性 / 讲义链接 / 资源来源 / 覆盖矩阵）
```

**未做**
- 教材 PDF 不进仓库（版权）；分析文档只引短句
- 未用 §6.5 回头逐条审 `content/demo` 的四章 md。粗筛（关键词计数，未区分是否在练习里）："你" 共 3 处，自评词（其实/关键/核心/很隐蔽/难点）共 8 处，`02-最近点.md` 最多（4 处）。逐条修正留作 T1-0 的一部分

---

## 2026-11-12（下午）· 仓库口吻统一

**用户要求**：仓库内容以项目团队口吻书写；不出现 AI 助手身份，不出现对开发工具下指令的对话语言。

**改了什么**
- `prompts/QODER_KICKOFF.md`（对话式指令）→ 改写为中性任务说明 `docs/TASK_T0.md`，原文件删除；README、package.json 引用同步
- `AGENTS.md` 改为"开发规范"口吻（文件名保留：通用约定，开发工具会自动读取）
- ARCHITECTURE / DECISIONS / DOMAIN_MODEL / ci.yml / preview README / REQUIREMENTS_TRACE / NOTE_GENERATION 中"由 X 实现/填写"类表述改为中性
- 本日志与 VISION 中的第一人称、AI 助手名称改为中性
- **保留**：比赛与工具的事实性表述（Qoder 大赛、Qoder Sites、评分项"Qoder 使用深度"、帖子"Qoder 开发过程"段）

---

## 2026-11-12（傍晚）· 旧讲义退役；样张嵌入知识库

**用户决定**：旧四章讲义（早于教材式规则）删除，避免误导；`content/` 与 `preview/` 二选一合并或嵌套。

**结构决定：嵌套。** 知识库是唯一单位；样张是讲义的**期望渲染结果**（golden file），放进所属知识库的 `rendered/`。
不合并的原因：HTML / 字体等渲染产物不属于"md + json、可被 Obsidian 打开"的知识库格式。

**改了什么**
- 删除 `notes/01–04*.md`、`preview/lecture.html`、`scripts/build-preview.mjs`、`scripts/to-callouts.mjs`（后两者只服务旧讲义）及 `package.json` 中对应命令
- 样张转写为唯一讲义 `notes/2.1-列空间中的最近点.md`（§3.5 语法），三张图拆为 `notes/figures/*.svg`；
  **补写了练习答案与思维训练参考思路**（样张没有），数值经 numpy 验算
- `preview/textbook-demo` → `content/demo/linear-algebra/rendered/`；MIT PDF → `resources/files/`
- `kb.json` 大纲改为 `ch.01`(planned) / `sec.2-1`(written) / `sec.2-2`(planned)
- `manifest.json`：新增 3 个 discovered 资源与 5 个片段级 span（时间戳 / 页码 / 文本锚 + 引文 + why），2 个原创讲义 span
- `graph.json`：7 个节点锚到新讲义；8 个节点（第 1 章与"三种最近"）保留、锚点置空；5 条关系的证据改指真实 span
- 校验器：教材栏目入白名单；planned 章节可无讲义；新增锚点 / 资源卡 / 图片 / 图谱落地检查；schema 同步
- 全仓库路径引用同步（13 个文件）；`content/README.md` 明确开放许可材料的例外

**验证**

```text
$ node scripts/verify-content.mjs
✓ 内容校验通过（节点 / 关系 / 引用完整性 / 讲义链接 / 资源来源 / 覆盖矩阵）
```

反向测试（临时副本中故意破坏 4 处）：4 处全部报错，退出码 1——新检查确实生效：

```text
· 旁栏块对齐到不存在的锚点 @p-nonexist
· s.l15-normal: 作为旁栏资源卡使用，但缺 why
· 资源卡引用不存在的 span s.bogus-span
· 引用的图片不存在 figures/missing.svg
```

**未做**
- 讲义 md 与样张已出现内容差（md 多了答案）；样张未同步，因为答案默认折叠、不影响版式验收
- `scripts/obsidian-snippets/cognitive-atlas.css` 仍只覆盖旧块类型，教材栏目在 Obsidian 中显示为默认 callout 样式

---

## 2026-11-12（晚）· 产品更名：知脉 · Vein

- **目标**：产品总名由 Cognitive Atlas 改为「知脉 · Vein」。
- **原因**：Cognitive Atlas 与神经科学领域已有的同名本体项目撞名，且与 04 板块英文名重复，介绍时自相嵌套。
- **实际改动**：README、PRODUCT_SPEC、CONTEST_SUBMISSION 帖子标题、REFERENCES 对比表、UX_AND_FLOWS 线框图、
  讲义样张页眉（index.html / src.html）、manifest 作者字段、.env.example、package.json `name`、Obsidian css 注释。
- **明确不改**：VISION.md 原文（只在第三部分追加说明）；本日志历史条目；GitHub 仓库地址；
  schema `$id` 与 `cognitive-atlas.css` 文件名（技术标识符，改动会断引用）。04 板块英文名仍为 Cognitive Atlas。

## 2026-11-15 · QoderJudge1 · 角色调整

- **目标**：给审查者增加收尾阶段职责；**明确不做**：本轮不改任何代码与内容。
- **用户原话**：「帖子我们肯定需要你的协助来完成制作。等网址和大部分功能完成之后我们肯定需要你的美工和审美加工优化以及页面优化。这个你可以提前写进handoff里你的职责里去。」
- **实际改动**：`HANDOFF.md` §1 角色表注明例外，新增「QoderJudge1 的收尾职责」小节（启动条件、作品帖协作、视觉打磨的边界）。
- **人工判断**：§1 原本规定审查者「不写业务代码」，页面优化与这条冲突。处理办法是给出有边界的例外：只改展示层、照常走分支和四道门、启动时间由用户宣布，避免和实现者同时改一批文件。

---

## 条目模板（之后照此追加）

```markdown
### YYYY-MM-DD · TASK-ID / 版本

- **目标**：本轮做什么；**明确不做**什么
- **开发输入**：本轮需求要点 / 开发会话记录路径（帖子"Qoder 开发过程"的素材）
- **实际改动**：文件与要点
- **人工判断**：对开发结果做了哪些修改、为什么
- **验证**：命令 / 用例 / 预期 / 实际 / 截图路径
- **剩余问题**：已知缺陷与下一步
```
