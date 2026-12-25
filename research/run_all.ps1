# Reproduce the full study from raw data (PowerShell). Set $env:RESEARCH_DATA_ROOT (default: ~/aitutor_research_data), then:
#   1. Put ednet_kt3.zip, ednet_content/ (unzipped contents.zip) and oulad/ (unzipped OULAD) in DATA_ROOT
#   2. powershell -File research/run_all.ps1
# llm_policy.py needs GEMINI_API_KEY in the repo's .env.local; it is optional.
# Set $env:SEED to replicate with another learner sample / split (outputs go to outputs/seeds/s<SEED>).
$ErrorActionPreference = "Stop"
$py = if ($env:PYTHON) { $env:PYTHON } else { "python" }  # set $env:PYTHON to your environment's interpreter
Set-Location "$PSScriptRoot\src"
function Run-Step($name) { Write-Host "=== $name ($env:LREWARD)"; & $py "$name.py"; if ($LASTEXITCODE -ne 0) { throw "$name failed" } }
foreach ($s in "ednet_load", "ednet_build", "kt", "decisions", "hybrid") { Run-Step $s }
$env:HYB_USER_FRAC = "0.25"
$variants = @(@("_eqw", "HYB_BASE_W", "0.25,0.25,0.25,0.25"), @("_cfheavy", "HYB_BASE_W", "0.7,0.1,0.1,0.1"),
              @("_hl20", "HYB_HALF_LIFE", "20"), @("_hl200", "HYB_HALF_LIFE", "200"))
foreach ($v in $variants) { $env:HYB_TAG = $v[0]; Set-Item "env:$($v[1])" $v[2]; Run-Step "hybrid"; Remove-Item "env:$($v[1])" }
$env:HYB_TAG = "_noboost"; $env:HYB_LEVEL_BOOST = "0"; $env:HYB_STYLE_BOOST = "0"; Run-Step "hybrid"
Remove-Item env:HYB_TAG, env:HYB_USER_FRAC, env:HYB_LEVEL_BOOST, env:HYB_STYLE_BOOST
foreach ($r in "L", "L24") {
    $env:LREWARD = $r
    foreach ($s in "experiments", "qonly", "robustness", "sensitivity") { Run-Step $s }
}
Remove-Item env:LREWARD
foreach ($s in "semisynth", "semisynth_calib", "oulad") { Run-Step $s }
foreach ($r in "L", "L24") { $env:LREWARD = $r; & $py "llm_policy.py" }
Remove-Item env:LREWARD
Run-Step "figures"
