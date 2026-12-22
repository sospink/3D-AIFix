export interface ContextSelection { boundaryLoopId: string; role: 'REPAIR' | 'OPENING'; name?: string; note: string; }
export interface ReferenceDimension { label: string; value: number; unit: 'mm' | 'cm' | 'm'; }
export interface RepairReference {
  id: string; assetVersionId: string; kind: 'NOTE' | 'DIMENSION' | 'IMAGE';
  title: string; description: string; dimensions: ReferenceDimension[];
  source: 'USER_PROVIDED'; visualAnalysisPerformed: false;
  file?: { id: string; name: string; format: string; mimeType: string; byteSize: number; sha256: string; width: number; height: number; contentUrl: string };
  createdAt?: string; createdBy?: string;
}
export interface RepairContextSnapshot {
  assetVersionId: string; revision: number;
  selectionContext: { assetVersionId: string; revision: number; selections: ContextSelection[];
    preserveObservedGeometry: true; protectionNote: string; source: 'USER_PROVIDED' };
  references: RepairReference[];
}
export interface RepairContextBundle extends RepairContextSnapshot { readOnly: boolean; updatedAt?: string; updatedBy?: string; }
export interface ReferenceInput { kind: 'NOTE' | 'DIMENSION' | 'IMAGE'; title: string; description: string; dimensions?: ReferenceDimension[]; }
export interface RepairContextDraft {
  assetVersionId: string; baseRevision: number; selections: ContextSelection[]; protectionNote: string;
}
