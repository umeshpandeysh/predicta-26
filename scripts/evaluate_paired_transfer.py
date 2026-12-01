"""Score the shipping Node implementation on AETHER's published held-out split."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import numpy as np
import pandas as pd

from ml.training.train_early_screening import CHANNELS, EARLY, OUT, ROOT
from ml.training.train_paired_profile import SOURCE_COMMIT, SOURCE_SHA256


def metrics(test, decisions, points):
    scored = decisions != "DEFER"
    flag = decisions.isin(["REJECT", "MONITOR", "HOLD"])
    y = test.is_defective
    cm = {
        "TP": int((flag & y).sum()),
        "FP": int((flag & ~y).sum()),
        "TN": int((scored & ~flag & ~y).sum()),
        "FN": int((scored & ~flag & y).sum()),
    }
    return dict(
        **cm,
        dispositions={
            band: {cls: int(((decisions == band) & mask).sum()) for cls, mask in (("healthy", ~y), ("defective", y))}
            for band in sorted(set(decisions))
        },
        mae={c: float(abs(points[c][scored] - test.loc[scored, c + "_168h"]).mean()) if scored.any() else None for c in CHANNELS},
        missed_by_type=test.loc[scored & y & ~flag, "defect_type"].value_counts().to_dict(),
    )


def score(test, early, name):
    outputs = []
    for _, group in early.groupby("lot_id", sort=True):
        payload = dict(mode="trajectory", profile=name, records=group.to_dict("records"))
        run = subprocess.run(
            ["node", str(ROOT / "src/api/early_screening.js")],
            input=json.dumps(payload),
            capture_output=True,
            text=True,
            check=True,
        )
        outputs.extend(json.loads(run.stdout)["results"])
    result = pd.DataFrame(outputs).rename(columns={"component_id": "part_id"}).set_index(["lot_id", "part_id"])
    if not result.index.equals(test.index):
        raise ValueError("Scored devices do not match outcomes")
    points = {c: result.forecasts.map(lambda f: f[c]["predicted_168h"] if f else np.nan) for c in CHANNELS}
    return metrics(test, result.disposition, points)


def evaluate(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise ValueError("CSV checksum does not match published revision")
    data = pd.read_csv(path)
    test = data.loc[data.split == "test"].copy()
    profile = json.loads((OUT / "aether_synthetic.json").read_text())
    lots = set(test.lot_id.unique())
    if not lots or any(lots.intersection(profile[key]) for key in ("training_lots", "tuning_lots", "calibration_lots")):
        raise ValueError("Test lots must be unseen during development")
    test = test.set_index(["lot_id", "part_id"], verify_integrity=True).sort_index()
    early = test[EARLY].reset_index().rename(columns={"part_id": "component_id"})
    report = dict(
        source_commit=SOURCE_COMMIT,
        source_sha256=SOURCE_SHA256,
        lots=sorted(lots),
        n=len(test),
        target="Upstream is_defective on every published test part. HOLD and MONITOR count as flagged. DEFER has no forecast and is excluded from TP, FP, TN and FN.",
        units={"iddq": "µA", "ileak": "µA", "tpd": "ns"},
        systems={},
    )

    for name in ("predicta", "aether_synthetic"):
        report["systems"][name] = score(test, early, name)
    if not set(test.decision) <= {"PASS", "HOLD", "REJECT"}:
        raise ValueError("Unexpected upstream verdict")
    report["systems"]["aether_published"] = metrics(
        test, test.decision, {c: test["pred_" + c + "_168h"] for c in CHANNELS}
    )
    report["forecast_baselines"] = {
        c: {
            "persistence": float((test[c + "_24h"] - test[c + "_168h"]).abs().mean()),
            "linear_extrapolation": float(
                (np.maximum(0, 7 * test[c + "_24h"] - 6 * test[c + "_0h"]) - test[c + "_168h"]).abs().mean()
            ),
        }
        for c in CHANNELS
    }
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    output_mode = parser.add_mutually_exclusive_group()
    output_mode.add_argument("--write", action="store_true")
    output_mode.add_argument("--report", action="store_true", help="Print a new run without replacing or checking archived results")
    parser.add_argument("--fresh-seed", type=int, help="Verify a regeneration from the pinned upstream simulator")
    args = parser.parse_args()
    if args.fresh_seed is None:
        output = evaluate(args.csv)
        dest = OUT / "transfer_validation.json"
    else:
        data = pd.read_csv(args.csv)
        # The generator appends the same worked example every time.
        test = data.loc[data.lot_id != "LOTSIH"].set_index(["lot_id", "part_id"], verify_integrity=True).sort_index()
        early = test[EARLY].reset_index().rename(columns={"part_id": "component_id"})
        report = score(test, early, "aether_synthetic")
        output = dict(
            seed=args.fresh_seed,
            source_commit=SOURCE_COMMIT,
            lots=test.index.get_level_values(0).nunique(),
            n=len(test),
            model_sha256=hashlib.sha256((OUT / "aether_synthetic.json").read_bytes()).hexdigest(),
            data_sha256=hashlib.sha256(args.csv.read_bytes()).hexdigest(),
            result=report,
        )
        dest = OUT / "fresh_family_validation.json"
    if args.write:
        dest.write_text(json.dumps(output, indent=2, allow_nan=False) + "\n")
    elif not args.report and json.loads(dest.read_text()) != output:
        raise SystemExit("Published transfer results differ")
    print(json.dumps(output, indent=2))
