# PREDICTA screening benchmark

## Executive Summary

This benchmark uses the composite ATE classification target on held-out lots. The table counts early records at three XGBoost decision thresholds. Each row covers the same records, so the cost of catching additional defects can be read directly from the false-alarm column.

| Threshold | Detected defects | Escapes | False alarms | Healthy passes |
|---|---:|---:|---:|---:|
| 0.20 | 694 | 10 | 330 | 886 |
| 0.35 | 693 | 11 | 202 | 1014 |
| 0.50 | 684 | 20 | 114 | 1102 |

## Production SHAP Explainability

The three features with the largest mean absolute SHAP values were timing_margin, normalized_timing_margin, leakage_current. Across 500 checked records, the largest difference between the model margin and the reconstructed SHAP margin was 9.54e-06 log-odds.

## Financial & Decision-Cost Analysis

At the 0.20 threshold, the stored confusion matrix gives 2,844 cost units. Scoring the same records with static limits gives 33,828 units. The assumed weights are 50 per missed defect, 5 per false alarm and 1 per detection. A healthy pass costs zero under this scenario.

The ATE test records lack continuous 168-hour targets. For paired forecasts, use the [framed lot benchmark](PAIRED_SCREENING_BENCHMARK.md). The [machine-readable scorecard](../experiments/benchmarks/predicta_final_ml_shap_financial_scorecard.json) includes lot-level validation summaries, model and data fingerprints, and cost sensitivity.
