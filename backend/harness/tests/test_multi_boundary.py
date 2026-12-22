import json

import pytest

from aifix_harness.contracts import PlanInput, enforce_context_constraints, parse_draft

METHOD = 'multi_boundary_patch_v1'
IDS = ['B001', 'B002', 'B003']


def draft(strategy=METHOD, ids=IDS, remove=True):
    parameters = {'boundaryLoopIds': ids}
    if remove is not None:
        parameters['removeDegenerateFaces'] = remove
    return parse_draft(json.dumps({'assetVersionId': 'v', 'strategy': strategy, 'parameters': parameters,
                                  'assumptions': ['三处确认为缺损'], 'rationale': '逐孔修补', 'candidateCount': 1,
                                  'requiresHumanConfirmation': True, 'usesGPU': False}), 'v')


def payload(roles, eligible=True):
    return PlanInput.model_validate({'projectId': 'p', 'assetVersionId': 'v', 'goal': '修复', 'evidenceSource': 'MESH_ANALYSIS',
        'analysis': {'kind': 'MESH_ANALYSIS', 'assetVersionId': 'v', 'boundaryLoops': [{'id': i} for i in IDS],
                     'multiBoundaryPatch': {'eligible': eligible, 'boundaryLoopIds': IDS}, 'supportedStrategies': [METHOD]},
        'selectionContext': {'assetVersionId': 'v', 'revision': 1, 'source': 'USER_PROVIDED', 'preserveObservedGeometry': True,
                             'selections': [{'boundaryLoopId': i, 'role': role} for i, role in zip(IDS,roles)]}})


def test_multi_hole_requires_complete_measured_and_selected_scope():
    assert enforce_context_constraints(draft(), payload(['REPAIR']*3))['strategy'] == METHOD
    assert enforce_context_constraints(draft(), payload(['REPAIR','REPAIR','OPENING']))['strategy'] == 'manual_review'
    assert enforce_context_constraints(draft(), payload(['REPAIR']*3,False))['strategy'] == 'manual_review'
    assert enforce_context_constraints(draft(ids=IDS[:2]), payload(['REPAIR']*3))['strategy'] == 'manual_review'


@pytest.mark.parametrize('strategy,ids,remove', [(METHOD,IDS,False), (METHOD,['B001','B001'],True),
                         (METHOD, [],True), ('radial_shell_patch_v1',IDS,None)])
def test_parameters_distinguish_pair_from_multiple_scopes(strategy, ids, remove):
    with pytest.raises(ValueError):
        draft(strategy,ids,remove)

def test_protected_openings_and_one_repair_are_bound_to_confirmed_roles():
    mixed = payload(['REPAIR', 'OPENING', 'OPENING'])
    assert enforce_context_constraints(draft(ids=IDS[:1]), mixed)['strategy'] == METHOD
    assert enforce_context_constraints(draft(ids=IDS[1:2]), mixed)['strategy'] == 'manual_review'
    assert enforce_context_constraints(draft(ids=IDS[:1]), payload(['REPAIR', 'OPENING']))['strategy'] == 'manual_review'
