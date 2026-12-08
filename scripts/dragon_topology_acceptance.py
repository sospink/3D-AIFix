"""Resume the local full-resolution Dragon acceptance through the normal project APIs.

Run with the Worker's Python environment from the repository root. Initial arguments
are the existing source asset UUID and the path to the exact uploaded GLB.
"""
import argparse
import hashlib
import json
import time
from pathlib import Path

import numpy as np
import trimesh

from acceptance import Session
from dev import ROOT, environment


def inspect_geometry(path):
    mesh = trimesh.load(path, force='mesh', process=False)
    # Compare the oriented surface independently of glTF's render-vertex splits.
    vertices, indices = np.unique(mesh.vertices, axis=0, return_inverse=True)
    faces = indices[mesh.faces]
    collapsed = np.any(faces == np.roll(faces, 1, axis=1), axis=1)
    return vertices, faces, collapsed


def verify_geometry(source, repaired):
    vertices, faces, collapsed = inspect_geometry(source)
    out_vertices, out_faces, out_collapsed = inspect_geometry(repaired)
    assert np.array_equal(vertices, out_vertices), 'exported vertex positions changed'
    assert not out_collapsed.any(), 'export contains collapsed triangles'
    assert np.array_equal(faces[~collapsed], out_faces), 'export changed surviving oriented faces'
    output = trimesh.Trimesh(vertices=out_vertices, faces=out_faces, process=False)
    assert output.is_watertight and output.is_winding_consistent
    return {'inputFaces': len(faces), 'outputFaces': len(out_faces),
            'removedCollapsedFaces': int(sum(collapsed)), 'uniquePositions': len(vertices),
            'allPositionsIdentical': True, 'retainedOrientedFacesIdentical': True,
            'watertight': bool(output.is_watertight), 'consistentWinding': bool(output.is_winding_consistent)}


def run(asset, source, folder, stop_after):
    folder.mkdir(parents=True, exist_ok=True)
    file = folder/'workflow.json'
    state = json.loads(file.read_text()) if file.exists() else {'assetId': asset}
    assert state['assetId'] == asset

    def save(**fields):
        state.update(fields)
        temp = file.with_suffix('.tmp')
        temp.write_text(json.dumps(state, ensure_ascii=False, indent=2))
        temp.replace(file)

    def once(name, submit):
        if name not in state:
            if state.get('submitting'):
                raise RuntimeError('Confirm result of last submission before retry: ' + state['submitting'])
            save(submitting=name)
            result = submit()
            save(**{name: result['id'], 'submitting': None})
        return state[name]

    env = environment()
    api = Session('http://127.0.0.1:8080/api/v1')
    api.login(env['APP_ADMIN_USERNAME'], env['APP_ADMIN_PASSWORD'])
    url = '/assets/' + asset
    detail = api.request(url)
    source_file = next(f for v in detail['versions'] if v['kind']=='SOURCE' for f in v['files'] if f['role']=='source')
    sha = hashlib.sha256(source.read_bytes()).hexdigest()
    assert sha == source_file['sha256']
    save(sourceSha256=sha, projectId=detail['projectId'])

    def wait(path, finished):
        deadline = time.monotonic() + 320
        while time.monotonic() < deadline:
            result = api.request(path)
            if finished(result):
                return result
            if result['status'] in ('FAILED', 'STALE', 'CANCELLED'):
                raise RuntimeError(f"{path} {result['status']} {result.get('errorCode', '')}")
            time.sleep(1)
        raise TimeoutError(path)

    job = once('analysisId', lambda: api.request(url+'/analyze','POST',{},expected=(201,)))
    wait('/jobs/'+job, lambda j:j['status']=='COMPLETED')
    detail = api.request(url)
    canonical = next(v for v in detail['versions'] if v.get('taskId')==job and v.get('analysis'))
    analysis = canonical['analysis']
    assert analysis['source']['sha256']==sha and analysis['topologyCleanup']['eligible']
    save(canonicalId=canonical['id'], analysis={k:analysis[k] for k in ('vertexCount','faceCount','topologyCleanup','algorithmVersion')})
    if stop_after=='analysis': return
    goal = ('请根据原始 Stanford Dragon 的实际网格诊断规划保真拓扑修复。仅当 topologyCleanup.eligible 为真时，使用 '
            'topology_cleanup_v1，参数 removeDegenerateFaces=true，只移除重复顶点索引的零面积面，保留所有坐标及其他有向面。')
    pid = once('planId',lambda:api.request(url+'/plans','POST',{'goal':goal},expected=(201,)))
    plan = wait('/plans/'+pid,lambda p:bool(p.get('draft')))
    assert plan['draft']['strategy']=='topology_cleanup_v1', plan['draft']['strategy']
    parameters = plan['draft']['parameters']
    assert parameters=={'removeDegenerateFaces':True}
    job = once('repairId',lambda:api.request('/plans/'+pid+'/approve','POST',{'assumptionsConfirmed':True,'parameters':parameters}))
    wait('/jobs/'+job,lambda j:j['status']=='COMPLETED')
    detail = api.request(url)
    candidate=next(v for v in detail['versions'] if v['kind']=='CANDIDATE' and v['taskId']==job)
    quality=candidate['quality']
    assert quality['checksPassed'] and quality['exportRoundtrip']['checksPassed']
    (folder/'quality.json').write_text(json.dumps(quality,ensure_ascii=False,indent=2))
    preview=next(f for f in candidate['files'] if f['role']=='preview')
    raw=api.request('/files/'+preview['id']+'/content',binary=True)
    assert hashlib.sha256(raw).hexdigest()==preview['sha256']
    model=folder/'dragon-repaired.glb';model.write_bytes(raw)
    checks=verify_geometry(source,model)
    save(candidateId=candidate['id'],candidateSha256=preview['sha256'], independent=checks)
    if 'archiveId' not in state:
        existing=next((a for a in api.request('/archives?projectId='+detail['projectId']+'&size=100')['items'] if a.get('versionId')==candidate['id']),None)
        if existing: save(archiveId=existing['id'])
        else:
            d=api.request(url+'/decisions','POST',{'candidateVersionId':candidate['id'],'decision':'ADOPT','note':'本机内部研究：已独立复核导出 GLB，保留全部有效三角面和坐标，移除严格塌缩面后通过闭合性与一致绕序检查。'},expected=(201,))
            save(archiveId=d['archiveId'])
    manifest=api.request('/archives/'+state['archiveId']+'/manifest',binary=True)
    assert json.loads(manifest)['execution']['id']==job
    (folder/'manifest.json').write_bytes(manifest)
    save(status='PASS')
    print(json.dumps(state['independent'],ensure_ascii=False))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('asset'); parser.add_argument('source',type=Path)
    parser.add_argument('--output',type=Path,default=ROOT/'.run/dragon-reference-formal')
    parser.add_argument('--stop-after',choices=('analysis','archive'),default='archive')
    args=parser.parse_args();run(args.asset,args.source,args.output,args.stop_after)
