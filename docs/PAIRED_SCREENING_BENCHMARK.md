# Early burn-in screening on four component families

PREDICTA uses six readings per device, comprising IDDQ and leakage in µA and propagation delay in ns at 0 h and 24 h. Choose a component family on upload. The scorer computes lot-relative features only within the supplied lot. It withholds the decision and all forecasts when the family is unspecified or a lot median is outside its training limits. The three external synthetic profiles also require eight complete early pairs per lot. Range checks alone cannot identify a family whose measurements overlap another family.

## Held-out screening at 24 h

A defect counts as flagged when it receives MONITOR or REJECT. PREDICTA counts below use the production Node scoring path. Peer counts come from the published upstream results. Healthy holds and hard rejects have different manufacturing consequences.

| Simulator and model | Lots | Defects flagged | Healthy monitored | Healthy rejected | Eligible population |
|---|---:|---:|---:|---:|---:|
| PREDICTA framed v2 | 50 | 95/96 | 8 | 1 | 4,850 latent-target-eligible devices after excluding 150 already failed at 24 h |
| AETHER, PREDICTA fitted to its development lots | 7 | 102/102 | 80 | 0 | 1,449 |
| AETHER, published native system | 7 | 102/102 | 171 | 1 | Same 1,449 |
| Aabhas, PREDICTA fitted to its development lots | 48 | 331/427 | 1,221 | 38 | 23,957 of 24,000 had complete early pairs |
| 24f, PREDICTA fitted to its development lots | 120 | 773/810 | 2,223 | 187 | 30,000 |

PREDICTA found 745 of the 810 defects by hard rejection on 24f. Its native system rejected 490 defects and 177 healthy parts by 24 h. These are different operating points. On Aabhas, 96 defects still passed at 24 h. The native team's best-known screening ablation uses later checkpoints.

Using the framed profile deliberately on Aabhas and 24f deferred all 53,957 complete early pairs across 168 test lots. Deferred decisions have no predicted value or interval and contribute to neither detection counts nor forecast accuracy. On framed v2 there were nine healthy flags in total. The fresh and published runs, forecast intervals, healthy dispositions and model fingerprints are recorded separately. [Controlled family runs](../ml/models/early_screening/qualified_family_validation.json) · [AETHER same-device comparison](../ml/models/early_screening/transfer_validation.json) · [Framed v2](../ml/models/early_screening/generated_v2_validation.json)

## Forecasting at 168 h

The entries below are mean absolute error. The three channels use µA, µA and ns respectively. Persistence carries the 24 h reading forward. Aabhas leakage was converted from nA to µA before scoring. Censored 168 h observations are excluded from the corresponding channel's forecast evaluation and can still have a defect label for screening.

| Test family | PREDICTA IDDQ / leakage / delay | Persistence IDDQ / leakage / delay |
|---|---|---|
| AETHER | 0.3407 / 0.2409 / 0.0430 | 0.7847 / 0.7683 / 0.1081 |
| Aabhas | 0.4560 / 0.00108 / 0.0606 | 1.0381 / 0.00252 / 0.1508 |
| 24f | 0.6248 / 0.1116 / 0.1340 | 1.5302 / 0.2589 / 0.2407 |

The native AETHER forecast on those same devices achieved 0.5145 / 0.3026 / 0.0651. The other families have their own operating limits, prevalence and noise levels. Their absolute errors should be compared within each row.

## Frozen models on new simulator draws

The new seeds were selected after fitting and kept on the first draw. The Aabhas and 24f rows use the simulator's held-out lot partition, with all devices in each lot generated again. Repeated seeds exercise the same defects and physics that each upstream simulator implements.

| Family | Seed | Evaluation lots | Defects flagged | Healthy monitored | Healthy rejected |
|---|---:|---:|---:|---:|---:|
| Aabhas | 130451160 | 48 | 337/411 complete pairs | 1,266 | 52 |
| 24f | 393655577 | 120 | 631/670 | 2,194 | 171 |
| AETHER | 567737352 | 24 | 412/412 | 292 | 3 |

