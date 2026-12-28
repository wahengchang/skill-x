# Action Pool — 執行動作池

依任務組合動作，使用選定 Factors。先出三個版本、整理影響範圍或回報結果時，格式見 [work-notes.md](../templates/work-notes.md)。搜尋大量資產、檢查引用或產生目錄時，用 [scan.py](../scripts/scan.py)，用法見本文最後一節。單獨 impact 或 audit（使用者僅要求檢查）保持唯讀；要求優化、建立或同步時應完成實際修改與驗證。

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

按需求拆分、合併、搬移、改名、淘汰。先確認獨有資訊、責任、依賴與替代入口；必要時保留歷史版本的用途標示。拆分時依 [拆分大文件](context-architecture/splitting.md) 先歸類、畫出分支，再動檔案。同步舊路徑、角色、引用及導航；不要求永遠保留舊入口。Docs 只調整資訊組織，不擅自改寫專業事實。避免覆蓋未經授權的變更，確認實際差異。

## sync — 同步

以已確認的變更為依據，搜尋舊路徑、名稱或指令及相關引用。決定應集中權威來源、保留短摘要或同步有意重複的指令。Docs 中涉及專業事實的變更交由負責人；可直接修正導航、引用與檔名等結構資訊。同步後再次搜尋並判斷剩餘命中是否有效（歷史記錄、範例等）。

## verify — 驗證所有實際變更

檢視變更差異、實際入口、格式、依賴、資訊保留及本次 Factors。有拆分時，另做 [拆分大文件](context-architecture/splitting.md) 的驗證，並重新產生目錄。若有權限與適當工具，執行與變更有關的 runtime 驗證；否則標記靜態檢查或推演。不得聲稱未做的測試已通過。

## 可選唯讀掃描工具

從任意工作目錄，將下列 `<skill-dir>` 和 `<repo>` 替換為實際路徑。需 Python 3.8+，無第三方依賴。

```sh
python3 <skill-dir>/scripts/scan.py inventory --root <repo>
python3 <skill-dir>/scripts/scan.py references --root <repo>
python3 <skill-dir>/scripts/scan.py check-paths --root <repo>
python3 <skill-dir>/scripts/scan.py impact --root <repo> --keyword 'src/old-api' --keyword 'OLD_ENV'
python3 <skill-dir>/scripts/scan.py catalog --entry <入口檔案>          # 印出攤平目錄，存成入口旁的 INDEX.md
python3 <skill-dir>/scripts/scan.py catalog --entry <入口檔案> --check  # 目錄過期時回傳 1
```

`--json` 可輸出結構化結果；`--include-self` 可掃描本 Skill（預設排除自身）。掃描器辨識常見文字資產、Markdown inline links 與程式碼標記、TOML 內的明確檔案路徑；以保守方式處理目錄引用。未覆蓋任意自然語言路徑、動態路徑、非標準設定、完整 Markdown 語法或語意依賴。無法解析的候選路徑分為 missing（明確相對連結）、uncertain（可能受執行目錄影響）或 ambiguous（存在多個可能目標）；只有 missing 使 check-paths 回傳 1。`catalog` 從入口沿引用列出同目錄下的全部檔案，被多處引用的只列在最淺的位置，沒有引用的另列一區；它不寫檔。結果不是刪除或修改的授權。若工具不可用，改用原生搜尋及檔案讀取。
