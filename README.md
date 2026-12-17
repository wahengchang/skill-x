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

Mini 上的 Orca bot 負責更新本機，並透過已配對的 Orca runtime 在 M2 安裝同一個 GitHub `main` 提交。GitHub Actions 使用 repo secret `ORCA_SKILL_SYNC_WEBHOOK_URL` 喚醒 bot。Orca 每五分鐘檢查兩台是否仍有版本待部署。

兩台各自把審查過的 `scripts/install.sh` 和 `scripts/sync-host.sh` 安裝到 `~/Library/Application Support/skill-x/bin/`，Mini 同時安裝 `scripts/sync.mjs`。首次取得全域部署授權後，在 Mini 從該目錄執行 `./sync-host.sh --run --adopt`。後續使用 `./sync-host.sh --run`。詳細部署結果記在 Mini 的 `~/Library/Application Support/skill-x/sync.log`。

已納管副本以 GitHub `main` 為準。公開清單和套件目錄同時移除的 skill 會從兩台解除安裝。會影響同步腳本本身的變更，請在審查後更新兩台的 `bin/` 副本。

## 授權

`crew-x` 隨附[原始 MIT 授權及署名](skills/crew-x/references/LICENSE.md)。其餘內容暫無額外授權聲明。
