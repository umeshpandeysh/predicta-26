"""Replay the production JS scoring path on an independently authored simulator."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import numpy as np
import pandas as pd

from ml.training.controlled_families import SOURCES, load_family
from ml.training.train_early_screening import CHANNELS, EARLY, OUT, ROOT


def evaluate(name, source, seed=None, profile=None):
    profile = profile or name
    data = load_family(name, source, seed if name == "burnin_24f" else None)
    if name == "aabhas_synthetic":
        used_seed = json.loads((source / "config.json").read_text())["config"]["seed"]
        if seed is not None and seed != used_seed:
            raise ValueError("Aabhas data directory uses a different generator seed")
    else:
        used_seed = seed if seed is not None else 26170
    model_file = OUT / ("trajectory.json" if profile == "predicta" else profile + ".json")
    model = json.loads(model_file.read_text())
    test = data.loc[data.split == "test"].sort_values(["lot_id", "component_id"])
    dev_lots = set(model.get("training_lots", []) + model.get("tuning_lots", []) + model.get("calibration_lots", []))
    if profile == name and set(test.lot_id) & dev_lots:
        raise ValueError("Held-out lot IDs overlap development")
    valid = test.dropna(subset=EARLY)
    output = []
    for _, group in valid.groupby("lot_id", sort=True):
        inputs = group[["component_id", "lot_id", *EARLY]].to_dict("records")
        run = subprocess.run(
            ["node", str(ROOT / "src/api/early_screening.js")],
            input=json.dumps({"mode": "trajectory", "profile": profile, "records": inputs}, allow_nan=False),
            text=True, capture_output=True, check=True,
        )
        output.extend(json.loads(run.stdout)["results"])
    ids = ["lot_id", "component_id"]
    result = pd.DataFrame(output).set_index(ids, verify_integrity=True)
    truth = valid.set_index(ids, verify_integrity=True)
    if not truth.index.equals(result.index):
        raise ValueError("Prediction and outcome IDs differ")

    def counts(rows):
        return {band: {"defective": int((rows.eq(band) & truth.is_defective).sum()),
                       "healthy": int((rows.eq(band) & ~truth.is_defective).sum())}
                for band in ["PASS", "MONITOR", "REJECT", "DEFER"]}

    report = dict(family=name, profile=profile, generator_seed=used_seed, source_commit=SOURCES[name][1],
                  model_sha256=hashlib.sha256(model_file.read_bytes()).hexdigest(),
                  input_sha256=hashlib.sha256(valid[ids+EARLY].to_csv(index=False).encode()).hexdigest(),
                  lots=int(test.lot_id.nunique()), total=len(test), complete_early_pairs=len(valid),
                  missing_early_defects=int(test.is_defective.sum()-valid.is_defective.sum()),
                  dispositions=counts(result.disposition), forecasts={})
    for c in CHANNELS:
        mask = result.disposition.ne("DEFER") & truth[c+"_168h"].notna()
        forecasts = pd.DataFrame(result.loc[mask, "forecasts"].map(lambda v: v[c]).tolist())
        if forecasts.empty:
            report["forecasts"][c] = {"n": 0}
            continue
        observed = truth.loc[mask, c+"_168h"].to_numpy()
        error = (forecasts.predicted_168h-observed).abs()
        report["forecasts"][c] = {
            "n": len(observed), "mae": float(error.mean()),
            "persistence_mae": float((forecasts.measured_24h-observed).abs().mean()),
            "linear_mae": float(np.abs(forecasts.baselines.map(lambda x: x["linear_extrapolation"])-observed).mean()),
            "interval_coverage": float(((forecasts.lower90 <= observed) & (observed <= forecasts.upper90)).mean()),
            "mean_interval_width": float((forecasts.upper90-forecasts.lower90).mean()),
        }
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("family", choices=SOURCES)
    parser.add_argument("source", type=Path)
    parser.add_argument("--seed", type=int)
    parser.add_argument("--profile", choices=["predicta"], help="Replay the original framed profile as a family-mismatch control")
    args = parser.parse_args()
    print(json.dumps(evaluate(args.family, args.source, args.seed, args.profile), indent=2, allow_nan=False))
