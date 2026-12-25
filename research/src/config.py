"""Shared paths and constants for the learning-vs-engagement study."""
from pathlib import Path

# Raw and processed data live outside the repo (EdNet-KT3 is ~300k files / 3.7 GB unzipped).
# Override with the RESEARCH_DATA_ROOT environment variable.
import os as _os_data
DATA_ROOT = Path(_os_data.environ.get("RESEARCH_DATA_ROOT", Path.home() / "aitutor_research_data"))
RAW_KT3_ZIP = DATA_ROOT / "ednet_kt3.zip"
EDNET_CONTENT = DATA_ROOT / "ednet_content" / "contents"
OULAD_DIR = DATA_ROOT / "oulad"
import os as _os0
# Replication seeds: SEED env var changes the learner sample, the split and every model seed.
SEED = int(_os0.environ.get("SEED", 20261225))
_DEFAULT_SEED = SEED == 20261225
PROCESSED = DATA_ROOT / ("processed" if _DEFAULT_SEED else f"processed_s{SEED}")
PROCESSED.mkdir(parents=True, exist_ok=True)

# Small outputs (tables, figures, json) are kept in the repo.
RESEARCH_ROOT = Path(__file__).resolve().parents[1]
OUTPUTS = RESEARCH_ROOT / "outputs"
FIGURES = OUTPUTS / "figures" if _DEFAULT_SEED else OUTPUTS / "seeds" / f"s{SEED}" / "figures"
TABLES = OUTPUTS / "tables" if _DEFAULT_SEED else OUTPUTS / "seeds" / f"s{SEED}" / "tables"
for p in (OUTPUTS, FIGURES, TABLES):
    p.mkdir(parents=True, exist_ok=True)

# EdNet sample size (users). Chosen so every stage runs on a 16-core CPU laptop.
N_USERS_SAMPLE = 30_000
MIN_ACTIONS = 40

# Session gap: a new session starts after 30 minutes of inactivity.
SESSION_GAP_MS = 30 * 60 * 1000

# Patent thresholds (claim 4 / monitoring module 108).
LEVEL_LOW = 50   # below -> beginner
LEVEL_HIGH = 80  # above -> advanced

# Learning reward used by the OPE scripts: "L" (first same-concept answer after the activity) or
# "L24" (first same-concept answer at least 24 h later, i.e. durable learning). Output files get a suffix.
import os as _os
LREWARD = _os.environ.get("LREWARD", "L")
SUFFIX = "" if LREWARD == "L" else f"_{LREWARD}"
