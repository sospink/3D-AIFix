"""Bind exported geometry, approved algorithm inputs and solver measurements in the report."""
import hashlib
import json


def write_execution_receipt(payload, result):
    quality = result.result['quality']
    if not quality['checksPassed'] or not quality['exportRoundtrip']['checksPassed']:
        raise ValueError('EXECUTION_RECEIPT_REQUIRES_EXPORT_CHECK')
    parameters = payload['parameters']
    fit = quality.get('fit', {})
    verified = {}
    # These are independently emitted by the solver after it applied the inputs.
    if 'freeform' in parameters:
        verified['freeform'] = fit.get('parameters')
    if 'localSymmetry' in parameters:
        verified['localSymmetry'] = {k: fit.get(k) for k in parameters['localSymmetry']}
    if 'donorRegion' in parameters:
        verified['donorRegion'] = fit.get('donorProvenance', {}).get('selection')
    if quality.get('multiBoundaryPatch'):
        verified['boundaryLoopIds'] = quality['multiBoundaryPatch']['closedBoundaryLoopIds']
        if set(verified['boundaryLoopIds']) == set(parameters['boundaryLoopIds']):
            verified['boundaryLoopIds'] = parameters['boundaryLoopIds']
    if quality['strategy'] == 'radial_shell_patch_v1':
        verified['boundaryLoopIds'] = fit['boundaryLoopIds']
    for field, measured in verified.items():
        if measured != parameters[field]:
            raise ValueError('EXECUTION_PARAMETERS_MISMATCH')
    with result.files['candidate'].open('rb') as model:
        digest = hashlib.file_digest(model, 'sha256').hexdigest()
    quality['executionParameters'] = {
        'strategy': quality['strategy'], 'algorithmVersion': quality['algorithmVersion'],
        'assetVersionId': quality['assetVersionId'], 'parameters': parameters,
        'verifiedBySolver': verified, 'candidateSha256': digest,
        'parameterFrame': 'CANONICAL_MM_Y_UP',
    }
    result.files['report'].write_text(json.dumps(quality, ensure_ascii=False, indent=2), encoding='utf-8')
