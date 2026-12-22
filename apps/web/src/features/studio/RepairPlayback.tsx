import { useEffect, useState } from 'react';
import { ArrowRight, LoaderCircle, Maximize, Minimize, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { WebGLRenderer } from 'three';
import { duration, waitingFrame } from '../../three/repairMotion/choreography';
import { progressCaption } from './repairPlaybackData';
import type { RepairPlayerBinding } from './useRepairPlayback';
import { useMotionPlayer } from './useMotionPlayer';

const chapters = [
  { time: 0, text: '定位断口', note: '原始扫描 · 陶俑右前臂缺失' },
  { time: 3.2, text: '重现前臂', note: '实扫参考 · 点云与轮廓' },
  { time: 5.9, text: '对齐袖口', note: '预置试拼 · 核对断面朝向' },
  { time: 8.15, text: '局部补面', note: '补片细节' },
  { time: 13.1, text: '前臂归位', note: '修复结果' },
];
const timecode = (value: number) => `00:${String(Math.floor(value)).padStart(2, '0')}`;

export function RepairPlayback({
  renderer,
  binding,
}: {
  renderer: WebGLRenderer;
  binding: RepairPlayerBinding;
}) {
  const { canvas, frame, control, error, retry } = useMotionPlayer(renderer, binding);
  const [expanded, setExpanded] = useState(false);
  const [screenError, setScreenError] = useState(false);
  useEffect(() => {
    const viewport = renderer.domElement.closest('.live-viewport');
    const update = () => setExpanded(!!viewport && document.fullscreenElement === viewport);
    document.addEventListener('fullscreenchange', update);
    return () => {
      document.removeEventListener('fullscreenchange', update);
      if (viewport && document.fullscreenElement === viewport) void document.exitFullscreen().catch(() => {});
    };
  }, [renderer]);
  const toggleScreen = async () => {
    try {
      setScreenError(false);
      if (expanded) await document.exitFullscreen();
      else await renderer.domElement.closest('.live-viewport')?.requestFullscreen();
    } catch {
      setScreenError(true);
    }
  };
  const t = frame?.seconds ?? 0;
  const chapter = chapters.filter((ch) => ch.time <= t).length - 1;
  const live = binding.request.mode === 'live';
  const q = binding.output?.quality;
  const done = !!frame?.detail;
  const atEnd = t >= duration;
  const part = frame?.detail;
  const title = chapters[chapter];
  const status = !live
    ? '过程回放'
    : done
      ? '候选已生成'
      : binding.task
        ? progressCaption(binding.task)
        : '正在读取任务';
  const hint =
    chapter === 3 && part
      ? `${part.id}   ·   ${part.points.length} 条边界边   /   ${part.faceCount} 个新增三角面`
      : chapter === 4 && q
        ? `试拼后开放边 ${q.before.boundaryEdgeCount} → ${q.after.boundaryEdgeCount}   ·   新增 ${q.patchFaceCount} 面`
        : title.note;
  return (
    <section aria-label="秦俑修复过程" className="repair-playback">
      <canvas ref={canvas} aria-hidden="true" className="repair-playback__detail" />
      <header>
        <span className="repair-playback__status" role="status">
          <i />
          {status}
        </span>
        <div className="flex items-center gap-2">
          {document.fullscreenEnabled && (
            <button
              type="button"
              className="repair-playback__expand"
              aria-label={expanded ? '退出全屏' : '全屏播放'}
              title={expanded ? '退出全屏' : '全屏播放'}
              onClick={toggleScreen}
            >
              {expanded ? <Minimize /> : <Maximize />}
            </button>
          )}
          <button type="button" onClick={binding.close}>
            {!live ? '退出回放' : binding.output ? '查看结果' : '跳过动画'}
            {live && binding.output ? <ArrowRight /> : <X />}
          </button>
        </div>
      </header>
      {error || !frame ? (
        <div className="repair-playback__loading" role="status">
          {!error && <LoaderCircle className="live-spin" />}
          {error || '正在准备修复视图'}
          {error && (
            <button type="button" onClick={retry}>
              重新加载
            </button>
          )}
        </div>
      ) : (
        <>
          <div key={chapter} className="repair-playback__caption">
            <small>
              0{chapter + 1} / 05{' '}
              <span>{frame.waiting ? '等待修复候选' : chapter < 3 ? '实扫参考演示' : '修复记录回放'}</span>
            </small>
            <h2>{title.text}</h2>
            <p>{screenError ? '当前浏览器未允许全屏，可继续在画布内观看。' : hint}</p>
          </div>
          <div className="repair-playback__bar">
            <button
              aria-label={atEnd ? '重新播放' : frame.paused ? '继续动画' : '暂停动画'}
              type="button"
              onClick={() => control.current?.toggle()}
            >
              {atEnd ? <RotateCcw /> : frame.paused ? <Play /> : <Pause />}
            </button>
            <div className="repair-playback__track">
              <input
                aria-label="动画回放位置"
                type="range"
                value={t}
                min={0}
                max={duration}
                step=".01"
                style={{
                  background: `linear-gradient(90deg, var(--motion-accent) ${(t / duration) * 100}%, #ffffff36 0)`,
                }}
                onChange={(event) => control.current?.seek(Number(event.target.value))}
              />
              {chapters.slice(1).map((ch) => (
                <i key={ch.time} style={{ left: `${(ch.time / duration) * 100}%` }} />
              ))}
            </div>
            <span>{frame.waiting ? '等待结果' : `${timecode(t)} / ${timecode(duration)}`}</span>
            {live && !done && t < waitingFrame && <em>动画时间</em>}
          </div>
        </>
      )}
    </section>
  );
}
