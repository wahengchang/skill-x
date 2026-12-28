# Instruction Design — AGENTS.md 與等效入口

## 設計與執行

- 先確認目標工具如何發現、載入及合併指令，包括工作目錄、巢狀作用範圍、優先順序與任何長度限制。不同平台不得假設行為相同；目標為 Codex 時讀 [platforms/codex.md](platforms/codex.md)。
- 將必要、持續有效、能影響行動的指令放在適當範圍。避免把 AGENTS.md 變成專案百科或大量操作手冊。
- 對任務相關知識及能力提供具體路徑、識別名稱與讀取條件。若需要 AI 主動讀檔，指令應直接說明，而非只放連結。入口變大時的拆分方式見 [拆分大文件](context-architecture/splitting.md)。
- 檢查上層與下層指令、Skills、Agent Config 是否重複或衝突。必要重複應短且有明確權威來源；局部規則不要任意提升為全局規則。
- 避免在每個入口重複完整 Docs 或角色設計，也不要只為了分層新增 AGENTS.md。遵循專案實際載入機制。從零建立且需要起點時，可用 [instructions-starter.md](../templates/instructions-starter.md)。

## 驗證方向

以不同作用範圍的代表性任務檢查應讀的指令、適用條件、路徑與衝突；確認新入口可發現、舊入口未失效。僅有 Markdown 連結或語法正確，不能證明 Agent 已經實際載入。
