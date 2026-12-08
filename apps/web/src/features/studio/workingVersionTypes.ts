export type WorkingVersionOperation = 'CONTINUE_REPAIR' | 'RESTORE_INPUT' | 'PREPROCESS';
export interface PreprocessingOptions {
  keepLargestComponent: boolean;
  repairWinding: boolean;
  smoothingIterations: number;
  smoothingLambda: number;
  targetFaces?: number;
  denoiseIterations?: number;
  maxDisplacementMm?: number;
  featureAngleDegrees?: number;
  rotationDegrees?: number[];
}
export interface WorkingVersionRequest {
  sourceVersionId: string;
  expectedCurrentVersionId: string;
  operation: WorkingVersionOperation;
  requestId: string;
  preprocessing?: PreprocessingOptions;
}
export interface WorkingVersionCreated { id: string; taskId: string; status: 'ANALYZING'; }
export interface WorkingVersionDraft {
  operation: WorkingVersionOperation;
  sourceVersionId: string;
  expectedCurrentVersionId: string;
  requestId: string;
  keepLargestComponent: boolean;
  repairWinding: boolean;
  smoothingIterations: string;
  smoothingLambda: string;
  targetFaces: string;
  denoiseIterations?: string;
  maxDisplacementMm?: string;
  featureAngleDegrees?: string;
  rotationX?: string;
  rotationY?: string;
  rotationZ?: string;
}
