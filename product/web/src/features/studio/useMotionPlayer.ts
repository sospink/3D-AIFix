import { useEffect, useRef, useState } from 'react';
import type { WebGLRenderer } from 'three';
import { apiModelFile } from '../../shared/api/client';
import { repairScene } from '../../three/repairMotion/choreography';
import { readScan } from '../../three/repairMotion/mesh';
import { playRepair, type Frame } from '../../three/repairMotion/player';
import type { RepairPlayerBinding } from './useRepairPlayback';

export function useMotionPlayer(renderer: WebGLRenderer, binding: RepairPlayerBinding) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const control = useRef<ReturnType<typeof playRepair> | undefined>(undefined);
  const [frame, setFrame] = useState<Frame>();
  const [error, setError] = useState('');
  const [revision, reload] = useState(0);
  const { request, sources, output } = binding;
  const active = useRef(binding);
  active.current = binding;
  const [scene, setScene] = useState<ReturnType<typeof repairScene>>();

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    const fail = () => {
      if (!signal.aborted) setError('动画未能加载，可重试或返回工作台。');
    };
    setError('');
    setFrame(undefined);
    setScene(undefined);
    const fetchMesh = async (id: string) => readScan(await apiModelFile(id, signal), signal);
    const start = async () => {
      const [body, fit] = await Promise.all([fetchMesh(sources.source.id), fetchMesh(sources.joined.id)]);
      if (signal.aborted || !canvas.current) return;
      const motion = repairScene(body, fit);
      control.current = playRepair(
        renderer,
        motion,
        canvas.current,
        request.mode === 'live',
        setFrame,
        () => active.current.close(),
        fail
      );
      setScene(motion);
    };
    void start().catch(fail);
    return () => {
      controller.abort();
      control.current?.dispose();
      control.current = undefined;
    };
  }, [renderer, request.taskId, request.mode, sources.source.id, sources.joined.id, revision]);

  useEffect(() => {
    if (!scene || !output) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const finish = async () => {
      const file = await apiModelFile(output.file.id, signal);
      const mesh = await readScan(file, signal);
      if (signal.aborted || !control.current) {
        mesh.dispose();
        return;
      }
      try {
        control.current.ready(scene.attach(mesh, output.quality, sources.loops));
      } catch (error) {
        mesh.dispose();
        throw error;
      }
    };
    void finish().catch(() => {
      if (!signal.aborted) setError('无法核对这次修复的补片，请重试或直接查看候选。');
    });
    return () => controller.abort();
  }, [scene, output?.file.id]);
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'Escape' && !document.fullscreenElement) {
        event.preventDefault();
        active.current.close();
      }
      if (
        event.code === 'Space' &&
        !['BUTTON', 'INPUT', 'TEXTAREA'].includes((event.target as HTMLElement)?.tagName)
      ) {
        event.preventDefault();
        control.current?.toggle();
      }
    }
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);
  return { canvas, frame, control, error, retry: () => reload((n) => n + 1) };
}
