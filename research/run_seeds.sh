#!/usr/bin/env bash
# Replication across seeds: new learner sample, split and model seeds; core analyses only.
set -e
cd "$(dirname "$0")/src"
P="${PYTHON:-python}"  # set PYTHON to your environment's interpreter
for S in "$@"; do
  export SEED=$S
  mkdir -p ../outputs/seeds/s$S
  L=../outputs/seeds/s$S/log.txt
  echo "[$(date +%H:%M:%S)] seed $S" | tee -a $L
  for step in ednet_load ednet_build kt decisions hybrid; do
    echo "[$(date +%H:%M:%S)]   $step" | tee -a $L; "$P" $step.py >> $L 2>&1
  done
  for R in L L24; do
    export LREWARD=$R
    for step in experiments qonly; do
      echo "[$(date +%H:%M:%S)]   $step $R" | tee -a $L; "$P" $step.py >> $L 2>&1
    done
  done
  unset LREWARD
done
unset SEED
echo "[$(date +%H:%M:%S)] seeds done"
