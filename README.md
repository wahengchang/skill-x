# skill-x

可各自安裝的個人 skills，供 Codex 和 OpenCode 使用。

| Skill | 用途 |
| --- | --- |
| `ai-x` | 跨模型第二意見及反覆複審 |
| `crew-x` | 多代理工作規劃與協調 |
| `grill-me` | 逐輪追問並確認設計決策 |
| `say-x` | 整理寫給他人的訊息 |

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

## macOS 自動同步

由 M2 編輯並推送至 GitHub `main`。在每台要同步的 Mac 上，從這個 repo 執行：

```sh
./scripts/skill-sync-bot.sh --prepare
./scripts/skill-sync-bot.sh --enable
```

若要接管之前手動安裝、內容與 repo 一致的四個 skills，首次可用 `--prepare --adopt-legacy`。確認過的舊副本會移到 `~/.agents/skill-x-backups/`。來源不同或內容有修改時，部署會停止並保留既有檔案。

`skill-sync-bot` 登入時及每 10 分鐘檢查 GitHub。它從專用 checkout 安裝，已成功部署的提交記在 `~/Library/Application Support/skill-sync-bot/deployed`，日誌在 `~/Library/Logs/skill-sync-bot/`。啟用後，這四個 skills 由排程管理。遇到錯誤可查看 `errors.log`。

回退已部署的變更時，在 GitHub `main` 提交 revert；兩台會自動套用。

## 授權

`crew-x` 隨附[原始 MIT 授權及署名](skills/crew-x/references/LICENSE.md)。其餘內容暫無額外授權聲明。
