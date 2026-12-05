"""Prepare SIH simulator lots with one shared early-input contract.

Supply the upstream checkout/data directory. Training uses only the development
partitions. Seeded draws in evaluation never change the fitted model.
"""
from pathlib import Path
import json
import sys

import numpy as np
import pandas as pd

from ml.training.train_early_screening import CHANNELS

SOURCES = {
    "aabhas_synthetic": ("Mihir1107/Aabhas", "3d3b1e152f65abd2ad2f90fdc6f755b83f2de73c"),
    "burnin_24f": ("24f1002043/anomaly_detection", "08674df1bc6343de6c7a28380cd58a89275d7634"),
}


def aabhas(directory):
    config = json.loads((directory / "config.json").read_text())
    specifications = {p["name"]: p for p in config["parameters"]}
    rows = pd.read_csv(directory / "burnin_measurements.csv.gz")
    truth = pd.read_csv(directory / "ground_truth.csv", usecols=["lot_id", "component_id", "is_defective"])
    ids = ["lot_id", "component_id"]
    measurements = rows.set_index([*ids, "checkpoint_h"], verify_integrity=True)
    data = truth.set_index(ids, verify_integrity=True)
    for c, source, unit, divisor in zip(CHANNELS, ("iddq_ua", "leakage_na", "prop_delay_ns"), ("uA", "nA", "ns"), (1, 1000, 1)):
        if specifications[source]["unit"] != unit:
            raise ValueError(f"Unexpected unit for {source}")
        for h in (0, 24, 168):
            data[f"{c}_{h}h"] = measurements[source].xs(h, level="checkpoint_h") / divisor
        data[f"datasheet_{c}_max"] = specifications[source]["limit_hi"] / divisor
    data = data.reset_index()
    lots = sorted(data.lot_id.unique())
    a, b = round(.6 * len(lots)), round(.8 * len(lots))
    data["split"] = np.select([data.lot_id.isin(lots[:a]), data.lot_id.isin(lots[a:b])], ["train", "val"], "test")
    return data


def load_family(name, source, seed=None):
    source = Path(source)
    if name == "aabhas_synthetic":
        if seed is not None:
            raise ValueError("Generate the Aabhas seed upstream and pass its data directory")
        return aabhas(source)
    if name != "burnin_24f":
        raise ValueError("Unknown controlled family")
    sys.path.insert(0, str((source / "src").resolve()))
    from burnin.config import load_config
    from burnin.generator import BurnInGenerator
    from burnin.schema import LABEL_COLUMN
    from burnin.splits import attach_split, make_lot_split
    cfg = load_config(source / "config/default.yaml")
    frame = BurnInGenerator(cfg, seed=seed).generate().frame
    data = attach_split(frame, make_lot_split(frame, cfg))
    out = data[["lot_id", "component_id", "split"]].copy()
    out["split"] = out.split.replace({"valid": "val"})
    out["is_defective"] = data[LABEL_COLUMN].astype(bool)
    for c, key in zip(CHANNELS, ("iddq", "leak", "tpd")):
        spec = cfg.param(key)
        if spec.units != ("ns" if c == "tpd" else "uA"):
            raise ValueError(f"Unexpected unit for {key}")
        for h in (0, 24, 168):
            out[f"{c}_{h}h"] = data[spec.col(h)]
        out[f"datasheet_{c}_max"] = data[spec.limit_col]
    return out
