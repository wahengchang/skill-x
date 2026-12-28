# Action Pool — 執行動作池

依任務組合動作及選定的 Factors。涉及重構時先讀 [重構必經條件](../SKILL.md#重構必經條件)。比較方案、整理影響範圍或回報結果的格式見 [work-notes.md](../templates/work-notes.md)。單獨 impact 或 audit 時保持唯讀。

## impact — 影響分析

1. 取得使用者指定 PR、commit、branch 或 diff；先確認 repo 與目標版本。可用 `gh pr view <N> --json title,body,files`、`gh pr diff <N>` 或 `git diff --name-status <base>...<head>`。確認 PR 是提案、已合併或尚未落地，並比對目前工作樹。拿不到證據時說明限制，不假定已發生變更。
2. 優先提取舊名稱：搬移、刪除、改名的路徑與目錄、模組、符號、指令、環境變數、設定鍵、角色名稱。也辨識新增入口、未改名但責任或行為已變更的項目。
3. 以指定資產、現有入口與直接依賴為起點，用 `rg -n -F` 或掃描器搜尋舊名稱；按影響深度追蹤引用。使用者指定資產即使無命中也需檢視。新增模組沒有入口不一定有問題，只有實際使用需求才補。
4. 區分已確認受影響、疑似受影響、無關。記錄證據與原因；讀取必要引用內容辨識語意變更。Light 以直接依賴為主；Heavy 可擴展到整個相關資產系統，但不任意修改無關項目。

## audit — 檢查

讀取資產與其相關 references（不必全讀），依選定因素找出具體問題、證據、影響與可選修法。比較同類資產的觸發與責任；區分真實衝突、有意重複及歷史資料。單獨審查只回報；作為執行的一步則進入適當修改動作。

## create — 建立

確認目標、觸發、非目標、產出及現有同類資產。優先從 repo 找答案；僅在關鍵設計仍不確定時提問。可新增、擴充既有資產或合併，不為填模板而新增。讀取對應類型 reference；採用現有慣例或可選模板，驗證原生格式與必要入口。

## edit — 修改

針對已確認的目的或問題修改，保留有效能力及使用者既有改動。對變更段落及其關聯入口檢查選定因素；搜尋舊值與受影響指令，必要時接續 sync。

## restructure — 重構

按需求拆分、合併、搬移、改名或淘汰。執行前完整讀取 [拆分大文件](context-architecture/splitting.md)，先歸類、畫出分支，再動檔案。必要時標示歷史版本的用途，按 sync 檢查實際受影響的入口、角色及引用。

## sync — 同步

以已確認的變更為依據，搜尋舊路徑、名稱或指令及相關引用。涉及政策、原意或不明指向時依重構必經條件處理。同步後再次搜尋並判斷剩餘命中是否有用途，例如歷史記錄或範例。

## verify — 驗證所有實際變更

檢視變更差異、實際入口、格式、依賴、資訊保留及本次 Factors。重構依拆分文件的「驗證」做語意核對，若有自動目錄則重新產生並核對。具備工具及授權時執行受影響的工具測試與相依檢查，回報實際結果及各項驗證限制。

## 可選唯讀掃描工具

使用 [scan.py](../scripts/scan.py) 搜尋大量資產、檢查引用或產生自動目錄。下列佔位符換成實際路徑，可從任意工作目錄執行。需 Python 3.8+，無第三方 Python 依賴。

```sh
python3 <skill-dir>/scripts/scan.py inventory --root <repo>
python3 <skill-dir>/scripts/scan.py references --root <repo>
python3 <skill-dir>/scripts/scan.py check-paths --root <repo>
python3 <skill-dir>/scripts/scan.py impact --root <repo> --keyword 'src/old-api' --keyword 'OLD_ENV'
python3 <skill-dir>/scripts/scan.py catalog --entry <入口檔案>
python3 <skill-dir>/scripts/scan.py catalog --entry <入口檔案> --check
python3 <skill-dir>/scripts/scan.py catalog --entry <入口檔案> --diagnostics
```

`--json` 可輸出一般掃描命令的結構化結果；`--include-self` 可掃描本 Skill（一般掃描預設排除自身）。掃描器辨識常見文字資產、Markdown 行內連結與程式碼標記、TOML 內的明確檔案路徑。結果是查證線索，讀者與用途需從實際資產和載入行為確認。自然語言、動態路徑、完整 Markdown 語法與語意依賴需另查。無法解析的候選路徑分為 missing（明確相對連結）、uncertain（可能受執行目錄影響）或 ambiguous（多個可能目標）；只有 missing 使 `check-paths` 回傳 1。若工具不可用，使用原生搜尋及檔案讀取。

`catalog` 唯讀，沿引用列出入口目錄樹下可達的檔案，多處引用時取最淺位置。用途摘要使用純文字，生成的巢狀目錄不算導航。Git 工作樹內依原生忽略規則排除未追蹤的私人檔，查不到規則即停止；非 Git 目錄可獨立執行。`--diagnostics` 另印未由入口指向的候選檔案，供人工查證。

產生目錄時把 stdout 存到掃描範圍外的暫存檔。命令成功後檢查內容、目標路徑及既有檔案仍帶生成標記，再存成入口旁的 `INDEX.md` 並執行 `--check`。缺少目錄或內容不同時回傳 1。入口為 `INDEX.md` 或既有目錄缺少生成標記時，命令會拒絕。切勿直接用 shell 重導到 `INDEX.md`，因為 shell 會先截斷原檔。
