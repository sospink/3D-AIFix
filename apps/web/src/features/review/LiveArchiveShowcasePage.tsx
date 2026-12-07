import { archivedExhibitFile } from '../../domain/archiveShowcase';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';
import { liveApi } from '../production/api';
import type { Project } from '../production/types';
import { Empty, ErrorState, Notice, Pending, useRemote } from '../production/ui';
import { ArchiveShowcasePage } from './ArchiveShowcasePage';

export function LiveArchiveShowcasePage({ project, archiveId, onBack, onAsset }: {
  project: Project; archiveId: string; onBack: () => void; onAsset: (id: string) => void;
}) {
  const access = useDownloadAccess();
  const allowed = access.ready && access.projectId === project.id && access.allowed('ARCHIVE');
  const archive = useRemote(`${project.id}|${archiveId}|${access.cacheKey}|${allowed}`, () =>
    allowed && archiveId ? liveApi.archive(archiveId) : Promise.resolve(null));
  if (!archiveId) return <Empty title="未选择归档" action={<button className="live-btn" onClick={onBack}>返回归档记录</button>} />;
  if (!allowed) return <Notice tone="info">{access.reason('ARCHIVE')}</Notice>;
  if (archive.error) return <ErrorState error={archive.error} retry={archive.reload} />;
  if (!archive.data) return <Pending label="正在读取归档快照" />;
  if (archive.data.projectId !== project.id) return <Empty title="该归档不属于当前项目" action={<button className="live-btn" onClick={onBack}>返回归档记录</button>} />;
  return <ArchiveShowcasePage key={`${archiveId}|${access.cacheKey}`} archive={archive.data}
    file={archivedExhibitFile(archive.data)} canPreview={access.allowed('CANDIDATE')}
    previewReason={access.reason('CANDIDATE')} onBack={onBack} onAsset={() => onAsset(archive.data!.assetId)} onReload={archive.reload} />;
}
