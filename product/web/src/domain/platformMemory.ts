export const HOST_MEMORY_LABEL = '物理内存占用（含缓存）';
export const HOST_MEMORY_DESCRIPTION = 'API宿主机：（总内存－空闲内存）÷总内存，包含系统缓存等；不等于内存压力，也不是项目进程占用。';
export const JVM_MEMORY_DESCRIPTION = '当前Java API的JVM堆内存，不是进程全部物理内存（RSS），也不包含Worker、Harness或其他应用。';

export function memorySizeLabel(bytes: number | null | undefined) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '未采集';
  return `${(bytes / 1048576).toLocaleString('zh-CN', { maximumFractionDigits: 1 })} MiB`;
}
