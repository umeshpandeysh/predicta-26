# Paired screening benchmark

## What was scored

PREDICTA compares the 0 h and 24 h readings of IDDQ (µA), leakage (µA) and propagation delay (ns). The default profile was trained on PREDICTA's framed family. The optional AETHER profile was fitted to a second, independently authored synthetic component family using only its published training lots. Separate validation lots select the forecaster and calibrate decision thresholds and intervals. Both profiles use the same production endpoint and produce receipts before the operator reveals outcomes. For the AETHER family choose that profile explicitly and upload at least eight devices per lot. Its outcomes CSV requires lot_id, component_id, is_defective and the three measured 168 h channels.

## Same 1,449 held-out devices

The upstream test split contains seven lots, 102 defective devices and 1,347 healthy devices. A positive verdict is MONITOR, HOLD or REJECT. All three rows use the upstream defect label. The original PREDICTA profile has operating limits from a different component family. AETHER's published system also has access to additional measurements. The archived results file pins both the input telemetry and the original team's decisions. [Upstream dataset and scores](https://github.com/amol16112005/AETHER-SIH26170/blob/a5b8e30d35b5e9b244791b5266a1e955a5a0a962/data/screening_results.csv)

| System | Defects flagged | Healthy held | Healthy rejected | IDDQ MAE (µA) | Leakage MAE (µA) | Delay MAE (ns) |
|---|---:|---:|---:|---:|---:|---:|
| PREDICTA original family, direct transfer | 42/102 | 2 | 0 | 12.0160 | 2.1355 | 0.6508 |
| PREDICTA fitted to AETHER training lots | 101/102 | 0 | 16 | 0.3407 | 0.2409 | 0.0430 |
| AETHER published | 102/102 | 171 | 1 | 0.5145 | 0.3026 | 0.0651 |

The missed part had latent drift. With a high penalty on a single escape, AETHER has the stronger observed screening result. PREDICTA reduced the forecast error on all three channels and sent fewer healthy units to inspection or rejection, while rejecting more healthy parts. The same input file produces the complete confusion matrices and separate operating points. [Recorded results](../ml/models/early_screening/transfer_validation.json)

## One fresh draw after freezing the family model

With the model artifact frozen, seed 1739886630 was drawn once for the pinned upstream simulator. The worked example appended to every dataset was excluded. On 24 newly generated lots, the model flagged 385 of 385 defects, held six healthy parts and rejected 52 healthy parts out of 4,420. The seed, model digest and dataset digest identify this run. It tests new lots from the same simulator family. A judge can independently choose another seed. [Fresh result](../ml/models/early_screening/fresh_family_validation.json)

## Snapshot operating policies

The separate snapshot endpoint uses a composite target over sixteen measured ATE channels. Its locked test has 704 positive and 1,216 negative observations. The conservative policy only releases a device when both the peer model and single-device classifier pass it. Reduced review allows a peer pass when the single-device result is MONITOR. An outright disagreement between PASS and REJECT goes to MONITOR in both policies. Small groups use the single-device classifier. [Counts by lot and policy](../ml/models/early_screening/validation.json)

| Snapshot policy | Positives passed | Healthy rejected | Healthy held | Healthy passed |
|---|---:|---:|---:|---:|
| Single-device comparison | 3 | 160 | 661 | 395 |
| Conservative default | 1 | 36 | 831 | 349 |
| Reduced review | 4 | 36 | 435 | 745 |

## Reproduction

Download the pinned upstream file above as `screening_results.csv`. From PREDICTA's root, run the checks against the shipped model.

```bash
python -m scripts.evaluate_paired_transfer screening_results.csv
npm run test:screening
python scripts/generate_synthetic_data.py
node scripts/verify_early_screening.js --v2
```

To fit the family model from source, run `python -m ml.training.train_paired_profile screening_results.csv`. The training code verifies the source checksum, enforces disjoint lot assignments and uses six early readings plus derived values. Its feature allowlist omits outcomes, defect type, IDs and the competing system's scores. The loader uses later outcomes only as supervised training or calibration targets.

To reproduce the fresh draw, check out the upstream commit linked above. From the upstream root run the first command below. Run the second from the PREDICTA root with the path to that CSV.

```bash
python -c "from src.generate_data import generate_burnin_dataset; generate_burnin_dataset(seed=1739886630).to_csv('fresh.csv',index=False)"
python -m scripts.evaluate_paired_transfer /path/to/fresh.csv --fresh-seed 1739886630
```
