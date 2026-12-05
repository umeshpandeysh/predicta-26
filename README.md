# PREDICTA-26

A chip can pass its electrical limits at 24 hours and fail the same checks at 168 hours. Team AstroNomiX built PREDICTA for ISRO’s Smart India Hackathon 2026 Problem Statement SIH26170 (PS-26170) to investigate which of those failures leave an early signal.

In sample lot 048, the propagation delay of device `COMP-SYN-048-025` rose from **184.20 to 206.79 ns** in the first day. PREDICTA flagged the device and forecast **217.52 ns** at 168 hours. The separate outcome file records **221.03 ns** and a latent failure. You can replay this device and inspect all 99 of its lot peers. [Open the demo](https://predicta-26-pi.vercel.app) · [Walk through the readings](docs/JUDGE_DEMO.md)

## What PREDICTA Does

The CSV screen takes standby current (IDDQ), leakage current and propagation delay at 0 and 24 hours. It compares devices within a lot, forecasts each channel at 168 hours and returns a reason for each decision. The 168-hour measurements stay in a separate file until you reveal the outcomes.

| 24-hour decision | How to read it |
|---|---|
| PASS | The device cleared the early screen. It can still develop a defect later in burn-in. |
| MONITOR | Keep the device under observation and review the flagged readings. |
| REJECT | The device met the selected profile’s rejection rule. Inspect the reason in its result. |
| DEFER | The scorer could not apply the family profile to this lot. Continue burn-in or remeasure. Forecasts are withheld. |

The **single-device** screen uses the version 4 XGBoost classifier, its 0.20 operating threshold, and separate anomaly evidence. The **ATE snapshot** CSV accepts 16 tester measurements at one checkpoint and uses a different target. The paired forecast described above uses two checkpoints. Each workflow has its own evaluation. [Paired and snapshot benchmarks](docs/PAIRED_SCREENING_BENCHMARK.md) · [Single-device evaluation](docs/PS26170_FINAL_BENCHMARK.md)

## Demonstration Cases

Open **Screening → CSV lot screening**, select **PREDICTA framed lot 048**, and choose **Load sample lot**. Click **Screen lot** to record the predictions. Use **Download predictions and evidence** to keep the result, then **Reveal benchmark outcomes** to check it. This sample flags both latent failures and passes all 98 healthy devices.

Try **24f test lot** next. It flags four of five defects and flags 38 healthy devices. The same workflow shows both the missed defect and the cost of extra inspection. [Early readings and outcome CSVs](examples/screening/) · [Guide to the four sample lots](docs/JUDGE_GUIDE.md)

## Dataset and results

The four profiles use synthetic burn-in data. For the 5 December 2026 retest we kept the deployed models fixed and generated new lots using seed `20261205`. A flag is MONITOR or REJECT. The last two columns show how often a healthy device received each decision.

| Simulator family | Lots | Defects flagged at 24 h | Healthy monitored | Healthy rejected |
|---|---:|---:|---:|---:|
| PREDICTA framed v2 | 50 | 112/117 (95.73%) | 16 | 1 |
| AETHER | 24 | 396/397 (99.75%) | 263 | 1 |
| Aabhas | 48 | 341/414 (82.37%) | 1,064 | 24 |
| 24f | 120 | 782/825 (94.79%) | 2,115 | 162 |

On the earlier framed v2 draw PREDICTA caught 95 of 96 latent failures. Both framed evaluations exclude parts already failing at 24 hours. The fresh Aabhas count covers complete early pairs. One additional defective device lacked a pair. [Retest, forecast errors and replay commands](docs/PAIRED_SCREENING_BENCHMARK.md#5-december-2026-retest)

## Scientific Scope & Limitations

On the fresh Aabhas draw, all 40 step defects that jumped by 24 hours were rejected. Of the 73 missed defects, 68 jumped after the last input reading. A 144h potential early-termination window separates the early decision from the final measurement. Actual chamber time saved depends on which devices a lab removes and which it keeps for review. These experiments establish performance on the listed simulators. Qualification for a physical device family requires measured lots and approved operating limits.

## Run locally

The CI environment uses Node.js 22 and Python 3.11. From the repository root, install the Node dependencies and start the application.

```bash
npm ci
npm start
```

Open [localhost:8000](http://localhost:8000). To check the shipped screening results or exercise the CSV workflow in Chrome, run the following commands. On platforms other than Linux, set `BROWSER_PATH` to an installed Chrome or Edge executable for the browser test.

```bash
npm run test:screening
npm run test:screening:browser
```

For the Python evaluations, install the scientific dependencies in a virtual environment with `python -m pip install -r requirements.txt`. The model files are included. [Model training and benchmark reproduction](docs/PAIRED_SCREENING_BENCHMARK.md#reproduce-or-select-a-fresh-seed)

## Screen your own CSV

Use one row per device and supply the component and lot IDs. IDDQ and leakage are in µA, propagation delay in ns. A request accepts up to 1,000 devices. This is the exact header of the paired example.

```csv
component_id,lot_id,iddq_0h,ileak_0h,tpd_0h,iddq_24h,ileak_24h,tpd_24h
```

Choose the family that produced the readings. The external profiles need at least eight complete pairs in each lot. An unspecified family or a lot median outside the profile’s training range returns DEFER. Families with overlapping ranges can still be confused if the wrong one is selected.

For an API client, send the same early rows to `POST /api/screening/lot` with `mode: "trajectory"`, a `records` array and a `profile` of `predicta`, `aether_synthetic`, `aabhas_synthetic` or `burnin_24f`. Keep the observed 168-hour values and defect labels for comparison after scoring. [Example CSV](examples/screening/lot048_early.csv) · [Scorer](src/api/early_screening.js) · [API documentation](docs/api_documentation.md)

[System architecture](docs/architecture/canonical-production-path.md) · [SIH requirements](docs/PS170_TRACEABILITY_MATRIX.md) · [Model provenance](docs/05_PRODUCTION_AUTHORITY.md) · [Apache 2.0 license](LICENSE)
