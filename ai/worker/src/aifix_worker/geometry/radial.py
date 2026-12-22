"""Observed-only periodic inner/outer shell reconstruction with bounded preflight."""

import numpy as np
from scipy.interpolate import PchipInterpolator
import trimesh
import triangle

from .mesh_core import Mesh, boundary_loops


class RadialFitRejected(ValueError):
    pass


def basis(angle, modes):
    return np.column_stack([np.ones(len(angle))] +
                           [value for k in modes for value in (np.cos(k * angle), np.sin(k * angle))])


def ring_groups(vertices, indices):
    levels = np.round(vertices[indices, 1], 4)
    order = np.argsort(levels, kind="stable")
    _, starts, counts = np.unique(levels[order], return_index=True, return_counts=True)
    valid = np.flatnonzero(counts >= 48)
    if len(valid) > 256:
        raise RadialFitRejected("RADIAL_RING_BUDGET_EXCEEDED")
    return [indices[order[starts[i]:starts[i] + counts[i]]] for i in valid]


def complete_ring(angle):
    gaps = np.diff(np.r_[np.sort(angle), np.sort(angle)[0] + 2 * np.pi])
    return gaps.max() < 2.5 * np.median(gaps)


def fit_shell(vertices, indices, center, sector_center, sector_halfwidth):
    groups = ring_groups(vertices, indices)
    if len(groups) < 16:
        raise RadialFitRejected("RADIAL_STRUCTURED_SAMPLING_REQUIRED")
    angles = np.arctan2(vertices[:, 2] - center[1], vertices[:, 0] - center[0])
    radii = np.linalg.norm(vertices[:, [0, 2]] - center, axis=1)
    intact = [group for group in groups if complete_ring(angles[group])]
    if len(intact) < 8:
        raise RadialFitRejected("RADIAL_INTACT_OBSERVATION_REQUIRED")
    # Spectral model selection uses separate complete rings from the holdout test.
    validation = intact[::4]
    training = [group for i, group in enumerate(intact) if i % 4]
    amplitudes = []
    for group in training:
        coefficients = np.linalg.lstsq(basis(angles[group], range(1, 25)), radii[group], rcond=None)[0]
        amplitudes.append(np.hypot(coefficients[1::2], coefficients[2::2]))
    energy = np.percentile(amplitudes, 90, axis=0)
    cutoff = max(.02, float(energy.max()) * .01)
    modes = (np.flatnonzero(energy > cutoff) + 1).tolist()
    if not modes or len(modes) > 8:
        raise RadialFitRejected("RADIAL_SPARSE_PERIODIC_PATTERN_REQUIRED")
    heldout_errors = []
    holdout_trials = []
    for group in validation:
        for rotation in (0., np.pi / 2, np.pi, -np.pi / 2):
            delta = np.angle(np.exp(1j * (angles[group] - sector_center - rotation)))
            visible = np.abs(delta) > sector_halfwidth
            if visible.sum() < 3 * (1 + 2 * len(modes)) or (~visible).sum() < 4:
                continue
            design = basis(angles[group][visible], modes)
            if np.linalg.cond(design) > 1e4:
                raise RadialFitRejected("RADIAL_HOLDOUT_ILL_CONDITIONED")
            fit = np.linalg.lstsq(design, radii[group][visible], rcond=None)[0]
            errors = np.abs(basis(angles[group][~visible], modes) @ fit - radii[group][~visible])
            heldout_errors.extend(errors)
            holdout_trials.append(float(np.percentile(errors, 95)))
    if not heldout_errors or max(holdout_trials) > .15:
        raise RadialFitRejected("RADIAL_OBSERVED_HOLDOUT_FAILED")
    rows, heights, residuals, conditions = [], [], [], []
    for group in groups:
        design = basis(angles[group], modes)
        condition = float(np.linalg.cond(design))
        if condition > 1e4:
            raise RadialFitRejected("RADIAL_SECTION_ILL_CONDITIONED")
        fit = np.linalg.lstsq(design, radii[group], rcond=None)[0]
        rows.append(fit)
        heights.append(float(vertices[group, 1].mean()))
        residuals.extend(np.abs(design @ fit - radii[group]))
        conditions.append(condition)
    interpolation = PchipInterpolator(heights, rows, axis=0, extrapolate=False)

    def radius(angle, height):
        return np.sum(basis(angle, modes) * interpolation(height), axis=1)

    return radius, {
        "inferredModes": modes, "ringCount": len(groups), "completeRingCount": len(intact),
        "spectralTrainingRings": len(training), "holdoutRings": len(validation),
        "holdoutPoints": len(heldout_errors),
        "holdoutDirections": 4,
        "worstHoldoutTrialP95Mm": max(holdout_trials),
        "holdoutRadialP95Mm": float(np.percentile(heldout_errors, 95)),
        "holdoutRadialMaxMm": float(np.max(heldout_errors)),
        "observedRadialResidualP95Mm": float(np.percentile(residuals, 95)),
        "maxDesignCondition": max(conditions),
        "selectionThresholdMm": cutoff,
    }


