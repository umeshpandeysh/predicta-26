"""Generate the PS26170 trajectories and lot-disjoint partitions from the seeded simulator."""
import argparse
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from src.evaluation.latent_trajectory import evaluate_acceptance_at_hour
from src.physics.generator import generate_lot_components


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=ROOT / "configs/synthetic_burnin.yaml")
    parser.add_argument("--outdir", type=Path, default=ROOT / "data/synthetic/generated")
    parser.add_argument("--version", choices=["v1", "v2"], default="v2")
    parser.add_argument("--seed", type=int, help="Override the v2 simulator seed for an independent draw")
    args = parser.parse_args()
    if args.seed is not None and (args.version != "v2" or not 0 <= args.seed < 2**32):
        parser.error("--seed requires v2 and an integer from 0 through 4294967295")
    manifest = json.loads((ROOT / "ml/data/split_manifest.json").read_text())
    if args.version == "v1":
        # The historical RNG state was not archived. Restore the versioned release
        # bytes and explicitly distinguish that operation from seeded v2 generation.
        source = ROOT / "data/synthetic"
        if hashlib.sha256((source / "semiconductor_synthetic_full.csv").read_bytes()).hexdigest() != manifest["dataset_sha256"]:
            raise ValueError("Locked historical input checksum mismatch")
        args.outdir.mkdir(parents=True, exist_ok=True)
        for path in sorted(source.glob("semiconductor_synthetic_*.csv")):
            if path.parent == args.outdir.resolve():
                continue
            (args.outdir / path.name).write_bytes(path.read_bytes())
        print("Restored the archived v1 files")
        return
    config = yaml.safe_load(args.config.read_text(encoding="utf-8-sig"))
    if args.seed is not None:
        config["random_seed"] = args.seed
    np.random.seed(config["random_seed"])
    lots = manifest["lots"]
    data = pd.concat([generate_lot_components(f"LOT-SYN-{i+1:03d}", config["components_per_lot"], config["time_points"],
                      config["stress_temperature_c"], config["stress_voltage_v"], config) for i in range(config["number_of_lots"])],
                     ignore_index=True)
    if set(data.lot_id) != set(sum(lots.values(), [])):
        raise ValueError("The config must match the 50-lot split manifest")
    data["manufacturer"] = "ISRO_MOCK"
    data["source_dataset"] = "semiconductor_synthetic"
    for name, places in [("iddq",3), ("ileak",3), ("tpd",2), ("vth",4)]:
        data[name] = data[name].map(lambda x: f"{x:.{places}f}")
    prefix = "semiconductor_synthetic_v2"
    data["generation_version"] = "0.2"
    data["failure_label"] = [int(not evaluate_acceptance_at_hour(
        {**r, "tpd":float(r["tpd"])}, r["burn_in_hour"])[0]) for r in data.to_dict("records")]
    args.outdir.mkdir(parents=True, exist_ok=True)
    parts = {"full":data, **{("val" if k == "validation_tune" else k):data[data.lot_id.isin(ids)] for k,ids in lots.items()}}
    for key, frame in parts.items():
        output = frame.to_csv(index=False, lineterminator="\r\n").encode()
        digest = hashlib.sha256(output).hexdigest()
        (args.outdir / f"{prefix}_{key}.csv").write_bytes(output)
        print(key, len(frame), digest)


if __name__ == "__main__":
    main()
