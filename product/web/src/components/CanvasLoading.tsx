import { Box } from 'lucide-react';

export function CanvasLoading({ label }: { label: string }) {
  return <div className="canvas-loading" role="status" aria-atomic="true">
    <span className="canvas-loading__scan" aria-hidden="true" />
    <span className="canvas-loading__label"><Box size={15} aria-hidden="true" />{label}<i aria-hidden="true" /></span>
  </div>;
}
