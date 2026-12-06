# Try PREDICTA with a sample lot

Open **Screening → CSV lot screening**. Choose a sample and select **Load sample lot**, then **Screen lot**. The result shows each device’s decision and the forecasts for standby current, leakage and delay. Download the predictions if you want a copy before revealing the labels. [Open PREDICTA](https://predicta-26-pi.vercel.app)

**Reveal benchmark outcomes** matches the saved predictions to the separate 168-hour file by lot and device ID. The following counts are for the sample files bundled with the app. MONITOR and REJECT both count as a flag.

| Framed lot | Devices | Already failed at 24 h | Latent failures flagged | Healthy passed |
|---|---:|---:|---:|---:|
| 048 | 100 | 0 | 2 of 2 | 98 |
| 043 | 100 | 2 | 3 of 3 | 95 |
| 050 | 100 | 2 | 6 of 6 | 92 |

In lot 050, eight devices receive REJECT. Two had already failed at 24 hours. The other six passed the early limits and failed by 168 hours. The forecast table compares each channel with carrying the 24-hour reading forward. [Worked example](JUDGE_DEMO.md) · [Sample files](../examples/screening/) · [Source rows](../data/synthetic/semiconductor_synthetic_test.csv)

## Try an unknown family

Upload the early CSV from lot 048 as a file. Leave the screening profile set to **Unknown family** and run it. All 100 decisions should read DEFER, and the three forecasts should be withheld. Choose a known profile only when the measurements come from that family.

## How the sample compares with a larger run

The 100-device framed sample contains just two latent failures. On a fresh draw of 50 framed lots the same model caught 112 of 117 and sent 16 healthy devices to monitoring. One healthy device was rejected. Five latent failures passed the early screen in that run. [Retest and denominators](PAIRED_SCREENING_BENCHMARK.md#5-december-2026-retest)

For the separate single-device XGBoost workflow, see the [single-device benchmark](PS26170_FINAL_BENCHMARK.md) and [model provenance](05_PRODUCTION_AUTHORITY.md).