Two additional defective Aabhas devices lacked a complete early pair. They are excluded from the 411. Across four additional AETHER seed holdouts published by the peer, PREDICTA flagged 481/481 with 321 healthy holds and one healthy hard reject. The native system flagged 479/481 with 644 healthy holds and zero healthy hard rejects. The previously published AETHER seed 1739886630 produced 385/385 with 274 healthy holds and zero healthy hard rejects under the revised policy. [Previous seed replay](../ml/models/early_screening/fresh_family_validation.json) · [AETHER’s native seed runs](https://github.com/amol16112005/AETHER-SIH26170/blob/a5b8e30d35b5e9b244791b5266a1e955a5a0a962/models/metrics_seeds.json)

## 5 December 2026 retest

We ran the frozen models from commit [28702a1](https://github.com/umeshpandeysh/predicta-26/commit/28702a15c5065225a37a23ecb33ef4794c47d33d) against new draws from all four simulators. The generator seed was `20261205`. The framed and AETHER draws used all generated lots, excluding AETHER’s fixed worked example. For Aabhas and 24f we used the test-lot partition of the new draw. The scorer saw only the six early readings and the device and lot IDs.

| Family | Lots | Evaluable devices | Defects flagged | Healthy monitored | Healthy rejected |
|---|---:|---:|---:|---:|---:|
| Framed v2 | 50 | 4,867 | 112/117 | 16 | 1 |
| AETHER | 24 | 4,893 | 396/397 | 263 | 1 |
| Aabhas | 48 | 23,947 | 341/414 | 1,064 | 24 |
| 24f | 120 | 30,000 | 782/825 | 2,115 | 162 |

Of 5,000 framed devices, 133 already failed the 24 h checks and were ineligible for the latent-failure target. Of 24,000 Aabhas devices, 53 lacked a complete early pair, including one defective device. The single AETHER miss was a runaway defect.

On Aabhas, 68 of the 73 misses were step defects. The other five were four steep drifters and one centre-hider. The simulator records when each step occurred, so we could check whether the jump was visible to the early screen.

| Interval containing the Aabhas step | Rejected | Monitored | Passed |
|---|---:|---:|---:|
| 0–24 h | 40 | 0 | 0 |
| 24–96 h | 0 | 2 | 35 |
| 96–168 h | 0 | 1 | 33 |

For the same fresh draws, mean absolute forecast error was lower than carrying the 24 h reading forward or extrapolating the first day’s change on all three channels below.

| Family and forecast | IDDQ (µA) | Leakage (µA) | Delay (ns) |
|---|---:|---:|---:|
| Aabhas · PREDICTA | 0.4444 | 0.001034 | 0.06267 |
| Aabhas · carry forward | 0.9472 | 0.002281 | 0.16264 |
| Aabhas · linear | 2.7296 | 0.006654 | 0.30977 |
| 24f · PREDICTA | 0.5844 | 0.11252 | 0.13459 |
| 24f · carry forward | 1.4845 | 0.30359 | 0.24107 |
| 24f · linear | 2.6192 | 0.45140 | 0.81597 |

To reproduce the framed row, run these commands from the repository root. The verifier prints the fresh result and preserves the archived benchmark. The full CSV in this run had SHA-256 `d76760ce014ba43a324d98abc8523441acd3430fdd850f656cb2a305ffe96e39`.

```bash
python scripts/generate_synthetic_data.py --seed 20261205 --outdir scratch/retest-20261205
node scripts/verify_early_screening.js --v2-file scratch/retest-20261205/semiconductor_synthetic_v2_full.csv
```

For the three external rows, use the pinned source revisions and commands below, substituting `20261205` for both the generation and evaluation seeds. Keep the existing model files. On Aabhas the upstream generator stores the defect type and jump interval in the ground-truth file for analysis after screening.

## Snapshot review workload

The snapshot workflow scores a separate composite target over 16 ATE measurements. The held-out test has 704 positives and 1,216 negatives in three lots. The calibrated default can clear a single-device MONITOR when its peer score is below half the lowest observed positive disagreement score on development lots. One positive disagreement supplied this boundary, so more independent snapshot lots would strengthen the estimate. A single-device REJECT always vetoes a peer PASS. Fewer than 32 readings in the same lot and checkpoint use the single-device classifier.

| Snapshot policy | Positives passed | Healthy rejected | Healthy monitored | Healthy passed |
|---|---:|---:|---:|---:|
| Single device | 3 | 160 | 661 | 395 |
| Conservative | 1 | 36 | 831 | 349 |
| Calibrated default | 1 | 36 | 688 | 492 |
| Reduced review | 4 | 36 | 435 | 745 |

## Reproduce or select a fresh seed

Use PREDICTA's Python requirements and Node. From the PREDICTA root, check out upstream simulators at the indicated revisions in separate directories. Training uses only development lots, while held-out scoring calls the same JavaScript scorer used by both APIs. The benchmark CLI accepts the upstream project directory for 24f and the generated data directory for Aabhas.

```bash
git clone https://github.com/Mihir1107/Aabhas.git ../Aabhas
git -C ../Aabhas checkout 3d3b1e152f65abd2ad2f90fdc6f755b83f2de73c
git clone https://github.com/24f1002043/anomaly_detection.git ../burnin-24f
git -C ../burnin-24f checkout 08674df1bc6343de6c7a28380cd58a89275d7634

python -m scripts.evaluate_controlled_family aabhas_synthetic ../Aabhas/data
python -m scripts.evaluate_controlled_family burnin_24f ../burnin-24f
python -m scripts.evaluate_controlled_family aabhas_synthetic ../Aabhas/data --profile predicta

python ../Aabhas/generate_data.py --seed 130451160 --out ../aabhas-fresh
python -m scripts.evaluate_controlled_family aabhas_synthetic ../aabhas-fresh --seed 130451160
python -m scripts.evaluate_controlled_family burnin_24f ../burnin-24f --seed 393655577
```

To evaluate a new seed, replace the seed numbers above and keep the model files fixed. To refit from the original development partitions, run the following commands using the original source directories.

```bash
python -m ml.training.train_paired_profile ../Aabhas/data --family aabhas_synthetic
python -m ml.training.train_paired_profile ../burnin-24f --family burnin_24f
```

For AETHER use its pinned screening results CSV, containing both early telemetry and the native decisions. The PREDICTA trainer verifies its checksum. Generate fresh AETHER data from its upstream checkout first, then run the evaluator from PREDICTA. Predictions use the early-field allowlist. Outcomes and competitor scores are excluded from inference. [AETHER source and original scores](https://github.com/amol16112005/AETHER-SIH26170/blob/a5b8e30d35b5e9b244791b5266a1e955a5a0a962/data/screening_results.csv)

```bash
python -m scripts.evaluate_paired_transfer screening_results.csv
# Run inside the pinned AETHER checkout to generate a new draw.
python -c "from src.generate_data import generate_burnin_dataset; generate_burnin_dataset(seed=567737352).to_csv('fresh.csv',index=False)"
# From PREDICTA, score that CSV without changing any frozen result.
python -m scripts.evaluate_paired_transfer ../AETHER-SIH26170/fresh.csv --fresh-seed 567737352 --report
npm run test:screening
npm run test:screening:browser
```
