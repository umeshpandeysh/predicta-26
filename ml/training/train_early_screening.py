"""Fit early screening models using disjoint synthetic lots and freeze portable parameters."""
import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LinearRegression, QuantileRegressor, Ridge
from sklearn.metrics import average_precision_score

from src.features.feature_contract import RAW_NUMERICAL_FEATURES
from src.evaluation.latent_trajectory import build_trajectory_dataset

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "ml/models/early_screening"
CHANNELS = ["iddq", "ileak", "tpd"]
EARLY = [f"{c}_{h}h" for h in (0, 24) for c in CHANNELS]


def save(name, data):
    (OUT / name).write_text(json.dumps(data, allow_nan=False, separators=(",", ":")) + "\n")


def export_trees(model):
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
    return trees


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
    trees = export_trees(model)
    save("snapshot.json", dict(features=features, base=float(model._baseline_prediction.item()),
                               trees=trees, pass_below=low, reject_above=high))
    def counts(df):
        y = labels(df)
        scores = model.predict_proba(df[features])[:, 1]
        return {name: {k: int((mask & t).sum()) for k, t in
                       [("PASS", scores < low), ("MONITOR", (scores >= low) & (scores <= high)), ("REJECT", scores > high)]}
                for name, mask in [("positive", y), ("negative", ~y)]}
    # Learn within-checkpoint deviations from the measurements available together at scoring time.
    # Each sensor has a training-derived noise floor so a nearly constant lot stays well conditioned.
    scale_floor = .1 * train.loc[~labels(train), features].std(ddof=0).clip(lower=1e-8)
    min_group = 32
    names = features + [f"{f}_minus_lot_median" for f in features] + [f"{f}_lot_deviation" for f in features]

    def peer_features(frame):
        grouped = frame.groupby(["lot_id", "burn_in_hour"], sort=False)[features]
        delta = frame[features] - grouped.transform("median")
        mad = delta.abs().groupby([frame.lot_id, frame.burn_in_hour], sort=False).transform("median")
        sizes = frame.groupby(["lot_id", "burn_in_hour"]).lot_id.transform("size")
        return np.column_stack([frame[features], delta, delta / (mad + scale_floor)]), sizes.to_numpy() >= min_group

    train_x, train_ok = peer_features(train)
    tune_x, tune_ok = peer_features(tune)
    tune_labels = labels(tune)[tune_ok]
    peer_models = {}
    for leaves in (7, 15, 31):
        candidate = HistGradientBoostingClassifier(max_leaf_nodes=leaves, max_iter=160, learning_rate=.08,
                                                   early_stopping=False, l2_regularization=1., random_state=42)
        candidate.fit(train_x[train_ok], labels(train)[train_ok])
        scores = candidate.predict_proba(tune_x[tune_ok])[:, 1]
        boundary = np.quantile(scores[tune_labels], .01, method="lower")
        peer_models[leaves] = (float(np.mean(scores[~tune_labels] >= boundary)), candidate)
    winner = min(peer_models, key=lambda k: peer_models[k][0])
    peer = peer_models[winner][1]
    cal_x, cal_ok = peer_features(cal)
    scores = peer.predict_proba(cal_x[cal_ok])[:, 1]
    cal_labels = labels(cal)[cal_ok]
    pass_below = float(np.quantile(scores[cal_labels], .005, method="lower"))
    reject_above = float(np.quantile(scores[~cal_labels], .98, method="higher"))
    if pass_below >= reject_above:
        raise ValueError("Calibration has no ordered pass and reject thresholds")
    # Permit a subset of single-device MONITOR decisions to pass only with strong
    # peer evidence. Estimate the boundary from development lots only.
    val_x, enabled = peer_features(val)
    val_peer = peer.predict_proba(val_x[enabled])[:, 1]
    val_single = model.predict_proba(val[features])[:, 1][enabled]
    disagreement = labels(val)[enabled] & (val_single >= low) & (val_single <= high) & (val_peer < pass_below)
    review_pass_below = float(val_peer[disagreement].min() / 2) if disagreement.any() else 0.0
    save("snapshot_peer.json", dict(features=names, min_group=min_group, scale_floor=scale_floor.tolist(),
                                    base=float(peer._baseline_prediction.item()), trees=export_trees(peer),
                                    pass_below=pass_below, reject_above=reject_above, review_pass_below=review_pass_below))

    def dispositions(frame, policy="conservative"):
        single = model.predict_proba(frame[features])[:, 1]
        result = np.where(single < low, "PASS", np.where(single > high, "REJECT", "MONITOR"))
        x, enabled = peer_features(frame)
        if enabled.any():
            score = peer.predict_proba(x[enabled])[:, 1]
            new = np.where(score < pass_below, "PASS", np.where(score > reject_above, "REJECT", "MONITOR"))
            other = result[enabled]
            veto = other == "REJECT"
            if policy == "conservative":
                veto |= other == "MONITOR"
            elif policy == "calibrated_review":
                veto |= (other == "MONITOR") & (score >= review_pass_below)
            new[(new == "PASS") & veto] = "MONITOR"
            result[enabled] = new
        return result

    def summarize(frame, decision):
        y = labels(frame)
        return {k: {v: int(np.sum(mask & (decision == v))) for v in ("PASS", "MONITOR", "REJECT")}
                for k, mask in (("positive", y), ("negative", ~y))}

    test_decision = dispositions(test)
    return dict(target="result FAIL or is_latent or defect_type other than NORMAL", features=features,
                selection_average_precision={k: v[0] for k, v in candidates.items()}, selected_leaves=chosen,
                tuning_lots=sorted(tune.lot_id.unique()), calibration_lots=sorted(cal.lot_id.unique()),
                training_rows=len(train), single_calibration=counts(cal), single_test=counts(test),
                reduced_review_test=summarize(test, dispositions(test, "reduced_review")),
                calibrated_review_test=summarize(test, dispositions(test, "calibrated_review")),
                peer_selection_healthy_flag_rate={k: v[0] for k, v in peer_models.items()}, selected_peer_leaves=winner,
                calibration=summarize(cal, dispositions(cal)), test_lots=sorted(test.lot_id.unique()),
                test_by_lot={lot: summarize(test[test.lot_id == lot], test_decision[test.lot_id == lot])
                             for lot in sorted(test.lot_id.unique())}, test=summarize(test, test_decision))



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
    model = dict(channels=CHANNELS, early=EARLY, center=center.tolist(), scale=scale.tolist(), forecasts={},
                 support_min=early[train].min(axis=0).tolist(), support_max=early[train].max(axis=0).tolist())
    report = {}
    for i, c in enumerate(CHANNELS):
        last = early[:, 3 + i]
        actual = wide[f"{c}_168h"].to_numpy()
        target = actual - last
        options = {"persistence": (0., np.zeros(x.shape[1]))}
        for name, reg in [("linear_regression", LinearRegression()), ("ridge", Ridge(alpha=1.0)),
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
        def calibrated_radius(values):
            n = len(values)
            return float(np.sort(values)[min(n, int(np.ceil(.90 * (n + 1)))) - 1])
        # Protect the weakest calibration lot. Interval width is measured alongside test coverage.
        radius = max(calibrated_radius(residual[wide.lot_id.eq(lot)]) for lot in lots["calibration"])
        ridge_intercept, ridge_coef = options["ridge"]
        intercept, coef = options[best]
        model["forecasts"][c] = dict(method=best, intercept=intercept, coef=coef.tolist(), radius90=radius,
                                    ridge_intercept=ridge_intercept, ridge_coef=ridge_coef.tolist())
        report[c] = dict(tuning_mae=errors, selected=best, test_mae=float(residual[test].mean()),
                         persistence_mae=float(abs(target[test]).mean()),
                         linear_extrapolation_mae=float(abs(np.maximum(0, last + 6 * delta[:, i])[test] - actual[test]).mean()),
                         ridge_mae=float(abs(pred("ridge")[test] - actual[test]).mean()), radius90=radius, coverage90=float((residual[test] <= radius).mean()))
    model["limits"] = {"iddq": 5000, "ileak": 500, "tpd": 250}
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
