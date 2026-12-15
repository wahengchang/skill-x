# Spike — 可行性／假設驗證

```text
Default: 2 workers, 1 experiment

 W1 sets hypothesis and evaluation criteria
                     |
                     v
 W2 runs the experiment and returns evidence
                     |
                     v
 W1 applies the original criteria
    (same worker, same session)
```

用有界小實驗、必要時最小 PoC，判斷技術可行性或可否證的主張。流程：W1 預先定義判準 → W2 試驗 → W1 依證據判定。

共同交接與[額度分類](../protocol.md#額度與計數)依[協定](../protocol.md)，串聯及 Gate 依[控制結構](../control-flow.md)。

| 階段 | Owner | 輸入 → 交付 |
|---|---|---|
| 試驗設計 | W1 | 工作單、假設與基線 → 可否證條件、測量方法、成功／失敗／不確定判準 |
| 驗證 | W2 | 已查驗設計與授權環境 → 原始證據、反例、環境及樣本限制 |
| 判定 | W1 | 設計及試驗成果路徑 → 按預先判準得出的結論、信心限制與下一步建議 |

交付假設、方法、原始證據及可重現結論。必要環境或證據缺失時停止相依步驟；只有 mock 時明示範圍，不能當作真實整合通過。

不利或意外結果也是證據，不能用重試洗掉，也不自動追加試驗。保存失敗等工具故障才屬重試；改方法、假設、樣本或判準屬內容修訂，按協定核對額度及必要變更。
