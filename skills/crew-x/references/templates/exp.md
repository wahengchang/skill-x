# EXP — Independent Parallel Exploration（獨立平行探索）

```text
Default: 3 workers, 1 exploration each, 0 Judges

                        Same full brief
                               |
          +--------------------+--------------------+
          v                    v                    v
     W1 explores          W2 explores          W3 explores
      -> Report A          -> Report B          -> Report C
          |                    |                    |
          +--------------------+--------------------+
                               v
                   Controller checks receipt
                               |
                               v
                   Deliver A, B, and C as-is
```

讓 N 名獨立 worker 各探索完整問題，交付 N 份原始報告。流程：Frame → Fan out → Wait/Collect → Deliver。**收件只核對交付，不進行內容評審、合併、查漏、評分或選 winner。**

共同授權、交接、額度及恢復依[協定](../protocol.md)，並聯／等待依[控制結構](../control-flow.md)。

## 團隊與參數

- **人數：** 使用者指定優先，未指定採 N=3；每份報告須有對應的真實獨立 worker／session ID。
- **模型：** 依專案 `AGENTS.md` 政策及可用配置選擇，盡量使用不同底層模型。獲准使用同模型時仍須獨立 session，不能宣稱跨模型共識。
- **共同輸入：** 每人取得同版本的完整問題、需求、限制與原始材料，自己決定研究方向；預設不拆子領域，也不指定整合者。各有獨立輸出位置，不讀其他 worker 成果。
- **額度：** 每人預設一次探索、一份完整報告；只有已查證的工具故障才按協定重試，不為改良內容而追加修訂或複審。
- **並行限制：** 可建立 N 個獨立 session 但無法並行時，在不擴張授權、成本與交付要求下記錄分批串聯；能力不足須回報，不能假裝補齊。

## 執行與交接

| 階段 | Owner | 交付 |
|---|---|---|
| Frame | Controller | 共用 Brief、N、模型、額度及 N 個授權輸出位置；依協定建單後直接派工 |
| Fan out | W1 … WN | 每人探索全題，交一份報告／提案，附證據、未知及限制 |
| Wait/Collect | Controller | 等待所有已派 session 結束，核對回執、session 歸屬、檔案存在／可讀及最低交付內容；不修改報告 |
| Deliver | Controller | 分開呈現 N 份原始報告及各自 worker／模型／session／路徑，不統整、排序或推薦 |

全部 N 份齊備才完成。缺席、失敗、檔案不可讀或來源不明時，記錄未完成／partial／blocked 及缺口，不默默降低 N；恢復按協定保留成功成果與計數。

合併、挑選、審查或其他後處理須由使用者另行要求，另定流程與額度，不在 EXP 內自動追加。
