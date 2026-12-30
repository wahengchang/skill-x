# skill-x

可各自安裝的個人 skills，供 Codex 和 OpenCode 使用。

| Skill | 用途 |
| --- | --- |
| `ai-x` | 跨模型第二意見及反覆複審 |
| `crew-x` | 多代理工作規劃與協調 |
| `grill-me` | 逐輪追問並確認設計決策 |
| `say-x` | 整理寫給他人的訊息 |
| `score-x` | 為指定能力選題並設計逐題評分規則 |
| `zero-x` | 建立與整理 Skills、Agent 設定、指令入口及文件資訊架構 |

需要 Node.js 22.20 或更新版本。本機腳本使用 Skills CLI 1.11.0，[CLI 指令請見官方文件](https://github.com/vercel-labs/skills/blob/main/docs/commands.md)。

## 從本機 checkout 安裝

```sh
cd ~/projects/skill-x
git pull
./scripts/install.sh       # 安裝全部
./scripts/install.sh ai-x  # 安裝或更新單項
```

腳本會先查核所有選中 skills 的全域安裝位置。若有來源不明、手動修改或以符號連結部署的同名副本，先檢查腳本列出的路徑，並在確認後自行將副本備份至安裝目錄之外，再重跑。若 Skills CLI 的全域清單仍記錄其他安裝來源，請先檢查 `npx skills list -g` 並用原本的安裝方式處理。更新本 checkout 已安裝的副本前，腳本會列出路徑並要求確認。

## 從 GitHub 安裝

```sh
npx skills add wahengchang/skill-x -g -a codex opencode --skill '*' --copy
npx skills update -g ai-x
```

直接使用 CLI 前，若已有同名 skills，先核對安裝來源。每台機器的同一個 skill 使用一種更新方式。

## 兩台 Mac 自動同步

M2 桌面版的 `sync-helper` 每五分鐘檢查 GitHub `main`。兩台各自從 GitHub 取得相同提交，更新 `ai-x`、`crew-x`、`grill-me`、`say-x`。M2 睡眠時暫停調度，Mini 離線時等恢復後補同步。手動修改的副本會保留，等 Owner 決定如何處理。排程與安裝說明由 orca-bots 維護。

## 維護者評測工具

[開發用 skills 速查指南](dev/README.md)說明如何安裝 Promptfoo、GEPA，以及如何選用固定版本的完整盲評工具。一般安裝只包含上表六項。

[歷史評測報告](docs/benchmark-reports/README.md)收錄 Say-x 和 Score-x 的報告與離線重驗入口。[上游 skill 評估](docs/studies/poteto-how.md)比較 poteto/how 與現有 skills 的取捨。

## 授權

`crew-x` 隨附[原始 MIT 授權及署名](skills/crew-x/references/LICENSE.md)。開發工具的來源及授權見[速查指南](dev/README.md#上游來源)。其餘內容暫無額外授權聲明。
