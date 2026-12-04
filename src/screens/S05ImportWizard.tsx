import React, { useRef } from 'react';
import { AppIcon } from '../components/AppIcon';
import { ModelImage } from '../components/ModelImage';
import { IMAGE_URLS } from '../data/mockData';
import { ImportWizardState, ScreenId, SourceType } from '../types';

interface S05ImportWizardProps {
  step: 's05-1' | 's05-2' | 's05-3' | 's05-4';
  wizard: ImportWizardState;
  onUpdateWizard: (patch: Partial<ImportWizardState>) => void;
  onNavigate: (screen: ScreenId) => void;
  onCreateAsset: (goToAnalysis: boolean) => void;
}

export const S05ImportWizard: React.FC<S05ImportWizardProps> = ({
  step,
  wizard,
  onUpdateWizard,
  onNavigate,
  onCreateAsset,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const stepNumber = step === 's05-1' ? 1 : step === 's05-2' ? 2 : step === 's05-3' ? 3 : 4;
  const stepTitles: Record<typeof step, string> = {
    's05-1': '导入模型 · 步骤 1 / 4 选择来源',
    's05-2': '导入模型 · 步骤 2 / 4 文件与资源',
    's05-3': '导入模型 · 步骤 3 / 4 单位与方向',
    's05-4': '导入模型 · 步骤 4 / 4 核对并创建',
  };

  const missingFiles = wizard.files.filter((f) => f.status === 'missing');
  const hasMissingTexture = missingFiles.length > 0;

  // Unit & axis calculations for Step 3
  const unitFactor = wizard.unit === 'mm' ? 1 : wizard.unit === 'cm' ? 0.1 : 0.001;
  const formatDim = (mm: number) => {
    const val = mm * unitFactor;
    return wizard.unit === 'm' ? val.toFixed(3) : val.toFixed(1);
  };
  const baseX = 56.0;
  const baseY = wizard.upAxis === 'Y-Up' ? 80.0 : 56.0;
  const baseZ = wizard.upAxis === 'Y-Up' ? 56.0 : 80.0;

  const handleResolveTexture = () => {
    onUpdateWizard({
      files: wizard.files.map((f) =>
        f.id === 'f3'
          ? {
              ...f,
              status: 'ready',
              meta: '2.4 MB · 贴图分辨率 2048×2048 校验通过',
            }
          : f
      ),
    });
  };

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const newItems = Array.from(fileList).map((file, idx) => {
      const lower = file.name.toLowerCase();
      const role: '主模型' | '材质库' | '贴图' =
        lower.endsWith('.mtl')
          ? '材质库'
          : lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg')
          ? '贴图'
          : '主模型';
      const mb = (file.size / (1024 * 1024)).toFixed(2);
      return {
        id: `upload-${Date.now()}-${idx}`,
        role,
        fileName: file.name,
        meta: `${mb} MB · 已通过本地校验`,
        status: 'ready' as const,
      };
    });

    // If an image was uploaded, mark f3 ready or replace it
    const hasTextureUpload = newItems.some((item) => item.role === '贴图');
    const updatedExisting = hasTextureUpload
      ? wizard.files.filter((f) => f.id !== 'f3')
      : wizard.files;
    onUpdateWizard({ files: [...updatedExisting, ...newItems] });
  };

  const backTarget: ScreenId =
    step === 's05-1'
      ? 's04'
      : step === 's05-2'
      ? 's05-1'
      : step === 's05-3'
      ? 's05-2'
      : 's05-3';

  return (
    <div className="min-h-screen flex flex-col bg-background">
      {/* Topbar with Back & Stepper */}
      <header className="h-[56px] shrink-0 bg-surface border-b border-border-subtle px-xl flex items-center justify-between gap-md">
        <div className="flex items-center gap-md">
          <button
            type="button"
            onClick={() => onNavigate(backTarget)}
            className="h-[32px] px-sm rounded-sm bg-surface-raised hover:bg-surface-hover border border-border-subtle text-text-secondary inline-flex items-center gap-xs font-label text-label whitespace-nowrap shrink-0 transition-colors duration-state-change"
          >
            <AppIcon name="arrow_back" size={16} />
            <span>{step === 's05-1' ? '返回资产库' : '上一步'}</span>
          </button>
          <h1 className="font-heading text-workspace-title text-text-primary whitespace-nowrap">
            {stepTitles[step]}
          </h1>
        </div>

        <nav aria-label="导入步骤" className="hidden lg:flex items-center gap-sm font-label text-label">
          {(
            [
              { id: 's05-1', num: 1, label: '1. 选择来源' },
              { id: 's05-2', num: 2, label: '2. 文件与资源' },
              { id: 's05-3', num: 3, label: '3. 单位与方向' },
              { id: 's05-4', num: 4, label: '4. 核对并创建' },
            ] as const
          ).map((item, idx) => {
            const isCurrent = stepNumber === item.num;
            const isCompleted = stepNumber > item.num;
            return (
              <React.Fragment key={item.id}>
                {idx > 0 && <span className="text-text-muted">→</span>}
                <button
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`px-sm py-xs rounded-sm whitespace-nowrap transition-colors duration-state-change ${
                    isCurrent
                      ? 'bg-primary-container border border-primary text-primary'
                      : isCompleted
                      ? 'text-success hover:bg-surface-hover'
                      : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  {item.label}
                </button>
              </React.Fragment>
            );
          })}
        </nav>
      </header>

      {/* Step 1: Source */}
      {step === 's05-1' && (
        <div className="flex-1 flex min-h-0">
          <main className="flex-1 p-xxl overflow-y-auto flex flex-col gap-xl max-w-4xl">
            <div className="p-md rounded-sm bg-surface border border-border-subtle flex items-center gap-sm">
              <AppIcon name="info" size={18} className="text-info" />
              <span className="font-body text-body text-text-secondary">
                请先在扫描软件中完成采集与导出，再将模型文件上传至平台。当前未直接连接硬件扫描仪。
              </span>
            </div>

            <section className="flex flex-col gap-md">
              <h2 className="font-heading text-heading text-text-primary">接入方式</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
                <label
                  onClick={() => onUpdateWizard({ sourceMode: 'upload' })}
                  className={`p-lg rounded-md flex flex-col gap-xs cursor-pointer transition-colors duration-state-change ${
                    wizard.sourceMode === 'upload'
                      ? 'bg-primary-container border border-primary'
                      : 'bg-surface border border-border-subtle hover:border-border-control'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`font-label text-label ${
                        wizard.sourceMode === 'upload' ? 'text-primary' : 'text-text-primary'
                      }`}
                    >
                      上传模型文件（推荐）
                    </span>
                    <input
                      type="radio"
                      name="sourceMode"
                      checked={wizard.sourceMode === 'upload'}
                      onChange={() => onUpdateWizard({ sourceMode: 'upload' })}
                      className="text-primary bg-background border-border-control focus:ring-primary"
                    />
                  </div>
                  <p className="font-caption text-caption text-text-secondary">
                    支持 GLB、OBJ（含 MTL 与贴图）、STL 格式，单次可成组上传配套资源。
                  </p>
                </label>

                <div className="p-lg rounded-md bg-surface border border-border-subtle flex flex-col gap-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-label text-label text-text-muted">从本机导出目录同步</span>
                    <span className="px-sm py-xs rounded-pill bg-background border border-border-subtle text-text-muted font-caption text-caption">
                      后续能力
                    </span>
                  </div>
                  <p className="font-caption text-caption text-text-muted">
                    需先配置并授权本机同步服务后启用。前往
                    <button
                      type="button"
                      onClick={() => onNavigate('s15')}
                      className="text-primary hover:underline mx-xs"
                    >
                      「采集与接入」
                    </button>
                    查看说明。
                  </p>
                </div>
              </div>
            </section>

            <section className="flex flex-col gap-md">
              <h2 className="font-heading text-heading text-text-primary">来源登记信息</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-md bg-surface p-lg rounded-md border border-border-subtle">
                <label className="flex flex-col gap-xs">
                  <span className="font-label text-label text-text-secondary">所属项目</span>
                  <select
                    value={wizard.project}
                    onChange={(e) => onUpdateWizard({ project: e.target.value })}
                    className="h-[40px] px-sm bg-background text-text-primary border border-border-control rounded-sm font-body text-body focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <option value="日用品修复验证">日用品修复验证</option>
                    <option value="桌面容器结构测试">桌面容器结构测试</option>
                  </select>
                </label>
                <label className="flex flex-col gap-xs">
                  <span className="font-label text-label text-text-secondary">来源类型</span>
                  <select
                    value={wizard.sourceType}
                    onChange={(e) =>
                      onUpdateWizard({ sourceType: e.target.value as SourceType })
                    }
                    className="h-[40px] px-sm bg-background text-text-primary border border-border-control rounded-sm font-body text-body focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <option value="真实扫描">真实扫描</option>
                    <option value="合成验证">合成验证</option>
                    <option value="本地导入">本地导入</option>
                  </select>
                </label>
                <label className="flex flex-col gap-xs">
                  <span className="font-label text-label text-text-secondary">采集设备（可选）</span>
                  <input
                    type="text"
                    value={wizard.device}
                    onChange={(e) => onUpdateWizard({ device: e.target.value })}
                    className="h-[40px] px-sm bg-background text-text-primary border border-border-control rounded-sm font-body text-body focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </label>
                <label className="flex flex-col gap-xs">
                  <span className="font-label text-label text-text-secondary">来源软件 / 操作员</span>
                  <input
                    type="text"
                    value={wizard.operator}
                    onChange={(e) => onUpdateWizard({ operator: e.target.value })}
                    className="h-[40px] px-sm bg-background text-text-primary border border-border-control rounded-sm font-body text-body focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </label>
              </div>
            </section>

            <div className="flex items-center justify-end gap-sm pt-md border-t border-border-subtle">
              <button
                type="button"
                onClick={() => onNavigate('s05-2')}
                className="h-[40px] px-lg bg-primary hover:bg-primary-hover text-on-primary rounded-sm font-label text-label inline-flex items-center justify-center transition-colors duration-state-change"
              >
                下一步：选择文件与资源
              </button>
            </div>
          </main>

          <aside className="w-[320px] shrink-0 bg-surface border-l border-border-subtle p-lg flex flex-col gap-md">
            <span className="font-label text-label text-text-primary">导入摘要</span>
            <div className="p-md rounded-sm bg-background border border-border-subtle flex flex-col gap-sm text-caption font-caption">
              <div className="flex justify-between gap-sm">
                <span className="text-text-muted">接入方式</span>
                <span className="text-text-primary">上传模型文件</span>
              </div>
              <div className="flex justify-between gap-sm">
                <span className="text-text-muted">目标项目</span>
                <span className="text-text-primary">{wizard.project}</span>
              </div>
              <div className="flex justify-between gap-sm">
                <span className="text-text-muted">来源设备</span>
                <span className="text-text-primary">{wizard.device || '未填写'}</span>
              </div>
              <div className="flex justify-between gap-sm">
                <span className="text-text-muted">文件清单</span>
                <span className="text-text-muted">待下一步选择</span>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Step 2: Files */}
      {step === 's05-2' && (
        <div className="flex-1 flex min-h-0">
          <main className="flex-1 p-xxl overflow-y-auto flex flex-col gap-xl max-w-4xl">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".glb,.obj,.mtl,.stl,.png,.jpg,.jpeg"
              className="hidden"
              onChange={(e) => handleFilesSelected(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleFilesSelected(e.dataTransfer.files);
              }}
              className="p-xl rounded-md bg-surface hover:bg-surface-raised/70 border border-dashed border-border-control hover:border-primary flex flex-col items-center gap-sm text-center transition-colors duration-state-change cursor-pointer"
            >
              <AppIcon name="cloud_upload" size={28} className="text-primary" />
              <div className="font-label text-label text-text-primary">
                拖拽模型与配套材质文件到此处，或点击选择
              </div>
              <p className="font-caption text-caption text-text-muted">
                GLB 为优先预览交付格式；OBJ 需成组上传 MTL 与贴图；STL 无纹理且需确认单位。
              </p>
            </button>

            {hasMissingTexture ? (
              <div className="p-md rounded-sm bg-surface border border-error flex items-start justify-between gap-md">
                <div className="flex items-start gap-sm">
                  <AppIcon name="warning" size={18} className="text-error mt-[1px]" />
                  <div className="flex flex-col gap-xs">
                    <span className="font-label text-label text-error">
                      缺少贴图资源：holder_albedo.png
                    </span>
                    <span className="font-caption text-caption text-text-secondary">
                      已保留主模型与 MTL 文件，可补充缺失贴图或确认仅几何导入。
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleResolveTexture}
                  className="h-[32px] px-sm rounded-sm bg-surface-raised hover:bg-surface-hover border border-border-control text-text-primary font-label text-label shrink-0 transition-colors duration-state-change"
                >
                  补充贴图
                </button>
              </div>
            ) : (
              <div className="p-md rounded-sm bg-surface border border-success/60 flex items-center gap-sm">
                <AppIcon name="check_circle" size={18} className="text-success" />
                <span className="font-body text-body text-text-primary">
                  所有关联主模型、材质库与贴图资源已完整校验通过。
                </span>
              </div>
            )}

            <section className="flex flex-col gap-sm">
              <h2 className="font-heading text-heading text-text-primary">已校验文件角色</h2>
              <div className="bg-surface border border-border-subtle rounded-md divide-y divide-border-subtle">
                {wizard.files.map((file) => (
                  <div key={file.id} className="p-md flex items-center justify-between gap-md">
                    <div className="flex items-center gap-md min-w-0">
                      <span
                        className={`px-sm py-xs rounded-sm bg-background border border-border-subtle font-caption text-caption shrink-0 ${
                          file.status === 'missing' ? 'text-error' : 'text-text-secondary'
                        }`}
                      >
                        {file.role}
                      </span>
                      <div className="min-w-0">
                        <div
                          className={`font-technical text-technical truncate ${
                            file.status === 'missing' ? 'text-error' : 'text-text-primary'
                          }`}
                        >
                          {file.fileName}
                        </div>
                        <div className="font-caption text-caption text-text-muted">{file.meta}</div>
                      </div>
                    </div>
                    {file.status === 'ready' ? (
                      <span className="inline-flex items-center gap-xs text-success font-caption text-caption shrink-0">
                        <AppIcon name="check_circle" size={16} />
                        <span>已就绪</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleResolveTexture}
                        className="h-[32px] px-sm rounded-sm bg-surface-raised hover:bg-surface-hover border border-border-control text-text-primary font-label text-label shrink-0"
                      >
                        重试上传
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <div className="flex items-center justify-between pt-md border-t border-border-subtle">
              <button
                type="button"
                onClick={() => onNavigate('s05-1')}
                className="h-[40px] px-md bg-surface-raised hover:bg-surface-hover border border-border-subtle rounded-sm font-label text-label text-text-primary inline-flex items-center"
              >
                上一步
              </button>
              <button
                type="button"
                onClick={() => onNavigate('s05-3')}
                className="h-[40px] px-lg bg-primary hover:bg-primary-hover text-on-primary rounded-sm font-label text-label inline-flex items-center transition-colors duration-state-change"
              >
                {hasMissingTexture ? '仅几何继续 · 单位与方向' : '下一步 · 单位与方向'}
              </button>
            </div>
          </main>

          <aside className="w-[320px] shrink-0 bg-surface border-l border-border-subtle p-lg flex flex-col gap-md">
            <span className="font-label text-label text-text-primary">资源状态</span>
            <div className="p-md rounded-sm bg-background border border-border-subtle flex flex-col gap-sm text-caption font-caption">
              <div className="flex justify-between">
                <span className="text-text-muted">主模型</span>
                <span className="text-success">OBJ 已就绪</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-muted">材质与贴图</span>
                <span className={hasMissingTexture ? 'text-error' : 'text-success'}>
                  {hasMissingTexture ? `缺 ${missingFiles.length} 项贴图` : '全部已就绪'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-muted">PLY / 点云</span>
                <span className="text-text-muted">适配器未启用</span>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Step 3: Units & Up-Axis */}
      {step === 's05-3' && (
        <div className="flex-1 flex min-h-0">
          <main className="flex-1 bg-canvas relative flex flex-col justify-between p-lg">
            <div className="flex items-center justify-between gap-md">
              <span className="px-sm py-xs rounded-sm bg-surface-raised border border-border-subtle font-technical text-technical text-text-primary">
                原始声明单位：未知（已选 {wizard.unit}）
              </span>
              <span className="px-sm py-xs rounded-sm bg-surface-raised border border-border-subtle font-technical text-technical text-info tabular-nums">
                规范化包围盒：{formatDim(baseX)} × {formatDim(baseY)} × {formatDim(baseZ)} {wizard.unit}
              </span>
            </div>

            <div className="flex-1 flex items-center justify-center">
              <div
                className="transition-transform duration-view-reset"
                style={{
                  transform: wizard.upAxis === 'Z-Up' ? 'rotate(-90deg)' : 'rotate(0deg)',
                }}
              >
                <ModelImage
                  src={IMAGE_URLS.penHolderDamaged}
                  alt="单位与朝向确认三维预览"
                  fallbackLabel="HOLDER-002"
                  className="w-[380px] h-[380px] object-contain rounded-md"
                />
              </div>
            </div>

            <div className="p-sm rounded-sm bg-surface-raised border border-border-subtle flex items-center justify-between gap-md">
              <span className="font-caption text-caption text-text-secondary">
                不通过更改单位偷偷缩放原始文件；工作版本将记录可逆变换。
              </span>
              <span className="font-technical text-technical text-text-muted">
                {wizard.upAxis} · 正面朝向 +Z
              </span>
            </div>
          </main>

          <aside className="w-[360px] shrink-0 bg-surface border-l border-border-subtle p-lg flex flex-col justify-between gap-lg">
            <div className="flex flex-col gap-lg">
              <div className="p-md rounded-sm bg-background border border-warning flex items-start gap-sm">
                <AppIcon name="straighten" size={18} className="text-warning mt-[1px]" />
                <p className="font-caption text-caption text-warning">
                  输入文件未声明单位。请核对实际尺寸后确认，未知单位无法进入尺寸分析。
                </p>
              </div>

              <div className="flex flex-col gap-xs">
                <span className="font-label text-label text-text-secondary">模型单位</span>
                <div className="grid grid-cols-3 gap-xs">
                  {(['mm', 'cm', 'm'] as const).map((unit) => {
                    const labels = { mm: 'mm（毫米）', cm: 'cm（厘米）', m: 'm（米）' };
                    const active = wizard.unit === unit;
                    return (
                      <button
                        key={unit}
                        type="button"
                        onClick={() => onUpdateWizard({ unit })}
                        className={`h-[40px] rounded-sm font-technical text-technical transition-colors duration-state-change ${
                          active
                            ? 'bg-primary-container border border-primary text-primary'
                            : 'bg-background border border-border-control text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {labels[unit]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-xs">
                <span className="font-label text-label text-text-secondary">上方向轴（Up-Axis）</span>
                <div className="grid grid-cols-2 gap-xs">
                  <button
                    type="button"
                    onClick={() => onUpdateWizard({ upAxis: 'Y-Up' })}
                    className={`h-[40px] rounded-sm font-technical text-technical transition-colors duration-state-change ${
                      wizard.upAxis === 'Y-Up'
                        ? 'bg-primary-container border border-primary text-primary'
                        : 'bg-background border border-border-control text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    Y-Up（默认）
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateWizard({ upAxis: 'Z-Up' })}
                    className={`h-[40px] rounded-sm font-technical text-technical transition-colors duration-state-change ${
                      wizard.upAxis === 'Z-Up'
                        ? 'bg-primary-container border border-primary text-primary'
                        : 'bg-background border border-border-control text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    Z-Up（旋转 -90°）
                  </button>
                </div>
              </div>

              <div className="p-md rounded-sm bg-background border border-border-subtle flex flex-col gap-xs">
                <span className="font-caption text-caption text-text-muted">规范化尺寸核对</span>
                <div className="flex justify-between font-technical text-technical tabular-nums">
                  <span className="text-text-secondary">X 宽度</span>
                  <span className="text-text-primary">
                    {formatDim(baseX)} {wizard.unit}
                  </span>
                </div>
                <div className="flex justify-between font-technical text-technical tabular-nums">
                  <span className="text-text-secondary">Y 高度</span>
                  <span className="text-text-primary">
                    {formatDim(baseY)} {wizard.unit}
                  </span>
                </div>
                <div className="flex justify-between font-technical text-technical tabular-nums">
                  <span className="text-text-secondary">Z 深度</span>
                  <span className="text-text-primary">
                    {formatDim(baseZ)} {wizard.unit}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-sm pt-md border-t border-border-subtle">
              <button
                type="button"
                onClick={() => onNavigate('s05-2')}
                className="h-[40px] px-md bg-surface-raised hover:bg-surface-hover border border-border-subtle rounded-sm font-label text-label text-text-primary inline-flex items-center"
              >
                上一步
              </button>
              <button
                type="button"
                onClick={() => onNavigate('s05-4')}
                className="flex-1 h-[40px] px-md bg-primary hover:bg-primary-hover text-on-primary rounded-sm font-label text-label inline-flex items-center justify-center transition-colors duration-state-change"
              >
                确认单位并下一步
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Step 4: Review & Create */}
      {step === 's05-4' && (
        <main className="flex-1 p-xxl max-w-4xl mx-auto w-full flex flex-col gap-xl">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-lg bg-surface p-lg rounded-md border border-border-subtle">
            <div className="bg-canvas rounded-sm border border-border-subtle flex items-center justify-center p-md">
              <ModelImage
                src={IMAGE_URLS.penHolderDamaged}
                alt="待创建资产预览"
                fallbackLabel="待创建资产"
                className="w-[180px] h-[180px] object-contain"
              />
            </div>
            <div className="md:col-span-2 flex flex-col gap-md">
              <label className="flex flex-col gap-xs">
                <span className="font-label text-label text-text-secondary">资产名称</span>
                <input
                  type="text"
                  value={wizard.assetName}
                  onChange={(e) => onUpdateWizard({ assetName: e.target.value })}
                  className="h-[40px] px-sm bg-background text-text-primary border border-border-control rounded-sm font-body text-body focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
                />
              </label>

              <div className="grid grid-cols-2 gap-md text-caption font-caption">
                <div className="p-sm rounded-sm bg-background border border-border-subtle">
                  <div className="text-text-muted">所属项目</div>
                  <div className="text-text-primary font-label text-label">{wizard.project}</div>
                </div>
                <div className="p-sm rounded-sm bg-background border border-border-subtle">
                  <div className="text-text-muted">来源与设备</div>
                  <div className="text-text-primary font-label text-label">
                    {wizard.sourceType} · {wizard.device || '未知设备'}
                  </div>
                </div>
                <div className="p-sm rounded-sm bg-background border border-border-subtle">
                  <div className="text-text-muted">确认单位与尺寸</div>
                  <div className="text-text-primary font-technical text-technical tabular-nums">
                    {wizard.unit} · {formatDim(baseX)} × {formatDim(baseY)} × {formatDim(baseZ)}
                  </div>
                </div>
                <div className="p-sm rounded-sm bg-background border border-border-subtle">
                  <div className="text-text-muted">纹理状态</div>
                  <div
                    className={`font-label text-label ${
                      hasMissingTexture ? 'text-warning' : 'text-success'
                    }`}
                  >
                    {hasMissingTexture
                      ? `仅几何导入（缺 ${missingFiles.length} 张贴图）`
                      : '材质与贴图完整就绪'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-md border-t border-border-subtle">
            <button
              type="button"
              onClick={() => onNavigate('s05-3')}
              className="h-[40px] px-md bg-surface-raised hover:bg-surface-hover border border-border-subtle rounded-sm font-label text-label text-text-primary inline-flex items-center"
            >
              上一步
            </button>
            <div className="flex items-center gap-sm">
              <button
                type="button"
                onClick={() => onCreateAsset(false)}
                className="h-[40px] px-md bg-surface-raised hover:bg-surface-hover border border-border-subtle rounded-sm font-label text-label text-text-primary inline-flex items-center"
              >
                仅保存资产
              </button>
              <button
                type="button"
                onClick={() => onCreateAsset(true)}
                className="h-[40px] px-lg bg-primary hover:bg-primary-hover text-on-primary rounded-sm font-label text-label inline-flex items-center transition-colors duration-state-change"
              >
                创建资产并分析
              </button>
            </div>
          </div>
        </main>
      )}
    </div>
  );
};
