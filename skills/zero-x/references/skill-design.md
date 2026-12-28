# Skill Design — 技能設計

## 設計與執行

- 先釐清 Skill 的觸發情境、預期結果、能力範圍及非目標。檢查已有 Skills 是否覆蓋相同能力，判斷應新增、擴充、合併還是拆分。
- 依目標平台的真實規格建立 metadata、名稱、描述及目錄；目標為 Codex 時讀 [platforms/codex.md](platforms/codex.md)。描述應讓 AI 知道何時使用及何時不適用；不要用含糊或過廣的描述搶占其他 Skills 的任務。
- 核心指令以目的與行動為主，包含必要的決策條件、執行方式、產出及完成判準；避免大量背景敘述或逐步描述 AI 已能完成的通用操作。
- 根據使用情境決定是否拆分 references、templates、scripts 或其他資產。常駐核心保留執行控制；細節與專門知識按需讀取。拆分方式見 [拆分大文件](context-architecture/splitting.md)。只有重複格式或實際工具需求才引入模板或腳本。
- 需要 AI 讀取的附屬檔案應由所屬分支說明入口及用途。對未確認的檔案，依 [讀者與未確認檔案](docs-architecture.md#讀者與未確認檔案) 查證。從零建立且需要起點時，可用 [skill-starter.md](../templates/skill-starter.md)。
- 修改現有 Skill 時，對照原始目的、當前專案行為、相關入口及其他 Skills；保留仍然有效的能力，移除已過時或衝突的內容。

## 驗證方向

按需求選擇 Factors，檢查 metadata 與目標平台相容性、引用是否可解析，以及代表性正向、邊界與不適用情境。確認 executing skill 能落實修改或交付實際產出，而非只提出分析。需要依賴工具時，區分工具可用、未驗證與不可用的情形。
