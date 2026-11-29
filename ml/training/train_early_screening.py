"""Fit early screening models using disjoint synthetic lots and freeze portable parameters."""
import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LinearRegression, QuantileRegressor
from sklearn.metrics import average_precision_score

from src.features.feature_contract import RAW_NUMERICAL_FEATURES
from src.evaluation.latent_trajectory import build_trajectory_dataset

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "ml/models/early_screening"
CHANNELS = ["iddq", "ileak", "tpd"]
EARLY = [f"{c}_{h}h" for h in (0, 24) for c in CHANNELS]


def save(name, data):
    (OUT / name).write_text(json.dumps(data, allow_nan=False, separators=(",", ":")) + "\n")


def train_snapshot():
    def load(split):
        df = pd.read_csv(ROOT / f"ml/data/processed/{split}.csv")
        return df.loc[df.burn_in_hour.between(0, 24)].copy()

    train, val, test = (load(s) for s in ("train", "validation", "test"))
    if any(set(a.lot_id) & set(b.lot_id) for a, b in [(train, val), (train, test), (val, test)]):
        raise ValueError("Snapshot lot overlap")
    val_lots = sorted(val.lot_id.unique())
    tune = val[val.lot_id.isin(val_lots[::2])]
    cal = val[val.lot_id.isin(val_lots[1::2])]
    def labels(df):
        return (df.result.eq("FAIL") | df.is_latent.eq(1) | df.defect_type.ne("NORMAL")).to_numpy()

    features = RAW_NUMERICAL_FEATURES
    candidates = {}
    for leaves in (7, 15, 31):
        m = HistGradientBoostingClassifier(max_leaf_nodes=leaves, max_iter=120, learning_rate=.08,
                                           early_stopping=False, l2_regularization=1., random_state=42)
        m.fit(train[features], labels(train))
        candidates[leaves] = (average_precision_score(labels(tune), m.predict_proba(tune[features])[:, 1]), m)
    chosen = max(candidates, key=lambda k: candidates[k][0])
    model = candidates[chosen][1]
    p = model.predict_proba(cal[features])[:, 1]
    # Scores on the boundary go to review. Thresholds target 1% escapes and 2% healthy rejects.
    low = float(np.quantile(p[labels(cal)], .01, method="lower"))
    high = float(np.quantile(p[~labels(cal)], .98, method="higher"))
    if low > high:
        low = high = (low + high) / 2
    trees = []
    for (tree,) in model._predictors:
        nodes = tree.nodes
        exported = [None] * len(nodes)
        def export(index):
            n = nodes[index]
            if n["is_leaf"]:
                average = float(n["value"])
                exported[index] = [average]
                return average
            left, right = int(n["left"]), int(n["right"])
            left_mean, right_mean = export(left), export(right)
            average = (left_mean * nodes[left]["count"] + right_mean * nodes[right]["count"]) / n["count"]
            exported[index] = [int(n["feature_idx"]), float(n["num_threshold"]), left, right, float(average)]
            return average
        export(0)
        trees.append(exported)
    save("snapshot.json", dict(features=features, base=float(model._baseline_prediction.item()),
                               trees=trees, pass_below=low, reject_above=high))
    def counts(df):
        y = labels(df)
        scores = model.predict_proba(df[features])[:, 1]
        return {name: {k: int((mask & t).sum()) for k, t in
                       [("PASS", scores < low), ("MONITOR", (scores >= low) & (scores <= high)), ("REJECT", scores > high)]}
                for name, mask in [("positive", y), ("negative", ~y)]}
    return dict(target="result FAIL or is_latent or defect_type other than NORMAL", features=features,
                selection_average_precision={k: v[0] for k, v in candidates.items()}, selected_leaves=chosen,
                tuning_lots=sorted(tune.lot_id.unique()), calibration_lots=sorted(cal.lot_id.unique()),
                training_rows=len(train), calibration=counts(cal), test_lots=sorted(test.lot_id.unique()), test=counts(test))


