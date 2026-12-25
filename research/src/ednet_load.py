"""Sample EdNet-KT3 users straight from the zip and write one events table.

Output: PROCESSED/ednet_events.parquet with columns
  user, ts, action_type, item_id, source, user_answer
"""
import zipfile
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd

from config import MIN_ACTIONS, N_USERS_SAMPLE, PROCESSED, RAW_KT3_ZIP, SEED


def main() -> None:
    zf = zipfile.ZipFile(RAW_KT3_ZIP)
    names = [n for n in zf.namelist() if n.startswith("KT3/u") and n.endswith(".csv")]
    print(f"{len(names):,} user files in zip")
    rng = np.random.default_rng(SEED)
    # Oversample: many users have very short histories and are dropped below.
    pick = rng.choice(len(names), size=min(len(names), int(N_USERS_SAMPLE * 2.2)), replace=False)
    chosen = [names[i] for i in sorted(pick)]

    def read(name: str):
        with zf.open(name) as fh:
            df = pd.read_csv(fh, usecols=["timestamp", "action_type", "item_id", "source", "user_answer"])
        if len(df) < MIN_ACTIONS:
            return None
        df.insert(0, "user", int(name[len("KT3/u"):-4]))
        return df

    # zipfile is not thread-safe for concurrent reads on one handle; read sequentially but fast.
    frames = []
    for i, name in enumerate(chosen):
        df = read(name)
        if df is not None:
            frames.append(df)
        if len(frames) >= N_USERS_SAMPLE:
            break
        if i % 5000 == 0:
            print(f"  read {i:,} files, kept {len(frames):,}")
    ev = pd.concat(frames, ignore_index=True).rename(columns={"timestamp": "ts"})
    ev["action_type"] = ev["action_type"].astype("category")
    ev["source"] = ev["source"].astype("category")
    ev = ev.sort_values(["user", "ts"], kind="stable").reset_index(drop=True)
    out = PROCESSED / "ednet_events.parquet"
    ev.to_parquet(out, index=False)
    print(f"kept {ev.user.nunique():,} users, {len(ev):,} events -> {out}")
    print(ev.action_type.value_counts())
    print(ev.source.value_counts())


if __name__ == "__main__":
    main()
