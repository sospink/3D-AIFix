import React from 'react';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { CopyIdButton } from '../../components/CopyIdButton';
import { AssetStageSkeleton, OverviewSkeleton, TableSkeleton } from '../../components/Skeleton';
import { CommandPaletteModal } from '../../components/StudioModals';
import { OrientationGizmo } from '../../components/OrientationGizmo';
import { ViewportDock } from '../../components/ViewportDock';

test('CopyIdButton renders accessible button for non-empty values and omits empty values', () => {
  assert.equal(renderToStaticMarkup(<CopyIdButton value="" />), '');
  assert.equal(renderToStaticMarkup(<CopyIdButton value={null} />), '');
  const html = renderToStaticMarkup(<CopyIdButton value="abc-123" label="复制归档编号" />);
  assert.match(html, /class="kin-copy-btn"/);
  assert.match(html, /aria-label="复制归档编号"/);
  assert.match(html, /aria-live="polite"/);
});

test('Skeleton loaders announce status while keeping placeholder blocks aria-hidden', () => {
  for (const [el, expectedLabel] of [
    [<TableSkeleton rows={4} label="正在读取任务记录" />, '正在读取任务记录'],
    [<AssetStageSkeleton label="正在读取项目模型" />, '正在读取项目模型'],
    [<OverviewSkeleton label="正在读取工作概览" />, '正在读取工作概览'],
  ] as const) {
    const html = renderToStaticMarkup(el);
    assert.match(html, /role="status"/);
    assert.match(html, new RegExp(expectedLabel));
    assert.match(html, /aria-hidden="true"/);
  }
});

test('CommandPaletteModal wires listbox semantics and highlights the active option', () => {
  const noop = () => undefined;
  const html = renderToStaticMarkup(
    <CommandPaletteModal
      assets={[]}
      onClose={noop}
      onNavigate={noop}
      onSelectAssetAndNavigate={noop}
      actions={[
        { label: '资产库', hint: '授权模型', action: noop },
        { label: '归档中心', hint: '不可变归档', action: noop },
      ]}
    />
  );
  assert.match(html, /role="listbox"/);
  assert.match(html, /role="option"/);
  assert.match(html, /aria-selected="true"/);
  assert.match(html, /aria-activedescendant="[^"]+-opt-0"/);
});

test('OrientationGizmo exposes X/Y/Z axis markers and drops duplicate Tailwind focus ring', () => {
  const html = renderToStaticMarkup(
    <OrientationGizmo quaternion={[0, 0, 0, 1]} onSnapPreset={() => undefined} />
  );
  assert.match(html, />X</);
  assert.match(html, />Y</);
  assert.match(html, />Z</);
  assert.doesNotMatch(html, /focus-visible:ring-/);
});

test('ViewportDock renders custom precision patch slider without duplicate focus ring classes', () => {
  const noop = () => undefined;
  const html = renderToStaticMarkup(
    <ViewportDock
      interactionMode="orbit"
      measureEnabled={false}
      wireframeEnabled={false}
      showPatchControls={true}
      patchOnly={false}
      patchOpacityPct={60}
      onSetInteractionMode={noop}
      onToggleMeasure={noop}
      onToggleWireframe={noop}
      onTogglePatchOnly={noop}
      onChangePatchOpacity={noop}
      onResetCamera={noop}
    />
  );
  assert.match(html, /kin-range kin-range--patch/);
  assert.match(html, /--range-pct:50\.0%/);
  assert.doesNotMatch(html, /focus-visible:ring-/);
});

test('AssetStage caption uses a namespaced key so it never collides with model(asset) sibling key', () => {
  const stageSource = readFileSync(new URL('../assets/AssetStage.tsx', import.meta.url), 'utf8');
  assert.match(stageSource, /key=\{`stage-caption-\$\{asset\.id\}`\} className="stage-caption"/);
  assert.doesNotMatch(stageSource, /key=\{asset\.id\} className="stage-caption"/);

  const exhibitSource = readFileSync(new URL('../review/ArchiveExhibitModel.tsx', import.meta.url), 'utf8');
  assert.match(exhibitSource, /host\.current\.replaceChildren\(\)/);
});