def train_trajectory():
    manifest = json.loads((ROOT / "ml/data/split_manifest.json").read_text())
    source = ROOT / "data/synthetic/semiconductor_synthetic_full.csv"
    assert hashlib.sha256(source.read_bytes()).hexdigest() == manifest["dataset_sha256"]
    df = pd.read_csv(source)
    wide = df.pivot(index=["lot_id", "component_id"], columns="burn_in_hour", values=CHANNELS)
    wide.columns = [f"{c}_{h}h" for c, h in wide.columns]
    wide = wide.reset_index()
    truth = build_trajectory_dataset(df).set_index("component_id")
    wide["latent_168h_failure"] = wide.component_id.map(truth.latent_168h_failure).astype(int)
    wide["passed_24h"] = wide.component_id.map(truth.state_24h).eq("PASS").astype(int)
    lots = manifest["lots"]
    partitions = {key: wide.lot_id.isin(ids) for key, ids in lots.items()}
    assert sum(map(len, lots.values())) == wide.lot_id.nunique()
    assert sum(partitions.values()).eq(1).all()
    train, tune, cal, test = [partitions[k] for k in ("train", "validation_tune", "calibration", "test")]
    early = wide[EARLY].to_numpy()
    delta = early[:, 3:] - early[:, :3]
    x = np.column_stack([early[:, 3:], delta, np.maximum(delta, 0)])
    center, scale = x[train].mean(axis=0), x[train].std(axis=0)
    x = (x - center) / np.where(scale == 0, 1, scale)
    model = dict(channels=CHANNELS, early=EARLY, center=center.tolist(), scale=scale.tolist(), forecasts={})
    report = {}
    for i, c in enumerate(CHANNELS):
        last = early[:, 3 + i]
        actual = wide[f"{c}_168h"].to_numpy()
        target = actual - last
        options = {"persistence": (0., np.zeros(x.shape[1]))}
        for name, reg in [("linear_regression", LinearRegression()),
                          ("median_regression", QuantileRegressor(alpha=.005, solver="highs"))]:
            reg.fit(x[train], target[train])
            options[name] = (float(reg.intercept_), reg.coef_)
        def pred(name):
            intercept, coef = options[name]
            return np.maximum(0, last + intercept + x @ coef)
        errors = {k: float(np.mean(abs(pred(k)[tune] - actual[tune]))) for k in options}
        best = min(errors, key=errors.get)
        forecast = pred(best)
        residual = abs(forecast - actual)
        n = int(cal.sum())
        radius = float(np.sort(residual[cal])[min(n, int(np.ceil(.90 * (n+1))))-1])
        intercept, coef = options[best]
        model["forecasts"][c] = dict(method=best, intercept=intercept, coef=coef.tolist(), radius90=radius)
        report[c] = dict(tuning_mae=errors, selected=best, test_mae=float(residual[test].mean()),
                         persistence_mae=float(abs(target[test]).mean()), coverage90=float((residual[test] <= radius).mean()))
    save("trajectory.json", model)
    sample = wide.loc[wide.lot_id.eq("LOT-SYN-048")]
    keys = ["component_id", "lot_id"]
    demo = ROOT / "examples" / "screening"
    demo.mkdir(parents=True, exist_ok=True)
    sample[keys + EARLY].to_csv(demo / "lot048_early.csv", index=False)
    sample[keys + [f"{c}_168h" for c in CHANNELS] + ["passed_24h","latent_168h_failure"]].to_csv(demo / "lot048_outcomes.csv", index=False)
    return dict(source_sha256=manifest["dataset_sha256"], partitions={k:int(m.sum()) for k,m in partitions.items()},
                units={"iddq":"µA","ileak":"µA","tpd":"ns"}, forecasts=report)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    save("validation.json", dict(snapshot=train_snapshot(), trajectory=train_trajectory()))
