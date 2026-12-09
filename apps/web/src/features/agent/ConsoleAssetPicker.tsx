import { useState } from 'react';
import { displayName } from '../../domain/displayName';
import { liveApi } from '../production/api';
import { ErrorState, Modal, Pagination, Pending, useRemote } from '../production/ui';

export function ConsoleAssetPicker({ projectId, choose, close }: {
  projectId: string; choose: (asset: string) => void; close: () => void;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const size = 8;
  const assets = useRemote(`${projectId}/${page}/${query}`, () => liveApi.assets(projectId, query.trim(), page, size));
  return <Modal title="选择要咨询的资产" onClose={close}>
    <label className="live-field">搜索资产
      <input className="kin-search-surface" autoFocus value={query} placeholder="名称或编号" onChange={event => { setQuery(event.target.value); setPage(1); }} />
    </label>
    {assets.error ? <ErrorState error={assets.error} retry={assets.reload}/> : assets.loading && !assets.data ? <Pending label="正在读取项目资产"/> : <>
      {!assets.data?.items.length && <p className="live-muted">{query ? '没有匹配的资产。' : '当前项目还没有资产。'}</p>}
      <div className="grid gap-1">{assets.data?.items.map(asset => <button type="button" key={asset.id}
        className="flex min-w-0 items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-white/10 focus-visible:outline-2"
        disabled={!asset.currentVersionId} onClick={() => choose(asset.id)}>
        <span className="truncate">{displayName(asset.name)}</span><small className="live-muted shrink-0">{asset.id.slice(0, 8)}</small>
      </button>)}</div>
      {assets.data && <Pagination page={page} total={assets.data.total} size={size} change={setPage}/>}
    </>}
  </Modal>;
}
