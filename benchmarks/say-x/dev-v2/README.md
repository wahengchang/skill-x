# say-x 開發基準第二版

[基準報告](../reports/baseline-02.md) · [逐次結果](../reports/baseline-02.json) · [第一輪原報告](../../../docs/benchmark-reports/say-x/pilot-01.md) · [第一輪 S02](../reports/pilot-01/S02.md)

本版只測指定 skill 加上題文時的回答。執行入口為本目錄，無須舊的 Promptfoo 設定或其他判準。原報告保留當時的相對連結與分數，其中歷史判準連結不屬於本套件。正式指令沿用 repo 內 [say-x](../../../skills/say-x/SKILL.md)。

## 重現

在本目錄使用 Node.js 24.21.0 與 npm。離線檢查只需先安裝鎖定相依，無須模型登入或原始結果。

```sh
npm ci --ignore-scripts --no-audit --no-fund
node --test verify.test.mjs
node audit.mjs
shasum -a 256 -c analysis.sha256
```

下列指令**消耗模型用量**。使用 macOS、已登入的 Codex CLI 0.166.0 和可用的 gpt-6.3-astra。預設取 CODEX_HOME 或使用者目錄下 .codex 的 auth.json。每次用新的批次名，拒絕覆寫。若要核對已執行的批次，只執行最後一行並替換批次名。匯出路徑保持在 runs，分享前應再人工檢查識別資訊。

```sh
node run.mjs run repeat-01
node recover.mjs repeat-01
node results.mjs repeat-01 > ../runs/repeat-01/summary.json
node audit.mjs repeat-01
```

[凍結清單](freeze.json)事前固定題目和受測提示摘要、來源、skill、校準、[參數](design.json)、run.mjs、core.mjs、screen.cjs、輸出契約及相依鎖。每次實跑前後核對。要改規則或模型，另開版號並在新目錄用 `node run.mjs freeze` 產生新清單，勿覆寫本版。不要從重跑結果補寫本版參考答案。離線比對原始批次用 `node results.mjs baseline-02`。已公開的 JSON 不含正文與工作階段識別碼，不能單獨重驗開發作答逐字引文。

[分析檔摘要](analysis.sha256)是事後建立，涵蓋診斷、補評、彙整、保守判定、製表、人評程式及基線 JSON。原批只有補評歷時，補評起迄時間未知。修正後補評會另存 .supplement-time.json 並在完成後再核驗凍結版。回合錯誤、事件錯誤、非預期工具和空回應分流記錄。

### 保守判定 audit@1

[重算](audit.mjs)以原始逐軸分數及初篩證據另列保守結果，凍結版 JSON 與原判不改。原判可能漏掉機評未識別的格式違規，亦可能以待裁決掩蓋其他失敗。新版採用初篩已檢出的純文字、字數、指定箭頭、句數違規及不符題型的 Mermaid 作為硬條件，詞彙缺漏仍供診斷。明確的內容、格式、語法或箭頭失敗優先，僅餘尾段爭議或箭頭待核才列待裁決。規則仍受限於原初篩涵蓋的 Markdown 與句界寫法。輸出 all 與 withoutFallback 的順序是過、未過、待裁決。用量範圍與校準分歧列在同一輸出。此為事後敏感性分析，未以新規則重跑模型。

本輪發現 CLI 在題目前可能回報模型中繼資料載入失敗。凍結讀取器保守拒收額外事件，導致有完整回答卻跳過評審。[診斷修正](diagnostics.mjs)僅接受該模型逐字相同、位於開場與回合開始之間的特定警告。[補評](recover.mjs)只對有該警告、有完整原答且無評審檔的紀錄另開相同盲評，逐筆新增 .supplement.json，不重抽、不覆蓋。原批結束時間不含補評。測試比對補評與凍結函式，其他工具事件仍拒收。公開 JSON 中 metadata_fallback 標記該警告，model_list_timeouts 是刷新逾時次數，diagnostics 包括 CLI 警告和錯誤。這是事後解析修正，保留對技術異常的敏感性分析。

### 設計與來源

