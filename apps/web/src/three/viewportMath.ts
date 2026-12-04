export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
}

export interface AxisProjection {
  axis: 'X' | 'Y' | 'Z';
  x: number;
  y: number;
  z: number;
  color: string;
}

export const DEFAULT_STUDIO_CAMERA: CameraPose = {
  position: [6.1, 7.3, 8.9],
  target: [0.25, 1.78, 0],
};

/**
 * Computes the rim height of the pen holder along azimuth angle theta (radians).
 * Inside [notchStart, notchEnd], creates a realistic local chipped wall defect
 * with subtle organic irregularity so wall thickness and cross-section are legible.
 */
export function computePenHolderRimY(
  theta: number,
  fullHeight: number,
  notchStart: number,
  notchEnd: number,
  notchDepth: number
): number {
  const twoPi = Math.PI * 2;
  const norm = ((theta % twoPi) + twoPi) % twoPi;
  if (norm < notchStart || norm > notchEnd) {
    return fullHeight;
  }
  const t = (norm - notchStart) / (notchEnd - notchStart); // 0..1 across defect arc
  // Smooth arch profile with slight organic fracture undulation
  const baseProfile = Math.sin(t * Math.PI);
  const asymmetricDip = Math.pow(baseProfile, 0.72) * (0.9 + 0.14 * Math.sin(t * Math.PI * 3.1 + 0.4));
  const clamped = Math.max(0, Math.min(1.05, asymmetricDip));
  return fullHeight - notchDepth * clamped;
}

/**
 * Projects world unit axes (+X, +Y, +Z) into 2D gizmo screen coordinates using
 * a camera quaternion [qx, qy, qz, qw].
 */
export function projectAxesFromQuaternion(
  qx: number,
  qy: number,
  qz: number,
  qw: number
): AxisProjection[] {
  // Inverse unit quaternion is its conjugate (-qx, -qy, -qz, qw)
  const ix = -qx;
  const iy = -qy;
  const iz = -qz;
  const iw = qw;

  const rotateVec = (vx: number, vy: number, vz: number) => {
    const tx = 2 * (iy * vz - iz * vy);
    const ty = 2 * (iz * vx - ix * vz);
    const tz = 2 * (ix * vy - iy * vx);
    return {
      x: vx + iw * tx + (iy * tz - iz * ty),
      y: vy + iw * ty + (iz * tx - ix * tz),
      z: vz + iw * tz + (ix * ty - iy * tx),
    };
  };

  const axes: { axis: 'X' | 'Y' | 'Z'; v: [number, number, number]; color: string }[] = [
    { axis: 'X', v: [1, 0, 0], color: '#F28F85' },
    { axis: 'Y', v: [0, 1, 0], color: '#85D4AE' },
    { axis: 'Z', v: [0, 0, 1], color: '#8BC7E8' },
  ];

  return axes
    .map(({ axis, v, color }) => {
      const r = rotateVec(v[0], v[1], v[2]);
      return { axis, x: r.x, y: -r.y, z: r.z, color };
    })
    .sort((a, b) => a.z - b.z);
}

/**
 * Determines whether the workspace should activate compact short-viewport mode
 * (e.g. 1512x740 laptop displays) where secondary sidebars auto-collapse and
 * rail heights tighten so model, tools, and primary actions remain visible.
 */
export function isCompactViewportHeight(viewportHeight: number): boolean {
  return viewportHeight <= 780;
}

export type WorkbenchStage = 'plan' | 'run' | 'review';
export type VersionTrackNodeId = 'v01' | 'v02' | 'p03' | 'v03';
export type RegionKey = 'R-01' | 'O-01' | 'F-01';

/**
 * Returns the 3D world-space anchor coordinates for a semantic region on the given asset,
 * used to project a crisp floating spatial callout and hairline leader line.
 */
