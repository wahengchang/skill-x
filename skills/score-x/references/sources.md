# 公開題與評分速查表

先決定要看哪種證據，再按題號回查。下列列號從 0 起算，文字檔行號從 1 起算。連結指向資料卡、題檔或評分程式。**直接用**限原題原判法且須符合條款，**需改編**表示換語言、產物或判法後要另記變更，**只借方法**不取原題。授權待核時只留索引，程式授權不涵蓋未確認的題材、附件或模型輸出。查核日為 2026-12-22。

| 要測的能力 | 先看 | 需自製的部分 |
| --- | --- | --- |
| say-x 解說、深度和圖文一致 | HelpSteer3 人評、BiGGen 多模型、MermaidSeqBench | 同一繁中規格的三種深度、比較與決策、圖文矛盾反例 |
| score-x 選題與評分 | RubricBench 檢驗判準、JudgeBench 對錯、IFEval 驗格式 | 需求不明時追問、題目與評審段隔離、待核與改編標示 |
| zero-x 專案維護 | AGENTbench 下游測試、ContextBench 找檔、CoDocBench 同步 | 可重置小專案、斷鏈、TOML、跨檔引用、事實保留與唯讀檢查 |
| crew-x 協作 | MAST 失敗標記、MARBLE 過程、WorFBench 依賴圖 | 額度與重試、檔案權責、角色隔離、中斷恢復與副作用對帳 |

## 找同題多答、分數與評語

以下例題均為英文。讀現成標註只需資料檢視器。重跑模型評審另需固定模型、提示與服務。對題先比輸入與判準，對回答再比內容或識別碼。不要把參考解、判準文字或模型評語當成人寫的評語。

| 題源與定位 | 答案和評分證據 | 使用限制 |
| --- | --- | --- |
| [HelpSteer3][h3]，Python 修正解說，`preference/train` 與 `feedback/train` 各列 0 | `context` 配 `response1/2`。人評 `overall_preference` 為 −3 至 +3，負值偏第一份。在同一個 `individual_preference[]` 物件內取該人的 `score`、`reasoning` 與兩答的 `feedback1`、`feedback2`。無標準解。 | 需改編，資料 CC BY 4.0。feedback 表另行彙整，題答相同也不保證人員相同，勿按順序配評語。 |
| [HelpSteer2][h2]，`default/train` 列 0、1，C# 簡介 | 同一 `prompt` 兩份 `response`。人評 0–4，依序看 helpfulness、correctness、coherence、complexity、verbosity。資料卡稱各軸越高越好。本索引以後兩軸看知識深度與細節量，不當品質分。 | 需改編，資料 CC BY 4.0。主表無逐項理由，另檔 `preference/preference.jsonl.gz` 才有人寫偏好說明。 |
| [BiGGen-Bench-Results][bg] 與[原題][bb]，`grounding_demo_vs_instruction_0`，指示與示例衝突 | `human_eval`、`llm_as_a_judge` 各列 0。依 `id` 找同題，`uuid` 識別作答。`reference_answer` 是參考，`response` 是模型回答。`score_rubric` 1–5，`human_score` 的 −1 無人分，`*_feedback` 是機評。 | 只借方法。原題 CC BY-SA 4.0，卡片限評測、勿訓練。結果集授權待核。 |
| [Prometheus Feedback-Collection][fc]，`default/train` 列 0，同理回應 | `orig_instruction`、`orig_reference_answer` 與 `orig_response` 分開。`orig_criteria` 和五級描述對照 `orig_score`（例 3）及 `orig_feedback`，屬合成機評。 | 需改編，資料 CC BY 4.0。逐題確認是否五級齊全。成對示例見 [Preference-Collection][pc] 同切分列 0，`orig_score_A/B` 為 2、5，`orig_preference=B`。 |
| [MermaidSeqBench][me]，`train` 列 0，文件安全上傳時序圖 | `input_prompt` → Mermaid。`expected_output` 是經人工核閱的參考圖。[六項機評][me-y]各 0–1，含語法、純圖碼、邏輯、完整性、啟用區間和錯誤狀態，需 [Python 與模型端點][me-c]。 | 需改編，資料與程式各 Apache-2.0。無現成多答，另評正文一致性。 |

## 檢驗評分器與判準