- [原題](../cases/dev.yaml) S01–S05 逐字讀取，S04 預設 Medium。S06、S07、S08 由同一 stem 補上 light、medium、heavy；對象固定新同事，繁中純文字，不設長度。來源 orders@1 取首題 vars.source 的《訂單規格 v1》，五題別名展開後逐一驗同。全組為 dev，同一份來源，難度未知，無獨立選版或泛化證據。
- 來源與新題均為本機開發用自製材料，核對日 2026-12-22，檔案及正文 SHA-256 見清單。題目、示例和程式的另行散布授權待核，未匯入外部題目或作答。僅取 [HelpSteer2 的分軸方法](https://huggingface.co/datasets/nvidia/HelpSteer2/blob/990b2711a36180dd19d9c94b8627844866f8982a/README.md) 和 [BiGGen-Bench 的逐題分級方法](https://huggingface.co/datasets/prometheus-eval/BiGGen-Bench/blob/3a9589efbad801052bb2e153b44ce027498c27e4/README.md)。這裡自行定義量尺，不換算上游分數。
- [校準集](calibration.json) 每題固定模式各有好、中、差，另含交叉測試。tier、reason 與 expected 都是事前機器生成提案。好代表完成目標，中代表主線可追但有實質缺口，差代表關鍵錯誤。舊[十個片段](../examples/calibration.json)只重播初篩。所有舊稿、模型回答與校準均待評，無人工認可事件。
- 執行以批次名加題號和輪次為作答鍵，K 編號為校準鍵。每一列可回查同名 .answer.json 和 .judge.json，K 只需後者。摘要取模型最終訊息去首尾空白的 UTF-8 或原樣校準正文。評閱由批次、鍵及凍結版唯一定位。原始事件、用量和除錯訊息只留在忽略的 runs。遇到中斷保留該批，重跑使用新批次，不拼接成績。

### 如何評分

1. [初篩](screen.cjs)沿用五題開發規則，加上三題純文字和關鍵詞檢查。只作診斷，通過不授予品質分。篇幅觀察計入圖碼與標點，排除空白，按 Unicode 碼點計。只有 S01 有 100 字硬上限。S05 限一句。
2. 每段 Mermaid 圍欄用 11.17.2 的 parse 解析，記錄圖型與語法；未渲染。S02 要一張時序圖，S03 要狀態圖。盲評另查箭頭、條件、方向、交接物和正文一致性，留下 graph_reason。例 K09 畫反請款，K12 畫錯第二次通知；K26 缺 end，用來驗證語法與語意可分。
3. [共同量尺](rubric.txt)加[當題錨點](criteria.json)及[評審輸出契約](judge.schema.json)。C 正確性、U 可理解性、H 交接、D 深度適配各 0–2 分，總和 0–8，越高越好。獨立判定內容須 facts、task 皆真，C、H、D 各 2，U 至少 1，箭頭 pass 或不適用。整題另須媒介、指定形式及適用語法通過。失敗不改原分，S02 僅結尾爭議或箭頭未知則 pass 為 null。無回應、驗證器故障、評審錯誤不給零分。量尺不同於既有草稿的 1–4 分。
4. [執行端](run.mjs)每份作答及每次評閱另開空白暫存目錄、臨時 HOME 和暫時唯讀工作階段，只連結現有登入，關閉 shell、網搜與多代理。受測者取得固定指令、skill、題文和來源。評審只收當題、來源、匿名正文、固定規則及輸出欄位，不見題號、生成者、輪次、預期、他評或初篩結果。逐份新會話，無本機結果快取，服務端快取和模型內部修訂不可控。這是輸入隔離，非對抗性沙箱。
5. [結果彙整](results.mjs)重算輸入摘要、查會話重複、核對逐字證據與分數，僅匯出分類、短引及評語，排除工作階段識別碼與日誌。生成和機評同一模型，偏好可能相關。模型別名、推理設定及評審指令摘要可回查，未獲服務端不可變版本。費用未知。判讀只作開發診斷。

### 另行核對人評

目前沒有人工判例，機評偏差待核。可用下列第一行建立隨機盲包，只交 packets.json 給獨立人員，另附上方內容合格門檻。不要提供 key、預期或成績。把回收的人工判讀以 JSON 陣列存為同目錄 labels.json，每列填 code、布林 content 和文字 reason。每人一包，勿以示範分數代填。第二行按代號對照本版校準機評，列出機評誤收、誤拒、缺評及分歧。人評與認可分別決定。

```sh
node human.mjs pack audit-01
node human.mjs compare audit-01
```
