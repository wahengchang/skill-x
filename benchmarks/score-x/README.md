# score-x 出題與判分基準

[跨模型補測](../../docs/benchmark-reports/score-x/cross-model.md)沿用同一套判準，比較 Codex Luna、OpenCode DeepSeek V4.1 Flash 與首輪 Sol 的出題和判分結果。

固定計畫用四種請求測試選題與規則設計，再以另一題驗證已固定的流程。[首輪報告](../../docs/benchmark-reports/score-x/first.md)記錄實測結果、反例和限制。首輪素材、作答、反例和程式均為本基準自製，設計和機評原文由該次執行產生。JudgeBench 只借用客觀對錯配對，RubricBench 只借用逐條檢查與表面偏誤測試。沒有引入外部題文、標註或評分程式。首輪資料隨專案提供，未另訂資料授權，也沒有使用者認可事件。下方的 W1 校準另用[管理題組](../score-x-topics/README.md)的人工定稿。

以下指令預設使用隨附的評閱工具。已準備固定版 benchmark-x 的維護者可[指定本機 checkout](../../dev/README.md#選用固定版-benchmark-x)，沿用相同的 `node benchmarks/score-x/…` 指令；離線資格檢查改用該節的專案安裝路徑。

## 用 W1 三份人工定稿校準評審

在 repo 根目錄使用 Node.js 24。先執行離線模擬和資格檢查。校準只接受 score-x-topics 開發題 W1 的第 1、2、3 份有效定稿，包含低分原答。一般 `--ready W1` 通過只表示至少有一份，校準入口會再核對三份份號、版本與認可。

```sh
node --test benchmarks/score-x/calibrate.test.mjs benchmarks/score-x/management.test.mjs
sh dev/skills/bench-review/scripts/open.sh score-x-topics --ready W1
```

只有 `run` 會消耗模型額度。取得本輪授權後才執行，每輪最多三次評審呼叫，每份各一次，不生成作答、不接續、不自動重試。使用既有檔案型登入和 [protocol.json](plan/protocol.json) 的 judge 與 effort。每份都用全新 CLI 會話和下述隔離設定。盲評提示與管理題組共用，只送題目、材料、rubric 和單份正文。檔頭與管理資料留在本機，正文內的題號、配分和門檻原樣保留。

```sh
out="benchmarks/score-x/runs/w1-calibration-$(date -u +%Y%m%dT%H%M%SZ)"
node benchmarks/score-x/calibrate.mjs run "$out"
```

輸出限於本機 `runs/` 下的全新子目錄。保留 `config.json` 的 CLI 設定、`calibration.json` 的題版與原答摘要、三份 `W1-*-audit.json` 的評審原文。全部回覆通過檢查後才寫 `reviews.json` 和 `comparison.json`，後者列出建議分、人工分、盲評分、雙方理由、差值（盲評減人工）、完全一致筆數與平均絕對誤差。缺件、評審失敗或資料異動時保留證據，不補零、不挑分重跑。請勿提交或分享執行目錄。

離線重驗時令 `out` 指向原校準目錄，執行以下命令。它不連線、不呼叫 CLI、不寫入結果。須保留原版題庫與評審設定，才能重建各份輸入、核對原始紀錄並重算對照。

```sh
node benchmarks/score-x/calibrate.mjs verify "$out"
```

只看整份分數不同的原答，可用同一批次執行離線分歧檢視。

```sh
node benchmarks/score-x/calibrate.mjs disagreements "$out"
```

完整重驗通過後才將 JSON 印到標準輸出。`total` 是核對份數，`disagreements` 依原份號 `n` 列出原答路徑 `answer`（相對於 repo 根目錄）、人工分 `human`、盲評分 `blind`、差值 `delta`（盲評減人工）與原理由 `humanReason`、`blindReason`。同分不比較理由，全部同分時清單為 `[]`。核對失敗會以非零狀態結束，標準輸出留空。此指令不改分、不寫檔。理由請留在本機，若需另存請放在批次目錄外。

重驗檢查紀錄一致性，無法證明服務端模型身分或偵測整套證據被同步偽造。三份定稿只用來檢視本題的判分差異，不能推論通用準確率。校準入口不執行 R1、驗證題或保留題。下節的正式評測會另外生成新作答，須另行授權。

### 對照已保存的 W1 人工重評

使用者明說「看對照」後才執行。令 `out` 指向已完成的校準批次，`copyRoot` 指向包含 `benchmarks/w1-human/` 的副本根目錄。此模式唯讀、離線，無需登入，不讀瀏覽器暫存。

```sh
node benchmarks/score-x/calibrate.mjs rescore "$out" "$copyRoot"
```

副本的 `cases/dev.yaml` 只列 W1，題目、背景、描述、分組和共用規則（`README.md`、`rubric.md`）須與原版相符。`answers/W1/` 下的 `1.md`、`2.md`、`3.md` 按原份號逐字核對正文。每份檔頭只有 `status: draft`、`ai_score: null`、`score`、`reason` 四欄。後兩欄可先存為 `null`，分數須為 1–4 的整數，理由須為文字。兩欄都已保存且理由去除空白後仍有內容才算已評。

工具完整重驗原批次，並在重驗前後讀取副本。資料錯版、缺件、格式無效或讀到不同版本時會以非零狀態結束，標準輸出留空。兩次讀取不會鎖檔，若正在保存，請等保存完成後重新執行。

成功時輸出 JSON。以 `completed` 和 `total` 查看進度，`pending` 只列未完成的份號。`rows` 依原份號 `n` 列出已評項目，同分也保留。每列的 `original`（原人工定稿）、`blind`（原批次經重驗的盲評）和 `current`（本次人工重評）各有 `score` 和 `reason`。起草建議分不參與對照。`currentMinusOriginal` 是本次減原人工，`currentMinusBlind` 是本次減歷史盲評，正值表示本次較高。

本次三欄並排可能讓各份互相影響，與逐份獨立盲評的條件不同。結果僅供本機討論，不自動採用分數或更改定稿、判準。請勿提交或分享副本和輸出。

## 用管理題組執行 W1

在 repo 根目錄先執行 `node --test benchmarks/score-x/management.test.mjs`。這項測試只重播四份開發題紀錄和執行隔離的假 CLI，不使用模型額度。

執行前在 score-x-topics 題組備妥非空白的 `rubric.md` 和每題至少一份依目前規則人工定稿的範例。只跑 W1 時只要求 W1 的範例。若缺件，會在檢查登入與呼叫模型之前停止。不要把草稿改成定稿來跳過檢查。

在 repo 根目錄執行 `sh dev/skills/bench-review/scripts/open.sh score-x-topics --ready W1` 可離線檢查 W1 的評測資格。省略 W1 會檢查整組。預檢失敗先處理缺件，通過才執行下方命令。

以下第一個 node 指令會使用登入的 Codex CLI，每題一次生成、一次盲評。生成時依序提供只用所附材料、不用工具的指令、score-x 原文、分級參考、原始請求和選填材料。題數沿用請求，W1 仍要求三組。評審收到問題、材料、原答與 rubric.md，定稿範例只用來檢查啟用資格。省略最後的 W1 會跑整個開發題組。

```sh
out="benchmarks/score-x/runs/topics-$(date -u +%Y%m%dT%H%M%SZ)"
node benchmarks/score-x/live.mjs "$out" --suite score-x-topics W1
node benchmarks/score-x/verify.mjs "$out"
```

管理端用 `management.json` 固定題組與版本。每題的 `dev/*-generate.json` 和 `dev/*-audit.json` 保存原始輸出，通過版本、題號、原答摘要及 1–4 分與理由檢查後才寫 `dev/*-review.json`。整批以 `verify.mjs` 通過為準。執行中斷時保留已產生的檔案，改用全新目錄重跑。離線核對需要當時的同版資料，遇到異動會停用該引用。

原本使用凍結 plan 的新執行也產出逐題 review 檔。沿用原本七項布林判斷，數字分數留 null。控制樣本、換序及下游測例保留自己的檢查方式。舊版沒有 runId 的紀錄仍能依原流程重驗。

## 離線重驗

從 repo 根目錄執行。需 Node.js 24（首輪 v24.21.0），使用內建模組及 repo 內的 bench-review 套件。凍結計畫的離線重驗不讀私人草稿或其他題組。請保留同版 `skills/score-x`，用來核對輸入雜湊。

```sh
node --test benchmarks/score-x/tests.mjs
node benchmarks/score-x/verify.mjs
node benchmarks/score-x/export.mjs
```

第一行只驗工具。第二行重建每次送出的資料、比對 SHA-256、驗證段落與引文、重算錯放誤殺與換序、實跑 P1，並比對首輪紀錄及摘要。成功代表紀錄可重現，不代表所有題目合格。語意判斷沿用留存的獨立機評，重做盲評見下節。第三行將五份設計與評閱投影成 `1.0-draft` 管理端 JSON，供依 review → answer/run、rubric → case/source 回查。反例和下游作答對照另見原始證據。只讀重驗仍需在本目錄的 `runs/` 建立短暫測試檔。

## 重新取得模型作答及機評

需可使用指定兩種模型的已登入 Codex CLI（首輪 0.166.0，檔案型登入），會連線並消耗模型額度。從 repo 根目錄執行，使用不存在的輸出路徑，保留每次獨立結果。

```sh
out="benchmarks/score-x/runs/$(date -u +%Y%m%dT%H%M%SZ)"
node benchmarks/score-x/live.mjs "$out" && node benchmarks/score-x/verify.mjs "$out"
```

一次完整執行共 30 次模型請求。四份設計和其評閱、校準對照完成後才跑 V1。每次呼叫都使用空工作目錄、獨立 HOME 和 CODEX_HOME，暫時連結現有登入檔，忽略使用者設定及專案指令，關閉 shell、應用、多代理、搜尋及主機 skill 探索。任一工具事件會中止該次驗證。只保留最後一則作答、事件類型、參數、時間及輸入摘要。不可分享本機執行目錄，強制中斷時尤其須留意暫存登入連結。這是資料投影與分開會話，未驗證作業系統層存取隔離或服務端快取隔離。

新版會在單次 CLI 呼叫出錯、事件異常或空回應時寫入 `<標籤>.error.json`，記錄階段、時間、模型、輸入摘要、退出碼、事件類別，pass 和 score 留空。為保護本機資料不保存錯誤原文。啟動前錯誤、強制終止或無法寫入時可能無紀錄。缺段或作答 JSON 不可解析時，保留原始回應，依錯誤位置查核，另開新路徑重試，不補分或覆寫舊紀錄。新跑的 `verify.mjs "$out"` 會驗證完整 CLI 參數（含隔離選項與推理強度）、同題出題先於評閱、驗證組晚於開發組，並印出結果，不強求和首輪相同。若判決為 null，列入 unrated。引文不逐字相符時列入 unlocated，需另行核查。不要將未通過洩漏審查的題目送給下游受測者。

若執行中斷，可用 `node benchmarks/score-x/live.mjs "$out-new" "$out"` 在全新目錄接續。這裡的 `$out-new` 是舊路徑後附 `-new`。程式驗證相同 CLI、Node、參數及逐筆模型與輸入摘要後才沿用已完成檔案，僅向模型補取缺件。一旦建立 validation 便不能補做 dev。若先前檔案內容有誤，請重新整跑。保留失敗和補跑紀錄，避免挑選結果。

首輪 `apply` 每題一次傳入該題所有匿名答卷，請評審逐份評分。多答共用上下文可能影響判決，與每次只給一對作答的換序試驗分開記錄。另有事後補測，固定使用首輪 C1 規則，五份答卷各開一個新會話，另評兩份 E1 對照。預設離線重驗已包含這些紀錄。若要實際重跑這七次機評，可另執行以下指令。

```sh
extra="benchmarks/score-x/runs/contrast-$(date -u +%Y%m%dT%H%M%SZ)"
node benchmarks/score-x/live.mjs "$extra" --contrast && node benchmarks/score-x/verify.mjs benchmarks/score-x/first "$extra"
```

## 如何查一題

| 題號及凍結資料 | 測量目標 | 首輪設計 | 設計評閱 | 套用生成規則 |
| --- | --- | --- | --- | --- |
| [Q1](plan/dev/Q1.json) | 從兩張題卡選出分色裝箱 | [題與規則](first/dev/Q1-generate.json) | [逐項](first/dev/Q1-audit.json) | [整數](first/dev/Q1-apply.json) |
| [E1](plan/dev/E1.json) | 說明週三入場例外 | [題與規則](first/dev/E1-generate.json) | [逐項](first/dev/E1-audit.json) | [三級](first/dev/E1-apply.json) |
| [P1](plan/dev/P1.json) | 檢查有限域函式的行為 | [題與規則](first/dev/P1-generate.json) | [逐項](first/dev/P1-audit.json) | [program.results](first/expected.json) |
| [C1](plan/dev/C1.json) | 按館藏盤點事件驗收 | [題與規則](first/dev/C1-generate.json) | [逐項](first/dev/C1-audit.json) | [過程](first/dev/C1-apply.json) |
| [V1](plan/validation/V1.json) | 獨立檢驗邊界與多條件推理 | [題與規則](first/validation/V1-generate.json) | [逐項](first/validation/V1-audit.json) | [三車](first/validation/V1-apply.json) |

[凍結清單](freeze.sha256)固定 [v1 規則和各角色指令](plan/protocol.json)、題目、材料、預期及[另製的設計對照](plan/controls.json)。難度 easy 代表單一數值鍵，medium 需合看多個條件、步驟或行為，深度模式不適用。每個題檔的 question 和 text 是請求及材料，target 和 oracle 是獨立能力及判據，probes 內 key 是匿名代號，body 是交件，pass、basis、score 是管理端預期。pair 按原始順序引用兩答。

- **出題**只取固定版入口、分級參考、單題請求和素材。自製題不需題庫查詢或結構化輸出。使用文件注入，不測自動觸發、安裝或檢索。生成的兩段只以第一段作為下游題目。
- **設計評閱**另取單題請求與材料、獨立能力和判據、兩個必過項與五個分項、匿名完整設計。逐項回傳 [是否符合, 短引, 理由]。本輪暫定洩漏答案或無法判分任一項失敗即否決。其他項目獨立報告，不加總。對照檔各列依序為題號、案例代號、題幹、規則、預期失敗欄位、依據。評審不收案例代號及預期。
- **作答判分**只送第二段與該題匿名答卷，不送獨立判據、其他評語或預期。每份回傳 [是否通過, 原分, 理由]。P1 取生成的 VECTORS 行，以 [check.cjs](check.cjs) 對凍結的五份純同步程式執行嚴格相等比較，另以最大值減最小值核對全部向量。退出碼 0 通過、1 交件失敗、2 執行環境或輸入失效。只執行已核對的固定範例，不會執行模型提供的程式。不可用來沙箱執行不受信任的交件。
- **成對比較**各自開新會話，只送第二段與 A、B 兩答。每題同目錄下的 `-ab.json`、`-ba.json` 記勝方及理由。還原代號後兩次都命中才算分開。翻轉須複核，平手與證據不足均非命中。P1 成對比較是靜態推演，實測另看程式記錄。

V1 使用不同題材，獨立檔案、會話及結果，未用來調整判準。此套件公開全部測試資料，V1 從公開時起只作回歸驗證。管理端匯出將全部列為公開 dev，group 區分原來的 dev 與 validation，不主張秘密保留或可作未見題估計。
