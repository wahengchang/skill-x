---
name: ai-x
hide: true
description: >-
  以不同 underlying model 的獨立 AI 提供第二意見，或執行直到證據收斂的跨模型共識審查；適用於
  code、diff、研究、分析、計畫、設計與其他交付成果。
---

# ai-x — Cross-model Review

先讀 [工作文件約定](references/work-documents.md)。ai-x 用於規劃／實作層的第二意見與修正複審；獨立的 PR review 由使用者手動或指令啟動，不自動串接，也不是 merge 關卡。

## 1. 模式選擇

支援：

### Light — Second Opinion

一次獨立審查。

適用於：

* 局部修改
* 低風險工作
* acceptance criteria 清楚
* 已有充分測試／驗證

### Heavy — Iterative Review

逐項 finding → Primary 查證／修正 → 原 Reviewer 複審。

適用於：

* 跨模組變更
* architecture / interface 改動
* state / concurrency / sequencing
* security / privacy / data integrity
* migration / compatibility
* failure handling
* 高成本或難以回復的決策

### Selection

使用者指定 `light` / `heavy` / `deep` 時直接遵從；`deep` 等同 `heavy`。

未指定時，先確認目前平台提供的決策工具或專案 adapter，再送出一次模式選擇請求。若已安裝 `jev-workflow`，可依該 skill 的 Jev Adapter 說明確認能力。沒有可用工具或 adapter 時，直接按下方風險條件選擇。請求內容如下：

**State 必須包含：**

* 原始要求
* 實際成果／diff
* change surface
* validation results
* known uncertainty

**Question：**

此交付適合一次 second opinion，還是需要 findings lifecycle 與複審？

**Choices：**

* `light`
* `heavy`

不得提供 skip。

若 Judge 不可用或結果無法解讀，依上述 risk criteria 決定：
有明確 high-risk signal → `heavy`；否則 → `light`。

記錄：

`mode_source: user | judge | fallback`

Judge 只決定 review depth，不判斷 correctness、finding closure 或 consensus。

---

## 2. Primary

Primary 必須先：

1. 完成原始工作
2. 執行合理的自行驗證
3. 提供原工作文件路徑及可定位成果／證據的 review packet；不重寫需求交接稿

Reviewer 不替 Primary 實作原始任務，也不承擔最終產品決策。

---

## 3. Reviewer Selection

Reviewer 預設必須使用與 Primary **不同的 underlying model family**。先讀目標專案根目錄 `AGENTS.md` 明示的輔助模型選用指引，再映射至當地可用 profile／模型 ID；沒有選模政策時依審查所需能力與已確認的可用配置選擇，不內建具體型號或候選清單。專案明確允許退到同品牌、不同模型時才採該退路，記錄原因，且至少是不同的實際底層模型；別名、推理強度或執行工具不同都不算。Primary 指受檢成果的實作者，不以協調者的模型代替。

專案指引決定候選、成本與強度偏好；不改 fresh context、唯讀邊界、必要證據或複審要求。

優先順序：

1. 使用者指定的不同模型
2. 專案配置的 reviewer / advisor
3. 其他可用且已確認的不同模型

不要隨機排序。

不得為了 ai-x 覆寫專案既有的 OMP model binding。

若無符合上述專案指引或預設家族限制的 Reviewer 可用：

`BLOCKED: review_unavailable`

記錄：

* Primary model
* Reviewer model 與推理強度
* 選模指引來源、選擇與退階理由（如有）
* mechanism

每個獨立審查任務的首輪由全新上下文的 Reviewer session 執行，不沿用實作或其他審查的 session。

後續 Heavy review 必須 resume 同一 Reviewer session。

---

## 4. Review Boundary

Reviewer：

* read-only
* 可讀 source、diff、tests、docs
* 可做非破壞性驗證
* 不修改 tracked product files
* 不 deploy / publish
* 不執行不可逆操作

Review packet 是來源與證據的索引，僅包含必要資料：

* 原工作文件的絕對路徑、必要總覽／依賴連結及文件版本或內容雜湊
* actual output / diff（包含本任務已提交、staged、未提交及新檔案）
* relevant source/context
* validation evidence
* known limitations