| 題源與定位（英文） | 如何核對 | 使用限制 |
| --- | --- | --- |
| [RubricBench][ru]，`case_id=rubric_eval_1`，缺少待加型別的程式 | 先看 `instruction`，再以判準判 `response_a/b`。`rubrics` 是專家條件，非評語。[Python 計分][ru-c]對 `label` 算命中率，0=A、1=B。 | 只借方法。程式 MIT，混合題源授權待核。 |
| [JudgeBench][ju]，`default/gpt` 列 0，`original_id=1420`，法律選擇題 | 同模型兩答 `response_A/B`，比評審選擇與客觀 `label=A>B`。可手核，重跑需評審。沒有逐級分數或人評理由。 | 只借方法。資料卡 MIT，原題與程式授權待核。 |
| [RewardBench 2][rw]，`test` 的 `Factuality`、`id=0` | `prompt` 配 `chosen` 一答及 `rejected` 三答。以獎勵模型評分，正答須高於每份負答。此子集由多模型評審標註。 | 只借方法。資料庫 ODC-BY，模型條款另核。`Ties` 另計。 |

## 選原題、標準答案或驗證器

依難度可找「估計困難」寫作、「原標 Medium」編程，或「免程式」的繁中單選與多步算術。下列測試均為靜態查核，未執行上游容器或評審。

| 任務、語言與定位 | 輸入、參考與判分 | 環境與限制 |
| --- | --- | --- |
| [WritingBench][wb]，估計困難，英文，Finance & Business → Market Analysis，`index=104` | 社群團購市場報告，`query` 配 `checklist` 五項，無附答。[評分器][wb-eval]按 index 配 response，每項機評 1–10 並給 reason。 | 需[評審服務][wb-score]。只借方法，程式 Apache-2.0，題材待核。 |
| [SkillsBench][sb]，Software Engineering → 原標 Medium，英文，[v1.1][sb-release] 的 [data-to-d3][sb-d3]、[parallel-tfidf-search][sb-tfidf] | D3 網頁或平行搜尋程式。參考解在各自 `oracle/solve.sh`。[網頁測試][sb-d3-test]及[搜尋測試][sb-tfidf-test]以 pytest 結果寫 1 或 0。 | Docker、BenchFlow `>=0.6.3,<0.7`。[Ubuntu 24.04、Chromium][sb-d3-env] 或 [Python 3.12][sb-tfidf-env]、8 CPU。只借方法，程式 Apache-2.0，題包素材待核。 |
| [GSM8K][gsm]，英文，test 第 1 行，鴨蛋每日收入 | `question` 配單一 `answer`。免程式核對[末行數值][gsm-format]，推導另評。 | 需改編。需改繁中時保留數量、幣別和時間單位。[資料][gsmcard]與[程式][gsm-license]均為 MIT，保留著作權與許可聲明。 |
| [OpenTWBench sample][tw]，原生繁中，`default/test` 的 `paper_id=111010-508-03`、`q_no=13` | 初等會計審計法規，給 `question` 和 A–D。免程式比對 `answer`，無解析。 | 單選可直接用作本機核對，解說需改編。[資料卡][tw-card] Apache-2.0，原試題再散布待核。 |
| [GDPval][gdp]，英文，[train][gdp-version] 的 `task_id=cecac8f9-8203-4ebd-ad49-54436a8c4171` | Black Friday 八週計畫與簡報。`prompt`、`reference_file_urls` 是輸入，`deliverable_file_urls` 是參考。按 `rubric_json` 核對權重與 required，非實得分。 | 需讀寫 PDF。可人工逐項核對，機評流程待核。只借方法，資料與附件授權待核。 |
| [IFEval][ifeval]，英文，`key=1005`，履歷至少 12 個佔位符 | `instruction_id_list` 與 `kwargs` 是限制，無標準解。[Python 驗證器][ifeval-score]配 prompt、response，strict 看所有可驗條件是否通過。 | 需改編，內容品質另評。採 [GitHub 原檔][iferoot]，資料 CC BY 4.0、程式 Apache-2.0。[HF 版][ifehf]另標 Apache-2.0。 |
| [Skill2Env][s2e]，英文，standard，[task_blog-calendar_ft8z3gex/1][s2e-task] | 修復編輯日曆，交 4 JSON、1 Markdown。[test.sh][s2e-test] 呼叫 [verify.py][s2e-v]，五項各 0/1，先過夾具與保護測試。[rubric][s2e-rubric] 另列必做和禁做。 | Harbor 容器。只借方法，產生器 Apache-2.0，題包與夾具待核。 |
| [SpreadsheetBench 2][ssb-doc]，英文，[Verified ZIP][ssb-zip] 的 `Template/dataset.json`、`id=01_03` | 零息債券表。`instruction` 與 `spreadsheet_path` 給受測者。同引擎重算後與 `golden_response_path` 比 `answer_position` 指定格。 | 需 XLSX 重算引擎。只借方法，[資料卡][ssb-card] MIT，工作簿權利與程式待核。 |

