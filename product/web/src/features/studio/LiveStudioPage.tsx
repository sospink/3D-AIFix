import { useEffect, useRef, useState } from 'react';
import { exhibitApi } from '../exhibits/api';
import { donorSelectionIssue } from './donorSelection';
import { displayName } from '../../domain/displayName';
import { StudioSelect } from '../../components/StudioSelect';
import { liveApi, apiMessage } from '../production/api';
import type { AppliedTemplate, AssetRecord, AssetVersion, Job, MeshAnalysis, ModelFile, Project, RepairPlan, Session } from '../production/types';
import { activeJob, Confirm, Empty, ErrorState, FormSubmit, label, Modal, Notice, Pending, useRefresh, useRemote, useSubmit } from '../production/ui';
import { ModelViewport } from '../production/ModelViewport';
import { StudioPage, ActualQualityEvidence, type StudioBackendBinding, type StudioSessionState } from './StudioPage';
import { ComparePage, type CompareBackendBinding } from '../review/ComparePage';
import { AnalysisPage } from '../analysis/AnalysisPage';
import { automaticRepairBlocked, measuredBatch, geometryPreservationPassed, supportsTopologyCleanup } from '../analysis/analysisDiagnostics';
import { useGuidedRepair } from './useGuidedRepair';
import { useRepairPlayback } from './useRepairPlayback';
import { usePresetAssembly } from './usePresetAssembly';
import { focusRepairLoops } from '../../three/repairFocus';
import type { Asset, RepairRun, ScreenId } from '../../types';
import type { CameraPose } from '../../three/viewportMath';
import { DEFAULT_STUDIO_CAMERA, isCompactViewportHeight } from '../../three/viewportMath';
import { validateMeshUpload } from '../../domain/modelInputLimits';
import type { SpatialInteractionMode } from '../../components/SpatialViewport3D';
import type { ContextSelection, ReferenceInput, RepairContextBundle, RepairContextDraft } from './contextTypes';
import type { RepairContextBinding } from './RepairContextPanel';
import { contextDraftDirty, contextForView, discardContextDraft, historicalContextSnapshot } from './contextValidation';
import { ApiClientError } from '../../shared/api/client';
import { contextDraftStorageKey, persistContextDrafts, readContextDrafts } from './contextDraftStore';
import { canEditProjectContent, canReviewProjectContent, PROJECT_ARCHIVED_REASON, projectArchived } from '../../domain/projectAccess';
import { applyTemplateGoal, editableGoal, readAppliedTemplate, sameTemplateAttribution } from '../../domain/repairTemplates';
import { TemplatePicker } from '../templates/TemplatePicker';
import { TemplateEditor } from '../templates/TemplateEditor';
import { modelDownloadCategory } from '../../domain/downloadPolicy';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';
import { ReferenceVisionDialog } from './ReferenceVisionDialog';
import { modelPresentationFile as modelFile } from '../../domain/modelPresentation';
import { AssetVersionFilesDialog } from './AssetVersionFilesDialog';
import { WorkingVersionDialog } from './WorkingVersionDialog';
import type { WorkingVersionOperation } from './workingVersionTypes';
import { inspectPackageInput } from '../import/packageInput';
import { batchBoundaryIds, sameBoundarySet, savedBatchTargets, radialBoundaryPair, radialPairIsSaved, savedRepairGoalMatches } from '../../domain/repairTargets';
import { displayedFreeformDraft, freeformDraft, freeformParameters, type FreeformDraft } from '../../domain/freeformParameters';
import { randomUuid } from '../../shared/runtime/browserCrypto';
import { repairFeedbackApi } from './repairFeedbackApi';
import { studioSnapshot, useStudioHistory, type VersionSummary } from './StudioHistory';
import { referenceSource, versionTrackItems } from './versionTrack';
import { Pagination } from '../production/ui';
import { requiresConfirmedSymmetryPlane } from '../../domain/symmetryStrategies';

const lastVersion = (versions: AssetVersion[], kind: string) => versions.filter(version => version.kind === kind).sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '')).at(-1);
const newestPlan = (plans: RepairPlan[]) => [...plans].sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '')).at(-1);
const taskType = (task: Job) => task.type ?? task.taskType ?? task.task_type ?? '';
const GOAL_BOUNDARY_MARKER = '\n\n选定待修复边界：';
const ARM_CAMERA: CameraPose = { position: [0.45, 3.65, 9.06], target: [0, 1.89, 0] };

interface Props {
  assetId: string; project: Project; session: Session; notify: (message: string) => void;
  onBack: () => void; onArchives: () => void; onMakeExhibit?: (archiveId:string)=>void;
  onSelectAsset?: (id: string) => void; onImport?: () => void;
  onOpenConsole?: (taskId?: string) => void;
  initialAnalysisOpen?: boolean; initialCompareOpen?: boolean; onExitAnalysis?: () => void;
  registerLeaveGuard?: (guard: () => boolean) => () => void;
}

