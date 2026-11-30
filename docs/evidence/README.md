# 验收截图

浏览器验收脚本（`scripts/e2e-*.mjs`）把截图写进本目录。每跑一次都会重写，所以截图不进 Git（`.gitignore` 排除了本目录的 `*.png`），只有这份说明入库。

各版本验收时的截图按版本打包，挂在 GitHub Release 上：

| 版本 | 对应 | 截图包 |
|---|---|---|
| `v-contest` | 比赛提交版（2026-11-29） | [evidence-v-contest.zip](https://github.com/Thalya4138/Knowledge_Vein_Qoder_Update/releases/tag/v-contest) |
| `v-1130` | 本机 agent 外挂任务版（2026-11-30） | [evidence-v-1130.zip](https://github.com/Thalya4138/Knowledge_Vein_Qoder_Update/releases/tag/v-1130) |

zip 里的路径是 `docs/evidence/<文件名>.png`，在仓库根目录解压即可。`DEVELOPMENT_LOG.md`、`HANDOFF.md`、`DECISIONS.md` 里提到的截图文件名，都能在对应版本的包里找到，或在本地重跑对应脚本生成。

发新版本时：跑完验收脚本，把本目录打成 `evidence-<版本>.zip`，挂到同名 tag 的 Release 上，并在上表加一行。
