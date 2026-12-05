# Follow one die through burn-in

Select **PREDICTA framed lot 048** in the CSV screen and run the sample. Find `COMP-SYN-048-025` in the resulting table. Its 24-hour delay increased while both current readings fell. The scorer rejected it because the early positive drift index was **0.9054**, above the framed profile’s **0.90** rejection threshold. Its 24-hour measurements still passed the project’s static checks. [Early measurements](../examples/screening/lot048_early.csv) · [Framed model](../ml/models/early_screening/trajectory.json)

| Signal | At 0 h | At 24 h | Predicted at 168 h | Observed at 168 h |
|---|---:|---:|---:|---:|
| Standby current (µA) | 2,446.439 | 2,387.003 | 2,366.41 | 2,361.032 |
| Leakage current (µA) | 313.899 | 301.592 | 304.38 | 319.863 |
| Propagation delay (ns) | 184.20 | 206.79 | 217.52 | 221.03 |

Choose **Reveal benchmark outcomes** to see the final measurement. The observed delay landed inside the forecast interval of **211.17–223.86 ns**. Leakage finished above its interval of **297.40–311.35 µA**. The outcome file marks this die as a latent failure. Across the lot, the model rejected two devices and passed the other 98. [168-hour outcomes](../examples/screening/lot048_outcomes.csv)

Both measurements and labels in this example come from the framed simulator. The individual device is useful for checking the arithmetic. For performance across lots, use the [dated retest](PAIRED_SCREENING_BENCHMARK.md#5-december-2026-retest). To try a sample with a missed defect, follow the [four-lot guide](JUDGE_GUIDE.md).