## 查專案資產與協作過程

以下是英文案例，均只借方法。程式測試、參考修補檔和過程訊號各有用途，不能單靠其中一項判斷整個專案或協作流程。

| 能力與定位 | 可用證據與量尺 | 依賴及限制 |
| --- | --- | --- |
| [AGENTbench][ag]，train 的 `ansible_ansible-83217` | `problem_description` 配 `base_sha`，`clean_pr_patch` 是參考。比較不同上下文下測試通過率與成本。 | [Docker 與測試框架][ag-c] MIT，PR 與測試素材待核。 |
| [ContextBench][ct]，train 的 `SWE-Bench-Verified__python__maintenance__bugfix__8adb3e00` | `problem_statement` 配 `base_commit`。軌跡對人工 `gold_context` 的檔案與行段算精確率、召回率。 | [Python、原庫與軌跡][ct-c]，程式 Apache-2.0，資料待核。 |
| [CoDocBench][co]，train 列 0，`oceanex.fetch_orders` | `version_data` 內前後程式與 docstring，對 `diff_code`、`diff_docstring`。[論文][co-p]用編輯距離辨別版本。 | 需配對文字與距離計算。資料與腳本授權待核，無跨目錄驗收。 |
| [MAST-Data][ma]，human_labelled/train 首筆，Round 1、AppWorld、Test-C、trace_id 0 | `trace` 對 `annotations` 三人布林判定。四輪依序 18、17、17、14 項。全量檔 `mast_annotation` 為機評，null 為缺值。 | 可人工讀軌跡，勿跨輪合併編碼。資料 CC BY 4.0，軌跡上游待核。 |
| [MARBLE][mb]，research 的 `task_id=1`，協作研究提案 | `task`、`agents`、`relationships` 是配置。執行產生 planning_scores、communication_scores（機評 1–5）與里程碑。[−1 表示未取得評分][mbengine]，查紀錄區分無溝通內容、停用或呼叫失敗。[解析失敗可能回填 3][mb-c]。 | 需模型、場景環境與執行紀錄。程式 MIT，場景資料待核。 |
| [WorFBench][wo]，test 的 `alfworld_196` | `conversations` 的 assistant 段是參考流程，`target=graph` 只標型別。[程式][wo-c]比節點與順序，計 precision、recall、F1。 | Python、NetworkX、句向量模型。資料 Apache-2.0、程式 MIT，上游場景另核。 |

[Inspect Evals][inspect] 和 [Harbor Hub][harbor] 供找更多候選。另選時重新核對版本、題目與使用限制。

