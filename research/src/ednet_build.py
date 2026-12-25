"""Turn raw EdNet-KT3 events into activities and question responses.

Outputs (PROCESSED/):
  activities.parquet  one row per activity (bundle / lecture / explanation):
      user, act_idx, start, end, item, kind (B/L/E), source, duration_s,
      n_q, n_correct, part, tags (tuple of ints), session, sess_pos
  responses.parquet   one row per final answer to a question:
      user, ts, act_idx, question, correct, part, tags
  items.parquet       item catalogue with tags/part/kind
"""
import numpy as np
import pandas as pd

from config import EDNET_CONTENT, PROCESSED, SESSION_GAP_MS


def parse_tags(s) -> tuple:
    if pd.isna(s) or s == "-1":
        return tuple()
    return tuple(int(t) for t in str(s).split(";") if t not in ("", "-1"))


def load_content():
    q = pd.read_csv(EDNET_CONTENT / "questions.csv")
    q["tags"] = q["tags"].map(parse_tags)
    lec = pd.read_csv(EDNET_CONTENT / "lectures.csv")
    lec["tags"] = lec["tags"].map(parse_tags)
    return q, lec


def build_items(q: pd.DataFrame, lec: pd.DataFrame) -> pd.DataFrame:
    b = (
        q.groupby("bundle_id")
        .agg(part=("part", "first"),
             tags=("tags", lambda ts: tuple(sorted({t for tt in ts for t in tt}))),
             n_q=("question_id", "size"))
        .reset_index()
        .rename(columns={"bundle_id": "item"})
    )
    b["kind"] = "B"
    l = lec.rename(columns={"lecture_id": "item"})[["item", "part", "tags"]].copy()
    l["n_q"] = 0
    l["kind"] = "L"
    e = (
        q.groupby("explanation_id")
        .agg(part=("part", "first"),
             tags=("tags", lambda ts: tuple(sorted({t for tt in ts for t in tt}))))
        .reset_index()
        .rename(columns={"explanation_id": "item"})
    )
    e["n_q"] = 0
    e["kind"] = "E"
    items = pd.concat([b, l, e], ignore_index=True)
    items["part"] = items["part"].fillna(0).astype(int)
    return items


def main() -> None:
    q, lec = load_content()
    items = build_items(q, lec)
    items.to_parquet(PROCESSED / "items.parquet", index=False)
    item_part = dict(zip(items.item, items.part))
    item_tags = dict(zip(items.item, items.tags))
    item_kind = dict(zip(items.item, items.kind))

    ev = pd.read_parquet(PROCESSED / "ednet_events.parquet")
    ev["action_type"] = ev["action_type"].astype(str)
    ev["source"] = ev["source"].astype(str)
    print(f"{len(ev):,} events")

    # Every 'enter' opens a new activity; subsequent events belong to it until the next enter.
    is_enter = (ev["action_type"] == "enter").to_numpy()
    ev["act_idx"] = ev.groupby("user")["action_type"].transform(lambda s: (s == "enter").cumsum()) - 1
    ev = ev[ev["act_idx"] >= 0]

    enters = ev[ev["action_type"] == "enter"][["user", "act_idx", "ts", "item_id", "source"]]
    enters = enters.rename(columns={"ts": "start", "item_id": "item"})
    ends = ev.groupby(["user", "act_idx"])["ts"].max().rename("end")
    acts = enters.join(ends, on=["user", "act_idx"])
    acts["kind"] = acts["item"].str[0].str.upper()
    acts = acts[acts["kind"].isin(["B", "L", "E"])].copy()

    # Final answer per question within each activity.
    resp = ev[ev["action_type"] == "respond"][["user", "act_idx", "ts", "item_id", "user_answer"]]
    resp = resp.rename(columns={"item_id": "question"})
    resp = resp.groupby(["user", "act_idx", "question"], as_index=False).last()
    resp = resp.merge(q[["question_id", "correct_answer", "part", "tags"]],
                      left_on="question", right_on="question_id", how="inner")
    resp["correct"] = (resp["user_answer"] == resp["correct_answer"]).astype(np.int8)
    resp = resp[["user", "ts", "act_idx", "question", "correct", "part", "tags"]]
    resp = resp.sort_values(["user", "ts"], kind="stable").reset_index(drop=True)

    agg = resp.groupby(["user", "act_idx"]).agg(n_q=("correct", "size"), n_correct=("correct", "sum"))
    acts = acts.join(agg, on=["user", "act_idx"])
    acts[["n_q", "n_correct"]] = acts[["n_q", "n_correct"]].fillna(0).astype(int)
    # A bundle without any answered question was abandoned; keep it (engagement signal) but flag it.
    acts["part"] = acts["item"].map(item_part).fillna(0).astype(int)
    acts["tags"] = acts["item"].map(item_tags)
    acts["tags"] = acts["tags"].map(lambda t: t if isinstance(t, tuple) else tuple())
    acts["duration_s"] = ((acts["end"] - acts["start"]) / 1000).clip(0, 3600)

    # Sessions: 30-minute inactivity gap between activity starts.
    acts = acts.sort_values(["user", "start"], kind="stable").reset_index(drop=True)
    gap = acts.groupby("user")["start"].diff().fillna(np.inf)
    acts["new_sess"] = (gap > SESSION_GAP_MS).astype(int)
    acts["session"] = acts.groupby("user")["new_sess"].cumsum()
    acts["sess_pos"] = acts.groupby(["user", "session"]).cumcount()
    acts = acts.drop(columns="new_sess")
    acts["raw_act"] = acts["act_idx"]
    acts["act_idx"] = acts.groupby("user").cumcount()

    # Re-key responses onto the re-indexed activity order.
    key = acts[["user", "raw_act", "act_idx"]].rename(columns={"act_idx": "new_act"})
    resp = resp.merge(key, left_on=["user", "act_idx"], right_on=["user", "raw_act"], how="inner")
    resp = resp.drop(columns=["act_idx", "raw_act"]).rename(columns={"new_act": "act_idx"})
    resp = resp.sort_values(["user", "ts"], kind="stable").reset_index(drop=True)
    acts = acts.drop(columns="raw_act")
    acts.to_parquet(PROCESSED / "activities.parquet", index=False)
    resp.to_parquet(PROCESSED / "responses.parquet", index=False)

    print(acts["kind"].value_counts())
    print(acts.groupby("kind")["duration_s"].median())
    print(f"responses: {len(resp):,}, accuracy {resp.correct.mean():.3f}")
    print(f"sessions per user (median): {acts.groupby('user').session.max().median()}")
    print(acts.source.value_counts().head(10))
    print(f"unique tags: {len({t for ts in items.tags for t in ts})}, items: {items.kind.value_counts().to_dict()}")


if __name__ == "__main__":
    main()
