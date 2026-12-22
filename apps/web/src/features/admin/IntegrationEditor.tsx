import { useEffect, useState } from 'react';
import { apiRequest } from '../../shared/api/client';
import { SlidingTabs } from '../../components/SlidingTabs';
import { usePlatformStatus } from '../platform/PlatformStatusProvider';

const groups = { storage: '云存储', model: 'AI 大模型', chain: '区块链存证', exhibit: '展示生成' } as const;
type Group = keyof typeof groups;
type Settings = { fields: Record<string,string>; configuredSecrets: string[]; pending: boolean; revision: string };
const labels: Record<string,string> = {S3_ENDPOINT:'S3 服务地址',S3_REGION:'区域',S3_BUCKET:'存储桶',S3_ACCESS_KEY:'Access Key',S3_SECRET_KEY:'Secret Key',AI_PROXY_BASE_URL:'OpenAI 兼容接口地址',AI_PROXY_MODEL:'模型名称',AI_PROXY_API_KEY:'API Key',BLOCKCHAIN_FRONT_URL:'WeBASE-Front 地址',BLOCKCHAIN_CHAIN_ID:'链编号',BLOCKCHAIN_GROUP_ID:'群组编号',BLOCKCHAIN_CONTRACT_ADDRESS:'存证合约地址',BLOCKCHAIN_SIGNER_ADDRESS:'签名账户地址'};
const exhibitLabels: Record<string, string> = {
  EXHIBIT_TOKENHUB_KEY: '腾讯 TokenHub API Key',
  EXHIBIT_COS_REGION: 'COS 地域',
  EXHIBIT_COS_BUCKET: 'COS 桶名（含 APPID）',
  EXHIBIT_COS_PREFIX: '展示文件夹前缀',
  EXHIBIT_COS_ACCESS_KEY: 'COS SecretId',
  EXHIBIT_COS_SECRET_KEY: 'COS SecretKey',
  EXHIBIT_CONCURRENCY: '同时运行的生成任务上限',
};
const enabledKey = { storage:'S3_ENABLED', model:'HARNESS_ENABLED', chain:'BLOCKCHAIN_ENABLED', exhibit:'EXHIBIT_ENABLED' };
export function IntegrationEditor({initial='storage'}:{initial?:Group}) {
  const [group, setGroup] = useState<Group>(initial);
  const { preset, ready, error } = usePlatformStatus();
  const cloud = group === 'model' || group === 'exhibit';
  return <section>
    <SlidingTabs ariaLabel="服务配置" value={group} onChange={v => setGroup(v as Group)}
      items={Object.entries(groups).map(([id, label]) => ({ id, label }))} />
    {cloud && !ready ? <p className="pc-detail-note" role="status">{error ? '连接中断，正在重新核对服务模式。' : '正在核对服务模式…'}</p> :
      cloud && preset ? <div className="pc-detail pc-integration-form">
        <h3>预置演示</h3>
        <p className="pc-detail-note">{group === 'model'
          ? '修复方案由本地规则匹配，参考图和 Agent 会话使用预置说明。无需配置模型接口或密钥。'
          : '展示制作使用本地材质、动作和场景，不调用 TokenHub 或腾讯云对象存储。'}</p>
      </div> : <IntegrationForm key={group} group={group} />}
  </section>;
}
function IntegrationForm({group}:{group:Group}) {
 const path='/system/admin/integrations/'+group;
 const [settings,setSettings]=useState<Settings|null>(null),[fields,setFields]=useState<Record<string,string>>({}),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
 useEffect(()=>{const c=new AbortController();apiRequest<Settings>(path,{signal:c.signal}).then(v=>{if(!c.signal.aborted){setSettings(v);setFields(v.fields);setError('')}}).catch(e=>{if(!c.signal.aborted)setError(e.message)});return ()=>c.abort()},[path,reload]);
 const update=(k:string,v:string)=>{setFields(f=>({...f,[k]:v}));setNotice('')};
 const prefix=group==='storage'?'S3_':group==='chain'?'BLOCKCHAIN_':group==='exhibit'?'EXHIBIT_':'AI_PROXY_';
 async function save(){if(!settings||busy)return;setBusy(true);setError('');try{const v=await apiRequest<Settings>(path,{method:'PUT',body:JSON.stringify({revision:settings.revision,fields})});setSettings(v);setFields(v.fields);setNotice('设置已保存。')}catch(e){setError(e instanceof Error?e.message:'保存失败')}finally{setBusy(false)}}
 return <form className="pc-detail pc-integration-form" onSubmit={e=>{e.preventDefault();void save()}}>{settings&&<>
 <label className="pc-integration-toggle"><input type="checkbox" checked={fields[enabledKey[group]]==='true'} onChange={e=>update(enabledKey[group],String(e.target.checked))}/><span>启用 {groups[group]}</span></label>
 {Object.entries(group==='exhibit'?exhibitLabels:labels).filter(([k])=>k.startsWith(prefix)).map(([k,label])=>{const secret=k.endsWith('_KEY');return <label className="live-field" key={k}>{label}<input autoComplete={secret?'new-password':'off'} type={secret?'password':'text'} value={fields[k]??''} placeholder={settings.configuredSecrets.includes(k)?'已设置，留空保留原值':''} onChange={e=>update(k,e.target.value)}/></label>})}
 {group==='storage'&&<p className="pc-detail-note">已有资产时，更换服务地址或存储桶前请先迁移文件，并保持对象路径一致。</p>}
 <p role="status">{notice}{settings.pending?'等待重启生效。':''}</p><p className="pc-detail-note">保存后在维护时段重启 API{group==='model'?' 和 Harness 规划服务':''}以应用配置。</p>
 <button type="submit" className="pc-primary" disabled={busy}>{busy?'正在保存':'保存设置'}</button></>}{!settings&&!error&&<p>读取配置中…</p>}{error&&<p role="alert">{error} <button type="button" className="pc-link" onClick={()=>setReload(r=>r+1)}>重新读取</button></p>}</form>;
}