def prepare_radial(mesh):
    if len(mesh.vertices) > 100_000 or len(mesh.faces) > 200_000:
        raise RadialFitRejected("RADIAL_INPUT_BUDGET_EXCEEDED")
    if mesh.appearance is not None:
        raise RadialFitRejected("RADIAL_APPEARANCE_MAPPING_NOT_SUPPORTED")
    loops = boundary_loops(mesh)
    if len(loops) != 2:
        raise RadialFitRejected("RADIAL_TWO_SHELL_BOUNDARIES_REQUIRED")
    if any(len(loop) > 2000 for loop in loops):
        raise RadialFitRejected("RADIAL_BOUNDARY_BUDGET_EXCEEDED")
    geometry = trimesh.Trimesh(mesh.vertices, mesh.faces, process=False)
    # Infer the radial origin from the measured complete bottom perimeter.
    all_centers = geometry.triangles_center
    rough_center = mesh.vertices[:, [0, 2]].mean(axis=0)
    radial = all_centers[:, [0, 2]] - rough_center
    radial /= np.maximum(np.linalg.norm(radial, axis=1)[:, None], 1e-12)
    dot = np.einsum("ij,ij->i", geometry.face_normals[:, [0, 2]], radial)
    outer = np.unique(mesh.faces[dot > .25])
    bottom = outer[np.isclose(mesh.vertices[outer, 1], mesh.vertices[outer, 1].min(), atol=1e-4)]
    if len(bottom) < 48:
        raise RadialFitRejected("RADIAL_COMPLETE_BOTTOM_REQUIRED")
    center = mesh.vertices[bottom][:, [0, 2]].mean(axis=0)
    theta = np.arctan2(mesh.vertices[:, 2] - center[1], mesh.vertices[:, 0] - center[0])
    sector_center = float(np.angle(np.mean(np.exp(1j * theta[np.concatenate(loops)]))))
    sector_halfwidth = float(np.max(np.abs(np.angle(np.exp(
        1j * (theta[np.concatenate(loops)] - sector_center)))))) + .04
    if sector_halfwidth >= np.pi * .75:
        raise RadialFitRejected("RADIAL_DEFECT_ANGULAR_SPAN_EXCEEDED")
    radial = all_centers[:, [0, 2]] - center
    radial /= np.maximum(np.linalg.norm(radial, axis=1)[:, None], 1e-12)
    dot = np.einsum("ij,ij->i", geometry.face_normals[:, [0, 2]], radial)
    groups = {"outer": np.unique(mesh.faces[dot > .25]),
              "inner": np.unique(mesh.faces[dot < -.25])}
    models, fits = {}, {}
    for name, indices in groups.items():
        models[name], fits[name] = fit_shell(mesh.vertices, indices, center, sector_center, sector_halfwidth)
    assignments = []
    for loop in loops:
        votes = {name: int(np.isin(loop, indices).sum()) for name, indices in groups.items()}
        shell = max(votes, key=votes.get)
        if votes[shell] < .95 * len(loop):
            raise RadialFitRejected("RADIAL_AMBIGUOUS_SHELL_ASSIGNMENT")
        assignments.append(shell)
    if set(assignments) != {"outer", "inner"}:
        raise RadialFitRejected("RADIAL_DISTINCT_WALL_SHEETS_REQUIRED")
    # Check separation using observations/model predictions only, never a complete mesh.
    low = max(float(mesh.vertices[loop, 1].min()) for loop in loops)
    high = min(float(mesh.vertices[loop, 1].max()) for loop in loops)
    if high <= low:
        raise RadialFitRejected("RADIAL_BOUNDARY_PAIR_HEIGHT_MISMATCH")
    aa, yy = np.meshgrid(np.linspace(sector_center - sector_halfwidth,
                                    sector_center + sector_halfwidth, 48),
                         np.linspace(low, high, 24))
    gap = models["outer"](aa.ravel(), yy.ravel()) - models["inner"](aa.ravel(), yy.ravel())
    if not np.isfinite(gap).all() or gap.min() <= .2:
        raise RadialFitRejected("RADIAL_PREDICTED_WALL_CLEARANCE_FAILED")
    return {
        "loops": loops, "center": center, "theta": theta, "sectorCenter": sector_center,
        "models": models, "fits": fits, "assignments": assignments,
        "minimumSampledWallGapMm": float(gap.min()),
    }


