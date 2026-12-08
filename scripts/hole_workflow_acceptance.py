"""Run a repair on a known local validation asset with explicit test-hole selections."""
import argparse
import hashlib
import json
import time
from pathlib import Path

from acceptance import Session
from dev import environment


def run(asset, strategy, path):
    path.mkdir(exist_ok=True, parents=True)
    statefile = path/'state.json'
    state = json.loads(statefile.read_text()) if statefile.exists() else {'assetId': asset}
    if state['assetId'] != asset:
        raise ValueError('asset mismatch')

    def record(**fields):
        state.update(fields)
        tmp = statefile.with_suffix('.tmp')
        tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2))
        tmp.replace(statefile)

    def wait(endpoint, predicate):
        deadline = time.monotonic()+320
        while time.monotonic()<deadline:
            item = session.request(endpoint)
            if predicate(item):
                return item
            if item['status'] in ('FAILED','CANCELLED','STALE'):
                raise RuntimeError(f"{endpoint}: {item['status']} {item.get('errorCode')}")
            time.sleep(1)
        raise TimeoutError(endpoint)

    env = environment()
    session = Session('http://127.0.0.1:8080/api/v1')
    session.login(env['APP_ADMIN_USERNAME'],env['APP_ADMIN_PASSWORD'])
    base = '/assets/'+asset
    item = session.request(base)
    current = state.get('inputVersionId',item['currentVersionId'])
    analysis = next(v['analysis'] for v in item['versions'] if v['id']==current)
    ids = [loop['id'] for loop in analysis['boundaryLoops']]
    assert ids and strategy in analysis['supportedStrategies'], (ids,analysis['supportedStrategies'])
    record(projectId=item['projectId'],inputVersionId=current,boundaryIds=ids, strategy=strategy)
    context_url = f'{base}/versions/{current}/context'
    if not state.get('planId'):
        context = session.request(context_url)
        if not context.get('selections'):
            session.request(context_url,'PUT',{'revision':context['revision'],'selections':[
                {'boundaryLoopId':i,'role':'REPAIR','name':'验证样件缺口 '+i,'note':'本次验证样件明确的待补区域。'} for i in ids], 'protectionNote':'保留有效观测表面及坐标。'})
        goal = f'内部验证样件，已确认修复 {",".join(ids)} 所有已标记缺口。请依据实测分析生成 {strategy} 受控补全草案。禁止修改原有有效表面。'
        if strategy=='multi_boundary_patch_v1':goal+=' 允许移除重复索引的零面积三角面，参数 removeDegenerateFaces=true；只依据受损模型补全，不使用完整参考。'
        plan=session.request(base+'/plans','POST',{'goal':goal},expected=(201,));record(planId=plan['id'])
    p=wait('/plans/'+state['planId'],lambda p:bool(p.get('draft')));draft=p['draft'];assert draft['strategy']==strategy,draft
    if not state.get('repairId'):
        task=session.request('/plans/'+p['id']+'/approve','POST',{'assumptionsConfirmed':True,'parameters':draft['parameters']});record(repairId=task['id'])
    wait('/jobs/'+state['repairId'],lambda j:j['status']=='COMPLETED')
    item=session.request(base)
    candidate=next(v for v in item['versions'] if v['kind']=='CANDIDATE' and v['taskId']==state['repairId']);q=candidate['quality']
    assert q['checksPassed'] and q['exportRoundtrip']['checksPassed'] and q['after']['boundaryEdgeCount']==0
    for f in candidate['files']:
        raw=session.request('/files/'+f['id']+'/content',binary=True);assert hashlib.sha256(raw).hexdigest()==f['sha256'];(path/Path(f['name']).name).write_bytes(raw)
    record(candidateId=candidate['id'],status='VERIFIED_CANDIDATE',before=q['before'],after=q['after'],patchFaces=q['patchFaceCount']);print(json.dumps(state,ensure_ascii=False))


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('asset');p.add_argument('strategy');p.add_argument('directory',type=Path);args=p.parse_args();run(args.asset,args.strategy,args.directory)
