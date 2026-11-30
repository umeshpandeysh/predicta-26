"""Fit the optional three-channel profile on the published AETHER synthetic family.

Run with the upstream screening_results.csv path. The digest pins the source and
split assignments. Test rows never enter model selection, fitting or calibration.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler

from ml.training.train_early_screening import CHANNELS, EARLY, OUT, export_trees

SOURCE_SHA256 = "b8be04c676f5e1b2cffbc481c8f38ad85d4c1ce0aada668d38b0d1976e365677"
SOURCE_COMMIT = "a5b8e30d35b5e9b244791b5266a1e955a5a0a962"
MIN_PEERS = 8


def peer_features(df, floor):
    raw = df[EARLY].to_numpy()
    local = pd.DataFrame(np.column_stack([raw[:, 3:], raw[:, 3:] - raw[:, :3]]), index=df.index)
    deviations = local - local.groupby(df.lot_id).transform("median")
    mad = deviations.abs().groupby(df.lot_id).transform("median")
    return np.column_stack([raw, local.iloc[:, 3:], deviations / (1.4826 * mad + floor)])


def tree_artifact(model):
    return {"base": float(model._baseline_prediction.item()), "trees": export_trees(model)}


def fit(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise ValueError("Unexpected AETHER data revision")
    fields = ["split", "part_id", "lot_id", "is_defective", *EARLY]
    fields += [f"{c}_168h" for c in CHANNELS] + [f"datasheet_{c}_max" for c in CHANNELS]
    data = pd.read_csv(path, usecols=fields)
    if data.duplicated(["lot_id", "part_id"]).any() or data.groupby("lot_id").split.nunique().max() != 1:
        raise ValueError("Invalid device or lot split")
    train = data.loc[data.split == "train"]
    val = data.loc[data.split == "val"]
    lots = sorted(val.lot_id.unique())
    tune = val[val.lot_id.isin(lots[::2])]
    cal = val[val.lot_id.isin(lots[1::2])]
    if not all(len(s) and s.groupby("lot_id").size().min() >= MIN_PEERS for s in [train, tune, cal]):
        raise ValueError("Insufficient development lots")
    raw = train[EARLY].to_numpy()
    floor = 0.05 * np.column_stack([raw[:, 3:], raw[:, 3:] - raw[:, :3]]).std(axis=0).clip(min=1e-9)
    x, xt, xc = [peer_features(s, floor) for s in [train, tune, cal]]
    clf = HistGradientBoostingClassifier(
        max_leaf_nodes=7, max_iter=100, l2_regularization=2, early_stopping=False, random_state=26170
    ).fit(x, train.is_defective)
    cp = clf.predict_proba(xc)[:, 1]
    # A known calibration defect at the boundary is always held. Reject only beyond
    # the 99th percentile of healthy calibration scores, or on measured spec failure.
    low = float(cp[cal.is_defective].min())
    high = max(low, float(np.quantile(cp[~cal.is_defective], 0.99, method="higher")))
    scaler = StandardScaler().fit(x)
    model = dict(
        name="aether_synthetic",
        source_commit=SOURCE_COMMIT,
        data_sha256=SOURCE_SHA256,
        support_min=raw.min(axis=0).tolist(),
        support_max=raw.max(axis=0).tolist(),
        min_peers=MIN_PEERS,
        floor=floor.tolist(),
        limits={},
        classifier=tree_artifact(clf),
        pass_below=low,
        reject_above=high,
        forecasts={},
        training_lots=sorted(train.lot_id.unique()),
        tuning_lots=lots[::2],
        calibration_lots=lots[1::2],
    )
    for i, c in enumerate(CHANNELS):
        limit = train[f"datasheet_{c}_max"].unique()
        if len(limit) != 1:
            raise ValueError("This profile requires one device specification")
        model["limits"][c] = float(limit[0])
        last = 3 + i
        y = train[f"{c}_168h"].to_numpy() - x[:, last]
        ridge = Ridge(alpha=1.0).fit(scaler.transform(x), y)
        coef = ridge.coef_ / scaler.scale_
        intercept = float(ridge.intercept_ - coef @ scaler.mean_)
        tree = HistGradientBoostingRegressor(
            max_leaf_nodes=7, max_iter=100, l2_regularization=2, early_stopping=False, random_state=26170
        ).fit(x, y)

        def predictions(features):
            at24 = features[:, last]
            return {
                "persistence": at24,
                "linear_extrapolation": np.maximum(0, at24 + 6 * features[:, 6 + i]),
                "ridge": np.maximum(0, at24 + intercept + features @ coef),
                "boosted": np.maximum(0, at24 + tree.predict(features)),
            }

        options = predictions(xt)
        tuning_mae = {k: float(abs(v - tune[f"{c}_168h"]).mean()) for k, v in options.items()}
        selected = min(tuning_mae, key=tuning_mae.get)
        residual = abs(predictions(xc)[selected] - cal[f"{c}_168h"])
        radius = max(
            float(np.sort(g)[min(len(g), int(np.ceil(0.9 * (len(g) + 1)))) - 1])
            for _, g in residual.groupby(cal.lot_id)
        )
        forecast = dict(
            method=selected, tuning_mae=tuning_mae, ridge_intercept=intercept, ridge_coef=coef.tolist(), radius90=radius
        )
        if selected == "boosted":
            forecast["model"] = tree_artifact(tree)
        model["forecasts"][c] = forecast
    (OUT / "aether_synthetic.json").write_text(json.dumps(model, allow_nan=False, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    fit(parser.parse_args().csv)
