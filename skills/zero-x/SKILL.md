---
name: zero-x
description: >-
  建立、優化或重新組織供 AI 使用的專案資產，包括 Skills、Agent Team 與 TOML 設定、AGENTS.md 及其他指令或 Context 入口、Docs 資訊架構。適用於新增資產、局部調整、全局整理，以及 PR、Refactor 或其他專案變更需要同步上述資產或入口時。不管理工程流程或撰寫 Docs 的專業知識內容。
---

# Zero X

讓 AI 能以較少的 Context 找到正確資訊、理解責任並完成任務，同時降低資產的維護成本。適應專案，不要求專案適應本 Skill。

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
- `depth`：light（局部、必要依賴）/ heavy（系統性探索、跨資產影響與重構）。
- `phase`：explore / build / maintain / mixed / unknown；只在階段影響設計時判斷，不以單一訊號推定。
- `actions`：從 impact / audit / create / edit / restructure / sync 選擇並組合；變更後須 verify。
- `factors`：本次真正影響設計的因素；可自行增減。
- `approach`：direct（直接設計）/ comparative（比較有實質差異的方案）。

優先自行決定。只有未能從專案證據解決、且會實質改變目標或範圍的問題，才向使用者確認；必要時進行逐題釐清（如可用的 `$grill-me`）。Heavy 不代表可任意修改無關資產；使用者指定的限制優先。

## Context 入口（按需載入）

以下路徑相對於本 Skill 的根目錄。不要一次讀取所有文件，也不要將參考內容全部複製到產出。

| 何時讀取 | 路徑 |
|---|---|
| 每次執行：選擇設計因素及驗證標準 | [references/design-factors.md](references/design-factors.md) |
| 需要具體影響分析、檢查、建立、修改、重構或同步 | [references/actions.md](references/actions.md) |
| 專案階段可能影響設計 | [references/project-phases.md](references/project-phases.md) |
| 涉及路徑、入口、知識分配、重複、載入或跨資產依賴 | [references/context-architecture.md](references/context-architecture.md) |
| 建立或修改 Skill | [references/skill-design.md](references/skill-design.md) |
| 設計 Agent Team、角色或設定 | [references/agent-team-design.md](references/agent-team-design.md) |
| 建立或修改 AGENTS.md 等指令入口 | [references/instruction-design.md](references/instruction-design.md) |
| 整理 Docs、目錄、索引、文件入口或重複性 | [references/docs-architecture.md](references/docs-architecture.md) |
| 需要比較方案、整理影響範圍或回報結果的簡潔格式 | [templates/work-notes.md](templates/work-notes.md)（可選） |
| 從零設計 Skill、指令入口或 Codex 角色，且需要起點 | [templates/skill-starter.md](templates/skill-starter.md)、[templates/instructions-starter.md](templates/instructions-starter.md)、[templates/agent.toml](templates/agent.toml)（擇一，可選） |
| Codex 特有的載入或角色設定 | [references/platforms/codex.md](references/platforms/codex.md) |
| 大量資產、路徑或變更搜尋 | [scripts/scan.py](scripts/scan.py)（可選，唯讀；用法見 actions） |

## 執行流程

僅要求審查或影響分析時保持唯讀；要求新增、調整、整理或同步時，完成修改與驗證。

1. **Ground — 理解現況。** 確定目標、讀取適用的本地指令，探索現有資產、實際路徑、載入機制及相關證據。若指定 PR 或 Refactor，閱讀相關差異與目前版本，區分提案與已落地狀態。先找入口、目錄及引用，再按需要展開，不預設掃讀全庫。涉及 PR 時優先搜尋舊名稱與失效入口。
2. **Decide — 選擇設計。** 判斷參數，選擇 Factors、Actions 及相應參考文件，確定應保留、修改與同步的資產。簡單任務直接設計；存在重大取捨才比較方案。遇到陌生平台或證據不足時，按需查閱官方規格、專案現況或可靠案例，不把外部研究設為固定步驟。
3. **Execute — 落實變更。** 按選定 Actions 實際建立、編輯、移動、拆分、合併或移除資產；同步必要入口及正反向引用。尊重現有慣例和使用者未完成的修改。刪除前確認依賴與獨有資訊。不額外建立無用途的規範、報告或資料夾。若缺乏寫入權限，交付可直接套用的檔案或 patch，並說明限制。
4. **Verify — 驗證結果。** 依本次 Factors 與目標檢查最終差異、路徑、受影響入口、指令及角色一致性；確認格式和平台支援（如適用），Docs 獨有內容沒有遺失，無關資產沒有被修改。需要時以新 Agent 的視角推演代表性任務。修正本次引入的問題；區分靜態驗證、推演與實際 runtime 測試。
5. **Finish — 回報結果。** 使用使用者的語言簡述實際完成的變更、路徑、重要決策、驗證及限制；必要時交代 Depth 與 Factors。不預設產出持久化報告。若僅要求 review 或 impact，保持唯讀。
