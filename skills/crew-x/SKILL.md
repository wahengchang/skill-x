---
name: crew-x
description: 規劃並協調 Arena、EXP、Spike、Roleplay 及明確呼叫的 Court 等多代理工作（或用戶自定義）；依現有授權自動建立有界工作單並直接派工，必要時才進 Gate。
---

# Crew X

根據使用者提出的任務，工作單建立後由 Controller 直接協調 worker 完成成果。這是跨模型 Codex、OMP、Claude、Opencode(第二模型) 的獨立工作方法。

## 協作方式

Crew X 由 worker 獨立產出，由 Controller 決定推進，兩者以工作單交接：

- **Controller** 只寫工作單、任務包、環境等控制材料與查驗紀錄，不代寫實質成果；查驗方式依所選模板：Arena 允許 Controller 按 rubric 評分選 base；EXP 僅核對交付完整性與 Session 來源；Court 由獨立評閱者逐次驗證評分，再由 Controller 決策或派整合者產出成果，詳見[模板索引](references/templates.md)。
- **worker** 必須是真實子代理或獨立 session，每個成果及整合階段均指定 worker owner，依工作單完成具體工作並交回 Controller，不能代替 Controller 查驗。沒有真正多代理能力時，明示限制並停止派工；不得由 Controller 扮演多個 worker、以普通多次回覆或合成紀錄冒充。
- **推進依據**是明確任務、既有授權、必要能力及有限額度；具備時自動建立工作單並派工。平台、專案、使用者授權、模型限制及 Plan Mode 始終有效，工作單不授予發布等外部操作權限。只有缺少不可推導的必要決定、需要新權限或重大成本／範圍／驗收變更時，受影響階段才進 Gate；其他具備前置條件且契約允許的工作可繼續。

## 工作流程

1. 查證與選型:
   核對目標、成果、依賴及讀取授權；自行查證，未驗證者列為未知。派工前讀取目標專案 `AGENTS.md` 及其指向的輔助模型政策。新 worker 優先採用主模型之外、彼此不同的底層模型；具體候選、角色配置、強度及退路依專案政策決定，不預設全員沿用主模型。讀[模板索引](references/templates.md)，只讀所選或真正候選模板的詳細文件。只有使用者明確指定 Court，或明確要求多個獨立 run 逐次驗證評分後產出成果時，才選用[Court 模板](references/templates/court.md)；各模板原有的查驗仍依其自身規則。自訂或組合流程列明階段、角色、交接及成果 owner，人數與交付依模板。
2. 設定輸出位置:
   選定已授權輸出位置；未指定 PATH 時用 `./draft_{slug}_{YYYY-MM-DD}/`，記錄絕對路徑與 worker 寫入分區。
3. 建立工作單:
   啟動及恢復前讀[派工與恢復協定](references/protocol.md)，依[完整工作單](references/protocol.md#完整工作單)記錄驗收、流程及有限額度，按所選[控制結構](references/control-flow.md)執行。Controller 維護 `task.md`、`state.json`；worker 只寫授權區域。
4. 揭露與派工:
   啟動前向使用者簡短揭露模板、角色及實際模型、寫入位置、採用的預設值、額度和資料限制，沿用既有授權直接派工。同一任務沿用各 worker session（審查／verify 首輪及模板另定的獨立 run 除外），新任務另建；派工內容須自包含，Court runner 依模板使用隔離任務包，前步成果以路徑交接，結果統一交回 Controller。
5. 查驗與推進:
   Controller 親讀成果與證據，依工作單、所選模板及剩餘額度查驗，記錄結果並決定下一步；修正交指定 worker，重試、修訂與停止依協定計數，不自行加輪。中斷依協定核對狀態、保留計數，從記錄位置恢復。
6. 驗收與交付:
   文件成果保留版本，source 修改保留差異與恢復證據。達工作單完整驗收才算完成；交付附成果與證據連結、通過範圍、未驗證事項及待決問題。