[h3]: https://huggingface.co/datasets/nvidia/HelpSteer3/blob/f6d145777bcbde96137596340fab89793acd1031/README.md
[h2]: https://huggingface.co/datasets/nvidia/HelpSteer2/blob/990b2711a36180dd19d9c94b8627844866f8982a/README.md
[bg]: https://huggingface.co/datasets/prometheus-eval/BiGGen-Bench-Results/blob/f34b56e0b3e5ce86687796c319c4fbc06f5e7b7e/README.md
[bb]: https://huggingface.co/datasets/prometheus-eval/BiGGen-Bench/blob/3a9589efbad801052bb2e153b44ce027498c27e4/README.md
[fc]: https://huggingface.co/datasets/prometheus-eval/Feedback-Collection/blob/22a339f961c40b07261bea44ec10849c7440b75f/README.md
[pc]: https://huggingface.co/datasets/prometheus-eval/Preference-Collection/blob/b408d139e6a22b5a2fc8cc9be8fd85436c292b2d/README.md
[me]: https://huggingface.co/datasets/ibm-research/MermaidSeqBench/blob/c1547591b9f95b3b7a9a5041dfce88185429ce33/README.md
[me-y]: https://github.com/IBM/MermaidSeqBench-Eval/blob/ee51a45d286136d58b526f36dbe2b16dba5af3c0/judge-criteria.yaml
[me-c]: https://github.com/IBM/MermaidSeqBench-Eval/blob/ee51a45d286136d58b526f36dbe2b16dba5af3c0/eval.py
[ru]: https://github.com/planepig/rubricbench/blob/07daecc72ac159b63b0e15b209bdc5055c7c186e/data/rubricbench_data.json
[ru-c]: https://github.com/planepig/rubricbench/blob/07daecc72ac159b63b0e15b209bdc5055c7c186e/eval_submission.py
[ju]: https://huggingface.co/datasets/ScalerLab/JudgeBench/blob/57dd5e0b9817d07f05ec8f45a91b2ce1e310e308/README.md
[rw]: https://huggingface.co/datasets/allenai/reward-bench-2/blob/7ff08853b0d5686e79b13fda8677024f566a104a/README.md
[wb]: https://raw.githubusercontent.com/Tongyi-Zhiwen/WritingBench/89310bb7582e27846abdcabda8ae0d9dbfcb1dc6/benchmark_query/benchmark_all.jsonl
[wb-eval]: https://github.com/Tongyi-Zhiwen/WritingBench/blob/89310bb7582e27846abdcabda8ae0d9dbfcb1dc6/evaluate_benchmark.py
[wb-score]: https://github.com/Tongyi-Zhiwen/WritingBench/blob/89310bb7582e27846abdcabda8ae0d9dbfcb1dc6/README.md#-evaluation-framework
[sb]: https://www.skillsbench.ai/tasks
[sb-release]: https://github.com/benchflow-ai/skillsbench/releases/tag/v1.1
[sb-d3]: https://github.com/benchflow-ai/skillsbench/blob/b63b7b2850226b6aa4fb5929a8c1ac7bc4d9a6af/tasks/data-to-d3/task.md
[sb-tfidf]: https://github.com/benchflow-ai/skillsbench/blob/b63b7b2850226b6aa4fb5929a8c1ac7bc4d9a6af/tasks/parallel-tfidf-search/task.md
[sb-d3-test]: https://github.com/benchflow-ai/skillsbench/blob/b63b7b2850226b6aa4fb5929a8c1ac7bc4d9a6af/tasks/data-to-d3/verifier/test.sh
[sb-tfidf-test]: https://github.com/benchflow-ai/skillsbench/blob/b63b7b2850226b6aa4fb5929a8c1ac7bc4d9a6af/tasks/parallel-tfidf-search/verifier/test.sh
[sb-d3-env]: https://github.com/benchflow-ai/skillsbench/blob/b63b7b2850226b6aa4fb5929a8c1ac7bc4d9a6af/tasks/data-to-d3/environment/Dockerfile
[sb-tfidf-env]: https://github.com/benchflow-ai/skillsbench/blob/b63b7b2850226b6aa4fb5929a8c1ac7bc4d9a6af/tasks/parallel-tfidf-search/environment/Dockerfile
[gsm]: https://github.com/openai/grade-school-math/blob/3101c7d5072418e28b9008a6636bde82a006892c/grade_school_math/data/test.jsonl#L1
[gsm-format]: https://github.com/openai/grade-school-math/blob/3101c7d5072418e28b9008a6636bde82a006892c/README.md
[gsm-license]: https://github.com/openai/grade-school-math/blob/3101c7d5072418e28b9008a6636bde82a006892c/LICENSE
[tw]: https://huggingface.co/datasets/OpenTWBench/tw-exam-bench-sample/viewer/default/test?row=0
[tw-card]: https://huggingface.co/datasets/OpenTWBench/tw-exam-bench-sample/blob/593485807444af0098538103c884e86a792ec497/README.md
[gdp]: https://huggingface.co/datasets/openai/gdpval/viewer/default/train?row=94
[gdp-version]: https://huggingface.co/datasets/openai/gdpval/tree/11e7900cdcac61bc4daf59e65feb238acda98fbf
[ifeval]: https://github.com/google-research/google-research/blob/26d8ccdab6fec61b5c83ad6327ea8bda9e580288/instruction_following_eval/data/input_data.jsonl#L3
[ifeval-score]: https://github.com/google-research/google-research/blob/26d8ccdab6fec61b5c83ad6327ea8bda9e580288/instruction_following_eval/README.md#how-to-run
[s2e]: https://hub.harborframework.com/orgs/skill2env/datasets/skill2env/latest/tasks
[s2e-task]: https://hub.harborframework.com/orgs/skill2env/tasks/task_blog-calendar_ft8z3gex/1
[s2e-test]: https://hub.harborframework.com/api/tasks/skill2env/task_blog-calendar_ft8z3gex/1/files/tests/test.sh
[s2e-v]: https://hub.harborframework.com/api/tasks/skill2env/task_blog-calendar_ft8z3gex/1/files/tests/verify.py
[s2e-rubric]: https://hub.harborframework.com/api/tasks/skill2env/task_blog-calendar_ft8z3gex/1/files/tests/rubric.md
[ssb-doc]: https://github.com/RUCKBReasoning/SpreadsheetBench-2/blob/3f71185636520f659f1edf303bd1b4d5451bb46b/README.md
[ssb-zip]: https://huggingface.co/datasets/KAKA22/SpreadsheetBench-v2/blob/639f0bb8ddcc547cc35d40b8270458935cc8da64/spreadsheetbench-v2-verified.zip
[ssb-card]: https://huggingface.co/datasets/KAKA22/SpreadsheetBench-v2/blob/639f0bb8ddcc547cc35d40b8270458935cc8da64/README.md
[ag]: https://huggingface.co/datasets/eth-sri/agentbench/blob/82c4b95db706965e82736ef5fe8404be3c0f79ba/README.md
[ag-c]: https://github.com/eth-sri/agentbench/blob/da299c4c6b14a9abad2ceef8c751f6c45c543656/README.md
[ct]: https://huggingface.co/datasets/Contextbench/ContextBench/blob/c2855792b006af41c67202d33883fb9d46362853/README.md
[ct-c]: https://github.com/EuniAI/ContextBench/blob/1436c28a8eb95496da4ea69ad458b9f8a8eb7d61/README.md
[co]: https://huggingface.co/datasets/guineapig/codocbench/blob/35452e9d9594915c468c8dad90624444d4e1b566/README.md
[co-p]: https://arxiv.org/html/2502.00519v1
[ma]: https://huggingface.co/datasets/mcemri/MAST-Data/blob/95118ac951421753cf1deb87ddea3b01e693c41b/README.md
[mb]: https://github.com/ulab-uiuc/MARBLE/blob/eae9f15e5b9f1e808f8ff61800b129d5538c1b47/multiagentbench/research/research_main.jsonl
[mb-c]: https://github.com/ulab-uiuc/MARBLE/blob/eae9f15e5b9f1e808f8ff61800b129d5538c1b47/marble/evaluator/evaluator.py
[wo]: https://huggingface.co/datasets/zjunlp/WorFBench_test/blob/d8fd8f9adb41d77ecb4f5a306b45daa1c759baa6/README.md
[wo-c]: https://github.com/zjunlp/WorfBench/blob/38a6455557128dffceae9a08ffd745f04a4a9d03/evaluator/graph_evaluator.py
[inspect]: https://ukgovernmentbeis.github.io/inspect_evals/
[harbor]: https://hub.harborframework.com/tasks
[gsmcard]: https://huggingface.co/datasets/openai/gsm8k/blob/740312add88f781978c0658806c59bc2815b9866/README.md#licensing-information
[iferoot]: https://github.com/google-research/google-research/blob/26d8ccdab6fec61b5c83ad6327ea8bda9e580288/README.md#L6-L10
[ifehf]: https://huggingface.co/datasets/google/IFEval/blob/966cd89545d6b6acfd7638bc708b98261ca58e84/README.md#licensing-information
[mbengine]: https://github.com/ulab-uiuc/MARBLE/blob/eae9f15e5b9f1e808f8ff61800b129d5538c1b47/marble/engine/engine.py#L228-L268
