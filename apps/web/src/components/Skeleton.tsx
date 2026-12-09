export function TableSkeleton({
  rows = 5,
  label = '正在读取列表数据',
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div className="kin-skeleton-group" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div className="kin-skeleton-table" aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="kin-skeleton-row">
            <div className="kin-skeleton-box h-[16px]" style={{ width: `${64 + (i % 3) * 11}%` }} />
            <div className="kin-skeleton-box h-[14px] w-[72%]" />
            <div className="kin-skeleton-box h-[14px] w-[62%]" />
            <div className="kin-skeleton-box h-[28px] w-[84px] justify-self-end rounded-[8px]" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AssetStageSkeleton({ label = '正在读取项目模型' }: { label?: string }) {
  return (
    <div className="kin-skeleton-group" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div className="kin-skeleton-stage" aria-hidden="true">
        <div className="kin-skeleton-box kin-skeleton-stage__main" />
        <div className="kin-skeleton-stage__side">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2">
              <div className="kin-skeleton-box flex-1 min-h-[118px] rounded-[11px]" />
              <div className="kin-skeleton-box h-[13px] w-[76%] rounded-[6px]" />
              <div className="kin-skeleton-box h-[10px] w-[48%] rounded-[6px]" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function OverviewSkeleton({ label = '正在读取工作概览' }: { label?: string }) {
  return (
    <div className="kin-skeleton-group kin-skeleton-overview" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div className="kin-skeleton-box kin-skeleton-overview__metrics" aria-hidden="true" />
      <div className="kin-skeleton-overview__grid" aria-hidden="true">
        <div className="kin-skeleton-box" />
        <div className="kin-skeleton-box" />
      </div>
    </div>
  );
}
