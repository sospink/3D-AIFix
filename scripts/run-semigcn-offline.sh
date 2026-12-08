#!/bin/sh
# Run the upstream no-ground-truth trainer on a local, prepared ROI in isolation.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
work=${1:?Pass an empty evaluation directory}
mkdir -p "$work"
work=$(cd "$work" && pwd)
revision=fe17377db287298c77f325eeeeec5285b1c0f626
worker_python=${WORKER_PYTHON:-$root/services/worker/.venv/bin/python}
uv venv --python 3.11 "$work/env"
uv pip install --python "$work/env/bin/python" torch==2.5.1 torch-geometric==2.6.1 numpy==1.26.4 scipy==1.17.1 scikit-learn==1.9.1 tqdm==4.70.1
git clone --quiet https://github.com/astaka-pe/SeMIGCN "$work/upstream"
git -C "$work/upstream" checkout --quiet "$revision"
# The trainer does not use either the optional visualization/evaluation imports.
sed '/^import check.dist_check as DIST$/d' "$work/upstream/mgcn_wo_gt.py" > "$work/upstream/probe_no_gt.py"
sed '/^from turtle import pd$/d' "$work/upstream/util/mesh.py" > "$work/mesh.py"
mv "$work/mesh.py" "$work/upstream/util/mesh.py"
"$worker_python" "$root/scripts/semigcn_roi_probe.py" "$work/experiment"
OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 "$work/env/bin/python" "$work/upstream/probe_no_gt.py" -i "$work/experiment/roi" -iter 100 -dm_size 10 -batch 5 -kn 2
"$worker_python" "$root/scripts/semigcn_roi_probe.py" "$work/experiment" --prediction "$work"/experiment/roi/output/*/refine.obj
