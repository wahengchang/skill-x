# Codex — 平台專屬參考

僅在目標 runtime 為 Codex 時讀取。以下為待依安裝版本與專案確認的常見慣例，不是通用規格。

- 專案 Skills：檢查實際 discovery 位置，例如 `.agents/skills/`；確認 SKILL.md metadata 和觸發方式。已有原生 discovery 時不需要再在 AGENTS.md 複製完整 Skill 清單；若需要明示必用條件則提供精簡入口。
- 自訂 Agents：檢查 `.codex/agents/`、`.codex/config.toml`、已安裝版本及官方文件。常見角色 TOML 使用 `name`、`description`、`developer_instructions`；不要假定每個欄位都受目標版本支援。可參考 [agent.toml](../../templates/agent.toml)。角色指令不能取代 runtime 的實際權限限制。
- AGENTS.md：確認根目錄與工作目錄之間的載入、巢狀範圍、override 與長度限制。不要假定所有子目錄文件同時載入，也不要把 Markdown 連結視為自動載入。
- 設定可用 TOML parser 做語法驗證，但語法有效不代表 runtime 可用。若 Python 版本支援，可用 `tomllib`；必要時依安裝版本實測。

官方查閱入口（遇到版本差異時查當前文件）：
- https://developers.openai.com/codex/
- https://developers.openai.com/api/docs/guides/tools-skills

若無法核實平台欄位或行為，保留既有有效設定，標明未驗證，不猜測新欄位。
