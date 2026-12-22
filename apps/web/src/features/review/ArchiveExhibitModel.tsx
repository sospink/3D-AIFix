import { useEffect, useRef, useState } from 'react';
import { apiModelFile } from '../../shared/api/client';
import { buildLocalModel, parseModelFile, releaseServerModel } from '../../three/localModels';
import { createArchiveExhibitScene, type ExhibitFinish } from '../../three/archiveExhibitScene';
import type { ModelFile } from '../production/types';
import { apiMessage } from '../production/api';
import { CanvasLoading } from '../../components/CanvasLoading';

interface Props {
  file: ModelFile;
  finish: ExhibitFinish;
  spinning: boolean;
  reset: number;
  gallery?: boolean;
}

export function ArchiveExhibitModel({ file, finish, spinning, reset, gallery=false }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof createArchiveExhibitScene> | null>(null);
  const latest = useRef({ finish, spinning });
  latest.current = { finish, spinning };
  const [state, setState] = useState('正在装载三维模型');
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let parsedId = '';
    setFailed(false); setState('正在装载三维模型');
    (async () => {
      try {
        const blob = await apiModelFile(file.id, controller.signal);
        if (controller.signal.aborted) return;
        setState('正在准备模型');
        const metadata = await parseModelFile(new File([blob], file.name), 'authorized');
        parsedId = metadata.id;
        if (controller.signal.aborted) { releaseServerModel('', [parsedId]); return; }
        const model = buildLocalModel(parsedId);
        if (!model || !host.current) throw new Error('归档模型无法创建预览。');
        scene.current?.dispose();
        scene.current = null;
        host.current.replaceChildren();
        try { scene.current = createArchiveExhibitScene(host.current, model, gallery); }
        catch (error) { model.dispose(); throw error; }
        scene.current.setFinish(latest.current.finish);
        scene.current.setSpinning(latest.current.spinning);
        setState('');
      } catch (error) {
        if (!controller.signal.aborted) { setState(apiMessage(error)); setFailed(true); }
      }
    })();
    return () => {
      controller.abort(); scene.current?.dispose(); scene.current = null;
      if (parsedId) releaseServerModel('', [parsedId]);
    };
  }, [file.id, retry, gallery]);
  useEffect(() => { scene.current?.setFinish(finish); }, [finish]);
  useEffect(() => { scene.current?.setSpinning(spinning); }, [spinning]);
  useEffect(() => { scene.current?.reset(); }, [reset]);
  return <div className="archive-exhibit__model" aria-label={gallery ? "资产模型三维展示" : "归档模型三维展示"}>
    <div ref={host} className={`archive-exhibit__canvas ${state ? '' : 'canvas-first-frame'}`} />
    {state && !failed && <CanvasLoading label={state} />}
    {failed && <div className="archive-exhibit__model-state" role="alert">
      <span>{state}</span>
      <button type="button" onClick={() => setRetry(value => value + 1)}>重新装载</button>
    </div>}
  </div>;
}
