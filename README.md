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

Lots 043 and 050 contain devices that already failed at 24 hours. Reveal their outcomes to see why those devices are counted separately from latent failures. [Sample CSVs](examples/screening/) · [Expected results by lot](docs/JUDGE_GUIDE.md)

## Dataset and results

The paired model uses PREDICTA’s synthetic burn-in data. The two runs below used the same model and decision rules. A device counts as flagged if it receives MONITOR or REJECT after passing the 24-hour checks.

| Framed v2 run | Lots | Eligible devices | Latent failures flagged | Healthy monitored | Healthy rejected |
|---|---:|---:|---:|---:|---:|
| Archived evaluation | 50 | 4,850 | 95 of 96 | 8 | 1 |
| Retest on 5 December 2026 | 50 | 4,867 | 112 of 117 | 16 | 1 |

The retest missed five latent failures. Of the original 5,000 devices, 133 already failed at 24 hours. The linked commands reproduce the retest with seed `20261205`. [Benchmark and replay commands](docs/PAIRED_SCREENING_BENCHMARK.md#5-december-2026-retest)

## Scientific Scope & Limitations

The 0-hour and 24-hour readings leave a 144h potential early-termination window before the final observation. A defect that develops later can still pass the early screen. Chamber time saved depends on which devices a lab removes from burn-in. Physical qualification requires measured lots and operating limits for the device family.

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

Choose the PREDICTA framed profile for measurements from its simulator. For an unfamiliar family, keep **Unknown family** and continue burn-in. The scorer also defers a lot if its median falls outside the framed model’s training range.

API clients send the early rows to `POST /api/screening/lot` with `mode: "trajectory"`, a `records` array and `profile: "predicta"` for framed measurements. Omitting the profile selects `unqualified`. Keep the observed 168-hour values for comparison after scoring. [Example CSV](examples/screening/lot048_early.csv) · [Scorer](src/api/early_screening.js) · [API documentation](docs/api_documentation.md)

[System architecture](docs/architecture/canonical-production-path.md) · [SIH requirements](docs/PS170_TRACEABILITY_MATRIX.md) · [Model provenance](docs/05_PRODUCTION_AUTHORITY.md) · [Apache 2.0 license](LICENSE)