Reviewer 直接從原工作文件讀取要求、constraints 與 acceptance criteria，不以實作者摘要取代。若沒有工作文件，使用使用者的原始要求，不要求工程師另寫一份。跨環境存取依共用約定提供有來源標記的原文快照。

代理間的 review packet、findings 與修正回覆只用角色或中性代號，不揭露 Primary 或 Reviewer 的模型身分。實際模型 ID 由 Primary 記在 Reviewer 不可讀的紀錄中，不放在工作文件、`reviews/` 或 Reviewer 要讀的連結內，並向使用者揭露。送出前檢查原文件、快照、diff 及 commit metadata 有無代理身分資訊；若有，只提供可核對且僅隱去身分的匿名副本，原件與映射由 Primary 保留，Reviewer 只讀匿名副本。交接以原文與可定位的來源為準，導覽說明不得取代原文。

Findings 與修正回覆可另存於原 draft 的 `reviews/`；原工作文件仍是需求來源。

Packet completeness 使用 deterministic checklist。

不要使用 Judge 判斷 packet 是否完整。

---

# Light — Second Opinion

Reviewer 做一次 evidence-first review。

第一行必須是：

`SECOND_OPINION_CLEAN`

或：

`SECOND_OPINION_FINDINGS`

Reviewer 回覆不列模型身分；由 Primary 依 Reviewer Selection 記錄。

Finding 必須包含：

* location
* claim
* evidence
* impact
* minimal recommendation

必要時加入：

* failure scenario
* verification

Primary 查證 feedback 後自行決定是否修改。

Light 不建立 finding lifecycle，也不得輸出 `CONSENSUS_ACCEPTED`。

---

# Heavy — Iterative Review

Reviewer 第一輪只能輸出：

* `ACCEPT`
* `NEEDS_REVISION`
* `USER_DECISION_REQUIRED`
* `BLOCKED`

每個 finding 必須包含：

* stable ID：`F-001`…
* severity：`BLOCKER | HIGH | MEDIUM | LOW`
* claim
* evidence
* impact
* recommendation / verification

### Blocking

`BLOCKER` / `HIGH` 必須關閉。

`MEDIUM` / `LOW` 可接受，但 Primary 必須記錄：

* resolution
* 或 accepted-risk rationale

### Resolution Loop

Primary 對每個 finding：

1. 驗證 finding 是否成立
2. 套用成立的最小修正，或提出 evidence-backed rebuttal
3. 執行必要驗證
4. 只把未解 finding 交回原 Reviewer

Closure packet 包含：

* original finding
* Primary response
* changed diff / counter-evidence
* new validation result

Reviewer 逐項判斷：

* `CLOSED`
* `OPEN`
* `NEEDS_EVIDENCE`

不得因缺乏 evidence 而自行推定 closure。

Finding claim 修訂時沿用原 ID。

只有新 evidence / 新修改真正產生的新問題才建立新 ID。

---

## Completion

所有 `BLOCKER` / `HIGH` 關閉後，可以輸出：

`CONSENSUS_ACCEPTED`

它只代表：

> Primary 與獨立 Reviewer 已依此 protocol 關閉所有 blocking findings。

不得把它描述成成果必然正確。

剩餘分歧先對照既定規劃與使用者授權；Primary 可在任務內自行判斷，記錄理由，不因一般 product／UX／成本 trade-off 反覆要求批准。

只有毀滅性操作需要確認，或確實缺少無法自行取得的必要使用者資訊時，輸出 `USER_DECISION_REQUIRED`，列出具體問題、已知事實與選項。

若必要 evidence 無法取得：

`BLOCKED: evidence_unavailable`

若符合 Reviewer Selection 條件的 Reviewer 無法取得：

`BLOCKED: review_unavailable`

---

## Failure

Reviewer timeout、權限、工具或 session failure：

* 不重送可能仍在執行的 request
* 可修正輸出格式
* 確認原 session 已結束後，必要時依 Reviewer Selection 選替補，不繞過專案指引或預設家族限制

不得以 Primary 的內容冒充 Reviewer 結果。
