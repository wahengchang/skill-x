# Roleplay — 多 Persona 實戰操作

```text
Default: 3 workers, 1 batch, 0 Judges

                  Controller defines scenarios
                               |
          +--------------------+--------------------+
          v                    v                    v
     W1 / Novice          W2 / Expert         W3 / Wildcard
     First-use task       Advanced task       Targeted scenario
          |                    |                    |
          +--------------------+--------------------+
                               v
                 Controller checks evidence
                               |
                               v
                   Original W1 writes report
                               |
                               v
                   Controller verifies report
```

讓不同 Persona 透過 Web／CLI／API 實際完成合理、有價值且有界的任務，用操作證據發現產品、文件或工作流程問題。Persona 是 AI 模擬身份，不等同真實人類受測者；不能以角色聊天或純文件評論代替實際操作。

流程：Scenario & Persona 設計 → 獨立操作 → all Join → W1 整合 → Controller 查驗。共同交接與額度依[協定](../protocol.md)，並聯／匯合／等待依[控制結構](../control-flow.md)。

## 團隊與預設參數

預設三名獨立 worker／session，由同一 Controller 派發；worker 不另派子代理，每人只寫自己的成果區。

| Worker | Persona | 任務定位 |
|---|---|---|
| W1 | Novice | 有合理背景但不熟悉產品，從正常入口完成首次有價值的工作；之後負責報告整合 |
| W2 | Expert | 熟悉領域，完成較複雜或跨步驟任務，難度符合授權與環境能力 |
| W3 | Wildcard | 依產品用途與已知風險動態選擇有區辨力的第三種使用者，記錄與另兩人的差異及理由 |

使用者指定 Persona 或人數時更新工作單，核對成本與額度。無法並行但能建立獨立 session 時可分批串聯；人數或能力不足就記缺口，不能冒充完成預設團隊。

預設一批場景操作、一次 W1 整合及 Controller 查驗；不自動新增 Judge、另一個 Controller、修復或再次走查，追加工作須已列入流程與額度。

## Scenario 設計（由 Controller 提案，工作單確認）

Controller 先讀產品介面、操作手冊與權限，為各 Persona 記錄情境契約；工作單核對依協定，不另索取例行簽核。

| 項目 | 必要內容 |
|---|---|
| Persona | 身份、經驗、目標、起始知識及可用權限；Wildcard 另附選擇理由 |
| Job to be done | 有用的任務、起始狀態、操作入口與可查證成功標準 |
| Environment | URL／CLI 版本／API endpoint、資料與帳號、容許操作、獨立寫入及證據位置 |
| Limits | 步驟／執行預算、工具、必要證據、禁止副作用、失敗與停止條件 |

各任務須能獨立執行且難度合理，不硬造失敗；Expert 不應擴張成另一個開發專案。

預設使用隔離測試／預覽環境，不修改產品 source。生產資料、付費服務、真實客戶、對外發布或其他不可逆副作用須有明確授權。工具、帳號、資料或權限缺失時，標記受影響任務 `blocked`／`not run`，其餘符合條件者可繼續；縮小驗收範圍須先確認並更新契約。

## 執行與交接

| 階段 | Owner | 交付 |
|---|---|---|
| Scenario & Persona | Controller | 各 Persona 的情境契約 |
| 操作 | 各 worker，獨立、可並聯 | 實際步驟、產物、問題及成功／受阻證據 |
| Join | Controller | 按控制結構核對各路成果、來源及版本，必要資料缺失不提前整合 |
| 整合 | W1 | 讀取各路成果路徑，整理共同／不同阻礙、復現方式、優先級與建議，區分觀察和推論 |
| 驗收 | Controller | 對照原定成功條件與操作證據，標明通過及未驗範圍 |

操作證據須能定位與重現：Web 記畫面及互動，CLI 記命令與輸出，API 記方法／路徑、非敏感回應與結果，均保留版本或環境資訊。報告不得包含憑證、個資或秘密，也不得捏造操作、回應、截圖、使用者心理或結果。

## Output Result

交付一份 **Roleplay Report**，保留各 worker 的原始紀錄：

1. **Scenario Matrix：** Persona、任務、介面、起點、成功標準、環境與權限。
2. **Task Outcomes：** 每人 `completed / partial / blocked / not run`、實際步驟、成果與證據。
3. **Findings：** 復現方式、期望與觀察結果、影響 Persona、嚴重程度、證據與限制；合併重複問題，保留體驗差異。
4. **Recommendations：** 改善、優先級與待決問題，標明未經操作驗證的建議。

預設至少三種 Persona 各有可查驗的執行或阻塞紀錄，W1 整合後交 Controller 驗收；只有達原定成功條件且證據齊備才算完整通過，未測試不算成功。Roleplay 交付操作結果與問題，不自動修復產品。