export function getRegionAnchorWorldPoint(
  assetId: string,
  region: RegionKey
): [number, number, number] {
  if (assetId === 'LID-001') {
    if (region === 'F-01') return [0, 0.08, 1.3];
    if (region === 'O-01') return [-0.6, 0.5, 0];
    return [1.65, 0.48, -0.95];
  }
  if (assetId === 'WEIGHT-003') {
    if (region === 'F-01') return [0.4, 0.2, 1.35];
    if (region === 'O-01') return [0, 2.05, 0];
    return [1.15, 1.68, 0.95];
  }
  if (assetId === 'CONTROL-004') {
    if (region === 'F-01') return [0, 0.25, 0.95];
    if (region === 'O-01') return [-0.72, 2.65, 0];
    return [0.95, 1.85, 0.85];
  }
  // HOLDER-002 (default hero ceramic pen holder)
  if (region === 'O-01') return [-1.25, 4.02, -0.35];
  if (region === 'F-01') return [1.15, 0.14, 0.85];
  // R-01: right-front edge of the chipped rim defect B-01
  const theta = 1.04;
  return [1.42 * Math.sin(theta), 3.38, 1.42 * Math.cos(theta)];
}

export interface CalloutLayout {
  anchorX: number;
  anchorY: number;
  boxLeft: number;
  boxTop: number;
  connectorRightX: number;
  connectorY: number;
}

/**
 * Computes non-colliding 2D screen placement for the floating model callout and
 * hairline leader line linking the 3D defect anchor toward the floating right Agent panel.
 */
export function computeSpatialCalloutLayout(
  anchorX: number,
  anchorY: number,
  viewportW: number,
  viewportH: number,
  rightReservedPx = 0
): CalloutLayout {
  const boxW = 170;
  const boxH = 54;
  const usableRightEdge = viewportW - rightReservedPx;
  // Place callout cleanly clear of the cylinder silhouette and left of the floating Agent panel
  const desiredLeft = Math.min(
    usableRightEdge - boxW - 24,
    Math.max(anchorX + 96, usableRightEdge * 0.62)
  );
  const clampedLeft = Math.max(20, desiredLeft);
  const desiredTop = Math.max(76, Math.min(viewportH - 148 - boxH, anchorY - 40));
  return {
    anchorX,
    anchorY,
    boxLeft: Math.round(clampedLeft),
    boxTop: Math.round(desiredTop),
    connectorRightX: Math.round(usableRightEdge),
    connectorY: Math.round(desiredTop + boxH / 2),
  };
}

export interface WorkbenchVisualState {
  showPatch: boolean;
  showBoundary: boolean;
  effectivePatchOpacity: number;
  viewportModeTag: string | null;
  isCandidateView: boolean;
}

/**
 * Maps active workbench stage & version track selection into deterministic 3D
 * visibility/opacity state while keeping camera, scale, and lighting invariant.
 */
export function resolveWorkbenchVisualState(
  versionTrack: VersionTrackNodeId,
  patchOpacityPct: number,
  patchOnly: boolean
): WorkbenchVisualState {
  const clampedOpacity = Math.max(0.15, Math.min(1, patchOpacityPct / 100));
  if (versionTrack === 'v01') {
    return {
      showPatch: patchOnly,
      showBoundary: false,
      effectivePatchOpacity: clampedOpacity,
      viewportModeTag: '原始扫描 v01 · 只读输入',
      isCandidateView: false,
    };
  }
  if (versionTrack === 'v02') {
    return {
      showPatch: patchOnly,
      showBoundary: true,
      effectivePatchOpacity: clampedOpacity,
      viewportModeTag: null,
      isCandidateView: false,
    };
  }
  if (versionTrack === 'v03') {
    return {
      showPatch: true,
      showBoundary: false,
      effectivePatchOpacity: Math.max(0.88, clampedOpacity),
      viewportModeTag: '候选结果 v03 · 已封闭',
      isCandidateView: true,
    };
  }
  // p03: Plan Preview (translucent amber patch + coral boundary)
  return {
    showPatch: true,
    showBoundary: true,
    effectivePatchOpacity: clampedOpacity,
    viewportModeTag: '方案预览 · p03',
    isCandidateView: false,
  };
}

