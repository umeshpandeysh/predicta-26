# Try PREDICTA with a sample lot

Open **Screening → CSV lot screening**. Choose a sample and select **Load sample lot**, then **Screen lot**. The result shows each device’s decision and the forecasts for standby current, leakage and delay. Download the predictions if you want a copy before revealing the labels. [Open PREDICTA](https://predicta-26-pi.vercel.app)

**Reveal benchmark outcomes** matches the saved predictions to the separate 168-hour file by lot and device ID. The following counts are for the sample files bundled with the app. MONITOR and REJECT both count as a flag.

| Sample in the menu | Devices | Defects flagged | Defects missed | Healthy devices flagged |
|---|---:|---:|---:|---:|
| PREDICTA framed lot 048 | 100 | 2 | 0 | 0 |
| AETHER lot 01 | 178 | 28 | 0 | 5 |
| Aabhas lot 192 | 500 | 10 | 0 | 25 |
| 24f test lot | 250 | 4 | 1 | 38 |

Start with lot 048 to follow one device from its early readings to its observed outcome. Then run the 24f sample to see a miss and the review workload. The forecast table reports mean absolute error in each signal’s own units and shows what happens if the 24-hour reading is simply carried forward. [Worked example](JUDGE_DEMO.md) · [Sample files](../examples/screening/)

## Try an unknown family

Upload the early CSV from lot 048 as a file. Leave the screening profile set to **Unknown family** and run it. All 100 decisions should read DEFER, and the three forecasts should be withheld. Choose a known profile only when the measurements come from that family.

## How the sample compares with a larger run

The 100-device framed sample contains just two latent failures. On a fresh draw of 50 framed lots the same model caught 112 of 117 and sent 16 healthy devices to monitoring. One healthy device was rejected. The larger study also records misses on the three external simulator families. [Retest and denominators](PAIRED_SCREENING_BENCHMARK.md#5-december-2026-retest)

For the separate single-device XGBoost workflow, see the [single-device benchmark](PS26170_FINAL_BENCHMARK.md) and [model provenance](05_PRODUCTION_AUTHORITY.md).
