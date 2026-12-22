import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { RotateCcw } from 'lucide-react';
import { CanvasLoading } from '../../components/CanvasLoading';
import { createExhibitPlayer } from '../../three/exhibits/player';
import type { ExhibitCamera, ExhibitMotion, ExhibitScene } from './types';

export function ExhibitViewport({
  url,
  cover,
  scene,
  studio = false,
  motion,
  playing,
  reset,
  captureRef,
  cameraRef,
  onReady,
}: {
  url: string | null;
  cover: string | null;
  scene: ExhibitScene | null;
  studio?: boolean;
  motion: ExhibitMotion;
  playing: boolean;
  reset: number;
  captureRef?: MutableRefObject<(() => Promise<File>) | null>;
  cameraRef?: MutableRefObject<(() => ExhibitCamera) | null>;
  onReady?: (value: boolean, presetRotation?: boolean) => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    viewer = useRef<Awaited<ReturnType<typeof createExhibitPlayer>> | null>(null);
  // Polling returns new objects even when the published layout is unchanged.
  const sceneKey = JSON.stringify(scene);
  const latest = useRef({ scene, studio, motion, playing, onReady });
  latest.current = { scene, studio, motion, playing, onReady };
  const appliedScene = useRef<string | null>(null);
  const previousReset = useRef(reset);
  const [retry, setRetry] = useState(0),
    [state, setState] = useState(''),
    [decoding, setDecoding] = useState(false),
    [ready, setReady] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    setState('');
    setDecoding(false);
    setReady(false);
    latest.current.onReady?.(false);
    if (host.current && url) {
      try {
        const player = viewer.current ??= createExhibitPlayer(host.current);
        const config = latest.current;
        const key = `${config.studio}:${JSON.stringify(config.scene)}`;
        if (key !== appliedScene.current) {
          player.setScene(config.scene, config.studio);
          appliedScene.current = key;
        }
        player.setMotion(config.motion);
        player.setPlaying(config.playing);
        player.clearModel();
        player.loadModel(url, ctrl.signal, () => setDecoding(true)).then(presetRotation => {
          if (ctrl.signal.aborted) return;
          setReady(true);
          latest.current.onReady?.(true, presetRotation);
        }).catch((e) => {
          if (!ctrl.signal.aborted) setState(e instanceof Error ? e.message : '展厅加载失败');
        });
      } catch (e) {
        setState(e instanceof Error ? e.message : '展厅加载失败');
      }
    } else {
      viewer.current?.clearModel();
    }
    return () => ctrl.abort();
  }, [url, retry]);
  useEffect(() => {
    return () => {
      viewer.current?.dispose();
      viewer.current = null;
      appliedScene.current = null;
    };
  }, []);
  useEffect(() => {
    if (captureRef) captureRef.current = ready && viewer.current ? viewer.current.capture : null;
    if (cameraRef) cameraRef.current = ready && viewer.current ? viewer.current.cameraFrame : null;
    return () => {
      if (captureRef) captureRef.current = null;
      if (cameraRef) cameraRef.current = null;
    };
  }, [ready, captureRef, cameraRef]);
  useEffect(() => {
    try {
      const key = `${studio}:${sceneKey}`;
      if (viewer.current && appliedScene.current !== key) {
        viewer.current.setScene(latest.current.scene, studio);
        appliedScene.current = key;
      }
    } catch (e) {
      setState(e instanceof Error ? e.message : '场景无效');
    }
  }, [sceneKey, studio]);
  useEffect(() => {
    viewer.current?.setMotion(motion);
  }, [motion]);
  useEffect(() => {
    viewer.current?.setPlaying(playing);
  }, [playing]);
  useEffect(() => {
    if (previousReset.current !== reset) viewer.current?.reset();
    previousReset.current = reset;
  }, [reset]);
  return (
    <div className="exhibit-viewport" data-ready={ready && !state} aria-label="展示版本三维视口">
      <div className="exhibit-canvas" ref={host}><div className="exhibit-framing-area" aria-hidden="true" /></div>
      {cover && <img key={cover} className="exhibit-poster" src={cover} alt="" onError={e => { e.currentTarget.hidden = true; }} />}
      {state || !url ? (
        <div className="exhibit-load-error" role={state ? 'alert' : 'status'}>
          <span>{state || '此归档缺少可用的采用模型。'}</span>
          {state && <button onClick={() => setRetry((r) => r + 1)}><RotateCcw size={14} />重新加载</button>}
        </div>
      ) : !ready && (
        <CanvasLoading label={decoding ? '正在渲染首帧' : '正在读取模型'} />
      )}
    </div>
  );
}
