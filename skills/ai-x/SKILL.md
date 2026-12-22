---
name: ai-x
hide: true
description: 由不同底層模型提供一次獨立意見或反覆複審，適用於程式碼、diff、研究、分析、計畫、設計等成果。
---

# ai-x 跨模型審查

先讀[工作文件約定](references/work-documents.md)。獨立 PR 審查由使用者另行啟動，不自動串接，也不作為合併條件。

## 角色

- **Primary** 是受檢成果的實作者，負責完成工作、自行驗證、查證意見與修正。
- **Reviewer** 唯讀審查原始碼、變更、測試與文件，可做非破壞性驗證。不得代為實作、決定產品方向、部署、發布或執行不可逆操作。

## 審查模式

使用者指定 `light`、`heavy` 或 `deep` 時直接採用，`deep` 等同 `heavy`。未指定時由 Primary 依風險選擇：

- **Heavy**：跨模組、架構或介面變更，涉及狀態、並行、時序、安全、隱私、資料完整性、遷移、相容性、故障處理，或其他高成本、難以回復的決策。
- **Light**：其餘情況，尤其是範圍小、驗收明確且驗證充分的工作。

## 派工

先讀目標專案根目錄 `AGENTS.md` 的選模指引，核對可用模型、成本與推理強度。沒有指引時依審查需求選擇。不得覆寫專案既有的模型綁定。

- Reviewer 預設須與 Primary 使用不同模型家族。若另有協調者，仍以實作者的模型為準。
- 僅在專案明確允許時，才可退至同品牌的不同底層模型。只換別名、推理強度或工具不算。
- 在合格且可用的候選中，依序採用使用者指定的模型、專案配置的 reviewer／advisor、其他符合需求的模型。

Primary 私下記錄雙方實際模型 ID、Reviewer 推理強度、選模指引來源、選用或退階理由及派工方式，並向使用者揭露實際模型。

Primary 完成自行驗證與下列交接檢查後，透過 orchestration 為每項獨立審查啟動全新上下文的 Reviewer session。

## 交接

Primary 逐項核對並提供必要材料：

- 原工作文件的絕對路徑、版本或內容雜湊，以及必要的總覽與依賴連結。沒有工作文件時直接提供使用者原始要求。
- 實際成果與完整變更，涵蓋本任務已提交、已暫存、未暫存及新增的檔案。
- 相關來源、可定位的驗證證據與已知限制。

Reviewer 直接核對原始要求、限制與驗收條件。跨環境無法讀取時依工作文件約定提供原文快照，不以摘要代替。
問題與回覆可另存於原 draft 的 `reviews/`。

代理間只用角色或中性代號。送出前檢查文件、快照、diff、提交資訊及連結。若含模型身分，只提供可核對且僅隱去身分的副本。
原件與模型映射由 Primary 保管，Reviewer 不得存取模型映射或含身分的原件。

## Light｜一次審查

Reviewer 依證據審查一次，回覆第一行使用下列其中一項：

- `SECOND_OPINION_CLEAN`：未發現問題。
- `SECOND_OPINION_FINDINGS`：逐項列出位置、問題、證據、影響與最小修改建議，必要時補上失敗情境與驗證方式。

Primary 查證後自行決定是否修改。Light 不追蹤問題至關閉，也不輸出 `CONSENSUS_ACCEPTED`。

## Heavy｜逐項複審

Reviewer 首輪判定限 `ACCEPT`、`NEEDS_REVISION`、`USER_DECISION_REQUIRED` 或 `BLOCKED`。

每項問題須列出固定 ID（如 `F-001`）、嚴重程度、具體主張、證據、影響及建議或驗證方式。
修訂同一問題時沿用原 ID，只有新證據或修改揭露新問題時才新增 ID。

1. Primary 逐項查證，做最小必要修正或提出反證，並執行驗證。
2. 透過 orchestration 續用原 Reviewer session，只交回未解問題，附原問題、回覆、修改差異或反證，以及最新驗證結果。
3. Reviewer 逐項判定 `CLOSED`、`OPEN` 或 `NEEDS_EVIDENCE`。證據不足不得關閉。
4. 重複查證與複審，直到符合下列條件或遇到阻礙。

- `BLOCKER`、`HIGH` 必須由 Reviewer 確認關閉。
- `MEDIUM`、`LOW` 由 Primary 記錄處理結果或接受風險的理由。

符合上述條件後可輸出 `CONSENSUS_ACCEPTED`，表示雙方已關閉所有阻斷問題，不保證成果完全正確。

## 例外

一般分歧由 Primary 依既定規劃與授權決定並記錄理由。遇到以下情況時回報：

- `USER_DECISION_REQUIRED`：僅限破壞性操作需確認，或缺少無法自行取得的必要使用者資訊。列出問題、已知事實與選項。
- `BLOCKED: evidence_unavailable`：無法取得必要證據。
- `BLOCKED: review_unavailable`：無法取得合格 Reviewer。

遇到逾時、權限、工具或 session 故障時，先核對執行狀態，不重送可能仍在執行的請求。
可修正回覆格式。確認原 session 已結束後，必要時依原選模規則替換 Reviewer。不得以 Primary 的內容冒充獨立審查結果。
