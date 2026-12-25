#!/usr/bin/env bash
# Final scaled-up run (bash). Same steps as run_all.ps1 from decisions onward.
set -e
cd "$(dirname "$0")/src"
P="${PYTHON:-python}"  # set PYTHON to your environment's interpreter
log() { echo "[$(date +%H:%M:%S)] $*"; }
log decisions; "$P" decisions.py > ../outputs/log_decisions.txt 2>&1
log hybrid; "$P" hybrid.py > ../outputs/log_hybrid.txt 2>&1
log sensitivity-variants
export HYB_USER_FRAC=0.25
(HYB_TAG=_eqw HYB_BASE_W=0.25,0.25,0.25,0.25 "$P" hybrid.py > /dev/null 2>&1) &
(HYB_TAG=_hl20 HYB_HALF_LIFE=20 "$P" hybrid.py > /dev/null 2>&1) &
wait
(HYB_TAG=_hl200 HYB_HALF_LIFE=200 "$P" hybrid.py > /dev/null 2>&1) &
(HYB_TAG=_noboost HYB_LEVEL_BOOST=0 HYB_STYLE_BOOST=0 "$P" hybrid.py > /dev/null 2>&1) &
wait
HYB_TAG=_cfheavy HYB_BASE_W=0.7,0.1,0.1,0.1 "$P" hybrid.py > /dev/null 2>&1
unset HYB_USER_FRAC
for R in L L24; do
  export LREWARD=$R
  log "experiments $R"; "$P" experiments.py > ../outputs/log_experiments_$R.txt 2>&1
  log "qonly $R"; "$P" qonly.py > ../outputs/log_qonly_$R.txt 2>&1
  log "robustness $R"; "$P" robustness.py > ../outputs/log_robustness_$R.txt 2>&1
  log "sensitivity $R"; "$P" sensitivity.py > ../outputs/log_sensitivity_$R.txt 2>&1
done
unset LREWARD
log semisynth; "$P" semisynth.py > ../outputs/log_semisynth.txt 2>&1
log semisynth_calib; "$P" semisynth_calib.py > ../outputs/log_semisynth_calib.txt 2>&1
log oulad; "$P" oulad.py > ../outputs/log_oulad.txt 2>&1
log done
