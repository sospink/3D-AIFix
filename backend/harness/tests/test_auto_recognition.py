import pytest
from aifix_harness.contracts import PlanInput, enforce_context_constraints


def test_measured_auto_plan_is_locked_including_region_and_candidate_count():
    version = 'v1'
    method = 'planar_patch_v1'
    params = {'boundaryLoopId': 'B001'}
    base = {'projectId': 'p', 'assetVersionId': version, 'goal': '补洞', 'evidenceSource': 'MESH_ANALYSIS',
            'analysis': {'kind':'MESH_ANALYSIS','assetVersionId':version,'supportedStrategies':[method],
                         'boundaryLoops':[{'id':'B001'},{'id':'B002'}]},
            'autoRecognition':{'strategy':method,'parameters':params},
            'selectionContext': {'assetVersionId':version,'revision':1,'source':'USER_PROVIDED',
                 'preserveObservedGeometry':True,'selections':[{'boundaryLoopId':'B001','role':'REPAIR'},{'boundaryLoopId':'B002','role':'OPENING'}]}}
    req = PlanInput.model_validate(base)
    draft = {'strategy':method,'parameters':params,'candidateCount':1,'rationale':'待核对','assumptions':['用途由人员确认。']}
    assert enforce_context_constraints(draft,req) == draft
    for changes in ({'strategy':'mirror_patch_v1'}, {'parameters':{'boundaryLoopId':'B002'}},
                    {'parameters':params | {'arbitrary':True}}, {'candidateCount':2}):
        refused = enforce_context_constraints(draft | changes,req)
        assert refused['strategy']=='manual_review' and refused['parameters']=={}
        assert enforce_context_constraints(refused,req)==refused
    with pytest.raises(ValueError):
        PlanInput.model_validate({**base,'autoRecognition':{'strategy':'mirror_patch_v1','parameters':{}}})


def test_measured_numeric_freedom_and_frozen_scope():
    from aifix_harness.parameter_options import ParameterOption, explicit_cap_goal
    opt=ParameterOption(strategy='freeform_patch_v1',parameters={'boundaryLoopId':'B001','freeform':{'smoothing':.001,'targetEdgeMm':1.,'maxDeviationMm':.15}},parameterBounds={'freeform.targetEdgeMm':{'min':.5,'max':1.5}})
    assert opt.matches(opt.strategy,opt.parameters|{'freeform':opt.parameters['freeform']|{'targetEdgeMm':.75}})
    for value in (True,.49,1.51,float('nan')):
        assert not opt.matches(opt.strategy,opt.parameters|{'freeform':opt.parameters['freeform']|{'targetEdgeMm':value}})
    assert not opt.matches(opt.strategy,opt.parameters|{'boundaryLoopId':'B008'})
    assert explicit_cap_goal('用户仅需平面封口。') and not explicit_cap_goal('不要仅做平面封口，恢复立体部件。')
