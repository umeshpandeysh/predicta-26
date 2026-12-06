# Early burn-in screening on PREDICTA lots

Each device supplies IDDQ and leakage (µA) and propagation delay (ns) at 0 and 24 hours. The scorer uses the supplied lot to compare devices and withholds forecasts when the family is unknown or a lot median falls outside the training range. The 168-hour measurements are read only when outcomes are revealed.

## Held-out screening at 24 h

The archived framed v2 run contained 5,000 devices across 50 synthetic lots. Of these, 150 already failed by 24 hours. Of the 96 latent failures among the remaining 4,850 devices, 95 received MONITOR or REJECT. Eight healthy devices received MONITOR and one received REJECT. The validation file records the forecast errors and interval coverage for each channel. [Framed v2 results](../ml/models/early_screening/generated_v2_validation.json)

## 5 December 2026 retest

With the model held fixed, seed `20261205` produced 117 latent failures among 4,867 eligible devices in 50 lots. The scorer flagged 112 and passed five. Sixteen healthy devices received MONITOR and one received REJECT. Another 133 devices failed the 24-hour checks and were excluded from the latent target. The 5,000-device CSV had SHA-256 `d76760ce014ba43a324d98abc8523441acd3430fdd850f656cb2a305ffe96e39`.

## Snapshot review workload

The snapshot workflow scores a separate composite target over 16 ATE measurements. The held-out test has 704 positives and 1,216 negatives in three lots. The calibrated default can clear a single-device MONITOR when its peer score is below half the lowest observed positive disagreement score on development lots. One positive disagreement supplied this boundary, so more independent snapshot lots would strengthen the estimate. A single-device REJECT always vetoes a peer PASS. Fewer than 32 readings in the same lot and checkpoint use the single-device classifier.

| Snapshot policy | Positives passed | Healthy rejected | Healthy monitored | Healthy passed |
|---|---:|---:|---:|---:|
| Single device | 3 | 160 | 661 | 395 |
| Conservative | 1 | 36 | 831 | 349 |
| Calibrated default | 1 | 36 | 688 | 492 |
| Reduced review | 4 | 36 | 435 | 745 |

## Reproduce or select a fresh seed

Run these commands from the repository root. The generator writes a new CSV to the selected directory. The verifier scores its early readings with the shipped model and then compares the saved predictions with the 168-hour outcomes. Change the seed to repeat on a different draw.

```bash
python scripts/generate_synthetic_data.py --seed 20261205 --outdir scratch/retest-20261205
node scripts/verify_early_screening.js --v2-file scratch/retest-20261205/semiconductor_synthetic_v2_full.csv
npm run test:screening
npm run test:screening:browser
```
