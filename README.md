# PREDICTA-26

## Predictive Semiconductor Reliability & Latent-Defect Screening Engine

[![Production](https://img.shields.io/badge/Production-Live_Vercel_Edge-0ea5e9?style=flat-square&logo=vercel)](https://predicta-26-pi.vercel.app)
[![PS-26170 / PS-170](https://img.shields.io/badge/Problem_Statement-PS--26170_ISRO_%2F_DoS-1e3a8a?style=flat-square)](docs/PS170_TRACEABILITY_MATRIX.md)
[![Native XGBoost](https://img.shields.io/badge/Classifier-Native_XGBoost_v4.0.0-15803d?style=flat-square)](ml/models/production/predicta_xgboost_model.json)
[![168h Prognostics](https://img.shields.io/badge/Prognostics-Bayesian_GPR_168h-7c3aed?style=flat-square)](ml/models/production/predicta_gpr_kernel_artifacts.json)
[![Operating Threshold](https://img.shields.io/badge/Operating_Threshold-θ*_=_0.20_Locked-b91c1c?style=flat-square)](ml/models/production/predicta_production_manifest.json)
[![CI Tests](https://img.shields.io/badge/CI_Build-Validated-2563eb?style=flat-square)](tests/)
[![License](https://img.shields.io/badge/License-MIT-475569?style=flat-square)](LICENSE)

**PREDICTA-26** is a fail-closed semiconductor reliability intelligence system designed to identify latent electrical defects during early burn-in telemetry, combine statistical anomaly detection with degradation forecasting and physics-aware evidence, and produce traceable engineering dispositions.

* **Live Cloud Workstation:** [https://predicta-26-pi.vercel.app](https://predicta-26-pi.vercel.app)
* **Authoritative Repository:** [https://github.com/umeshpandeysh/predicta-26](https://github.com/umeshpandeysh/predicta-26)

---

## Screen an early lot and check the forecasts

In **Screening → CSV**, select a sample from the four synthetic component families or upload your own early readings. Select the family that supplied the measurements. Run screening, export the receipt, then reveal the separate 168 h outcomes. Unknown or unsupported lots receive **DEFER** with the instruction to continue burn-in. Their forecasts are withheld. Each request accepts up to 1,000 devices. Each lot supplies its own reference population.

| CSV workflow | Held-out population | Recorded result |
|---|---:|---|
| Paired trajectory | 800 dies in 8 lots | 23 already failed by 24h. Of the 777 eligible dies, 19 latent failures were flagged, 757 healthy dies passed and one healthy die was flagged. |
| ATE snapshot, calibrated default | 1,920 records in 3 lots | Of 704 positives, 680 were rejected, 23 held and one passed. Of 1,216 negatives, 36 were rejected, 688 held and 492 passed. |
| ATE snapshot, conservative | 1,920 records in 3 lots | Of 704 positives, 680 were rejected, 23 held and 1 passed. Of 1,216 negatives, 36 were rejected, 831 held and 349 passed. |
| ATE snapshot, reduced review | Same 1,920 records | 680 positives rejected, 20 held and 4 passed. Of the negatives, 36 were rejected, 435 held and 745 passed. |
| AETHER paired | 1,449 devices in seven held-out lots | 102/102 defects flagged, 80 healthy held, zero healthy rejected. Native AETHER flagged 102/102, held 171 healthy and rejected one healthy. |
| Aabhas paired | 48 held-out lots, 23,957 complete early pairs | 331/427 defects flagged, with 1,221 healthy monitored and 38 rejected. |
| 24f paired | 120 held-out lots, 30,000 devices | 773/810 defects flagged, including 745 hard rejects, with 2,223 healthy monitored and 187 rejected. |

The early CSV models are separate from the version 4 manual qualification classifier. Snapshot screening uses the 16 measured ATE channels and a composite defect target. Its export includes feature contributions and any single-device disagreement. Groups with at least 32 devices from the same lot at the same checkpoint use their own median and dispersion. Smaller groups use the single-device classifier. Paired screening uses IDDQ and leakage in µA and propagation delay in ns. Its 168h mean absolute errors were 21.52 µA, 3.15 µA and 2.87 ns. Carrying the 24h measurement forward gave 26.27 µA, 3.63 µA and 4.12 ns, respectively. Empirical coverage of the nominal 90% intervals was 94.0%, 91.9% and 90.8%. The revealed scorecard gives absolute error for the model, persistence, extrapolation and ridge regression, plus interval coverage and mean width. [Dataset definitions and same-lot comparison](docs/PAIRED_SCREENING_BENCHMARK.md)

The early CSV and outcomes CSV under `examples/screening/` show the column formats. The scoring API accepts `POST /api/screening/lot` with `mode` set to `trajectory` or `snapshot` and a `records` array. Both the Node endpoint and the FastAPI endpoint use the same Node scorer. Each snapshot also needs `burn_in_hour`, `component_id` and `lot_id`. Scoring rejects future checkpoints and label columns. Paired API calls require an explicit family for a scored decision. Use `predicta`, `aether_synthetic`, `aabhas_synthetic` or `burnin_24f`. An omitted paired profile or `unqualified` defers. A lot whose median is outside the selected profile’s training ranges also defers. Use µA for IDDQ and leakage, and ns for delay. The snapshot default is `calibrated_review`. The `conservative` and `reduced_review` remain available. See the [benchmark and reproduction steps](docs/PAIRED_SCREENING_BENCHMARK.md).

Run `npm run test:screening` to reproduce the runtime counts. Run `npm run test:screening:browser` using the pinned Linux headless browser, or set `BROWSER_PATH` to an installed Chrome or Edge executable. To refit the early models, run `OMP_NUM_THREADS=1 PYTHONPATH=. python ml/training/train_early_screening.py`. Training, tuning, calibration and evaluation use separate lots. The v1 trajectories are archived. `python scripts/generate_synthetic_data.py` produces a new seeded v2 dataset with checkpoint failure labels in `data/synthetic/generated/`. Run `node scripts/verify_early_screening.js --v2` to check the fresh 5,000-die result. Of 96 eligible latent failures, 95 were flagged and one timing-offset defect passed. Nine of 4,754 eligible healthy dies were flagged.

## Why PREDICTA?

### Problem Statement
In high-reliability spaceflight and mission-critical electronics, integrated circuits undergo high-temperature electrical burn-in testing. Conventional automated test equipment (ATE) screening relies strictly on point-in-time static limits ($L_{\text{min}} \le X \le L_{\text{max}}$).

However, **latent defects**—such as gate-oxide micro-voids, interface trap accumulation, and metallization thinning—frequently operate within static limits during early observation ($0\text{h}$ and $24\text{h}$) but degrade catastrophically over operational life. Conversely, healthy dies subject to benign process shift are often scrapped unnecessarily by overly rigid static boundaries.

### The PREDICTA Approach
PREDICTA replaces single-point static limit testing with a multi-layered, fail-closed intelligence pipeline:

```
EARLY TELEMETRY (0h, 24h)
  → Statistical Population Anomaly Detection (PAT/MAD, COPOD)
  → 168h Prognostic Degradation Trajectory Forecasting (Bayesian GPR)
  → Physics-Aware Semiconductor Degradation Consistency (Arrhenius, Black's EM, BTI)
  → Calibrated Latent-Defect Risk Assessment (Native XGBoost on 28-Feature Contract)
  → Centralized Fail-Closed Decision Governance (PASS / MONITOR / REJECT)
  → Cryptographic Digital Reliability Twin Audit Ledger
```

---

## What PREDICTA Does

```mermaid
flowchart LR
    A["01 Ingest<br>Parametric Telemetry"] --> B["02 Validate<br>Quality & Bounds"]
    B --> C["03 Detect<br>Spatial Anomalies"]
    C --> D["04 Predict<br>168h GPR Drift"]
    D --> E["05 Interpret<br>Physics Kinetics"]
    E --> F["06 Assess<br>Latent Risk"]
    F --> G["07 Govern<br>Fail-Closed Decision"]
    G --> H["08 Trace<br>Reliability Twin"]
```

1. **Ingest:** Ingests 16 continuous DC parametric, dynamic frequency, leakage, and thermal sensor channels from ATE burn-in stations.
2. **Validate:** Asserts physical boundaries, non-negative bounds, finite number checks, and strict temporal isolation ($t \le 24\text{h}$).
3. **Detect:** Evaluates Part Average Testing (PAT / Robust MAD) and Copula-based Outlier Detection (COPOD) to identify multivariate population outliers.
4. **Predict:** Computes Gaussian Process Regression (GPR) degradation trajectories toward the $168\text{h}$ qualification horizon when early history is available.
5. **Interpret:** Validates degradation kinetics against thermal acceleration (Arrhenius), electromigration wearout (Black's Equation), and bias temperature instability (BTI).
6. **Assess Latent Risk:** Evaluates the 28-feature continuous production vector with a 350-tree Native XGBoost classifier against the governed operating threshold $\theta^* = 0.20$.
7. **Govern:** Synthesizes independent evidence streams through centralized precedence rules, automatically failing closed to quarantine or secondary inspection (`MONITOR`) on ambiguous signals.
8. **Trace:** Records an immutable qualification certificate and audit trail within the Digital Reliability Twin ledger.

---

## System Architecture

```mermaid
flowchart TD
    subgraph Ingestion["1. Ingestion & Quality Layer"]
        T0["0h Telemetry Baseline"]
        T24["24h Burn-in Checkpoint"]
        DQG["Data Quality & Range Gate<br>• Physical Bound Assertions<br>• Temporal Isolation (t ≤ 24h)"]
        FEAT["28-Feature Engineering Engine<br>• 16 Raw Channels<br>• 7 Engineered Ratios<br>• 5 Equipment One-Hot Encodings"]
    end

    subgraph IntelligenceCore["2. Multi-Model Intelligence Core"]
        direction TB
        MOD_A["Module A: Dynamic Anomaly Stack<br>• Robust MAD (Z > 3.0σ)<br>• COPOD Empirical Copula (q > 0.95)<br>• Optional Isolation Forest"]
        MOD_B["Module B: 168h Prognostic Forecaster<br>• Bayesian GPR (Matérn 5/2 & RBF)<br>• ΔIDDQ, ΔIleak, ΔTpd Degradation"]
        PHYS["Physics Engine<br>• Arrhenius Thermal AF (Ea=0.70eV)<br>• Black's Electromigration (J^-2)<br>• Thermal Margin Validation"]
        XGB["Latent Defect Risk Engine<br>• Native XGBoost (350 Trees, Depth 5)<br>• Calibrated Operating Threshold θ*=0.20"]
    end

    subgraph GovernanceLayer["3. Decision Governance & Traceability"]
        GOV["Governed Decision Precedence Matrix<br>Fail-Closed Policy Synthesis"]
        DISP{"Operational Disposition"}
        PASS["PASS<br>Standard Screening"]
        MON["MONITOR<br>Secondary ATE QA Review"]
        REJ["REJECT<br>Immediate Quarantine"]
        TWIN["Digital Reliability Twin Ledger<br>• PostgreSQL / Supabase RLS<br>• Cryptographic SHA-256 Hash Chaining"]
    end

    T0 --> DQG
    T24 --> DQG
    DQG --> FEAT
    FEAT --> MOD_A
    FEAT --> MOD_B
    FEAT --> PHYS
    FEAT --> XGB

    MOD_A --> GOV
    MOD_B --> GOV
    PHYS --> GOV
    XGB --> GOV

    GOV --> DISP
    DISP -->|Low Risk & Nominal Evidence| PASS
    DISP -->|P ≥ 0.20 or Drift Warning| MON
    DISP -->|P ≥ 0.65, Z > 6.0σ, or Limits Exceeded| REJ

    PASS --> TWIN
    MON --> TWIN
    REJ --> TWIN
```

---

## Evidence & Decision Flow

```mermaid
flowchart LR
    subgraph EvidenceInputs["Independent Evidence Channels"]
        E1["Anomaly Evidence<br>(PAT Z-Score, COPOD, IF)"]
        E2["Prognostic Evidence<br>(GPR 168h Projected Drift)"]
        E3["Latent Risk Evidence<br>(XGBoost Defect Prob P)"]
        E4["Physics Evidence<br>(Arrhenius AF, Thermal Margin)"]
    end

    subgraph PrecedenceEngine["Precedence & Synthesis Rules"]
        P1{"Critical Alarm Triggered?<br>• P ≥ 0.65<br>• PAT Z > 6.0σ<br>• 168h Limit Exceeded"}
        P2{"Elevated Risk Triggered?<br>• P ≥ θ* (0.20)<br>• PAT / COPOD Monitor<br>• Unseen Equipment ID"}
        P3["Nominal Convergence<br>All channels within safe bounds"]
    end

    subgraph Outcomes["Authoritative Output"]
        O_REJ["REJECT / QUARANTINE<br>Override reason documented"]
        O_MON["MONITOR / SECONDARY TEST<br>Recommended QA action"]
        O_PASS["PASS / QUALIFIED<br>Proceed to packaging"]
    end

    E1 & E2 & E3 & E4 --> P1
    P1 -- Yes --> O_REJ
    P1 -- No --> P2
    P2 -- Yes --> O_MON
    P2 -- No --> P3
    P3 --> O_PASS
```

---

## Model & Intelligence Stack

![PREDICTA-26 Model Registry](docs/assets/predicta-model-registry.png)
*Current intelligence stack and governance roles. Production, benchmark, challenger, explainability, and governance components are explicitly separated.*

### Component Registry & Governance Classification

| Layer | Component | Algorithm / Basis | Governance Role | Operational Status |
|:---|:---|:---|:---:|:---:|
| **Latent Risk** | **XGBoost Classifier** | 350-Tree GBDT, Depth 5, $\theta^* = 0.20$ | **AUTHORITATIVE** | `ACTIVE / PRODUCTION` |
| **Module A** | **Robust MAD / PAT** | Part Average Testing with Median Absolute Deviation | **AUTHORITATIVE (Spatial)** | `ONLINE` |
| **Module A** | **COPOD Detector** | Empirical Copula Joint Tail Probabilities ($q > 0.95$) | **ACTIVE SUPPORTING** | `ONLINE` |
| **Module A** | **Isolation Forest** | Sub-sampling Tree Path Depth Averaging | **Optional detector** | No forest trees in the released anomaly artifact |
| **Module B** | **Bayesian GPR Forecaster** | Gaussian Process Regression (Matérn 5/2 + RBF Kernels) | **PROGNOSTIC** | `ACTIVE / ONLINE` |
| **Physics** | **Semiconductor Physics Engine** | Arrhenius ($E_a = 0.70\text{ eV}$), Black's EM ($J^{-2}$), BTI | **ANALYTICAL** | `DETERMINISTIC` |
| **Decision** | **Centralized Precedence Matrix** | Multi-Model Fail-Closed Synthesis Engine | **AUTHORITATIVE** | `ACTIVE (Fail-Closed)` |
| **Challenger** | **Histogram GBDT (HGB)** | LightGBM-style Binned Gradient Boosting | **CHALLENGER** | `BENCHMARK_ONLY` |
| **Challenger** | **Random Forest** | 200 Breiman Decision Trees | **CHALLENGER** | `BENCHMARK_ONLY` |
| **Challenger** | **Calibrated Logistic Regression** | $\ell_2$-regularized Logistic Regression | **CHALLENGER** | `BENCHMARK_ONLY` |
| **Explainability** | **Tree SHAP Attributions** | Native XGBoost `pred_contribs` exact Tree Attribution | **EXPLAINABILITY** | `ONLINE` |
| **Uncertainty** | **Conformal Calibration Gate** | Non-exchangeable Conformal Residual Quantiles | **CALIBRATION** | `BENCHMARK_ONLY` |

---

## Module A — Dynamic Anomaly Intelligence

Module A answers a fundamental manufacturing question:
> *"What is statistically abnormal about this device or measurement relative to its governed reference lot or baseline population?"*

```
Robust MAD (Parametric Z-Scores)
       +
COPOD (Non-Parametric Tail Copula)   ──▶ Anomaly Fusion Engine ──▶ Anomaly Status & Evidence Card
       +                                                            (PASS / MONITOR / REJECT)
Isolation Forest (optional when trees are supplied)
```

* **Part Average Testing (PAT / Robust MAD):** Evaluates parameter distributions for $I_{\text{ddq}}$, $I_{\text{leak}}$, and $t_{\text{pd}}$ against lot medians and robust spreads ($\text{MAD} = \text{median}(|x_i - \tilde{x}|)$).
* **COPOD (Copula-Based Outlier Detection):** Measures joint left-tail and right-tail empirical CDF probabilities without imposing parametric Gaussian assumptions.
* **Isolation Forest:** Partitions the multi-channel parametric space to isolate sparse spatial anomalies.
* **Lot-Relative Reference Governance:** When a valid `lot_id` is supplied with $\ge 20$ samples, anomaly detection calibrates against lot-specific statistics; otherwise, it safely transitions to global reference tables (`GLOBAL_FALLBACK`).
* **Distinction of Anomaly Score vs. Probability:** Anomaly scores quantify distance from population normality; they are never treated as calibrated failure probabilities.

---

## Module B — 168h Continuous Prognostics

Module B performs forward degradation forecasting from early-burn-in checkpoints ($0\text{h}$ and $24\text{h}$) to project device state at the full $168\text{h}$ qualification horizon.

* **Trajectory Construction:** Computes longitudinal rate of drift ($\Delta I_{\text{ddq}}/\Delta t$, $\Delta I_{\text{leak}}/\Delta t$, $\Delta t_{\text{pd}}/\Delta t$).
* **Bayesian GPR Kernel Math:** Evaluates stationary RBF and Matérn covariance kernels against pre-computed support points to calculate expected degradation $\mu(168\text{h})$ and analytical variance $\sigma^2(168\text{h})$.
* **Boundary Crossing Analysis:** Evaluates whether projected degradation exceeds physical threshold limits at $168\text{h}$ ($I_{\text{ddq}} > 35.0\,\mu\text{A}$, $I_{\text{leak}} > 250.0\,\mu\text{A}$, $t_{\text{pd}} > 16.0\,\text{ns}$).
* **Temporal Boundary Isolation:** The screening decision uses exclusively $t \le 24\text{h}$ observations. Future measurements ($t > 24\text{h}$) are strictly segregated for retrospective evaluation.
* **Insufficient History Protection:** When single-point telemetry is supplied without a $0\text{h}$ baseline, Module B reports `INSUFFICIENT_HISTORY` rather than hallucinating zero drift.

---

## Latent-Defect Risk Intelligence

The authoritative classifier operates on the **28-Feature Continuous Production Vector**:

* **16 Raw Telemetry Channels:** Supply voltage ($V_{\text{dd}}$), output voltage ($V_{\text{out}}$), operating current ($I_{\text{dd}}$), standby leakage ($I_{\text{leak}}$), channel resistance ($R$), capacitance ($C$), threshold voltage ($V_{\text{th}}$), frequency ($f$), propagation delay ($t_{\text{pd}}$), setup time ($t_{\text{su}}$), hold time ($t_{\text{h}}$), timing margin, temperature ($T$), dynamic power, total power, and burn-in test duration.
* **7 Engineered Physical Features:** Voltage headroom ($V_{\text{dd}} - V_{\text{th}}$), voltage utilization ($V_{\text{th}}/V_{\text{dd}}$), leakage fraction ($I_{\text{leak}}/I_{\text{dd}}$), power efficiency ($P_{\text{dyn}}/I_{\text{dd}}$), normalized timing margin ($t_{\text{margin}}/t_{\text{pd}}$), frequency-delay product ($f_{\mathrm{MHz}} \cdot t_{\mathrm{pd,ns}} / 1000$ cycles), and thermal delta ($T - 25.0^\circ\text{C}$).
* **5 Equipment Encodings:** One-hot indicator features for stations `EQP-101` through `EQP-105`.

### Key Reliability Concept: Multi-Channel Separation
A component may exhibit nominal single-point telemetry (e.g., normal $I_{\text{ddq}}$ and $I_{\text{leak}}$ at $24\text{h}$) and register zero anomaly under Module A, yet harbor elevated latent risk due to high thermal-voltage interaction. PREDICTA catches these latent defects through its multi-model fusion policy.

---

## Physics-Aware Reliability Evidence

PREDICTA incorporates first-principles physical degradation models to assess environmental and electrical stress:

* **Arrhenius Reaction Kinetics:** Quantifies thermal acceleration factor:
  $$AF_{\text{Arrhenius}} = \exp\left[ \frac{E_a}{k_B} \left( \frac{1}{T_{\text{use}}} - \frac{1}{T_{\text{stress}}} \right) \right], \quad E_a = 0.70\text{ eV}$$
* **Black's Electromigration Model:** Evaluates mean-time-to-failure reduction under elevated current density:
  $$\text{MTTF Ratio} \propto J^{-n} \exp\left(\frac{E_a}{k_B T}\right), \quad n = 2.0$$
* **Thermal Junction Margin:** Assesses die junction temperature headroom:
  $$T_{\text{margin}} = T_{\text{max}} - (T_{\text{ambient}} + P_{\text{total}} \cdot \theta_{JA})$$
* **Role in Decision:** Physical evidence provides consistency validation and stress indices. It corroborates statistical predictions without claiming direct physical causality on synthetic benchmarks.

---

## Decision Governance

PREDICTA does not leave disposition decisions to ungoverned heuristics. All evidence streams converge into a centralized fail-closed decision engine:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       CENTRALIZED GOVERNANCE MATRIX                        │
├───────────────────────────────────┬─────────────────────────────────────────┤
│ Condition Trigger                 │ Governed Operational Disposition        │
├───────────────────────────────────┼─────────────────────────────────────────┤
│ XGBoost P ≥ 0.65                  │ REJECT (Immediate Quarantine)           │
│ Module A PAT Z > 6.0σ             │ REJECT (Multivariate Spatial Anomaly)   │
│ Module B 168h Limit Exceeded      │ REJECT (Prognostic Limit Breach)        │
│ XGBoost 0.20 ≤ P < 0.65           │ MONITOR (Secondary ATE QA Review)       │
│ Module A PAT 3.0σ < Z ≤ 6.0σ      │ MONITOR (Elevated Parametric Outlier)   │
│ Module B 168h Drift Warning       │ MONITOR (Accelerated Rate of Drift)     │
│ Unseen Equipment Identifier       │ MONITOR (Out-of-Distribution Warning)   │
│ All Signals Nominal & P < 0.20    │ PASS (Proceed to Standard Screening)    │
│ Malformed / Missing Input         │ CONFIGURATION_ERROR / FAIL-CLOSED       │
└───────────────────────────────────┴─────────────────────────────────────────┘
```

---

## Digital Reliability Twin

Every qualification analysis automatically generates a reproducible **Digital Reliability Twin** record containing:

1. **Input Telemetry Snapshot:** Preserves raw sensor readings and derived physical features.
2. **Multi-Model Evidence Card:** Captures PAT Z-scores, COPOD empirical tail scores, GPR projected $168\text{h}$ drift, and XGBoost failure probability.
3. **Physics Degradation Indicators:** Arrhenius acceleration factor, electromigration index, and thermal headroom.
4. **Governed Decision Record:** Operational disposition, primary decision signal, and human-readable rationale.
5. **Cryptographic Lineage:** Linked to the immutable model SHA-256 (`91bb598a...`) and dataset manifest SHA-256 (`9a8367a9...`).
6. **Persistence Layer:** Structured in Supabase PostgreSQL with Row-Level Security (RLS) and client authentication.

---

## Data & Analysis Workflow

PREDICTA is built around a factory-grade **batch CSV data workflow**:

```mermaid
flowchart TD
    CSV["1. ATE Telemetry CSV File<br>(Single or Multi-Die Batch)"] --> UPL["2. Ingestion & Pre-flight Validation"]
    UPL --> MAP["3. Automatic Header & Feature Mapping"]
    MAP --> DQ["4. Data Quality Gate (Physical Bounds & Range Checks)"]
    DQ --> INF["5. Multi-Model Inference & Governed Decision Engine"]
    INF --> REP["6. Exportable Qualification Certificate & Reliability Passport"]
    INF --> DB["7. PostgreSQL Reliability Twin Commit"]
```

* **Batch CSV Processing:** Supports large-scale wafer/lot screening with parallelized inference, pagination, and real-time status filtering (`PASS`, `MONITOR`, `REJECT`).
* **Interactive Data Input Portal:** Provides secondary single-component manual entry with physical boundary assertions for real-time bench evaluation.

---

## Data Sources & Ecosystem

![PREDICTA-26 Data Ecosystem & Model Pipeline Architecture](docs/assets/predicta-data-ecosystem.png)
*PREDICTA-26 multi-channel data ecosystem architecture, highlighting strict separation between primary production ATE screening datasets, longitudinal prognostic degradation benchmarks, and external industry reference repositories.*

```mermaid
flowchart TD
    subgraph ProdData["1. Primary Manufacturing Datasets (Synthetic)"]
        D1["predicta_dataset_v4_production.csv<br>• 50,000 Dies, 48 Columns, 16.7 MB<br>• Partitioned: 32.5k Train / 10k Val / 7.5k Test<br>• Native XGBoost Classification Authority"]
        D2["semiconductor_synthetic_full.csv<br>• 20,000 Records, 50 Lots, 5,000 Dies<br>• 168h Prognostic Degradation Trajectories"]
    end

    subgraph SplitGov["2. Split & Cohort Isolation Manifest"]
        S1["Train Cohort: LOT-001 to LOT-035 (3,500 Dies)"]
        S2["Validation/Tune: LOT-036 to LOT-038 (300 Dies)"]
        S3["Calibration: LOT-039 to LOT-042 (400 Dies)"]
        S4["Held-Out Test: LOT-043 to LOT-050 (800 Dies / 7,500 Obs)"]
    end

    subgraph ExternalBenchmarks["3. External Benchmark Datasets (Generalization Proof)"]
        E1["NASA Prognostics Center<br>• Capacitor Degradation (EIS)<br>• Power MOSFET Run-to-Failure<br>• IGBT Thermal Overstress"]
        E2["Semiconductor Manufacturing Benchmarks<br>• STMicroelectronics AWFD Wafer Maps<br>• UCI SECOM Fab Yield Telemetry<br>• UCI AI4I 2020 Predictive Maintenance"]
    end

    D1 --> SplitGov
    D2 --> SplitGov
```

### Dataset Provenance & Governance Boundaries

| Dataset | Records / Size | Features | Role | Governance Classification |
|:---|:---:|:---:|:---|:---:|
| **`predicta_dataset_v4_production.csv`** | 50,000 / 16.7 MB | 48 | Primary XGBoost Training & Evaluation | **PRODUCTION BENCHMARK** |
| **`semiconductor_synthetic_full.csv`** | 20,000 / 4.3 MB | 24 | Module B Longitudinal Trajectories | **PROGNOSTIC BENCHMARK** |
| **NASA Capacitor Degradation** | 1,200 / 1.1 MB | 12 | External Impedance Degradation Benchmark | **EXTERNAL BENCHMARK** |
| **NASA Power MOSFET Overstress** | 850 / 890 KB | 14 | External Gate-Oxide Breakdown Benchmark | **EXTERNAL BENCHMARK** |
| **NASA IGBT Thermal Fatigue** | 640 / 720 KB | 10 | External Power Cycling Benchmark | **EXTERNAL BENCHMARK** |
| **STMicroelectronics AWFD** | 4,500 / 3.2 MB | Spatial | External Wafer Defect Pattern Benchmark | **EXTERNAL BENCHMARK** |
| **UCI SECOM Telemetry** | 1,567 / 1.8 MB | 591 | External Fab Sensor Generalization | **EXTERNAL BENCHMARK** |
| **UCI AI4I 2020 Predictive Maint.** | 10,000 / 2.1 MB | 14 | External Machine Degradation Benchmark | **EXTERNAL BENCHMARK** |

---

## Canonical Demonstration Cases

The reproducible benchmark exercises a nominal part, a static-limit escape, a forecast case and benign process drift. It reports the measured classifier probabilities and final dispositions for each. [Canonical case results](docs/PS26170_FINAL_BENCHMARK.md)

---|:---|:---:|:---:|:---:|:---|
| **Case A**<br>`NORMAL` | $25^\circ\text{C}, 1.20\text{V}, 2500\text{MHz}, 24\text{h}$<br>$I_{\text{DDQ}}=10.7\mu\text{A}, I_{\text{leak}}=111.7\text{nA}$ | PAT: $0.01\sigma$<br>COPOD: $2.10$ | $0.03\%$ | **`PASS`**<br>(Low Risk) | Nominal component with low failure probability safely passes qualification. |
| **Case B**<br>`LATENT_CRITICAL` | $125^\circ\text{C}, 1.20\text{V}, 2500\text{MHz}, 24\text{h}$<br>$I_{\text{DDQ}}=10.7\mu\text{A}, I_{\text{leak}}=111.7\text{nA}$ | PAT: $0.01\sigma$<br>COPOD: $2.10$ | $94.32\%$ | **`REJECT`**<br>(Critical Risk) | **Core Innovation:** Catches latent defect escaping single-point population anomaly checks ($Z = 0.01\sigma$). |
| **Case C**<br>`HIGH_ANOMALY` | $125^\circ\text{C}, 1.20\text{V}, 2500\text{MHz}, 24\text{h}$<br>$I_{\text{DDQ}}=25.0\mu\text{A}, I_{\text{leak}}=180.0\text{nA}$ | PAT: $20.25\sigma$<br>COPOD: $33.59$ | $96.98\%$ | **`REJECT`**<br>(Critical Risk) | Severe multi-channel anomaly quarantined under multiple independent alarms. |
| **Case D**<br>`CANONICAL_MONITOR` | $25^\circ\text{C}, 1.20\text{V}, 1000\text{MHz}, 1.0\text{h}$<br>$I_{\text{DDQ}}=10.8\mu\text{A}, I_{\text{leak}}=122.0\text{nA}$ | PAT: $1.88\sigma$<br>COPOD: $4.49$ | $0.04\%$ | **`MONITOR`**<br>(Medium Risk) | Borderline anomaly and insufficient drift history trigger secondary ATE review. |
| **Case E**<br>`DETERMINISM_REPEAT` | Exact duplicate payload of Case A | PAT: $0.01\sigma$<br>COPOD: $2.10$ | $0.03\%$ | **`PASS`**<br>(Low Risk) | Verifies $\Delta P = 0.0000000000$ and zero decision jitter across runtimes. |

---

## Scientific Scope & Limitations

> [!IMPORTANT]
> **PREDICTA-26 is a decision-support and screening acceleration engine, not an unverified replacement for formal physical fab qualification.**

1. **Synthetic Telemetry Provenance:** Primary training and evaluation datasets are generated through physics-informed synthetic simulation. While calibrated against standard CMOS physical parameters ($E_a = 0.70\text{ eV}$), physical flight qualification requires actual fab silicon telemetry.
2. **Potential Observation Window:** The 144h potential early-termination window ($168\text{h} - 24\text{h}$) is the maximum observation window available under an early-screening scenario, not a guarantee of test-time reduction for every lot.
3. **External Datasets Are Benchmarks:** External datasets (NASA, STMicroelectronics, UCI) validate algorithmic generalization only; they do not constitute multi-fab production qualification.
4. **Statistical Feature Attribution vs. Physical Causality:** SHAP and tree contribution values reflect mathematical feature attribution within the XGBoost decision space, not direct physical causality.
5. **Screening Thresholds:** The operating threshold $\theta^* = 0.20$ is an engineering governance parameter optimized for fail-closed screening trade-offs; it is not a manufacturer datasheet limit.
6. **Calibration Classification:** Conformal prediction intervals are classified as **`BENCHMARK_ONLY`**; full calibration requires empirical silicon fab distributions.
7. **Fail-Closed Safety Bias:** The governed decision engine deliberately prioritizes eliminating critical latent escapes ($FN \to 0$) over minimizing the false alarm rate, routing borderline cases to `MONITOR`.

---

## Validation Snapshot

### Early screening on held-out ATE lots

The released test file contains 7,500 measurements at checkpoints from 0h through 168h. The early benchmark evaluates the 1,920 records observed by 24h. Its label is positive when the synthetic record has a FAIL result, a latent flag, or a defect type other than NORMAL. The binary XGBoost classifier alone was trained to predict the FAIL result. Measured time to a later failure is unavailable in these snapshot labels.

| Metric on the same 1,920 early rows | Main at `dc3b918` | Updated inference |
|---|---:|---:|
| True positives / false negatives | 701 / 3 | 614 / 90 |
| False positives / true negatives | 1,202 / 14 | 322 / 894 |
| Recall | 99.57% | 87.22% |
| False-positive rate | 98.85% | 26.48% |
| Precision | 36.84% | 65.60% |
| F1 | 0.5378 | 0.7488 |

The benchmark counts REJECT and MONITOR with classifier probability ≥ 0.20 as positives. Operationally, 29 positive-label components received PASS, 70 MONITOR and 605 REJECT. Records with operating current and no standby-current reading now use PAT and COPOD references fitted to measured operating current, leakage and delay from early, nominal training rows. Records with standby measurements retain their dedicated reference. The trade-off requires evaluation on measured fab lots before operational adoption. [Benchmark and disposition counts](docs/PS26170_FINAL_BENCHMARK.md)

### Predicting failure at 168h from paired trajectories

The longitudinal challenger uses measured IDDQ, leakage and delay at 0h and 24h and their differences. The target is passing at 24h and failing at 168h under the project-defined synthetic criteria. Training used 35 lots, depth and threshold selection used 3 tuning lots, and final testing used 8 separate lots. On 800 test components the model flagged 17 of 19 latent failures, missed 2 and raised zero false alarms on 781 negatives. The small positive count limits precision of the recall estimate.

Score a trajectory CSV in the same units as the longitudinal fixture. Each component needs `component_id`, `burn_in_hour`, `iddq`, `ileak` and `tpd`. Incomplete pairs return `INSUFFICIENT_HISTORY`. This offline model has its own threshold and produces a separate score.

```bash
python -m ml.training.latent_trajectory_model score data/synthetic/semiconductor_synthetic_test.csv
python -m ml.training.latent_trajectory_model train --output scratch/latent_168h.json
```

To reproduce the ATE anomaly reference, run `python -m ml.training.fit_ate_reference`. To retrain the snapshot classifier, run `npm run train:model`. Each classifier training run writes a new candidate under `scratch/training/` and records the lot assignments for training, calibration, tuning and testing.

### Native XGBoost Model-Diagnostic Block (Separate Test Population)

*Reported in `ml/models/production/predicta_xgboost_metadata.json`; **do not use these figures as the canonical end-to-end PS-26170 FPR/recall claim**.*

| Metric | Model-Diagnostic Value |
|:---|:---:|
| **Recall** | **$99.52\%$** |
| **FNR** | **$0.48\%$** |
| **FPR** | **$1.10\%$** |
| **Precision** | **$98.06\%$** |
| **F1-Score** | **$0.9878$** |
| **ROC-AUC** | **$0.9997$** |
| **PR-AUC** | **$0.9995$** |
| **Confusion Matrix** | TN $=4,761$ · FP $=53$ · FN $=13$ · TP $=2,673$ |

### Governance & Reproducibility

- **Authoritative model version:** `4.0.0_authoritative`
- **Authoritative model SHA-256:** `91bb598ae91155674e40cb0a9f39d1e9bdeacd39875542db88b65e3668f29d98`
- **Production dataset SHA-256:** `9a8367a96a7d2dcf83a62e9c0e02ab41502b6069deebc116a0e9cd0ef45fab24`
- **Canonical PS-26170 test split SHA-256:** `413ec0b7a5175dca99742c96e106718552a213a273e4ec5a314125f1f2b936b2`
- **Reproducibility command:** `npm run benchmark:ps26170` or `python src/evaluation/ps26170_final_benchmark.py`
- **Historical v2.0 figures (including the older 97.31% recall / 7.70% FPR result) are not current production-authority metrics.**

---

## Production Deployment

* **Live Cloud Deployment:** [https://predicta-26-pi.vercel.app](https://predicta-26-pi.vercel.app)
* **Architecture:**
  * **Edge Gateway:** Vercel Edge Network with security headers (CSP, HSTS, XSS Protection).
  * **API Subsystem:** Serverless REST API handlers (`/api/health`, `/api/predict`, `/api/auth/session`).
  * **Inference Core:** Dual-runtime parity architecture (pure JavaScript XGBoost tree evaluator + native Python authority).
  * **Database Layer:** Supabase PostgreSQL with Row-Level Security (RLS) for audit trail persistence.
  * **Authentication:** Active RBAC middleware supporting `OPERATOR` and `ADMIN` roles via signed JWTs.

---

## Repository Structure

```
predicta-26/
├── api/                       # Vercel serverless function entrypoints
├── data/
│   ├── external/              # External benchmark datasets (NASA, ST, UCI)
│   └── synthetic/             # Synthetic trajectory datasets
├── docs/
│   ├── architecture/          # Architecture specifications & data flow
│   ├── assets/                # README diagrams and visual assets
│   ├── 01_PS26170_FINAL_BENCHMARK.md
│   ├── 02_SYNTHETIC_REALISM_AUDIT.md
│   ├── 03_ABLATION_STUDY.md
│   ├── 04_TEMPORAL_LEAKAGE_AUDIT.md
│   ├── 05_PRODUCTION_AUTHORITY.md
│   ├── FINAL_AUTHORITY.md     # Single cryptographic source of truth
│   └── JUDGE_GUIDE.md         # Reviewer & evaluator guide
├── ml/
│   ├── data/                  # Production training & test data manifests
│   ├── models/production/     # Authoritative production model artifacts & manifests
│   └── training/              # Native XGBoost and GPR training pipelines
├── src/
│   ├── anomaly_detection/     # Module A: PAT-MAD, COPOD, Isolation Forest
│   ├── api/                   # REST API server, auth guard & inference service
│   ├── decision_engine/       # Centralized precedence matrix & risk fusion
│   ├── evaluation/            # Scientific benchmark & ablation runners
│   ├── features/              # 28-feature continuous production contract
│   ├── physics/               # Arrhenius, Black's EM & thermal margin engine
│   └── prognostics/           # Module B: Bayesian GPR drift forecasting
├── tests/                     # Scientific integrity, parity, and E2E test suite
├── index.html                 # Semiconductor workstation web interface
├── script.js                  # Frontend workstation state & dashboard logic
├── style.css                  # Workstation styling & theme design
├── package.json               # Node.js project manifest & scripts
└── requirements.txt           # Python scientific dependencies
```

---

## Quick Start

### 1. Prerequisites
* **Node.js:** v18.0.0 or higher
* **Python:** v3.10 or v3.11
* **Git**

### 2. Clone & Install
```bash
# Clone the repository
git clone https://github.com/umeshpandeysh/predicta-26.git
cd predicta-26

# Install Node.js dependencies
npm install

# Install Python scientific dependencies
pip install -r requirements.txt
```

### 3. Run Validation Suite
```bash
# Run Node.js core tests and cross-runtime parity checks
npm run test:core

# Run scientific integrity and anti-leakage audit tests
pytest tests/test_ps26170_scientific_integrity.py

# Run complete cross-runtime parity suite
node tests/test_js_python_parity.js
```

### 4. Start Local Workstation
```bash
# Start the PREDICTA REST API and static frontend server
node src/api/server.js
```
Open [http://localhost:8000](http://localhost:8000) in your browser.

---

## Documentation Map

### Architecture & Specification
* [**Canonical Production Path**](docs/architecture/canonical-production-path.md) — End-to-end request lifecycle and execution path.
* [**PS-26170 Traceability Matrix**](docs/PS170_TRACEABILITY_MATRIX.md) — Comprehensive mapping against problem statement requirements.
* [**Module B Temporal Contract**](docs/MODULE_B_TEMPORAL_CONTRACT.md) — Feature isolation proof guaranteeing zero future leakage ($t > 24\text{h}$).

### Scientific Validation & Evidence
* [**01 — Final Comparative Benchmark**](docs/01_PS26170_FINAL_BENCHMARK.md) — Head-to-head evaluation against baseline models.
* [**02 — Synthetic Realism Audit**](docs/02_SYNTHETIC_REALISM_AUDIT.md) — 10-level synthetic difficulty and physics degradation validation.
* [**03 — Progressive Ablation Study**](docs/03_ABLATION_STUDY.md) — 6-stage layer ablation demonstrating multi-model performance.
* [**04 — Temporal Leakage Red-Team Audit**](docs/04_TEMPORAL_LEAKAGE_AUDIT.md) — 14-point audit confirming strict temporal segregation.
* [**05 — Production Authority & Cryptographic Hashes**](docs/05_PRODUCTION_AUTHORITY.md) — SHA-256 artifact manifest verification.
* [**Hidden-Test Integrity Provenance**](docs/HIDDEN_TEST_INTEGRITY.md) — Cohort isolation proof preventing test-set tuning.
* [**OOD & Insufficient Evidence Case**](docs/OOD_INSUFFICIENT_EVIDENCE_CASE.md) — Verification of fail-closed behavior on out-of-distribution inputs.

### Governance & Reviewer Guides
* [**Authoritative Single Source of Truth**](docs/FINAL_AUTHORITY.md) — Core repository parameters, thresholds, and governance policies.
* [**Reviewer & Evaluator Guide**](docs/JUDGE_GUIDE.md) — Step-by-step walkthrough for evaluating PREDICTA-26.
* [**Economic Impact Model**](docs/ECONOMIC_IMPACT_MODEL.md) — Quantitative decision model analyzing screening trade-offs.

---

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.