/** Server state controller only. The original StudioPage/ComparePage own all workspace visuals. */
export function LiveStudioPage({ assetId, project, session, notify, onBack, onArchives, onMakeExhibit, onSelectAsset, onImport, onOpenConsole, initialAnalysisOpen = false, initialCompareOpen = false, onExitAnalysis, registerLeaveGuard }: Props) {
  const downloadAccess = useDownloadAccess();
  const [selectedVersionId, setSelectedVersionId] = useState(''), [selectedBoundary, setSelectedBoundary] = useState(''), [selectedPlanId, setSelectedPlanId] = useState('');
  const asset = useRemote(`${assetId}:${selectedVersionId}`, () => studioSnapshot(assetId, selectedVersionId));
  const [assetPage, setAssetPage] = useState(1);
  const projectAssets = useRemote(`${project.id}:${assetPage}`, () => liveApi.assets(project.id, '', assetPage, 8));
  const [goal, setGoal] = useState(() => { try { return sessionStorage.getItem(`aifix-goal:${session.username}:${assetId}`) ?? ''; } catch { return ''; } });
  const templateStorageKey = `aifix-applied-template:${encodeURIComponent(session.username)}:${assetId}`;
  const [initialTemplate] = useState(() => { try { const raw = sessionStorage.getItem(templateStorageKey); return { applied: readAppliedTemplate(raw), chosen: raw !== null }; } catch { return { applied: null, chosen: false }; } });
  const [appliedTemplate, setAppliedTemplate] = useState<AppliedTemplate | null>(initialTemplate.applied);
  const templateChoiceMade = useRef(initialTemplate.chosen);
  const [templatePicker, setTemplatePicker] = useState(false), [saveTemplate, setSaveTemplate] = useState(false), [templateEditorDirty, setTemplateEditorDirty] = useState(false);
  const [visionNoteDirty, setVisionNoteDirty] = useState(false);
  const [workingVersion, setWorkingVersion] = useState<{ operation: WorkingVersionOperation; versionId: string } | null>(null);
  const [workingVersionDirty, setWorkingVersionDirty] = useState(false);
  const [assemblyTask, setAssemblyTask] = useState('');
  const [inspectFit, setInspectFit] = useState('');
  // Keep the modal and its unsaved editor alive when responsive layout unmounts the Agent panel.
  const [visionReferenceId, setVisionReferenceId] = useState<string | null>(null);
  const invalidationStorageKey = `aifix-plan-invalidated:${encodeURIComponent(session.username)}:${assetId}`;
  const [localPlanInvalidated, setLocalPlanInvalidated] = useState(() => { try { return sessionStorage.getItem(invalidationStorageKey) === '1'; } catch { return false; } });
  const [stage, setStage] = useState<'plan' | 'execute' | 'check'>('plan'), [panelOpen, setPanelOpen] = useState(() => window.innerWidth >= 1280);
  const [wireframe, setWireframe] = useState(true), [patchOnly, setPatchOnly] = useState(false), [patchOpacity, setPatchOpacity] = useState(80), [measure, setMeasure] = useState(false);
  const [interactionMode, setInteractionMode] = useState<SpatialInteractionMode>('orbit');
  const [camera, setCamera] = useState<CameraPose>(DEFAULT_STUDIO_CAMERA), [cameraSource, setCameraSource] = useState(''), [compare, setCompare] = useState(false), [analysisOpen, setAnalysisOpen] = useState(initialAnalysisOpen);
  const [confirmed, setConfirmed] = useState(false), [symmetryConfirmed, setSymmetryConfirmed] = useState(false), [normal, setNormal] = useState('X+'), [offset, setOffset] = useState('0');
  const [donorPoint, setDonorPoint] = useState<[number, number, number] | null>(null);
  const [pickingDonor, setPickingDonor] = useState(false);
  const [donorRadius, setDonorRadius] = useState('1');
  const [reviewNote, setReviewNote] = useState(''), [decision, setDecision] = useState<'ADOPT' | 'REJECT' | null>(null), [filesOpen, setFilesOpen] = useState(false), [rename, setRename] = useState(false), [reportOpen, setReportOpen] = useState(false);
  const [newSource, setNewSource] = useState(false), [removeAsset, setRemoveAsset] = useState(false);
  const [actionBusy, setActionBusy] = useState(false), [actionError, setActionError] = useState(''), [lastJob, setLastJob] = useState<Job | null>(null);
  const actionLock = useRef(false);
  const [submitting, setSubmitting] = useState<'plan' | 'repair' | null>(null);
  const draftStorageKey = contextDraftStorageKey(session.username, assetId);
  const [contextDrafts, setContextDrafts] = useState<Record<string, RepairContextDraft>>(() => {
    try { return readContextDrafts(sessionStorage, draftStorageKey); } catch { return {}; }
  }), [contextBusy, setContextBusy] = useState(false);
  const updateDrafts = (update: (previous: Record<string, RepairContextDraft>) => Record<string, RepairContextDraft>) => setContextDrafts(previous => {
    const next = update(previous);
    try { persistContextDrafts(sessionStorage, draftStorageKey, next); } catch { /* Draft remains in memory when browser storage is blocked. */ }
    return next;
  });
  const [focusedContext, setFocusedContext] = useState<'REPAIR' | 'OBSERVED' | 'OPENING'>('REPAIR');
  const [focusedBoundaryId, setFocusedBoundaryId] = useState('');
  const [thumbnails, setThumbnails] = useState<Record<string, { scope: string; url: string }>>({});
  const thumbnailScope = useRef(downloadAccess.cacheKey); thumbnailScope.current = downloadAccess.cacheKey;
  useEffect(() => { setThumbnails({}); }, [downloadAccess.cacheKey]);
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  const previousWidth = useRef(window.innerWidth), initializedInput = useRef(''), previousCandidate = useRef('');
  const versions = asset.data?.versions ?? [];
  const currentInput = versions.find(version => version.id === asset.data?.currentVersionId);
  const canonical = currentInput?.kind === 'CANONICAL' ? currentInput : currentInput?.kind === 'SOURCE' ? undefined : lastVersion(versions, 'CANONICAL');
  const source = currentInput?.kind === 'SOURCE' ? currentInput : lastVersion(versions, 'SOURCE');
  const analysis = canonical?.analysis ?? null;
  const candidates = versions.filter(version => version.kind === 'CANDIDATE');
  const candidate = lastVersion(candidates.filter(version => version.sourceVersionId === canonical?.id), 'CANDIDATE');
  const selectedVersion = versions.find(version => version.id === selectedVersionId) ?? canonical ?? source;
  const selectedInput = selectedVersion?.kind === 'CANDIDATE' ? versions.find(version => version.id === selectedVersion.sourceVersionId) : selectedVersion?.kind === 'CANONICAL' ? selectedVersion : undefined;
  const latestPlan = newestPlan(asset.data?.plans ?? []), planId = selectedPlanId || latestPlan?.id || '';
  const plan = useRemote<RepairPlan | null>(planId, () => planId ? liveApi.getPlan(planId) : Promise.resolve(null));
  const planning = ['GENERATING', 'QUEUED', 'RUNNING'].includes(plan.data?.status ?? latestPlan?.status ?? '');
  const tasks = asset.data?.tasks ?? [];
  const jobs = lastJob && !tasks.some(task => task.id === lastJob.id) ? [...tasks, lastJob] : tasks;
  const historyRevision = `${asset.data?.currentVersionId ?? ''}:${tasks[0]?.id ?? ''}:${tasks[0]?.updatedAt ?? ''}:${candidate?.id ?? ''}`;
  const versionHistory = useStudioHistory<VersionSummary>(assetId, 'versions', historyRevision);
  const candidateHistory = useStudioHistory<VersionSummary>(assetId, 'candidates', historyRevision);
  const running = jobs.filter(task => activeJob(task.status));
  const activeRepair = jobs.find(task => taskType(task) === 'REPAIR_MODEL' && activeJob(task.status));
  const activeAnalysis = jobs.find(task => taskType(task) === 'ANALYZE_MODEL' && activeJob(task.status));
  const latestInputAnalysis = jobs.find(task => taskType(task) === 'ANALYZE_MODEL' && task.inputVersionId === currentInput?.id);
  const analysisFailure = !activeAnalysis && latestInputAnalysis?.status === 'FAILED'
    ? {code:latestInputAnalysis.errorCode??latestInputAnalysis.error_code??'',taskId:latestInputAnalysis.id} : undefined;
  const canEdit = canEditProjectContent(project, session);
  const canReview = canReviewProjectContent(project, session);
  const boundary = analysis?.boundaryLoops.find(loop => loop.id === selectedBoundary) ?? null;
  const donorIssue = donorSelectionIssue(donorPoint, Number(donorRadius), normal, Number(offset), analysis?.bounds, boundary?.center);
  const draft = plan.data?.draft ?? null;
  const [freeformOverride, setFreeformOverride] = useState<{ planId: string; values: FreeformDraft } | null>(null);
  const freeformValues = freeformOverride?.planId === planId ? freeformOverride.values : freeformDraft(draft?.parameters);
  const autoPlane = draft?.parameters?.symmetryPlane as {source?:string; normal?:number[]; offsetMm?:number} | undefined;
  const measuredPlane = autoPlane?.source === 'measured_candidate' && !!plan.data?.autoRecognition;
  const feedbackRequest = useRef<{ key: string; id: string } | null>(null);
  const feedbackSubmitting = useRef(false);
  const reviewCandidate = selectedVersion?.kind === 'CANDIDATE' ? selectedVersion : candidate;
  const initialCompareApplied = useRef(false);
  const reviewInput = reviewCandidate ? versions.find(version => version.id === reviewCandidate.sourceVersionId) : canonical ?? source;
  const reviewOriginal = downloadAccess.allowed('SOURCE') && reviewInput?.presetStage === 'JOINED'
    ? referenceSource(reviewInput, versions) : undefined;
  const original = downloadAccess.allowed('SOURCE') ? referenceSource(selectedVersion, versions) : undefined;
  const showOriginal = !!original && !analysisOpen && !measure && (selectedVersion?.presetStage === 'STAGING' ||
    (selectedVersion?.presetStage === 'JOINED' && selectedVersion.id === canonical?.id && inspectFit !== selectedVersion.id && stage !== 'check'));
  const reviewQuality = reviewCandidate?.quality ?? null;
  const playback = useRepairPlayback({
    input: reviewInput, versions, candidate: reviewCandidate, jobs, refresh: asset.reload, notify,
    onFinish: id => { setSelectedVersionId(id); setStage('check'); setPanelOpen(viewport.width >= 1280); },
  });
  const candidateDecision = asset.data?.decisions?.find(record => record.candidateVersionId === reviewCandidate?.id);
  const exhibitEligible = canEdit && candidateDecision?.decision === 'ADOPT' && !!reviewCandidate && downloadAccess.allowed('ARCHIVE') && downloadAccess.allowed('CANDIDATE');
  const exhibitLink = useRemote(`${project.id}:${reviewCandidate?.id}:${exhibitEligible}:${downloadAccess.cacheKey}`,()=>exhibitEligible ? exhibitApi.lookup(project.id,reviewCandidate!.id) : Promise.resolve(null));
  const quality = selectedVersion?.quality ?? candidate?.quality ?? null;
  const isCurrentInput = selectedVersion?.id === canonical?.id;
  const isCurrentSource = !canonical && selectedVersion?.id === source?.id;
  const readonlyVersion = !isCurrentInput && !isCurrentSource;
  const visibleAnalysis = selectedVersion?.kind === 'CANONICAL' ? selectedVersion.analysis ?? null : selectedVersion?.kind === 'CANDIDATE' ? selectedInput?.analysis ?? null : null;
  const historicalPlan = selectedInput?.id && selectedInput.id !== canonical?.id ? newestPlan((asset.data?.plans ?? []).filter(item => item.assetVersionId === selectedInput.id)) : undefined;
  const selectedCandidateTaskId = selectedVersion?.kind === 'CANDIDATE' ? selectedVersion.taskId : undefined;
  const executionInput = selectedInput?.id ?? canonical?.id ?? currentInput?.id;
  const currentExecution = jobs.find(job => job.id === selectedCandidateTaskId) ??
    jobs.find(job => job.inputVersionId === executionInput && taskType(job) === 'REPAIR_MODEL') ??
    jobs.find(job => job.inputVersionId === executionInput);
  const taskHistory = useStudioHistory<Job>(assetId, 'tasks', historyRevision, currentExecution?.id);
  const selectedCandidatePlan = selectedVersion?.kind === 'CANDIDATE' ? (asset.data?.plans ?? []).find(item => item.id === jobs.find(task => task.id === selectedCandidateTaskId)?.planId) : undefined;
  const viewedHistoricalPlan = selectedVersion?.kind === 'CANDIDATE' ? selectedCandidatePlan : historicalPlan;
  const contextVersionId = selectedInput?.kind === 'CANONICAL' ? selectedInput.id : '';
  const context = useRemote<RepairContextBundle | null>(`${assetId}|${contextVersionId}`, () => contextVersionId ? liveApi.repairContext(assetId, contextVersionId) : Promise.resolve(null));
  const frozenContext = readonlyVersion ? historicalContextSnapshot(selectedVersion?.kind, selectedCandidatePlan?.contextSnapshot, historicalPlan?.contextSnapshot) : undefined;
  const contextBundle = contextForView(readonlyVersion, context.data, frozenContext);
  const contextDraft = readonlyVersion ? null : contextDrafts[contextVersionId] ?? null;
  const contextDirty = contextDraftDirty(contextBundle, contextDraft);
  const dirtySnapshot = useRef(false); dirtySnapshot.current = contextDirty || templateEditorDirty || visionNoteDirty || workingVersionDirty;
  useEffect(() => registerLeaveGuard?.(() => !dirtySnapshot.current), [registerLeaveGuard]);
  const selectedSavedRole = context.data?.selectionContext.selections.find(item => item.boundaryLoopId === selectedBoundary)?.role;
  const meshScope = supportsTopologyCleanup(analysis) && !selectedBoundary && context.data?.selectionContext.selections.length === 0;
  const batch = measuredBatch(analysis);
  const saved = context.data?.selectionContext.selections ?? [];
  const repairTargets = savedBatchTargets(batch, saved);
  const batchSaved = !!repairTargets;
  const targetLabel = repairTargets ? repairTargets.join('、') : selectedBoundary;
  const planningGoal = goal.trim() + (targetLabel ? GOAL_BOUNDARY_MARKER + targetLabel : '');
  const goalMatches = savedRepairGoalMatches(plan.data?.goal, goal, planningGoal, selectedBoundary,
    draft?.parameters, analysis?.boundaryLoops.length === 1 ? analysis.boundaryLoops[0].id : undefined, repairTargets ?? undefined);
  const planStale = !!draft && (localPlanInvalidated || !sameTemplateAttribution(appliedTemplate, plan.data?.templateSnapshot) || plan.data?.assetVersionId !== canonical?.id || !goalMatches || plan.data?.status === 'STALE' || contextDirty || plan.data?.contextRevision !== undefined && plan.data.contextRevision !== context.data?.revision);
  const batchDraft = draft?.strategy === 'multi_boundary_patch_v1';
  const proposedBatch = batchDraft ? batchBoundaryIds(draft.parameters?.boundaryLoopIds) : null;
  const batchApproved = !!repairTargets && !!proposedBatch && sameBoundarySet(repairTargets, proposedBatch) && draft?.parameters?.removeDegenerateFaces === true;
  const cleanupDraft = draft?.strategy === 'topology_cleanup_v1';
  const qualityFailed = !!reviewQuality && (reviewQuality.checksPassed === false || reviewQuality.checks.some(check => check.status === 'FAIL') || !geometryPreservationPassed(reviewQuality));

  useEffect(() => {
    const resize = () => {
      const width = window.innerWidth;
      if ((previousWidth.current >= 1280 && width < 1280) || (previousWidth.current >= 768 && width < 768)) setPanelOpen(false);
      previousWidth.current = width; setViewport({ width, height: window.innerHeight });
    };
    window.addEventListener('resize', resize); return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => { setAnalysisOpen(initialAnalysisOpen); }, [initialAnalysisOpen]);
  useEffect(() => {
    if (!contextDirty && !templateEditorDirty && !visionNoteDirty && !workingVersionDirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [contextDirty, templateEditorDirty, visionNoteDirty, workingVersionDirty]);
  useEffect(() => { if (!templateChoiceMade.current) return; try { sessionStorage.setItem(templateStorageKey, JSON.stringify(appliedTemplate)); } catch { /* Current in-memory attribution remains available. */ } }, [appliedTemplate, templateStorageKey]);
  useEffect(() => { try { if (localPlanInvalidated) sessionStorage.setItem(invalidationStorageKey, '1'); else sessionStorage.removeItem(invalidationStorageKey); } catch { /* The current draft still blocks stale execution. */ } }, [localPlanInvalidated, invalidationStorageKey]);
  useEffect(() => {
    if (templateChoiceMade.current || !plan.data || plan.data.assetVersionId !== canonical?.id) return;
    templateChoiceMade.current = true;
    const snapshot = plan.data.templateSnapshot;
    setAppliedTemplate(snapshot ? { id: snapshot.id, revision: snapshot.revision, name: snapshot.name } : null);
  }, [plan.data?.id, canonical?.id]);
  useEffect(() => { setFocusedContext('REPAIR'); setFocusedBoundaryId(''); }, [contextVersionId, selectedVersion?.id]);
  useEffect(() => {
    if (!context.data || readonlyVersion || selectedBoundary) return;
    const savedRepair = context.data.selectionContext.selections.find(item => item.role === 'REPAIR');
    if (savedRepair) { setSelectedBoundary(savedRepair.boundaryLoopId); setFocusedBoundaryId(savedRepair.boundaryLoopId); }
  }, [context.data?.assetVersionId, context.data?.revision]);
  useEffect(() => {
    if (!asset.data) return;
    const inputChanged = initializedInput.current !== asset.data.currentVersionId;
    const adoptedId = asset.data.decisions?.find(record => record.decision === 'ADOPT')?.candidateVersionId;
    const adopted = versions.find(version => version.id === adoptedId);
    if (inputChanged) {
      initializedInput.current = asset.data.currentVersionId;
      setSelectedBoundary(''); setConfirmed(false); setMeasure(false); setCompare(false);
      if (initialAnalysisOpen) { setSelectedVersionId(currentInput?.id ?? source?.id ?? ''); setStage('plan'); }
      else if (activeRepair || activeAnalysis) { setSelectedVersionId(currentInput?.id ?? source?.id ?? ''); setStage('execute'); }
      else if (asset.data.status === 'ARCHIVED' && adopted) { setSelectedVersionId(adopted.id); setStage('check'); }
      else if (candidate && ['REVIEW_PENDING','AWAITING_REVIEW'].includes(asset.data.status)) { setSelectedVersionId(candidate.id); setStage('check'); }
      else {
        setSelectedVersionId(currentInput?.id ?? source?.id ?? '');
        if (canonical?.analysis && !planning) setStage('plan');
      }
    } else if (initialAnalysisOpen && !analysisOpen) {
      setSelectedVersionId(currentInput?.id ?? source?.id ?? ''); setStage('plan');
    } else if (candidate && previousCandidate.current !== candidate.id && !compare && !analysisOpen && !playback.player) {
      setSelectedVersionId(candidate.id); setStage('check');
    } else if (asset.data.status === 'ARCHIVED' && adopted && !previousCandidate.current && !analysisOpen) {
      setSelectedVersionId(adopted.id); setStage('check');
    }
    previousCandidate.current = candidate?.id ?? '';
  }, [asset.data?.currentVersionId, asset.data?.status, candidate?.id, initialAnalysisOpen]);
  useEffect(() => {
    if (initialCompareOpen && reviewCandidate && !initialCompareApplied.current) {
      initialCompareApplied.current = true;
      setCompare(true); setAnalysisOpen(false); setMeasure(false);
    }
  }, [initialCompareOpen, reviewCandidate?.id]);
  useEffect(() => { try { sessionStorage.setItem(`aifix-goal:${session.username}:${assetId}`, goal); } catch { /* The goal remains in memory if tab storage is unavailable. */ } setConfirmed(false); setSymmetryConfirmed(false); }, [goal]);
  useEffect(() => {
    if (!plan.data?.goal || goal) return;
    const [text, bound] = plan.data.goal.split(GOAL_BOUNDARY_MARKER); setGoal(text); if (bound) setSelectedBoundary(bound.split('、')[0].trim());
  }, [plan.data?.id]);
  useEffect(() => { setConfirmed(false); setSymmetryConfirmed(false); setActionError(''); }, [selectedBoundary, draft?.strategy, planId]);
  useEffect(() => { setDonorPoint(null); setPickingDonor(false); setDonorRadius('1'); }, [assetId, selectedVersionId, selectedBoundary, planId]);
  useEffect(() => { if (plan.data?.status && !planning) { asset.reload(); setLastJob(null); } }, [plan.data?.status]);
  useEffect(() => { setReviewNote(candidateDecision?.note ?? ''); }, [reviewCandidate?.id, candidateDecision?.note]);
  useRefresh(asset.reload, !!assemblyTask || running.length > 0 || planning || ['ANALYZING', 'PLANNING', 'REPAIRING'].includes(asset.data?.status ?? ''), 2500);
  useRefresh(plan.reload, planning, 2500);
  const onCamera = (pose: CameraPose, sender: string) => { setCamera(pose); setCameraSource(sender); };
  const saveThumbnail = (versionId: string, dataUrl: string) => {
    if (thumbnailScope.current !== downloadAccess.cacheKey) return;
    setThumbnails(previous => previous[versionId]?.url === dataUrl && previous[versionId]?.scope === downloadAccess.cacheKey ? previous : { ...previous, [versionId]: { scope: downloadAccess.cacheKey, url: dataUrl } });
  };
  const changeGoal = (value: string) => {
    if (!canEdit || readonlyVersion) return;
    setGoal(value); setLocalPlanInvalidated(true); setConfirmed(false); setSymmetryConfirmed(false);
  };
  const act = async (callback: () => Promise<unknown>, submission: typeof submitting = null) => {
    if (actionLock.current) return;
    actionLock.current = true;
    setSubmitting(submission); setActionBusy(true); setActionError('');
    try {
      if (projectArchived(project)) throw new Error(PROJECT_ARCHIVED_REASON);
      await callback();
    } catch (error) {
      setActionError(apiMessage(error));
    } finally {
      asset.reload();
      actionLock.current = false;
      setSubmitting(null); setActionBusy(false);
    }
  };
  const frameBoundaries = (ids: string[]) => {
    if (!analysis) return;
    const pose = focusRepairLoops(analysis.bounds, ids.flatMap(id => analysis.boundaryLoops.filter(loop => loop.id === id)), viewport.width < 768);
    if (pose) { setCamera(pose); setCameraSource('repair-region-focus'); }
  };
  const chooseBoundary = (id: string) => { setInspectFit(canonical?.id ?? ''); setSelectedBoundary(id); setFocusedContext('REPAIR'); setFocusedBoundaryId(id); setSelectedVersionId(canonical?.id ?? ''); setCompare(false); setInteractionMode('select'); setPanelOpen(true); frameBoundaries([id]); };
  const updateContext = async (callback: () => Promise<RepairContextBundle>) => {
    if (!canEdit) throw new Error(projectArchived(project) ? PROJECT_ARCHIVED_REASON : '当前角色不能修改上下文。');
    if (contextBusy) throw new Error('上下文正在保存，请稍候。');
    setContextBusy(true);
    try { const next = await callback(); context.setData(next); updateDrafts(previous => discardContextDraft(previous, next.assetVersionId)); setConfirmed(false); setSymmetryConfirmed(false); plan.reload(); asset.reload(); }
    catch (error) { throw new Error(error instanceof ApiClientError && error.status === 409 ? '上下文版本已变化或当前任务已锁定。请保留编辑内容，重新读取最新版本后再保存；本次修改未写入。' : apiMessage(error)); }
    finally { setContextBusy(false); }
  };
  const generate = () => act(async () => {
    if (!canEdit || readonlyVersion || planning || running.length) return;
    if (planningGoal.length > 2000) throw new Error('目标加本次边界标记超过2000字，请缩短目标后重试。');
    if (contextDirty || contextBusy || !context.data || context.error) throw new Error('请先加载并保存版本上下文，再生成修复方案。');
    if ((!meshScope && !batchSaved && selectedSavedRole !== 'REPAIR') || (batch && automaticRepairBlocked(analysis) && !batchSaved)) throw new Error('请将当前边界标记为待修复并保存，保留开口不能用于补洞。');
    const result = await liveApi.plan(assetId, planningGoal, appliedTemplate); setSelectedPlanId(result.id); setLocalPlanInvalidated(false); setStage('plan'); setConfirmed(false); setSymmetryConfirmed(false); notify('规划任务已提交，离开页面不会取消后台执行');
  }, 'plan');
  const analyze = () => act(async () => { setLastJob({ ...await liveApi.analyze(assetId), type: 'ANALYZE_MODEL' }); setStage('execute'); });
  const requestFeedback = (parentTaskId: string) => {
    if (feedbackSubmitting.current || actionBusy) return;
    feedbackSubmitting.current = true;
    void act(async () => {
        if (!canEdit || contextDirty || contextBusy || !context.data || context.error
          || contextDraftDirty(context.data, contextDrafts[canonical?.id ?? ''] ?? null)) {
          throw new Error('请先保存当前输入的选区和参考上下文，再依据检查生成改进草案。');
        }
        const key = `${assetId}|${parentTaskId}|${planningGoal}`;
        if (feedbackRequest.current?.key !== key) feedbackRequest.current = { key, id: randomUuid() };
        const result = await repairFeedbackApi.create(assetId, {
          requestId: feedbackRequest.current.id, parentTaskId, goal: planningGoal,
        });
        setSelectedPlanId(result.id); setLocalPlanInvalidated(false); setStage('plan');
        setSelectedVersionId(canonical?.id ?? ''); setConfirmed(false); setSymmetryConfirmed(false);
        setPanelOpen(true); notify('已提交真实质量反馈规划；新草案仍需人工确认后执行，最多两轮。');
    }, 'plan').finally(() => { feedbackSubmitting.current = false; });
  };
  const execute = () => act(async () => {
    if (!canEdit || readonlyVersion || running.length || plan.data?.repairTaskId || !planId || !confirmed || planStale || contextDirty || contextBusy) return;
    if (batchDraft && !batchApproved) return;
    if (!batchDraft && (cleanupDraft ? !meshScope : selectedSavedRole !== 'REPAIR' || !boundary)) return;
    if (requiresConfirmedSymmetryPlane(draft?.strategy) && !symmetryConfirmed) return;
    let parameters: Record<string, unknown> = cleanupDraft ? { removeDegenerateFaces: true } : { boundaryLoopId: selectedBoundary };
    if (batchDraft) parameters = { boundaryLoopIds: proposedBatch, removeDegenerateFaces: true };
    if (draft?.strategy === 'freeform_patch_v1') {
      parameters.freeform = freeformParameters(freeformValues);
    }
    if (draft?.strategy === 'radial_shell_patch_v1') {
      if (!radialPairIsSaved(draft.parameters, context.data?.selectionContext.selections ?? [])) {
        throw new Error('内外壳修复的两个边界都必须先标记为待修复、保存并重新规划。');
      }
      parameters = { boundaryLoopIds: radialBoundaryPair(draft.parameters)! };
    }
    if (draft?.strategy === 'local_symmetry_patch_v1') {
      if (draft.parameters?.reconstructionMode !== 'RESEARCH_HYPOTHESIS') throw new Error('局部对应补建必须明确研究用途，不能作为精细原貌恢复执行。');
      parameters.reconstructionMode = 'RESEARCH_HYPOTHESIS';
      if (pickingDonor) throw new Error('请在工作模型上点选完好部件，或取消点选。');
      if (donorPoint) {
        if (donorIssue) throw new Error(donorIssue);
        const radius = Number(donorRadius);
        if (!Number.isFinite(radius) || radius < .01 || radius > 1000) throw new Error('参照搜索半径应为 0.01 至 1000 毫米。');
        parameters.donorRegion = { centerMm: donorPoint, radiusMm: radius, source: 'user_confirmed' };
      }
      if (draft.parameters.localSymmetry) parameters.localSymmetry = draft.parameters.localSymmetry;
    }
    if (requiresConfirmedSymmetryPlane(draft?.strategy)) {
      const vector = normal[0] === 'X' ? [1, 0, 0] : normal[0] === 'Y' ? [0, 1, 0] : [0, 0, 1];
      if (normal.endsWith('-')) vector.forEach((value, index) => { vector[index] = -value; });
      parameters.symmetryPlane = { normal: vector, offsetMm: Number(offset), source: 'user_confirmed' };
    }
    if (measuredPlane && draft?.parameters) parameters = { ...draft.parameters };
    const job=await liveApi.approve(planId, parameters);
    setLastJob({ ...job, type: 'REPAIR_MODEL' });
    playback.watch?.(job.id,true);
    plan.reload(); setStage('execute'); notify('已确认方案并提交真实几何修复任务');
  }, 'repair');
  const cancelTask = (id: string) => act(async () => { await liveApi.cancel(id); notify('取消请求已保存，等待执行端确认'); });
  const openCompare = () => { if (!reviewCandidate) return; setCompare(true); setAnalysisOpen(false); setMeasure(false); };
  const navigate = (screen: ScreenId) => {
    if (screen === 's04') onBack();
    else if (screen.startsWith('s05')) { if (onImport) onImport(); else { notify('请从资产库选择导入模型'); onBack(); } }
    else if (screen === 's10') openCompare();
    else if (screen === 's07') { setAnalysisOpen(true); setCompare(false); }
    else { setCompare(false); if (analysisOpen) onExitAnalysis?.(); setAnalysisOpen(false); setStage(screen === 's09' ? 'execute' : 'plan'); if (screen === 's08' && canonical) setSelectedVersionId(canonical.id); }
  };
  const studioSession: StudioSessionState = {
    interactionMode, wireframeEnabled: wireframe, patchOnly, patchOpacityPct: patchOpacity,
    measureEnabled: measure, selectedRegion: focusedContext === 'OBSERVED' ? 'F-01' : focusedContext === 'OPENING' ? focusedBoundaryId ? 'O-01' : null : selectedBoundary ? 'R-01' : null,
    stage: stage === 'execute' ? 'run' : stage === 'check' ? 'review' : 'plan',
    versionTrack: selectedVersion?.kind === 'CANDIDATE' ? 'v03' : selectedVersion?.kind === 'SOURCE' ? 'v01' : 'v02',
    agentPanelOpen: panelOpen, planStale: !readonlyVersion && planStale,
  };
  const updateStudioSession = (patch: Partial<StudioSessionState>) => {
    if (patch.interactionMode !== undefined) setInteractionMode(patch.interactionMode);
    if (patch.wireframeEnabled !== undefined) setWireframe(patch.wireframeEnabled);
    if (patch.patchOnly !== undefined) setPatchOnly(patch.patchOnly);
    if (patch.patchOpacityPct !== undefined) setPatchOpacity(patch.patchOpacityPct);
    if (patch.measureEnabled !== undefined) setMeasure(patch.measureEnabled);
    if (patch.agentPanelOpen !== undefined) setPanelOpen(patch.agentPanelOpen);
    if (patch.selectedRegion === null) { setFocusedBoundaryId(''); if (focusedContext === 'REPAIR') setSelectedBoundary(''); }
    if (patch.stage !== undefined) setStage(patch.stage === 'run' ? 'execute' : patch.stage === 'review' ? 'check' : 'plan');
  };

  const assembly = usePresetAssembly({
    asset: assetId,
    version: canEdit && isCurrentInput && analysis && asset.data?.projectId === project.id && !projectArchived(project)
      ? canonical?.id : undefined,
    blocked: !!assemblyTask || dirtySnapshot.current || contextBusy || running.length > 0 || planning || actionBusy,
    onSubmitted: id => {
      setAssemblyTask(id);
      setSelectedPlanId(''); setLastJob(null); setLocalPlanInvalidated(true);
      setSelectedBoundary(''); setFocusedBoundaryId(''); setConfirmed(false); setSymmetryConfirmed(false);
      setCompare(false); setStage('execute'); setPanelOpen(true);
      asset.reload(); plan.reload();
      notify('正在核对前臂参考与袖口，分析试拼后的缺口。');
    },
  });
  const armModel = !!assembly.panel?.builtinReference || !!canonical?.presetStage || !!reviewInput?.presetStage;
  const armFramed = useRef(false);
  useEffect(() => {
    if (!armModel || armFramed.current) return;
    armFramed.current = true;
    setCamera(ARM_CAMERA); setCameraSource('source-overview'); setWireframe(false);
  }, [armModel]);
  const guided = useGuidedRepair({
    asset: assetId, username: session.username,
    version: asset.data?.projectId === project.id && isCurrentInput && analysis && !assembly.checking && !assembly.panel && !assembly.lookupError ? canonical?.id : undefined,
    canWrite: canEdit && !projectArchived(project) && !readonlyVersion,
    revision: context.data?.revision, jobs, blocked: contextDirty || contextBusy || running.length > 0 || planning || actionBusy || assembly.busy || !!assemblyTask,
    onPlan: id => { setSelectedPlanId(id); setLocalPlanInvalidated(false); setStage('plan'); context.reload(); asset.reload(); },
    onRun: job => {
      if (canonical?.presetStage === 'JOINED') {
        setInspectFit(''); setMeasure(false); setInteractionMode('orbit');
        setCamera(ARM_CAMERA); setCameraSource('repair-result');
      }
      playback.watch?.(job.id,true);
      setLastJob({ ...job, type: 'REPAIR_MODEL' }); setStage('execute'); plan.reload(); asset.reload();
    },
  });
  const assemblyStatus = jobs.find(job => job.id === assemblyTask)?.status;
  useEffect(() => {
    if (!assemblyTask || !asset.data) return;
    if (canonical?.taskId === assemblyTask && canonical.analysis) {
      // Wait for the new selection and its own write scope. The staged version is read-only.
      if (!isCurrentInput) { setSelectedVersionId(canonical.id); return; }
      setAssemblyTask(''); setStage('plan'); setPanelOpen(true);
      if (canonical.presetStage === 'JOINED') guided.start();
      notify(`参考件已匹配，试拼后有 ${canonical.analysis.boundaryLoops.length} 处开放边界，请核对修复范围。`);
    } else if (assemblyStatus === 'FAILED' || assemblyStatus === 'CANCELLED' || assemblyStatus === 'COMPLETED') {
      setAssemblyTask('');
      if (assemblyStatus !== 'COMPLETED') notify('配准网格分析未完成，请在执行记录中查看原因。');
    }
  }, [assemblyTask, assemblyStatus, canonical?.id, canonical?.taskId, !!canonical?.analysis, isCurrentInput]);
  const focusedProposal = useRef('');
  const reviewedPlanId = jobs.find(task => task.id === reviewCandidate?.taskId)?.planId;
  const reviewPlanRecord = useRemote(`review:${assetId}:${reviewedPlanId ?? ''}`,
    () => reviewedPlanId ? liveApi.getPlan(reviewedPlanId) : Promise.resolve(null));
  const repairIds = guided.selections.filter(item => item.role === 'REPAIR').map(item => item.boundaryLoopId);
  const focusKey = `${guided.suggestion?.id ?? ''}/${repairIds.join(',')}`;
  useEffect(() => {
    if (!isCurrentInput || !guided.suggestion || focusedProposal.current === focusKey) return;
    focusedProposal.current = focusKey;
    setSelectedBoundary(repairIds[0] ?? ''); setFocusedBoundaryId(repairIds[0] ?? ''); setFocusedContext('REPAIR');
    if (repairIds.length && canonical?.presetStage !== 'JOINED') frameBoundaries(repairIds);
  }, [isCurrentInput, focusKey]);
  if (asset.error) return <ErrorState error={asset.error} retry={asset.reload} />;
  if (!asset.data) return <Pending label="正在读取资产与版本记录" />;
  if (asset.data.projectId !== project.id) return <Empty title="资产不属于当前项目" action={<button className="live-btn secondary" onClick={onBack}>返回当前项目资产库</button>}>请从正确的项目空间打开该模型。</Empty>;
  const displayedVersion = showOriginal ? original : selectedVersion;
  const file = modelFile(displayedVersion), patch = displayedVersion?.files.find(record => record.role === 'patch') ?? null;
  const canonicalCoordinates = displayedVersion?.kind !== 'SOURCE';
  const useFitFrame = !!reviewOriginal && displayedVersion?.id === reviewOriginal.id;
  const normalizedBounds = useFitFrame ? reviewInput?.analysis?.bounds : selectedInput?.analysis?.bounds;
  const reviewFile = modelFile(reviewCandidate), inputFile = modelFile(reviewInput);
  const reviewPatch = reviewCandidate?.files.find(record => record.role === 'patch') ?? null;
  const candidateTaskId = (reviewCandidate as AssetVersion & { taskId?: string } | undefined)?.taskId;
  const associatedPlanId = candidateTaskId ? jobs.find(task => task.id === candidateTaskId)?.planId : undefined;
  const associatedPlan = associatedPlanId ? (asset.data.plans ?? []).find(item => item.id === associatedPlanId) : undefined;
  const displayedDraft = compare ? associatedPlan?.draft ?? null : readonlyVersion ? viewedHistoricalPlan?.draft ?? null : draft;
  const consoleTaskId = (compare ? associatedPlan : readonlyVersion ? viewedHistoricalPlan : plan.data)?.taskId;
  const liveView = assetView(asset.data, project, compare ? reviewInput?.analysis ?? null : visibleAnalysis, compare ? reviewCandidate : selectedVersion, displayedDraft, candidateDecision?.decision, goal, reviewNote);
  liveView.planId = (compare ? associatedPlan?.id : readonlyVersion ? viewedHistoricalPlan?.id : plan.data?.id)?.slice(0, 8) ?? '关联方案未读取';
  const run: RepairRun = { id: activeRepair?.id ?? jobs.find(task => taskType(task) === 'REPAIR_MODEL')?.id ?? '尚无执行记录', assetId, assetTitle: asset.data.name,
    planId: planId || '尚无方案', inputVersion: canonical?.id ?? source?.id ?? '', candidateFile: reviewFile?.name ?? '尚无产物', executionLocation: '本机CPU Worker', elapsedSeconds: 0,
    status: activeRepair ? 'running' : candidate ? 'completed' : 'cancelled', stages: [] };
  const chooseVersion = (id: string) => {
    if(playback.player)playback.player.close();
    const showPlan = id === plan.data?.id;
    const target = showPlan ? plan.data!.assetVersionId : id;
    const version = [...versions, ...versionHistory.items, ...candidateHistory.items].find(item => item.id === target);
    setSelectedVersionId(target); setMeasure(false); setPatchOnly(false); setActionError('');
    setInspectFit(!showPlan && version?.presetStage === 'JOINED' ? target : '');
    if (target !== canonical?.id) setSelectedBoundary('');
    if (showPlan) { setStage('plan'); setPanelOpen(true); }
    else if (version?.kind === 'CANDIDATE') setStage('check');
    else if (version?.kind === 'CANONICAL' && stage !== 'check') setStage('plan');
  };
  const focusCurrent = () => { setSelectedVersionId(canonical?.id ?? source?.id ?? ''); setStage('plan'); setCompare(false); setAnalysisOpen(false); setPanelOpen(true); };
  const contextReadOnly = !canEdit || readonlyVersion || !!contextBundle?.readOnly || planning || running.length > 0;
  const visionWriteReason = projectArchived(project) ? PROJECT_ARCHIVED_REASON : !canEdit ? '当前角色没有新增或引用图像理解的权限。' : readonlyVersion ? '历史版本只读，请切回当前工作版本后操作。' :
    contextDirty ? '存在未保存的选区上下文草稿，请先保存；当前草稿不会被图像理解覆盖。' : templateEditorDirty ? '请先保存或关闭正在编辑的模板。' :
      contextBusy || context.loading ? '正在保存或读取上下文，请稍候。' : context.error || !contextBundle ? '上下文尚未成功读取，请先重试。' :
        planning || running.length > 0 ? '本资产已有排队或运行任务，请等待完成后再修改参考。' : '';
  const contextBinding: RepairContextBinding = {
    bundle: contextBundle, loading: !readonlyVersion && context.loading,
    error: readonlyVersion && !frozenContext ? '该历史方案未保存上下文快照，不能借用当前版本的参考资料。' : context.error ? apiMessage(context.error) : '',
    busy: contextBusy, readOnly: contextReadOnly,
    boundaries: visibleAnalysis?.boundaryLoops ?? [], batchBoundaryIds: measuredBatch(visibleAnalysis) ?? undefined, focused: focusedContext,
    onFocus: (kind, id) => {
      setFocusedContext(kind); setFocusedBoundaryId(id ?? ''); setInteractionMode(kind === 'OBSERVED' ? 'orbit' : 'select'); setPanelOpen(true);
      if (kind === 'REPAIR' && id && !readonlyVersion) setSelectedBoundary(id);
    },
    draft: contextDraft, onDraftChange: draft => updateDrafts(previous => ({ ...previous, [draft.assetVersionId]: draft })),
    onReload: () => { updateDrafts(previous => discardContextDraft(previous, contextVersionId)); context.reload(); },
    onSave: (revision: number, selections: ContextSelection[], protectionNote: string) =>
      updateContext(() => liveApi.saveRepairContext(assetId, contextVersionId, revision, selections, protectionNote)),
    onAdd: (revision: number, input: ReferenceInput, referenceFile?: File) =>
      updateContext(() => liveApi.addRepairReference(assetId, contextVersionId, revision, input, referenceFile)),
    onEdit: (revision: number, id: string, input: ReferenceInput) =>
      updateContext(() => liveApi.updateRepairReference(assetId, contextVersionId, id, revision, input)),
    onDelete: (revision: number, id: string) => updateContext(() => liveApi.deleteRepairReference(assetId, contextVersionId, id, revision)),
    vision: contextBundle ? {
      projectId: project.id, assetId, versionId: contextBundle.assetVersionId, username: session.username,
      revision: contextBundle.revision, references: contextBundle.references,
      canRequest: !visionWriteReason, canApply: !visionWriteReason, canCancel: canEdit,
      blockedReason: visionWriteReason, onDirtyChange: setVisionNoteDirty, onTaskChange: asset.reload,
      onOpen: setVisionReferenceId,
      onReloadContext: () => {
        if (contextDirty || templateEditorDirty) { notify('存在未保存上下文或模板编辑，请先保存；本次未丢弃任何草稿'); return; }
        context.reload();
      },
      onApply: (requestId, revision, description) => updateContext(async () => {
        const applied = await liveApi.applyReferenceVision(requestId, revision, description);
        if (applied.context.assetVersionId !== contextVersionId) throw new Error('返回上下文不属于当前工作版本，请重新读取核对。');
        notify('AI建议已由人工引用为普通文字参考；旧草案需重新生成');
        return applied.context;
      }),
    } : undefined,
  };
  const focusedLoop = visibleAnalysis?.boundaryLoops.find(item => item.id === (focusedContext === 'REPAIR' ? selectedBoundary : focusedBoundaryId));
  const focusedSelection = contextBundle?.selectionContext.selections.find(item => item.boundaryLoopId === focusedLoop?.id);
  const planningBlockedReason = automaticRepairBlocked(analysis) && !meshScope && !batchSaved ? (batch ? '请核对每个边界用途，再标记并保存本次成组处理范围。' : '当前输入未通过网格结构检查，请先处理诊断项并重新分析。') : planningGoal.length > 2000 ? '目标加本次边界标记超过2000字，请缩短目标。' : contextBusy ? '正在保存上下文，请稍候。' : contextDirty ? '上下文尚未保存，请先保存后重新生成方案。' :
    context.loading ? '正在读取版本上下文。' : context.error || !context.data ? '版本上下文未加载，暂不能生成方案。' :
      !meshScope && !batchSaved && selectedSavedRole !== 'REPAIR' ? '将当前规划边界标记为待修复并保存；保留开口不可执行补洞。' : undefined;
  const displayedPlan = readonlyVersion ? viewedHistoricalPlan : plan.data;
  const binding: StudioBackendBinding = {
    guided,
    playback: playback.player,
    onReplay: playback.replay,
    onWatch: activeRepair && playback.watch && activeRepair.inputVersionId===reviewInput?.id &&
      activeRepair.status!=='CANCEL_REQUESTED' ? ()=>playback.watch?.(activeRepair.id) : undefined,
    referenceView: original && selectedVersion?.presetStage === 'JOINED' && isCurrentInput ? {
      showingOriginal: showOriginal,
      show: fit => {
        setInspectFit(fit ? selectedVersion.id : '');
        setMeasure(false); setInteractionMode('orbit'); setSelectedBoundary('');
        if (!fit) { setCamera(ARM_CAMERA); setCameraSource('source-overview'); }
      },
    } : undefined,
    reviewSourceId: reviewOriginal?.id,
    viewportLabel: showOriginal || useFitFrame || assembly.panel?.builtinReference ? '修复前 · 缺臂原件' : selectedVersion?.presetStage === 'JOINED'
      ? '参考试拼 · 补缝前' : selectedVersion?.kind === 'CANDIDATE' ? '修复结果' : undefined,
    measuredPlane, parameterOptions: plan.data?.autoRecognition?.options,
    executionBlockedReason: batchDraft && !batchApproved ? '本次方案必须与实算边界组及已保存的待修复范围一致。' : draft?.strategy === 'radial_shell_patch_v1' &&
      !radialPairIsSaved(draft.parameters, context.data?.selectionContext.selections ?? [])
      ? '成对修复需要两个边界都已保存为待修复，请核对范围后重新规划。' : undefined,
    renderViewport: context => <ModelViewport file={file} patch={patch} category={displayedVersion && file ? modelDownloadCategory(displayedVersion, file) : 'WORKING'} viewportId={`studio-server-${assetId}`} referenceBounds={normalizedBounds}
      renderLayer={context.renderLayer}
      emptyLabel={selectedVersion?.files.some(value => value.role === 'source' && value.format === 'zip') ? 'ZIP原始资源包不直接显示三维预览。请切换已发布的工作版本；分析失败时可在版本与资料中修正输入。' : selectedVersion?.status === 'ANALYZING' ? '正在建立并分析新工作输入，预览将在真实产物发布后显示。' : undefined}
      coordinateScale={(canonicalCoordinates || !!normalizedBounds) && file?.format === 'glb' ? 1000 : 1} upAxis={canonicalCoordinates ? 'Y' : displayedVersion?.sourceUpAxis ?? asset.data!.upAxis}
      boundary={!showOriginal && selectedVersion?.id === canonical?.id && focusedContext !== 'OBSERVED' ? focusedLoop : null} wireframe={wireframe} patchOnly={!!patch && patchOnly} patchOpacity={patchOpacity / 100} showPatch={!!patch}
      regions={!showOriginal && isCurrentInput && guided.suggestion ? analysis?.boundaryLoops.flatMap(loop => {
        const selection = guided.selections.find(item => item.boundaryLoopId === loop.id);
        return selection ? [{ id: loop.id, points: loop.points, active: selectedBoundary === loop.id, color: selection.role === 'REPAIR' ? '#F28F85' : '#83B4DE' }] : [];
      }) : undefined} onPickBoundary={isCurrentInput ? chooseBoundary : undefined}
      interactionMode={interactionMode} measureMode={measure && selectedVersion?.kind === 'CANONICAL'} resetSignal={context.resetSignal} cameraPreset={context.cameraPreset}
      onPickObservedPoint={pickingDonor && canEdit && selectedVersion?.kind === 'CANONICAL' && draft?.strategy === 'local_symmetry_patch_v1'
        ? point => { setDonorPoint(point); setPickingDonor(false); setConfirmed(false); notify(donorSelectionIssue(point, Number(donorRadius), normal, Number(offset), analysis?.bounds, boundary?.center) || '参照点已记录，执行时将验证是否命中对应部件。'); } : undefined}
      homeCamera={armModel ? ARM_CAMERA : undefined}
      camera={camera} cameraSource={cameraSource} onCamera={onCamera} onSelectRegion={context.onSelectRegion} onQuaternion={context.onQuaternion} onAnchorProject={context.onAnchorProject}
      onPreviewImage={image => displayedVersion && saveThumbnail(displayedVersion.id, image)} />,
    statusLabel: selectedVersion?.kind === 'CANDIDATE' ? (candidateDecision?.decision === 'ADOPT' ? '已采用归档' : candidateDecision?.decision === 'REJECT' ? '候选已驳回' : '候选待评审') : readonlyVersion ? '历史版本 · 只读' : planning ? '方案生成中' : activeRepair ? '真实执行中' : label(asset.data.status),
    currentVersionKind: selectedVersion?.kind ?? 'SOURCE', selectedVersionId: selectedVersion?.id ?? '',
    versionPager: versionHistory.controls, assetPager: projectAssets.data && (projectAssets.data.total > 8 || assetPage > 1)
      ? <Pagination page={assetPage} size={8} total={projectAssets.data.total} change={setAssetPage}/> : null,
    taskHistory, currentExecution,
    trackSelection: showOriginal && stage === 'plan' && plan.data?.assetVersionId === selectedVersion?.id
      ? plan.data?.id : showOriginal ? original?.id : selectedVersion?.id,
    versions: versionTrackItems(versionHistory.items, asset.data.plans?.find(item => item.id === planId) ?? plan.data, version => ({
      previewUrl: downloadAccess.allowed(version.kind === 'SOURCE' ? 'SOURCE' : version.kind === 'CANDIDATE' ? 'CANDIDATE' : 'WORKING') && thumbnails[version.id]?.scope === downloadAccess.cacheKey ? thumbnails[version.id]?.url : undefined,
      formatLabel: modelFile(versions.find(v => v.id === version.id))?.format,
    }), assembly.panel?.builtinReference ? canonical?.sourceVersionId : undefined),
    onSelectVersion: chooseVersion, analysis: visibleAnalysis, boundaryId: isCurrentInput ? selectedBoundary : '', onBoundaryChange: chooseBoundary,
    goal: readonlyVersion ? viewedHistoricalPlan?.goal ?? '' : goal, onGoalChange: changeGoal, draft: readonlyVersion ? viewedHistoricalPlan?.draft ?? null : draft, planStatus: readonlyVersion ? viewedHistoricalPlan?.status ?? '' : plan.data?.status ?? latestPlan?.status ?? '',
    planError: readonlyVersion ? '' : plan.error ? apiMessage(plan.error) : plan.data?.status === 'FAILED' ? `方案生成失败：${plan.data.errorCode ?? '请查看执行记录'}` : '', actionError,
    planning: !readonlyVersion && (planning || submitting === 'plan'), submitting,
    assembly: assembly.panel, assemblyChecking: assembly.checking, assemblyLookupError: assembly.lookupError, retryAssemblyLookup: assembly.reload,
    repairState: activeRepair?.status, busy: actionBusy || contextBusy || assembly.busy, canOperate: canEdit && !readonlyVersion, hasActiveTask: running.length > 0 || !!assemblyTask, analysisRunning: !!activeAnalysis,
    analysisFailure: readonlyVersion ? undefined : analysisFailure,
    batchSaved, hasCandidate: !!reviewCandidate, hasPatch: !!patch, confirmed, onConfirmedChange: setConfirmed,
    symmetryConfirmed, onSymmetryConfirmedChange: setSymmetryConfirmed, planeNormal: normal,
    donor: { picking: pickingDonor, point: donorPoint, radius: donorRadius, issue: donorIssue,
      pick: () => { setPickingDonor(!pickingDonor); setConfirmed(false); },
      clear: () => { setDonorPoint(null); setPickingDonor(false); setConfirmed(false); },
      changeRadius: value => { setDonorRadius(value); setConfirmed(false); } },
    onPlaneNormalChange: value => { setNormal(value); setSymmetryConfirmed(false); }, planeOffset: offset,
    onPlaneOffsetChange: value => { setOffset(value); setSymmetryConfirmed(false); }, onAnalyze: analyze, onGenerate: generate, onExecute: execute,
    freeformValues: displayedFreeformDraft(displayedPlan, readonlyVersion ? undefined : freeformValues),
    onFreeformChange: values => { setFreeformOverride({ planId, values }); setConfirmed(false); },
    onFeedback: requestFeedback,
    canFeedback: canEdit && !projectArchived(project) && selectedInput?.id === canonical?.id,
    feedbackTaskId: reviewCandidate?.sourceVersionId === canonical?.id ? reviewCandidate?.taskId : undefined,
    feedbackSummary: displayedPlan?.feedbackParentTaskId && displayedPlan.feedbackRound
      ? { parentTaskId: displayedPlan.feedbackParentTaskId, round: displayedPlan.feedbackRound } : undefined,
    onSaveGoal: () => notify('目标草稿已保留在当前浏览器；提交规划后才形成服务端方案记录'),
    onMakeExhibit: exhibitLink.data?.archiveId && onMakeExhibit ? () => onMakeExhibit(exhibitLink.data!.archiveId!) : undefined,
    hasExhibitDraft: !!exhibitLink.data?.draftId,
    onOpenCompare: openCompare, onOpenFiles: () => setFilesOpen(true), onOpenAnalysis: () => { setAnalysisOpen(true); setCompare(false); },
    onOpenConsole: session.role === 'ADMIN' && consoleTaskId && onOpenConsole ? () => onOpenConsole(consoleTaskId) : undefined,
    tasks: jobs, selectedCandidateTaskId, onCancelTask: cancelTask, quality: selectedVersion?.quality ?? (isCurrentInput || useFitFrame ? candidate?.quality ?? null : null),
    inputVersionId: selectedInput?.id ?? selectedVersion?.id ?? '', candidateVersionId: reviewCandidate?.id,
    decisionState: candidateDecision?.decision, executionParameters: reviewPlanRecord.data,
    readOnlyReason: readonlyVersion ? '当前正在查看历史或候选版本，不能基于它提交当前输入上的规划与执行。' : undefined,
    onFocusCurrent: focusCurrent,
    projectAssetCount: projectAssets.data?.total ?? 1,
    repairContext: contextBinding, planningBlockedReason,
    projectReadOnlyReason: projectArchived(project) ? PROJECT_ARCHIVED_REASON : undefined,
    templates: {
      applied: readonlyVersion ? null : appliedTemplate,
      snapshot: readonlyVersion ? viewedHistoricalPlan?.templateSnapshot : plan.data?.templateSnapshot,
      readOnly: readonlyVersion || !canEdit, busy: actionBusy || contextBusy || planning || running.length > 0,
      canSave: !!goal.trim(),
      onApply: () => { if (canEdit && !readonlyVersion) setTemplatePicker(true); },
      onSave: () => { if (canEdit && !readonlyVersion) setSaveTemplate(true); },
      onClear: () => { templateChoiceMade.current = true; setAppliedTemplate(null); setLocalPlanInvalidated(true); setConfirmed(false); setSymmetryConfirmed(false); },
    },
    focusedContextTitle: focusedContext === 'OBSERVED' ? 'F · 全部已观测几何' : focusedLoop ? `${focusedLoop.id}${focusedSelection?.name ? ` · ${focusedSelection.name}` : ''} · ${focusedContext === 'OPENING' ? '人工保留开口' : '待修复边界'}` : focusedContext === 'OPENING' ? '尚未选择人工保留开口' : '尚未选择待修复边界',
    focusedContextMeta: focusedContext === 'OBSERVED' ? '全局保留输入顶点和已有面 · 执行后核查' : focusedLoop ? `${focusedLoop.edgeCount} 条实算边界边${focusedContext === 'OPENING' ? ' · 用途为人工标注' : ''}` : '从实算边界中选择并保存用途标记',
  };
  const compareBinding: CompareBackendBinding = {
    referenceComparison: !!reviewOriginal,
    renderViewport: context => {
      const before = context.side === 'input' && reviewOriginal;
      const version = before || (context.side === 'candidate' ? reviewCandidate : reviewInput);
      const currentFile = modelFile(version);
      return <ModelViewport file={currentFile} category={version && currentFile ? modelDownloadCategory(version, currentFile) : 'WORKING'} patch={context.side === 'input' ? null : reviewPatch} patchCategory="CANDIDATE" viewportId={`compare-server-${context.side}-${assetId}`}
        referenceBounds={reviewInput?.analysis?.bounds} coordinateScale={currentFile?.format === 'glb' ? 1000 : 1}
        boundary={!before && context.side === 'input' && reviewInput?.id === canonical?.id ? boundary : null}
        wireframe={context.wireframe} patchOnly={context.side !== 'input' && context.patchOnly} patchOpacity={context.patchOpacity} showPatch={context.side !== 'input'}
        homeCamera={reviewOriginal ? ARM_CAMERA : undefined}
        camera={context.camera} cameraSource={context.cameraSource} onCamera={context.onCamera} onQuaternion={context.onQuaternion} resetSignal={context.resetSignal}
        onPreviewImage={context.side === 'overlay' ? undefined : image => version && saveThumbnail(version.id, image)} />;
    },
    candidatePager: candidateHistory.controls,
    candidates: candidateHistory.items.map(version => ({ id: version.id, label: `候选 ${version.id.slice(0, 8)}`, method: label(version.status) })),
    selectedCandidateId: reviewCandidate?.id ?? '', onSelectCandidate: chooseVersion, candidateAvailable: !!reviewCandidate && !!reviewFile && !!inputFile,
    quality: reviewQuality, executionParameters: reviewPlanRecord.data, decision: candidateDecision?.decision, reviewerName: session.displayName || session.username,
    canDecide: canReview, canAdopt: canReview && !actionBusy && !!reviewNote.trim() && !!reviewQuality && !qualityFailed && !candidateDecision,
    busy: actionBusy, comment: reviewNote, onCommentChange: setReviewNote, onAdopt: () => setDecision('ADOPT'), onReject: () => setDecision('REJECT'),
    onArchives, error: actionError, readOnlyReason: projectArchived(project) ? PROJECT_ARCHIVED_REASON : undefined,
  };

  return <div className="h-full min-h-0 flex flex-col">
    {analysisOpen ? <AnalysisPage asset={liveView} onNavigate={navigate} onUpdateAsset={() => undefined} sharedCameraPose={camera} onSharedCameraChange={setCamera}
      production={{ analysis: visibleAnalysis, viewport: binding.renderViewport({ resetSignal: 0, onSelectRegion: () => setPanelOpen(true), onQuaternion: () => undefined, onAnchorProject: () => undefined }),
        selectedBoundaryId: isCurrentInput ? selectedBoundary : '', onSelectBoundary: id => { if (isCurrentInput) chooseBoundary(id); },
        loading: !!activeAnalysis && !readonlyVersion, error: actionError || (readonlyVersion ? '当前版本只读，请返回工作台切回当前输入后规划。' : ''),
        failureCode: readonlyVersion ? undefined : analysisFailure?.code, onOpenFiles: () => setFilesOpen(true),
        canPlan: canEdit && isCurrentInput, onPlan: () => { setAnalysisOpen(false); onExitAnalysis?.(); setStage('plan'); setPanelOpen(true); },
        onBack: () => { setAnalysisOpen(false); onExitAnalysis?.(); },
        onRetry: canEdit && !readonlyVersion ? analyze : undefined, versionLabel: binding.inputVersionId.slice(0, 8) || '待分析' }} /> :
      compare ? <ComparePage asset={liveView} backend={compareBinding} onNavigate={navigate} onUpdateAsset={(_, patch) => { if (patch.reviewerComment !== undefined) setReviewNote(patch.reviewerComment); }}
        onOpenReport={() => setReportOpen(true)} onOpenArchiveConfirm={() => setDecision('ADOPT')} onRejectCandidate={() => setDecision('REJECT')}
        sharedCameraPose={camera} onSharedCameraChange={setCamera} /> :
      <StudioPage asset={liveView} assets={(projectAssets.data?.items ?? [asset.data]).map(record => record.id === assetId ? liveView : assetView(record, project, null, undefined, null, undefined, '', ''))}
        run={run} session={studioSession} backend={binding} compactHeight={isCompactViewportHeight(viewport.height)} narrowWidth={viewport.width < 1280}
        onUpdateSession={updateStudioSession} onSelectAsset={id => { if (onSelectAsset) onSelectAsset(id); else if (id !== assetId) { notify('请从资产库选择该模型'); onBack(); } }} onSelectProject={() => undefined}
        onNavigate={navigate} onUpdateAsset={(_, patch) => { if (patch.repairGoal !== undefined) changeGoal(patch.repairGoal); }}
        onStartRun={execute} onCancelRun={() => activeRepair && cancelTask(activeRepair.id)} onCompleteRunNow={() => notify('真实任务不能模拟完成，请等待执行端回传')}
        onOpenReport={() => setReportOpen(true)} onOpenArchiveConfirm={openCompare} onRejectCandidate={() => setDecision('REJECT')}
        sharedCameraPose={camera} onSharedCameraChange={setCamera} />}
    {visionReferenceId !== null && contextBinding.vision && <ReferenceVisionDialog binding={contextBinding.vision} initialReferenceId={visionReferenceId} onClose={() => setVisionReferenceId(null)} />}
    {templatePicker && <TemplatePicker project={project} session={session} currentGoal={goal} onClose={() => setTemplatePicker(false)} onApply={(template, mode) => {
      if (!canEdit || readonlyVersion) throw new Error(projectArchived(project) ? PROJECT_ARCHIVED_REASON : '当前版本只读');
      const next = applyTemplateGoal(goal, template, mode); changeGoal(next);
      templateChoiceMade.current = true; setAppliedTemplate({ id: template.id, revision: template.revision, name: template.name }); notify('模板已作为文字起点应用；请重新核对本次前提并生成方案');
    }} />}
    {saveTemplate && <TemplateEditor project={project} session={session} initialGoal={editableGoal(goal)} draftScope={assetId} onDirtyChange={setTemplateEditorDirty} onClose={() => setSaveTemplate(false)} onSaved={() => { setSaveTemplate(false); notify('模板已保存；本次目标与选区未被改动'); }} />}
    {reportOpen && <Modal title="真实候选检查报告" wide onClose={() => setReportOpen(false)}>{associatedPlan?.templateSnapshot && <p className="live-muted">当时方案模板：{associatedPlan.templateSnapshot.name} · r{associatedPlan.templateSnapshot.revision}（不可变快照）</p>}<ActualQualityEvidence quality={reviewQuality ?? quality} /></Modal>}
    {decision && reviewCandidate && <Confirm disabled={!canReview} disabledReason={projectArchived(project) ? PROJECT_ARCHIVED_REASON : "当前角色不能评审。"} title={decision === 'ADOPT' ? '采用候选并归档' : '驳回当前候选'} description={`${decision === 'ADOPT' ? '将采用' : '将驳回'}候选 ${reviewCandidate.id.slice(0, 8)}，记录质量报告和评审意见。原始模型不会被覆盖。`} action={decision === 'ADOPT' ? '确认采用并归档' : '确认驳回'} danger={decision === 'REJECT'} onClose={() => setDecision(null)} onConfirm={async () => { await liveApi.decision(assetId, reviewCandidate.id, decision, reviewNote.trim()); asset.reload(); notify(decision === 'ADOPT' ? '候选已采用并归档' : '候选已驳回'); }} />}
    {filesOpen && <AssetVersionFilesDialog asset={asset.data} projectName={project.name} writable={canEdit}
      canRemove={session.role === 'ADMIN' || project.currentRole === 'OWNER'}
      blockedReason={running.length ? '当前有任务正在执行，请等待完成或确认取消后再建立新的输入。' : undefined}
      onClose={() => setFilesOpen(false)} onRename={() => { setFilesOpen(false); setRename(true); }}
      onNewSource={() => { setFilesOpen(false); setNewSource(true); }} onRemove={() => { setFilesOpen(false); setRemoveAsset(true); }}
      onDerive={(operation, versionId) => {
        if (contextDirty || templateEditorDirty || visionNoteDirty) { notify('请先保存或关闭未完成的上下文、模板与参考编辑。'); return; }
        setFilesOpen(false); setWorkingVersion({ operation, versionId });
      }} />}
    {workingVersion && <WorkingVersionDialog asset={asset.data} username={session.username} writable={canEdit}
      initialOperation={workingVersion.operation} selectedVersionId={workingVersion.versionId}
      blockedReason={running.length ? '当前有任务正在执行，请等待完成或确认取消后重试。' : undefined}
      onDirtyChange={setWorkingVersionDirty} onClose={() => setWorkingVersion(null)}
      onCreated={created => {
        setWorkingVersion(null); setSelectedVersionId(created.id); setSelectedPlanId(''); setLastJob(null);
        setLocalPlanInvalidated(true); setSelectedBoundary(''); setFocusedBoundaryId('');
        setConfirmed(false); setSymmetryConfirmed(false); setCompare(false); setAnalysisOpen(true); setStage('plan');
        asset.reload(); plan.reload(); notify('新工作输入已受理，正在分析；请等待真实结果后重新标记边界和规划。');
      }} />}
    {rename && <RenameAsset asset={asset.data} readOnly={!canEdit} onClose={() => setRename(false)} onSaved={() => { setRename(false); asset.reload(); notify('资产名称已更新'); }} />}
    {newSource && <SourceVersionForm asset={asset.data} readOnly={!canEdit} onClose={() => setNewSource(false)} onSaved={() => { setNewSource(false); setFilesOpen(false); setSelectedPlanId(''); asset.reload(); notify('新的源版本已保存并提交分析，旧方案将失效'); }} />}
    {removeAsset && <Confirm disabled={!canEdit} disabledReason={projectArchived(project) ? PROJECT_ARCHIVED_REASON : "当前角色只读。"} title="移除当前资产" description={`将从项目资产库移除“${asset.data.name}”。已有归档或仍在运行的资产会被服务端阻止移除。`} action="确认移除资产" danger onClose={() => setRemoveAsset(false)} onConfirm={async () => { await liveApi.deleteAsset(assetId); setFilesOpen(false); notify('资产已移出当前列表'); onBack(); }} />}
  </div>;
}

/** Legacy view-model fields are populated from persisted facts only; unknown metrics stay hidden in backend mode. */
function assetView(record: AssetRecord, project: Project, analysis: MeshAnalysis | null, selected: AssetVersion | undefined, draft: RepairPlan['draft'], decision: 'ADOPT' | 'REJECT' | undefined, goal: string, comment: string): Asset {
  const dimensions = analysis?.bounds.dimensions;
  const candidate = selected?.kind === 'CANDIDATE' ? selected : undefined;
  const inputId = candidate?.sourceVersionId ?? selected?.id ?? record.currentVersionId ?? '';
  return {
    id: record.id, name: displayName(record.name), displayTitle: displayName(record.name), project: displayName(project.name),
    sourceType: '本地导入', device: '文件接入', operator: '见来源记录', version: inputId.slice(0, 8) || '待分析',
    candidateVersion: candidate?.id.slice(0, 8) ?? '尚未生成', candidateReady: !!candidate,
    dimensionsSummary: dimensions ? dimensions.map(value => value.toFixed(2)).join(' × ') + ' mm' : '待服务端分析',
    bbox: { x: dimensions?.[0] ?? 0, y: dimensions?.[1] ?? 0, z: dimensions?.[2] ?? 0 },
    status: decision === 'ADOPT' ? 'archived' : decision === 'REJECT' ? 'rejected' : candidate ? 'review_pending' : 'plan_pending',
    statusLabel: label(record.status), actionLabel: '进入工作台', targetScreen: 's08', damagedImageUrl: '', repairedImageUrl: '',
    edgeCount: analysis?.boundaryEdgeCount ?? 0, faceCount: analysis?.faceCount ?? 0, connectedComponents: analysis?.connectedComponents ?? 0,
    nonManifoldEdges: analysis?.nonManifoldEdgeCount ?? 0, boundaryId: analysis?.boundaryLoops[0]?.id ?? '未选择', boundaryTitle: '实算开放边界',
    boundarySubtitle: '是否属于缺损需人工判断', boundaryTag: 'pending_confirm', openingId: '未标记', openingTitle: '未标记设计开口', openingSubtitle: '',
    regionId: '', regionSubtitle: '', methodName: label(draft?.strategy ?? ''), planId: '见关联方案记录', repairGoal: goal,
    protectRetained: false, preserveOpeningAndBase: false, planRationale: draft?.rationale ?? '', planAssumption: draft?.assumptions.join('；') ?? '见本次方案记录',
    agentSuggestion: '', reportId: selected?.files.find(file => file.role === 'report')?.id ?? '尚无报告', reviewerComment: comment,
    savedAt: record.createdAt ?? '', references: [], assumptionConfirmed: false, isArchived: decision === 'ADOPT',
  };
}
function RenameAsset({ asset, readOnly = false, onClose, onSaved }: { asset: AssetRecord; readOnly?: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(asset.name); const submit = useSubmit();
  return <Modal title="修改资产名称" onClose={onClose}><form onSubmit={event => submit.run(event, async () => { await liveApi.updateAsset(asset.id, name.trim()); onSaved(); })}><label className="live-field">资产名称<input required value={name} onChange={event => setName(event.target.value)} maxLength={120} autoFocus disabled={submit.busy || readOnly} /></label>{submit.error && <Notice>{submit.error}</Notice>}<footer className="live-form-actions"><button type="button" className="live-btn secondary" onClick={onClose} disabled={submit.busy}>取消</button><FormSubmit busy={submit.busy} disabled={readOnly}>保存名称</FormSubmit></footer></form></Modal>;
}
function SourceVersionForm({ asset, readOnly = false, onClose, onSaved }: { asset: AssetRecord; readOnly?: boolean; onClose: () => void; onSaved: () => void }) {
  const [file, setFile] = useState<File | null>(null), [units, setUnits] = useState<string>(asset.units), [axis, setAxis] = useState<string>(asset.upAxis), [confirmed, setConfirmed] = useState(false); const submit = useSubmit();
  return <Modal title="上传新的原始扫描版本" onClose={() => { if (!submit.busy) onClose(); }}><form onSubmit={event => submit.run(event, async () => {
    if (readOnly) throw new Error('当前项目或角色只读。');
    if (!file || !confirmed) return;
    if (/\.zip$/i.test(file.name)) await inspectPackageInput(file); else validateMeshUpload(file);
    const data = new FormData(); data.set('file', file); data.set('units', units); data.set('upAxis', axis); await liveApi.uploadVersion(asset.id, data); onSaved();
  })}><Notice tone="info">新文件形成独立 SOURCE 版本并重新分析。历史原始数据保留，旧输入上的待确认方案会失效。</Notice>
    <label className="live-field">新的模型文件<input type="file" accept=".obj,.stl,.ply,.glb,.zip" required disabled={submit.busy || readOnly} onChange={event => { const value = event.target.files?.[0] ?? null; setFile(value); setConfirmed(false); if (value && /\.glb$/i.test(value.name)) { setUnits('m'); setAxis('Y'); } }} /></label>
    {file && /\.zip$/i.test(file.name) && <p className="live-muted">ZIP内仅放一个OBJ、其MTL及相对引用的PNG/JPEG贴图。提交后由服务端核验和规范化，不提前生成模型预览。</p>}
    <div className="live-field-row">
      <label className="live-field">导出单位<StudioSelect aria-label="导出单位" value={units} disabled={readOnly || submit.busy || !!file && /\.glb$/i.test(file.name)} onValueChange={value => { setUnits(value); setConfirmed(false); }} options={['mm', 'cm', 'm'].map(value => ({ value, label: value }))} /></label>
      <label className="live-field">向上轴<StudioSelect aria-label="向上轴" value={axis} disabled={readOnly || submit.busy || !!file && /\.glb$/i.test(file.name)} onValueChange={value => { setAxis(value); setConfirmed(false); }} options={[{ value: 'Y', label: 'Y-Up' }, { value: 'Z', label: 'Z-Up' }]} /></label>
    </div>
    <label className="live-checkbox"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /><span>我已核对该源版本的单位、方向，理解旧草案会失效。</span></label>{submit.error && <Notice>{submit.error}</Notice>}<footer className="live-form-actions"><button type="button" className="live-btn secondary" onClick={onClose} disabled={submit.busy}>取消</button><FormSubmit busy={submit.busy} disabled={readOnly || !file || !confirmed}>保存新版本并分析</FormSubmit></footer></form></Modal>;
}