def radial_eligibility(mesh):
    try:
        prepared = prepare_radial(mesh)
        return {
            "eligible": True, "reasonCode": "OBSERVED_RADIAL_SHELL_PRIOR_MATCHED",
            "boundaryLoopIds": ["B001", "B002"],
            "requiresHumanConfirmation": True,
            "fit": {"shellFits": prepared["fits"],
                    "minimumSampledWallGapMm": prepared["minimumSampledWallGapMm"],
                    "scope": "OBSERVED_PERIODIC_PRIOR_NOT_HIDDEN_SHAPE_TRUTH"},
        }
    except (ValueError, np.linalg.LinAlgError, IndexError) as error:
        return {"eligible": False, "reasonCode": str(error)[:150],
                "requiresHumanConfirmation": True}


def repair_radial(mesh, boundary_ids):
    if (not isinstance(boundary_ids, list) or len(boundary_ids) != 2
            or set(boundary_ids) != {"B001", "B002"}):
        raise RadialFitRejected("RADIAL_EXPLICIT_BOUNDARY_PAIR_REQUIRED")
    prepared = prepare_radial(mesh)
    loops, center, theta = prepared["loops"], prepared["center"], prepared["theta"]
    sector_center, models = prepared["sectorCenter"], prepared["models"]
    patch_details = []
    for loop, shell in zip(loops, prepared["assignments"]):
        angle = sector_center + np.angle(np.exp(1j * (theta[loop] - sector_center)))
        mean_radius = float(np.linalg.norm(mesh.vertices[loop][:, [0, 2]] - center, axis=1).mean())
        flat = np.column_stack((angle * mean_radius, mesh.vertices[loop, 1]))
        area = abs(float(np.sum(flat[:, 0] * np.roll(flat[:, 1], -1)
                                - flat[:, 1] * np.roll(flat[:, 0], -1)))) / 2
        if area / .6 * 2 + len(loop) > 90_000:
            raise RadialFitRejected("RADIAL_PRETRIANGULATION_BUDGET_EXCEEDED")
        segments = np.column_stack((np.arange(len(loop)), np.roll(np.arange(len(loop)), -1)))
        # Constrained quality triangulation retains all supplied boundary edges.
        # Midpoint refinement of long ear-clipped fans can collapse in GLB float32.
        triangulated = triangle.triangulate({"vertices": flat, "segments": segments}, "pYq20a0.6Q")
        flat_all = triangulated["vertices"]
        if not np.array_equal(flat_all[:len(loop)], flat):
            raise RadialFitRejected("RADIAL_BOUNDARY_CHANGED_DURING_TRIANGULATION")
        faces = np.asarray(triangulated["triangles"], dtype=np.int64)
        signed_area = np.sum(flat[:, 0] * np.roll(flat[:, 1], -1)
                             - flat[:, 1] * np.roll(flat[:, 0], -1))
        if signed_area > 0:
            faces = faces[:, ::-1]
        if len(faces) > 100_000:
            raise RadialFitRejected("RADIAL_PATCH_FACE_BUDGET_EXCEEDED")
        new_angle, new_y = flat_all[len(loop):, 0] / mean_radius, flat_all[len(loop):, 1]
        new_radius = models[shell](new_angle, new_y)
        if not np.isfinite(new_radius).all() or np.min(new_radius) <= 0:
            raise RadialFitRejected("RADIAL_INVALID_PREDICTED_RADIUS")
        vertices = np.column_stack((center[0] + new_radius * np.cos(new_angle), new_y,
                                    center[1] + new_radius * np.sin(new_angle)))
        mapping = np.r_[loop, np.arange(len(mesh.vertices), len(mesh.vertices) + len(vertices))]
        mesh = Mesh(np.vstack((mesh.vertices, vertices)), np.vstack((mesh.faces, mapping[faces])))
        patch_details.append({"shell": shell, "boundaryVertices": len(loop),
                              "addedVertices": len(vertices), "addedFaces": len(faces)})
    return mesh, {
        "method": "radial_shell_patch_v1", "boundaryLoopIds": boundary_ids,
        "inferredRadialOriginXZMm": center.tolist(), "shellFits": prepared["fits"],
        "patches": patch_details, "minimumSampledWallGapMm": prepared["minimumSampledWallGapMm"],
        "usesGroundTruth": False, "preserveObservedGeometry": True,
        "scope": "STRUCTURED_Y_UP_SINGLE_RADIAL_INNER_OUTER_SHELL_ONLY",
    }
