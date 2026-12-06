#!/usr/bin/env python3
"""Evaluate only: identical observation can correspond to a different hidden shape.

Reads reference geometry solely here, after a live candidate has been downloaded.
Never invokes Worker/Harness or rewrites the historical experiment.
"""
import hashlib
import json
from pathlib import Path
import sys
from check_geometry import ROOT, read_obj


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Provide the actual acceptance run directory containing paperweight")
    run = Path(sys.argv[1])
    baseline = ROOT.parent / "experiments/repair-validation-20261202/cases"
    observed = baseline / "03_paperweight/damaged.obj"
    counter_observed = baseline / "04_hidden_asymmetry_control/damaged.obj"
    observed_hash = hashlib.sha256(observed.read_bytes()).hexdigest()
    if observed.read_bytes() != counter_observed.read_bytes():
        raise AssertionError("The two controlled observations are no longer identical")
    live_report = json.loads((run / "report.json").read_text())
    case = next(item for item in live_report["cases"] if item["case"] == "paperweight")
    if case["inputSha256"] != observed_hash:
        raise AssertionError("Live repair did not use the controlled damaged observation")
    candidate, _ = read_obj(run / "paperweight-candidate.obj")
    regular_truth, _ = read_obj(baseline / "03_paperweight/ground_truth.obj")
    hidden_truth, _ = read_obj(baseline / "04_hidden_asymmetry_control/ground_truth.obj")
    candidate_max_x = max(vertex[0] for vertex in candidate)
    regular_max_x = max(vertex[0] for vertex in regular_truth)
    hidden_max_x = max(vertex[0] for vertex in hidden_truth)
    # Z-up -> Y-up normalization leaves X unchanged. The hidden max-X point is at
    # least this far from every candidate point, since no candidate has a larger X.
    lower_bound = hidden_max_x - candidate_max_x
    if lower_bound <= 0:
        raise AssertionError("This observation does not establish the expected hidden-side deviation")
    quality = json.loads((run / "paperweight-quality.json").read_text())
    if quality["hasGroundTruth"] is not False or quality["shapeAccuracy"] != "NOT_EVALUATED":
        raise AssertionError("Production quality report falsely claims ground-truth shape accuracy")
    result = {
        "source": "INDEPENDENT_REFERENCE_EVALUATION_ONLY",
        "identicalDamagedInputs": True, "damagedInputSha256": observed_hash,
        "liveTaskId": case["taskId"],
        "candidateMaxXmm": candidate_max_x, "regularReferenceMaxXmm": regular_max_x,
        "hiddenReferenceMaxXmm": hidden_max_x,
        "hiddenPointToCandidateDistanceLowerBoundMm": lower_bound,
        "boundBasis": "hidden reference max-X minus candidate max-X; X unchanged by axis conversion",
        "metricLimit": "Extremum-based distance lower bound only; not P95 or a full surface distance calculation",
        "candidateWatertight": quality["after"]["watertight"],
        "productionHasGroundTruth": quality["hasGroundTruth"],
        "productionShapeAccuracy": quality["shapeAccuracy"],
        "groundTruthSentToWorkerOrModel": False,
        "historicalExperimentModified": False,
        "status": "COUNTEREXAMPLE_CONFIRMED",
    }
    output = ROOT / ".run/integration-hidden-asymmetry.json"
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2))
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
