---
name: zero-x
description: >-
  建立、優化或重新組織供 AI 使用的專案資產，包括 Skills、Agent Team 與 TOML 設定、AGENTS.md 及其他指令或 Context 入口、Docs 資訊架構。適用於新增資產、局部調整、全局整理，以及 PR、Refactor 或其他專案變更需要同步上述資產或入口時。不管理工程流程或撰寫 Docs 的專業知識內容。
---

# Zero X

讓 AI 能以較少的 Context 找到正確資訊、理解責任並完成任務，也讓人找得到、改得動，出錯時查得出是哪一條造成的。適應專案，不要求專案適應本 Skill。

本 Skill 執行次數少、影響大，執行時以正確為先，不為節省時間或 Context 略過必要的讀取、比較與驗證。產出的資產會被反覆讀取，仍須精簡。

## 管理範圍

| 資產 | 管理內容 |
|---|---|
| Skills | 目的、觸發、能力、指令、工作方法、結構與重疊 |
| Agent Team / Config | 團隊設計、角色、責任、協作、指令、Context 與有效設定 |
| AGENTS.md 等入口 | 指令、作用範圍、優先順序、路徑與 Context Routing |
| Docs | 資訊架構、目錄、命名、入口、權威來源、重複與可發現性 |

可獨立管理任何一類，亦可組合處理。不要求四類資產全部存在。Docs 的專業內容不在管理範圍內；整理時保留原意及獨有資訊，實質錯誤或知識缺口交由相關負責者處理。不管理應用程式實作、工程流程、Git 政策、CI/CD 或測試策略；可查閱程式碼與 PR 作為證據。

## 自適應執行參數

根據需求自行判斷，不必要求使用者逐一設定，也不必建立參數檔。

- `intent`：create / evolve / reorganize / review（僅要求審查或影響分析時採用 review）。
- `targets`：指定資產及必要的關聯資產。
- `depth`：light（局部、必要依賴）/ heavy（系統性探索、跨資產影響與重構）。拆分或重構預設 heavy。
- `phase`：explore / build / maintain / mixed / unknown；只在階段影響設計時判斷，不以單一訊號推定。
- `actions`：從 impact / audit / create / edit / restructure / sync 選擇並組合；變更後須 verify。
- `factors`：本次真正影響設計的因素；可自行增減。
- `approach`：direct（直接設計，預設）/ comparative（提出 2–3 種方案，條件見 Decide）。

優先自行決定。只有未能從專案證據解決、且會實質改變目標或範圍的問題，才向使用者確認；必要時進行逐題釐清（如可用的 `$grill-me`）。Heavy 不代表可任意修改無關資產；使用者指定的限制優先。

## Context 入口（逐層載入）

這裡列常用入口及觸發條件。更深的參考、模板與工具由各分支按需指出。找不到該讀哪份時才查 [INDEX.md](INDEX.md)。路徑以所在文件為基準。完整讀取選定的文件；適用性不明時先讀相關分支及例外，查證後仍會影響判斷才詢問。涉及重構的入口和捷徑須先通過下列條件。

| 何時讀取 | 路徑 |
|---|---|
| 每次執行：選擇設計因素及驗證標準 | [references/design-factors.md](references/design-factors.md) |
| 需要具體影響分析、檢查、建立、修改、重構或同步，或要掃描大量資產 | [references/actions.md](references/actions.md) |
| 拆分過大的文件、合併、分層或重構內容；涉及路徑、入口、知識分配、重複、載入或跨資產依賴 | [references/context-architecture.md](references/context-architecture.md) |
| 建立或修改 Skill | [references/skill-design.md](references/skill-design.md) |
| 設計 Agent Team、角色或設定 | [references/agent-team-design.md](references/agent-team-design.md) |
| 建立或修改 AGENTS.md 等指令入口 | [references/instruction-design.md](references/instruction-design.md) |
| 整理 Docs、目錄、索引、文件入口或重複性 | [references/docs-architecture.md](references/docs-architecture.md) |

## 重構必經條件

1. 拆分或重構前完整閱讀目標文件。確認各規則的政策來源、適用條件、例外、獨有資訊、權限及受影響的入口和依賴。移除前也要確認替代入口及資訊去向。
2. 保留原意，不擅改專業事實或超出授權。文字相同也要有共同政策來源、連動修改的證據才合併。可能引入矛盾、改變原意或指向不明時，先補讀查證；仍不能確認就停在受影響步驟，先討論再改。
3. 既有衝突查不清時，保留原文、來源與原閱讀路徑，暫緩相關合併並集中列為待裁決，繼續其餘工作。待裁決項不算通過。指向明確的純技術路徑同步可在授權內直接做並回報。

從類型參考、目錄或捷徑進入也適用。執行前完整讀取 [執行動作](references/actions.md) 及其指出的適用細節。

## 執行流程

僅要求審查或影響分析時保持唯讀。要求新增、調整、整理或同步時，依重構必經條件及 Decide 完成可執行的修改與驗證。

1. **Ground — 理解現況。** 確定目標、讀取適用的本地指令，探索現有資產、實際路徑、載入機制及相關證據。若指定 PR 或 Refactor，閱讀相關差異與目前版本，區分提案與已落地狀態。先找入口、目錄及引用，再按需展開。涉及 PR 時優先搜尋舊名稱與失效入口。
2. **Decide — 選擇設計。** 判斷參數，選擇 Factors、Actions 及參考文件。預設直接設計。三項**同時成立**才給 2–3 種方案：有兩種以上真正不同且可行的拆法；專案證據無法判斷哪個較好；選錯難以復原，例如要搬動大量檔案或改變他人引用的入口。每版只給不同拆分角度的結構草圖，格式見 actions。標明推薦後等待使用者選擇，選定前不動檔案。陌生平台或證據不足時，按需查閱官方規格、專案現況或可靠案例。
3. **Execute — 落實變更。** 按選定 Actions 執行並同步必要入口及正反向引用。局部修改時若發現檔案過大或入口攤平，只提醒。尊重現有慣例和使用者未完成的修改，達到目標即停。若缺乏寫入權限，交付可直接套用的檔案或 patch，並說明限制。
4. **Verify — 驗證結果。** 依本次 Factors 與目標核對差異、資訊完整性、指令及角色一致性、實際路徑與平台支援。重構預設由當前 Agent 做語意核對，細項及獨立 Agent 的選用條件見拆分文件的「驗證」。修正本次引入的問題，區分語意核對、推演及實際工具測試。
5. **Finish — 回報結果。** 使用使用者的語言簡述實際完成的變更、路徑、重要決策、驗證及限制；必要時交代 Depth 與 Factors。不預設產出持久化報告。若僅要求 review 或 impact，保持唯讀。
