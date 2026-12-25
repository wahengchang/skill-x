# 歷史評測報告

以下報告的原始版本取自 Skill-x [`68ad6d00`](https://github.com/wahengchang/skill-x/tree/68ad6d00fc8fd5ff91c2ab598cef4676bdc72329)。原評、事後複核和待裁決的標記沿用各報告記載。凍結清單、留存紀錄和重驗入口仍在原始相對路徑。

| 報告 | 原始文件及重驗證據 |
| --- | --- |
| [Say-x 第一輪試跑](say-x/pilot-01.md) | [原報告](https://github.com/wahengchang/skill-x/blob/68ad6d00fc8fd5ff91c2ab598cef4676bdc72329/benchmarks/say-x/reports/pilot-01.md)、[五題原回答](../../benchmarks/say-x/reports/pilot-01/)、[題目與判準](../../benchmarks/say-x/README.md) |
| [Say-x 開發基準](../../benchmarks/say-x/reports/baseline-02.md) | [逐次紀錄](../../benchmarks/say-x/reports/baseline-02.json)、[重驗入口](../../benchmarks/say-x/dev-v2/README.md)。舊驗證器按原路徑讀取兩份報告檔，摘要清單也核對 JSON。 |
| [Score-x 首輪](score-x/first.md) | [原報告](https://github.com/wahengchang/skill-x/blob/68ad6d00fc8fd5ff91c2ab598cef4676bdc72329/benchmarks/score-x/REPORT.md)、[首輪紀錄與摘要](../../benchmarks/score-x/first/)、[事後對照](../../benchmarks/score-x/contrast/)、[重驗入口](../../benchmarks/score-x/README.md#離線重驗) |
| [Score-x 跨模型補測](score-x/cross-model.md) | [原報告](https://github.com/wahengchang/skill-x/blob/68ad6d00fc8fd5ff91c2ab598cef4676bdc72329/benchmarks/score-x/cross-model/README.md)、[留存紀錄](../../benchmarks/score-x/cross-model/records.json)、[原摘要](../../benchmarks/score-x/cross-model/summary.json)、[重驗程式](../../benchmarks/score-x/cross-model/verify.mjs) |

Say-x 開發基準重驗需要在獨立暫存副本把 [凍結版 skill 原文](https://github.com/wahengchang/skill-x/blob/a527580b0ae07df6e1a27c06c9dae199da41ddc0/skills/say-x/SKILL.md) 放在 `skills/say-x/SKILL.md`，以[凍結清單](../../benchmarks/say-x/dev-v2/freeze.json)核對。公開資料可重驗留存評分。完整逐字批次維持未驗。

Score-x 重驗仍由 `benchmarks/score-x/` 讀取原題、原評及兩份凍結 skill 檔案（`skills/score-x/SKILL.md`、`skills/score-x/references/grading.md`）。首輪保留 C1 的兩筆誤拒及事後對照，跨模型補測保留 V1 的回歸結果。語意判讀沿用留存機評。
