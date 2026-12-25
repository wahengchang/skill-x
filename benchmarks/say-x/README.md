# say-x 試跑

先讀 [第一輪結果](../../docs/benchmark-reports/say-x/pilot-01.md)，再從下列檔案調整題目和判準。

| 想調整什麼 | 檔案 |
| --- | --- |
| 使用者怎麼問、模型拿到哪些資料 | [cases/dev.yaml](cases/dev.yaml) 的 `question` 與 `source`。五題共用第一題的訂單規格。 |
| 每題好、普通、差的答案與分數 | 改用貼近實際用法的 [say-x-modes](../say-x-modes/README.md)。依[維護者安裝步驟](../../dev/README.md#選用固定版-benchmark-x)裝好評閱工具後，用 `$bench-review 開啟 say-x-modes` 在網頁上修改。 |
| 怎樣算答得好 | [rubric.md](rubric.md) 的逐題必過條件 |
| 程式如何初篩 | [checks.cjs](checks.cjs) 與 [examples/calibration.json](examples/calibration.json) 的正反例 |
| 最後才用的獨立題目 | [cases/holdout.yaml](cases/holdout.yaml)，不在預設測試清單 |
| 執行設定及模型入口 | [promptfooconfig.yaml](promptfooconfig.yaml)、[codex.cjs](codex.cjs) |

日常可以直接說「`$promptfoo 重跑 say-x 的開發題，另存結果，逐題對照 pilot-01。`」先讓模型回答，再依判準讀答案。AI 起草的答案先標為草稿，只有使用者在網頁上定稿後才能作為評測依據。定稿且 4 分的是認可範本，不另存一份。私人資料放在本機 `private/`，原始結果放在 `runs/`，兩者都由 Git 忽略。

## 手動重跑

在此目錄使用 Node.js 24.15 以上的 24.x、npm 和已登入的 Codex CLI。第一行只用固定樣本測試評分程式。其餘指令會按需下載指定版本的 Promptfoo，並用本機 Codex 登入的服務逐題產生回答，會消耗模型用量。

```sh
node --test examples/calibration.test.cjs
mkdir -p runs
run=$(mktemp -d runs/run-XXXXXXXX)
PROMPTFOO_DISABLE_TELEMETRY=1 npx --yes promptfoo@0.128.0 eval \
  -c promptfooconfig.yaml --no-cache --no-share --no-write -j 1 \
  -o "$run/results.json"
```

每題在新的暫存目錄中使用唯讀、暫時性的 Codex 工作階段。程式將 repo 的 `skills/say-x/SKILL.md` 全文與當題資料直接送入模型，評測指令效果，未測試自動選取 skill 的行為。預設使用 Codex 預設模型，可用 `SAY_X_MODEL` 指定可用的模型。比較版本時請固定模型、題目和判準。若有錯誤，先看結果檔中的 `results.stats` 與逐題錯誤，再決定是否需要重跑。
