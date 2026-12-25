# 開發用 skills 速查指南

想看 AI 起草的答案、修改內容和分數，用 `$bench-review`。想知道改完有沒有退步，用 `$promptfoo`。已有可信的評分方法，想找出表現更好的寫法，用 `$gepa`。

第一次想看實際資料，可從 [say-x 試跑目錄](../benchmarks/say-x/README.md)或[五題結果](../docs/benchmark-reports/say-x/pilot-01.md)開始。

## 第一次使用

在 repo 根目錄執行一次 `./scripts/setup-dev-skills.sh`，再開啟此專案的新對話。腳本將 `$promptfoo` 和 `$gepa` 安裝到本機 `.agents/skills/`。遇到內容不同的同名副本會停止，先確認來源並備份、移走舊副本再重跑。

### 選用固定版 benchmark-x

有讀取權限的維護者可從已下載的 benchmark-x checkout 安裝專案內的 `$bench-review`。請向維護者取得 [安裝程式指定的版本](../scripts/benchmark-x.mjs)，確認 checkout 的 `git rev-parse HEAD` 相符。使用 Node.js 22.20 以上，在 Skill-x 根目錄執行下列命令，將範例路徑替換為該 checkout 的實際絕對路徑。

```sh
BENCHMARK_X_CHECKOUT="/path/to/benchmark-x" sh scripts/install-bench-review.sh
sh .agents/skills/bench-review/scripts/open.sh score-x-topics
```

也可在同一個命令前設定 `BENCHMARK_X_CHECKOUT` 並執行 `./scripts/setup-dev-skills.sh`，一次完成專案工具安裝。腳本以本機檔案安裝，重跑可沿用相同副本。若專案中已有不同版本，先確認來源、備份並移出 `.agents/skills/`，再重跑。以前安裝到使用者目錄的舊副本請自行確認來源，若它會優先被載入，先備份並移出 skills 搜尋路徑。現有題組和評閱資料可沿原路徑使用。

缺少來源、版本不符或無讀取權限時，請向維護者取得乾淨的固定版 checkout。[公開 Score-x 安裝與離線評分](../benchmarks/score-x/README.md)使用隨附模組，可直接執行。要指定 Score-x 使用固定版模組時，才在個別指令前加上 `BENCHMARK_X_CHECKOUT`。

由終端輸出的本機網址進入題組。選題後可在 ⋯ 選單隱藏原分數，填分數和理由後按 **Save**，再按 **Approve** 定稿。以下命令核對資料格式和 W1 的定稿資格。

```sh
sh .agents/skills/bench-review/scripts/open.sh score-x-topics --check
sh .agents/skills/bench-review/scripts/open.sh score-x-topics --ready W1
```

## 平常怎麼用

| 想做的事 | 在對話中輸入 |
| --- | --- |
| 設計測試 | `$promptfoo 幫 say-x 設計 light、medium、heavy 的測試，先不要跑模型。` |
| 起草一批答案和分數 | `$bench-review 起草 say-x-modes 的 L3，寫三份不同品質的答案。` |
| 在網頁上修改並定稿 | `$bench-review 開啟 say-x-modes` |
| 記住失敗案例 | `$promptfoo 上一題要求純文字卻回了 Mermaid，請加入回歸測試。` |
| 建立基準 | `$promptfoo 跑 say-x 目前的案例，記錄模型、設定和逐題結果作為基準。` |
| 改善指令 | `$gepa 依失敗案例縮短 say-x light 的回答，保留必要交接資訊，另存候選版本。` |
| 驗證改善 | `$promptfoo 用保留題比較原版和候選版，列出進步、退步和執行錯誤。` |

## 要先有好答案嗎？

不一定要有唯一的標準答案，但每題要說得出好壞的理由。用 `$bench-review` 時，理由就寫在每份答案的評語；用 `$promptfoo` 時寫成判準。像「純文字不得含 Mermaid」可用程式檢查。「解釋清楚」則可拆成「讀者能說出誰發起請求、交給誰、傳了什麼」。需要協助出題時可用 `$score-x`。

用 `$bench-review` 定稿的高分答案當正例、低分答案當反例，校準評分器，確認它能分辨兩者。再用開發題讓 GEPA 嘗試改善，把一部分題目留到選定候選版後才測。私人對話與原始輸出留在本機，收錄前先去識別化。

## 什麼時候需要裝工具？

- **整理題目、討論判準**只需要 skill 文件。
- **修訂答案的網頁**需要 Node.js 22.20 以上，不需要 npm 安裝、網路或 API key。
- **執行 Promptfoo** 需要相容的 Node.js、npm、Promptfoo CLI 和已設定的受測端。可用 `npx` 按需下載，詳見[環境檢查](skills/promptfoo/references/local-prerequisites.md)。測實際回答前要確認受測端有載入指定的 skill。模擬回答只能驗證測試流程。
- **執行 GEPA** 需要隔離的 Python 環境、相容的 `gepa` 套件、評分函式及產生候選版本的方法。先確認能從 `gepa.optimize_anything` 匯入 `OptimizeAnythingConfig`，先前驗證的 PyPI 0.1.4 缺少這個介面。詳見 [GEPA API](skills/gepa/references/api.md)。

三者都在本機手動觸發。使用遠端模型或評審時，資料會送到選定的服務，可能需要本機憑證並產生費用。載入 skill 本身不需要金鑰。

## 上游來源

| 本機名稱 | 固定版本 | 授權 |
| --- | --- | --- |
| `$promptfoo` | [promptfoo-evals](https://github.com/promptfoo/promptfoo/tree/f248b59b641d350a86b1776a40d4e01a9b8ec395/plugins/promptfoo/skills/promptfoo-evals) 與同版的 [local-prerequisites.md](https://github.com/promptfoo/promptfoo/blob/f248b59b641d350a86b1776a40d4e01a9b8ec395/plugins/promptfoo/skills/promptfoo-provider-setup/references/local-prerequisites.md) | [MIT](skills/promptfoo/LICENSE) |
| `$gepa` | [gepa-optimize-anything](https://github.com/gepa-ai/gepa/tree/a1c0d0339aaac1b547448c3b7f0aa7eab63ecc47/.claude/skills/gepa-optimize-anything) | [MIT](skills/gepa/LICENSE) |

本機 Score-x 評分模組隨附的 YAML 套件見[版本與授權](../benchmarks/score-x/lib/vendor/README.md)。完整盲評工具的授權告示隨固定版提供。

本專案保留上游操作說明，調整呼叫名稱、明確觸發設定與套件內引用，補入本地使用慣例。GEPA 省略 Claude 外掛清單以保留短名稱。Git 只追蹤 `SKILL.md.in` 模板，避免公開安裝時把開發工具也列入。
