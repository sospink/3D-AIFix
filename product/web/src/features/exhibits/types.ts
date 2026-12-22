export type ExhibitMotion = 'STATIC' | 'TURNTABLE' | 'ANIMATION';
export interface ExhibitCamera {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  fov: number;
}
export const componentTypes = ['wall', 'bamboo', 'rock', 'lantern', 'bench', 'puddle', 'column'] as const;
export interface SceneObject {
  type: (typeof componentTypes)[number];
  x: number;
  z: number;
  yaw: number;
  width: number;
  height: number;
  depth: number;
  color: string;
}
export interface ExhibitScene {
  preset?: 'DAYLIGHT' | 'COURTYARD';
  kitVersion?: number;
  camera?: ExhibitCamera | null;
  title: string;
  sky: string;
  light: string;
  floor: string;
  roughness: number;
  objects: SceneObject[];
}
export interface ExhibitVersion {
  id: string;
  archiveId: string;
  projectId: string;
  sourceVersionId: string;
  createdBy: string;
  title: string;
  status: 'DRAFT' | 'PUBLISHED';
  revision: number;
  motion: ExhibitMotion;
  scene: ExhibitScene | null;
  modelUrl: string | null;
  coverUrl: string | null;
  referenceUrl: string | null;
  createdAt: string;
  animated: boolean;
}
export interface ExhibitCatalogue {
  currentId: string | null;
  headRevision: number;
  draft: ExhibitVersion | null;
  versions: ExhibitVersion[];
  currentVersion: ExhibitVersion | null;
  total: number;
  page: number;
  size: number;
}
export type StageKind = 'REFERENCE' | 'TEXTURE' | 'MOTION' | 'SCENE';
export interface ExhibitStage {
  id: string;
  preset?: boolean;
  versionId: string;
  revision: number;
  kind: StageKind;
  status: string;
  createdAt: string;
  updatedAt: string;
  providerId?: string;
  resumable?: boolean;
  errorCode?: string;
  resultFileId?: string;
  scene?: ExhibitScene;
}
