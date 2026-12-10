import assert from 'node:assert/strict';
import test from 'node:test';
import { roleNavigation, projectNavigation, activeNavigationGroup } from './roleNavigation';
import type { ProjectRole } from '../features/production/types';
const roles:ProjectRole[]=['OWNER','EDITOR','REVIEWER','VIEWER'];
for(const projectRole of roles){
  const ctx={role:'MEMBER' as const, projectId:'p', projectRole, archived:false, assetId:''};
  test(`${projectRole} sees direct archive and audit navigation`,()=>{
    const groups=roleNavigation(ctx);assert.deepEqual(groups.map(x=>x.label),['工作概览','项目列表','归档中心','存证中心','审计记录']);
    for(const page of ['archives','evidence','audit'] as const)assert.equal(activeNavigationGroup(groups,{page,projectId:'p',assetId:''}),page);
    assert.equal(activeNavigationGroup(groups,{page:'studio',projectId:'p',assetId:'a'}),'projects');
  });
  test(`${projectRole} project tools stay scoped to the asset library`,()=>{
    const tools=projectNavigation(ctx);assert.ok(tools.every(t=>t.route.projectId==='p'));assert.ok(tools.some(t=>t.route.page==='harness'));assert.ok(tools.some(t=>t.route.page==='tasks'));assert.ok(tools.some(t=>t.route.page==='members'));
    assert.ok(!tools.some(t=>t.route.page==='sources'));assert.ok(!projectNavigation({...ctx,archived:true}).some(t=>t.route.page==='sources'));
  });
}
test('global admin can open global audit; archives opens an authorized project directly',()=>{
 const ctx={role:'ADMIN' as const,projectId:'',assetId:'',archived:false};const items=roleNavigation({...ctx,firstProjectId:'p'}).flatMap(g=>g.items);
 assert.equal(items.find(i=>i.id==='archives')?.route.projectId,'p');assert.equal(items.find(i=>i.id==='audit')?.route.projectId,'');assert.ok(!roleNavigation(ctx).some(g=>g.id==='archives'));
});
test('project tools require a selected accessible project',()=>assert.deepEqual(projectNavigation({role:'ADMIN',projectId:'',archived:false,assetId:''}),[]));
test('evidence lookup is reachable without selecting a project', () => {
  for (const role of ['ADMIN','MEMBER'] as const) {
    const groups = roleNavigation({role, projectId:'', archived:false, assetId:''});
    assert.deepEqual(groups.find(group => group.id === 'evidence')?.items[0].route,
      {page:'evidence', projectId:'', assetId:''});
  }
});
