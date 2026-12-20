# Arena（競賽式提案）

```text
Default: 2 candidate workers + 0-1 Judge

                 Controller sets brief and rubric
                                 |
           +---------------------+---------------------+
           v                     v                     v
      W1 proposes           W2 proposes           W3 proposes
                                                   (optional)
           |                     |                     |
           +---------------------+---------------------+
                                 v
                         Freeze candidates
                                 |
                +----------------+----------------+
                v                                 v
        Controller scores              J1 scores all candidates
                                             (if enabled)
                |                                 |
                +----------------+----------------+
                                 v
                       Controller picks base
                                 |
                 Original winner grafts if enabled
                    and within the revision budget
                                 |
                       Controller verifies
```

適用於比較獨立方案、選 base 並整合優點，交付可驗證的成果。流程：Frame → Fan out → all 匯合 → Cross-judge → Pick → Graft → Verify。

預設 W1、W2 各提一份候選；Controller 評選，獲選 base 的原 worker 整合。Judge 是獨立唯讀評審，啟用條件見 Phase C。工作單、交接、[額度與計數](../protocol.md#額度與計數)依[協定](../protocol.md)，並聯與匯合依[控制結構](../control-flow.md)。

**方法級引用：** 其他 skill 可只引用指定 Phase，沿用呼叫者的協調者、角色、授權與額度，不重開 Crew-X 訪談、工作單或第二個 Controller。完整任務依主 skill 建單並啟動。

## Phase A：Frame（框定）

1. 定義共同任務、交付物及驗收約束；所有候選取得同版本的任務與打底資料。
2. Controller 依驗收條件建立 **3–6 條可逐條評分的 rubric**，列出可觀察結果、依據及不可違反的約束。Rubric 只供評選，不給候選。
   工作單同時記錄 Graft 的「必需整合」與「可選嫁接」、各自啟用條件，以及修訂為 0 時 Verify 的對象。
3. 選 runner：先讀專案根目錄 `AGENTS.md` 的選模政策，核對實際可用 profile／模型 ID；無政策時依任務與可用配置選擇，不內建型號。候選盡量不同模型家族；生成型任務可依工作單允許同模型獨立生成。預設兩位候選，增加人數先核對授權及額度，超出時依協定處理。
4. 為每位候選指定互不覆蓋的授權輸出路徑；必要時使用隔離 worktree，不共寫成果。

## Phase B：Fan out（展開）

由目前協調者平行派出真正獨立的候選 session，保存可查證 ID。每人只取得共同任務、打底資料、自己的輸出路徑及簡短 rationale 要求（考慮與放棄的替代方案）；**不得讀其他候選或 rubric**，也不另派角色。交接依協定返回 Controller。

平台須能派發、讀回及等待多個 session，才能宣稱平行候選。缺席如實記錄；只剩一份時可按 rubric 驗收，但不能宣稱多方共識。

## Phase C：Cross-judge（交叉評審）

核對 Fan out 隔離（候選不得互讀，rubric 不提供給候選）。查證各候選完成或缺席且成果版本固定後，若與各候選的模型獨立性符合專案政策，實際 session 能力、授權及額度均足，即派一名唯讀 Judge（不修改候選）。僅政策允許時可退至同品牌不同底層模型。Judge 可與 Controller 並行閱讀，不與候選生成並行。

條件不足時記錄原因，由 Controller 評選；若契約或上層 workflow 指定 Judge 必需，則停止相依階段。

評選者循各候選來源路徑查驗成果。若無法依同一 rubric 比較，不選 base，退回 Frame 重訂共同任務、交付規格與 rubric，額度不重置。可比時逐條評分，列明具體不變量、驗收門檻、可追溯證據及取捨（含放棄的方案），缺證標未驗證，推薦 base 與可嫁接部分。

## Phase D：Pick（選 Base）

Controller 完整讀取每份候選，按 rubric 評分並記錄證據；有 Judge 時獨立比較雙方判斷，分歧先查證，不以投票或品牌決定。

優先選擇易維護、可擴充且不破壞不變量的 base；勢均力敵時偏好清楚邊界與較小 API。Controller 可評分、選 base 及記錄決策，實質稿件與實作仍由 worker 負責；涉及新授權或重大變更依協定處理。

## Phase E：Graft（嫁接）

Controller 列出落選方案值得採用的一兩項優點、來源及取捨理由，將 base、評分結果與嫁接清單交給**獲選 base 的原 worker session**，作為唯一整合 owner。整合須維持單一心智模型，不機械拼貼。

候選收斂時不強制嫁接；差異大到無法按原 rubric 比較時回 Frame。整合、重跑與修訂均按原額度計數，不因回到前階段而重置。有可嫁接項但修訂為 0 時：若工作單已將該嫁接列為可選，記錄未嫁接項、理由、剩餘額度與解除條件後，才可進 Verify 核對原 base；若屬必需整合而需改既有內容，依啟動核對處理，評選後才發現者停止受影響步驟。首次合成若改動既有 base 內容，仍按內容修訂扣額；不因新步驟或新版本免費。

## Phase F：Verify（驗證）

Controller 核對合成成果及可重現證據；要求實跑的項目須有實際結果。僅在可選嫁接實際略過時，才只核對原 base 原版，且須工作單允許無嫁接並滿足完整原驗收才可完成，並在交付註明未嫁接；不取代另行必需的合成成果。漏採既有約束時，在剩餘額度內交原 winner 修正；問題定義不足、重大分歧、缺證據或超限時，按協定停止相依步驟或處理變更。

## 交付

保留候選、rubric、Judge 結論或未派原因、逐條評分、base 選擇、嫁接來源與取捨、缺席／收斂情況，以及 winner 成果和驗證證據；行政交付依協定。
