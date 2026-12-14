import { RefreshButton } from './RefreshButton';
import { amountToCents, DisbursementPlanFields, plannedMilestones } from './DisbursementPlanFields';
import { useState, useEffect, useRef, useCallback, useId } from 'react';
import { getCampaignDocuments } from '../api/campaign.api';
import { useAsyncResource } from '../hooks/useAsyncResource.ts';
import { getApiErrorMessage } from '../utils/apiError.ts';
import type { CampaignUploadProgress } from '../utils/campaignUploads.ts';
import { useForm, useWatch, Controller } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Save, X, Plus, Trash2, Edit2, Send } from 'lucide-react';
import type {
  CreateRewardTierDto,
  EntrepreneurCampaign,
  CreateCampaignDto,
} from '../types/campaign.types';
import { getCategories } from '../api/categories.api';
import { getImageUrl } from '../utils/image.utils';
import { formatNumberSpanish, parseLocalizedNumber } from '../utils/numberFormat';
import { isFutureLocalDateTime, localDateTimeToUtc, toLocalDateTime } from '../utils/campaignDate';
import { InfoHint } from './InfoHint';
import { RequestErrorNotice } from './RequestErrorNotice';
import { AICampaignAssistant } from './AICampaignAssistant';
import { CampaignProposal } from './CampaignProposal';
import {
  CAMPAIGN_PROPOSAL_LABEL,
  CAMPAIGN_REWARDS_LABEL,
  MAX_PROPOSAL_LENGTH,
  formatProposalSelection,
  type ProposalFormat,
} from '../utils/campaignProposal';
import type { CampaignContext } from '../api/ai-campaign.api';
import {
  campaignTypeLabel,
  isSupportedCampaignType,
  SUPPORTED_CAMPAIGN_TYPES,
} from '../utils/campaignType.ts';



const schema = (originalEndDate?: string | null) => z.object({
  campaignType: z.string().refine((type): boolean => isSupportedCampaignType(type), 'Selecciona una modalidad disponible.'),
  title: z.string().min(5, 'El título debe tener entre 5 y 200 caracteres').max(200, 'El título debe tener entre 5 y 200 caracteres'),
  description: z.string().min(30, 'La descripción debe tener entre 30 y 100.000 caracteres').max(MAX_PROPOSAL_LENGTH, 'La descripción debe tener entre 30 y 100.000 caracteres'),
  shortDescription: z.string().max(1000, 'El eslogan debe tener como máximo 1.000 caracteres'),
  goalAmount: z.number().min(1, 'La meta mínima es Bs. 1')
    .max(9999999999999.99, 'La meta máxima es Bs. 9.999.999.999.999,99')
    .refine(value => value === Number(value.toFixed(2)), 'La meta debe tener como máximo dos decimales'),
  categoryIds: z.array(z.string()).min(1, 'Debes seleccionar al menos una categoría'),
  endDate: z.string().optional().or(z.literal(''))
    .refine((val) => !val || isFutureLocalDateTime(val, Date.now(), originalEndDate), {
      message: 'La fecha y hora de cierre deben ser válidas y posteriores al momento actual',
    }),
  videoUrl: z.string().optional().or(z.literal(''))
    .refine((val) => !val || /(youtube\.com|youtu\.be|tiktok\.com)/i.test(val), {
      message: 'El enlace debe ser un video válido de YouTube o TikTok',
    }),
});

type FormValues = z.infer<ReturnType<typeof schema>>;

type ConfirmAction = 'discard' | 'draft' | 'review' | null;
type SaveRequest = {
  action: 'draft' | 'review';
  dto: CreateCampaignDto;
  cover?: File;
  documents: { file: File; justification: string }[];
};

interface Props {
  initialData?: EntrepreneurCampaign | null;
  onSuccess: (dto: CreateCampaignDto, coverFile?: File, documents?: { file: File; justification: string }[]) => Promise<boolean>;
  onSubmitForReview?: (dto: CreateCampaignDto, coverFile?: File, documents?: { file: File; justification: string }[]) => Promise<boolean>;
  onCancel: () => void;
  saving: boolean;
  saveError: string | null;
  saveProgress?: CampaignUploadProgress | null;
}

export function CampaignForm(props: Props) {
  return <CampaignFormContent key={props.initialData?.id ?? 'new'} {...props} />;
}

function CampaignFormContent({ initialData, onSuccess, onSubmitForReview, onCancel, saving, saveError, saveProgress = null }: Props) {
  const {
    register,
    setValue,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema(initialData?.endDate)),
    defaultValues: {
      campaignType: initialData ? initialData.campaignType ?? '' : 'donation',
      title: initialData?.title || '',
      description: initialData?.description || '',
      shortDescription: initialData?.shortDescription || '',
      goalAmount: initialData?.goalAmount || 1000,
      categoryIds: initialData?.categoryIds || (initialData?.categoryId ? [initialData.categoryId] : []),
      endDate: toLocalDateTime(initialData?.endDate),
      videoUrl: initialData?.videoUrl || '',
    },
  });


  const titleVal = useWatch({control, name: 'title'}) || '';
  const sloganVal = useWatch({control, name: 'shortDescription'}) || '';
  const descVal = useWatch({control, name: 'description'}) || '';
  const goalAmountVal = useWatch({control, name: 'goalAmount'});
  const campaignTypeVal = useWatch({control, name: 'campaignType'});
  const [goalAmountInput, setGoalAmountInput] = useState(() => formatNumberSpanish(initialData?.goalAmount || 1000));

  const descriptionRef = useRef<HTMLTextAreaElement | null>(null);
  const [showProposalPreview, setShowProposalPreview] = useState(false);
  const [proposalFormatError, setProposalFormatError] = useState(false);
  const proposalPreviewId = useId();

  const applyProposalFormat = (format: ProposalFormat) => {
    const field = descriptionRef.current;
    if (!field) return;

    const next = formatProposalSelection(field.value, field.selectionStart, field.selectionEnd, format);
    setProposalFormatError(next.value.length > MAX_PROPOSAL_LENGTH);
    field.focus();
    if (next.value.length > MAX_PROPOSAL_LENGTH) return;
    setValue('description', next.value, { shouldDirty: true, shouldValidate: Boolean(errors.description) });
    field.setSelectionRange(next.start, next.end);
  };

  const categoryResource = useAsyncResource(getCategories);
  const categories = categoryResource.data ?? [];
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(getImageUrl(initialData?.coverImageUrl) || null);
  
  const [rewards, setRewards] = useState<CreateRewardTierDto[]>(() => initialData?.rewardTiers?.map(tier => ({title:tier.title,description:tier.description,minPercentage:tier.minPercentage ?? 0,maxPercentage:tier.maxPercentage ?? 100})) ?? []);
  const [showRewardForm, setShowRewardForm] = useState(false);
  const [disbursementPlan, setDisbursementPlan] = useState(() => plannedMilestones(initialData?.milestones).map(stage => ({
    id: stage.id, title: stage.title, purpose: stage.description ?? '',
    expectedEvidence: stage.disbursementEvidence ?? '', amount: ((stage.disbursementCents ?? 0) / 100).toFixed(2),
  })));
  const [disbursementError, setDisbursementError] = useState('');
  const disbursementSection = useRef<HTMLElement>(null);
  const [rewardError, setRewardError] = useState(false);
  const addRewardButton = useRef<HTMLButtonElement>(null);
  const rewardsErrorId = useId();
  const requiresRewards = campaignTypeVal === 'reward';
  const hasReward = rewards.some(tier => tier.maxPercentage > 0);
  const showRewardsError = rewardError && requiresRewards && !hasReward;
  const [editingRewardIndex, setEditingRewardIndex] = useState<number | null>(null);
  const [documents, setDocuments] = useState<{ file: File; justification: string }[]>([]);
  const campaignId = initialData?.id;
  const loadSavedDocuments = useCallback(
    () => campaignId ? getCampaignDocuments(campaignId) : Promise.resolve([]),
    [campaignId],
  );
  const savedDocuments = useAsyncResource(loadSavedDocuments, Boolean(campaignId) && isSupportedCampaignType(initialData?.campaignType));
  const existingDocuments = savedDocuments.data ?? [];
  const documentsUnavailable = savedDocuments.loading || Boolean(savedDocuments.error);
  const hasSupportingDocument = existingDocuments.some(doc => doc.status === 'pending' || doc.status === 'approved');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docJustification, setDocJustification] = useState('');
  const [docError, setDocError] = useState<string | null>(null);
  const documentFileRef = useRef<HTMLInputElement | null>(null);
  const documentJustificationRef = useRef<HTMLInputElement | null>(null);
  const documentNoticeRef = useRef<HTMLDivElement | null>(null);
  const documentAdditionPending = useRef(false);
  const documentFieldId = useId();
  const [pendingDocumentAction, setPendingDocumentAction] = useState<'draft' | 'review' | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const selectedCategoryIds = useWatch({control, name: 'categoryIds'});
  const campaignContext: CampaignContext = {
    title: titleVal.trim() || undefined,
    shortDescription: sloganVal.trim() || undefined,
    description: descVal.trim() || undefined,
    goalAmount: typeof goalAmountVal === 'number' && goalAmountVal > 0 ? goalAmountVal : undefined,
    campaignType: campaignTypeVal || undefined,
    categoryNames: categories.filter(category => selectedCategoryIds?.includes(category.id)).map(category => category.displayName),
  };
  const [pendingFormData, setPendingFormData] = useState<FormValues | null>(null);
  const submissionPending = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [retryRequest, setRetryRequest] = useState<SaveRequest | null>(null);
  const errorRef = useRef<HTMLDivElement | null>(null);
  const busy = saving || submitting;
  const displayedError = busy ? null : saveProgress && !saveProgress.complete
    ? 'Los datos de la campaña ya están guardados. Hay archivos pendientes de subir.'
    : saveError || submissionError;

  useEffect(() => {
    if (displayedError) errorRef.current?.focus();
  }, [displayedError]);

  useEffect(() => {
    if (pendingDocumentAction) documentNoticeRef.current?.focus();
  }, [pendingDocumentAction]);

  const [rewardData, setRewardData] = useState<CreateRewardTierDto>({
    title: '',
    description: '',
    minPercentage: 0,
    maxPercentage: 10
  });

  // Auto-expand textarea logic
  useEffect(() => {
    if (descriptionRef.current) {
      descriptionRef.current.style.height = 'auto';
      descriptionRef.current.style.height = `${descriptionRef.current.scrollHeight}px`;
    }
  }, [descVal]);

  // CampaignForm keys the editor by record. Loading category options must not reset edits.

  const addReward = () => {
    if (!rewardData.title.trim() || !rewardData.description?.trim()) {
      alert('Por favor completa el título y la descripción.');
      return;
    }

    if (rewardData.minPercentage < 0 || rewardData.maxPercentage > 100 || rewardData.minPercentage >= rewardData.maxPercentage) {
      alert('Los porcentajes son inválidos.');
      return;
    }

    if (editingRewardIndex !== null) {
      const updated = [...rewards];
      updated[editingRewardIndex] = { ...rewardData };
      setRewards(updated);
      setEditingRewardIndex(null);
    } else {
      setRewards([...rewards, { ...rewardData }]);
    }
    
    setRewardData({ title: '', description: '', minPercentage: 0, maxPercentage: 10 });
    setShowRewardForm(false);
  };

  const validatePreparedDocument = () => {
    if (!docFile) {
      setDocError('Selecciona el archivo que quieres añadir.');
      documentFileRef.current?.focus();
      return false;
    }
    if (!docJustification.trim()) {
      setDocError('Escribe una justificación para añadir este documento.');
      documentJustificationRef.current?.focus();
      return false;
    }
    return true;
  };

  const handleAddDocument = () => {
    if (busy || saveProgress || (docFile && documentAdditionPending.current)) return false;
    if (!validatePreparedDocument() || !docFile) return false;
    documentAdditionPending.current = true;
    setDocuments(previous => [...previous, { file: docFile, justification: docJustification.trim() }]);
    setDocFile(null);
    setDocJustification('');
    setDocError(null);
    setPendingDocumentAction(null);
    if (documentFileRef.current) documentFileRef.current.value = '';
    return true;
  };

  const removeDocument = (index: number) => {
    setDocuments(documents.filter((_, i) => i !== index));
  };

  const editRewardItem = (index: number) => {
    setRewardData({ ...rewards[index] });
    setEditingRewardIndex(index);
    setShowRewardForm(true);
  };

  const removeReward = (index: number) => {
    setRewards(rewards.filter((_, i) => i !== index));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setCoverFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setCoverPreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const buildDto = (data: FormValues): CreateCampaignDto => {
    if (!isSupportedCampaignType(data.campaignType)) throw new Error('La modalidad no está disponible.');
    return {
      campaignType: data.campaignType,
      title: data.title,
      description: data.description,
      shortDescription: data.shortDescription,
      categoryIds: data.categoryIds,
      goalAmount: data.goalAmount,
      endDate: localDateTimeToUtc(data.endDate ?? '', initialData?.endDate) ?? null,
      rewards: rewards,
      disbursementPlan: disbursementPlan.map(({ amount, ...stage }) => ({ ...stage, amountCents: amountToCents(amount) })),
      videoUrl: data.videoUrl || null,
    };
  };

  const requestAction = (action: 'draft' | 'review', data: FormValues, addPreparedDocument = false) => {
    if (busy || submissionPending.current || saveProgress) return;
    if (data.campaignType === 'reward' && !hasReward) {
      setRewardError(true);
      addRewardButton.current?.focus();
      return;
    }
    const incomplete = disbursementPlan.findIndex(stage => stage.title.trim().length < 3 || !stage.purpose.trim()
      || !stage.expectedEvidence.trim() || amountToCents(stage.amount) <= 0);
    const disbursementTotal = disbursementPlan.reduce((sum, stage) => sum + amountToCents(stage.amount), 0);
    if (incomplete !== -1 || disbursementTotal > Math.round(data.goalAmount * 100)) {
      setDisbursementError(incomplete !== -1
        ? `Completa el nombre, el monto, el uso de fondos y la evidencia prevista del hito ${incomplete + 1}.`
        : 'La suma de los desembolsos por hitos no puede superar la meta de recaudación.');
      disbursementSection.current?.focus();
      return;
    }
    if (documentsUnavailable) {
      setDocError('Espera a que se carguen los documentos guardados o reintenta su consulta antes de continuar.');
      return;
    }
    const hasPreparedDocument = Boolean(docFile || docJustification);
    if (hasPreparedDocument) {
      if (!validatePreparedDocument()) return;
      if (!addPreparedDocument) {
        setDocError(null);
        setPendingDocumentAction(action);
        documentNoticeRef.current?.focus();
        return;
      }
      if (!handleAddDocument()) return;
    }
    if (!hasPreparedDocument && documents.length === 0 && !hasSupportingDocument) {
      setDocError('Debes adjuntar al menos un documento de respaldo nuevo o conservar uno pendiente de revisión o aprobado para continuar.');
      documentFileRef.current?.focus();
      return;
    }
    setDocError(null);
    setPendingDocumentAction(null);
    setPendingFormData(data);
    setConfirmAction(action);
  };

  const onSubmit = (data: FormValues) => requestAction('draft', data);

  const submitRequest = async (request: SaveRequest) => {
    if (busy || submissionPending.current) return;
    submissionPending.current = true;
    setSubmitting(true);
    setSubmissionError(null);
    setRetryRequest(request);
    let success = false;
    try {
      if (request.action === 'review' && onSubmitForReview) {
        success = await onSubmitForReview(request.dto, request.cover, request.documents);
      } else {
        success = await onSuccess(request.dto, request.cover, request.documents);
      }
      if (!success) setSubmissionError(request.action === 'review'
        ? 'No se pudo completar el envío a revisión. Si los datos ya se guardaron, el reintento continuará sobre la misma campaña.'
        : 'No se pudo completar el guardado. Revisa los datos e intenta nuevamente.');
    } catch (failure) {
      setSubmissionError(getApiErrorMessage(failure, 'No se pudo completar el guardado. Intenta nuevamente.'));
    } finally {
      submissionPending.current = false;
      setSubmitting(false);
    }
    if (success) onCancel();
  };

  const handleConfirm = async () => {
    if (busy || submissionPending.current || !confirmAction) return;
    if (confirmAction === 'discard') {
      setConfirmAction(null);
      onCancel();
      return;
    }
    if (!pendingFormData || saveProgress) return;
    const request: SaveRequest = {
      action: confirmAction,
      dto: buildDto(pendingFormData),
      cover: coverFile || undefined,
      documents,
    };
    setConfirmAction(null);
    setPendingFormData(null);
    await submitRequest(request);
  };

  const inputClass = "w-full border-gray-200 border-[1.5px] rounded-xl px-4 py-3 text-[15px] outline-none transition-all bg-gray-50/50 focus:bg-white focus:border-[var(--brand-green)] focus:ring-4 focus:ring-green-500/10 placeholder:text-gray-400 font-medium";
  const controlClass = `${inputClass} h-12 min-w-0`;
  const labelTextClass = "relative text-[12px] font-black text-slate-500 tracking-wider ml-1";
  const labelClass = `${labelTextClass} mb-2 block`;
  const pairedLabelClass = `${labelTextClass} flex items-center gap-2 self-end pb-2`;
  const countedLabelClass = 'flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pb-2';
  const pairedRowClass = 'grid gap-x-6 gap-y-5 @min-[36rem]:gap-y-0';
  const pairedFieldClass = 'grid min-w-0 content-start @min-[36rem]:row-span-3 @min-[36rem]:grid-rows-subgrid';
  const panelClass = 'min-w-0 rounded-3xl border border-green-50 bg-slate-50/50 p-4 sm:p-6 lg:p-8';
  const sectionTitleClass = 'text-lg font-black tracking-tight text-[var(--neutral-900)]';
  const errorClass = "border-[var(--brand-wine-500)] focus:border-[var(--brand-wine-500)] focus:ring-red-500/10 bg-red-50 focus:bg-red-50";

  if (initialData && !isSupportedCampaignType(initialData.campaignType)) {
    return <div className="rounded-2xl border bg-white p-8 space-y-4"><p role="alert">{campaignTypeLabel(initialData.campaignType)}. Este registro se conserva para consulta y no puede editarse desde el formulario.</p><button type="button" onClick={onCancel}>Volver</button></div>;
  }

  return (
    <div className="bg-white rounded-[32px] p-4 sm:p-8 lg:p-10 shadow-xl shadow-gray-900/5 border border-green-50 animate-in fade-in zoom-in-95 duration-500 font-['Plus Jakarta Sans',sans-serif]">
      <div className="mb-10">
        <h2 className="text-2xl font-black text-[var(--neutral-900)] tracking-tight mb-2 leading-none">
          {initialData ? 'Actualizar campaña' : 'Lanzar nueva campaña'}
        </h2>
        <p className="text-[14px] font-medium text-slate-400">
          {initialData 
            ? 'Ajusta los detalles de tu propuesta para cumplir con los requisitos de revisión.' 
            : 'Completa los datos esenciales para presentar tu idea al mundo con solidez financiera.'}
        </p>
      </div>

      <AICampaignAssistant campaignContext={campaignContext} />

      {busy && <p role="status" aria-live="polite" className="sr-only">Guardando campaña...</p>}
      {displayedError && (
        <div ref={errorRef} role="alert" tabIndex={-1} className="bg-red-50 border border-red-100 text-[var(--brand-wine-500)] p-5 rounded-2xl text-[14px] font-bold mb-8 flex items-center gap-3 animate-in slide-in-from-top-2 duration-300">
           <AlertCircle size={20} strokeWidth={2.5} />
           {displayedError}
        </div>
      )}

      {saveProgress && <section aria-label="Estado de las subidas" className="mb-8 rounded-2xl border border-amber-200 bg-amber-50 p-6 space-y-4">
        <h3 className="font-bold text-gray-900">Datos de campaña guardados</h3>
        <p className="text-sm text-gray-700">La campaña ya existe. Los reintentos continúan sobre este mismo registro y conservan los archivos recibidos.</p>
        <ul className="space-y-3">
          {saveProgress.files.map(file => <li key={file.id} className="text-sm">
            <span className="font-semibold">{file.kind === 'cover' ? 'Portada: ' : 'Documento: '}{file.name}</span>
            <span className="ml-2">{file.status === 'uploaded' ? 'Recibido' : file.status === 'uploading' ? 'Subiendo...' : file.status === 'failed' ? 'No se pudo subir' : 'Pendiente'}</span>
            {file.error && <p className="mt-1 text-red-700">{file.error}</p>}
          </li>)}
        </ul>
        {retryRequest && <button type="button" disabled={busy} className="rounded-xl bg-[var(--brand-green)] px-5 py-3 font-bold text-white disabled:opacity-50" onClick={() => { void submitRequest(retryRequest); }}>
          {busy ? 'Completando guardado...' : !saveProgress.complete ? 'Reintentar subidas pendientes' : 'Reintentar envío a revisión'}
        </button>}
        <button type="button" disabled={busy} onClick={() => setConfirmAction('discard')} className="action-button text-gray-700 disabled:opacity-50">Cerrar y conservar campaña</button>
        <p className="text-xs text-gray-600">Los archivos pendientes se conservan mientras este editor permanezca abierto. Si lo cierras o recargas, tendrás que seleccionarlos nuevamente.</p>
      </section>}

      <form className="@container flex flex-col gap-5 sm:gap-8" onSubmit={event => { void handleSubmit(onSubmit)(event); }} aria-busy={busy} noValidate>
        <fieldset disabled={busy || Boolean(saveProgress)} className="contents">
        <section aria-label="Datos de la campaña" className={`${panelClass} space-y-5 sm:space-y-6`}>
          <h3 className={sectionTitleClass}>Datos de la campaña</h3>
          <div>
            <label htmlFor="campaign-type" className={labelClass}>Modalidad de campaña</label>
            <select id="campaign-type" {...register('campaignType')} disabled={busy} className={controlClass}>
              {SUPPORTED_CAMPAIGN_TYPES.map(type => <option key={type} value={type}>{campaignTypeLabel(type)}</option>)}
            </select>
            <p className="mt-2 text-sm text-gray-500">Los aportes utilizan saldo simulado. Ninguna modalidad ofrece participación accionaria.</p>
          </div>
          <div className={`${pairedRowClass} @min-[36rem]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]`}>
            <div className={pairedFieldClass}>
              <div className={countedLabelClass}>
                <label htmlFor="title" className={`${labelTextClass} flex items-center gap-2`}>Título de la campaña <span className="text-[var(--brand-wine-500)] font-bold">*</span><InfoHint alignToLabel text="Nombre principal de tu campaña. Debe ser claro y memorable." /></label>
                <span className={`text-[10px] font-bold ${titleVal.length > 200 ? 'text-red-500' : 'text-slate-400'}`}>
                  {titleVal.length}/200
                </span>
              </div>
              <input
                id="title"
                type="text"
                placeholder="E.g. Botellas de agua reusables del océano"
                className={`${controlClass} ${errors.title ? errorClass : ''}`}
                maxLength={200}
                {...register('title')}
              />
              {errors.title && <span className="text-[11px] font-bold text-[var(--brand-wine-500)] mt-2 ml-1">{errors.title.message}</span>}
            </div>

            <div className={pairedFieldClass}>
              <label htmlFor="goalAmount" className={pairedLabelClass}>Meta de recaudación (Bs) <span className="text-[var(--brand-wine-500)] font-bold">*</span><InfoHint alignToLabel text="Monto total que quieres alcanzar con la campaña." /></label>
              <Controller
                name="goalAmount"
                control={control}
                render={({ field }) => (
                  <input
                    {...field}
                    id="goalAmount"
                    type="text"
                    placeholder="1.000"
                    className={`${controlClass} ${errors.goalAmount ? errorClass : ''}`}
                    inputMode="decimal"
                    maxLength={20}
                    value={goalAmountInput}
                    onChange={(e) => {
                      const value = e.target.value;
                      const parsed = parseLocalizedNumber(value);
                      field.onChange(parsed ?? 0);
                      setGoalAmountInput(value);
                    }}
                    onBlur={field.onBlur}
                  />
                )}
              />
              {errors.goalAmount && <span className="text-[11px] font-bold text-[var(--brand-wine-500)] mt-2 ml-1">{String(errors.goalAmount.message)}</span>}
            </div>
          </div>

          <section aria-label="Categorías de la campaña" className="flex flex-col">
            <label className={`${labelClass} flex items-center gap-2`}>Etiquetas de categoría <span className="text-[var(--brand-wine-500)] font-bold">*</span><InfoHint alignToLabel text="Selecciona sectores relacionados al proyecto." /></label>
            <div className="flex flex-wrap gap-2 mt-2">
              {categoryResource.loading ? (
                <p role="status" className="text-sm text-slate-500">Cargando categorías...</p>
              ) : categoryResource.error != null ? (
                <RequestErrorNotice error={categoryResource.error} fallback="No se pudieron cargar las categorías. Intenta nuevamente." onRetry={categoryResource.retry} />
              ) : categories.length === 0 ? (
                <div className="text-sm text-slate-500">
                  <p role="status">No hay categorías disponibles en este momento.</p>
                  <RefreshButton label="Volver a consultar categorías" onClick={categoryResource.retry} refreshing={categoryResource.loading || categoryResource.refreshing} className="mt-2" />
                </div>
              ) : (
                categories.map(c => (
                  <label key={c.id} className="cursor-pointer flex items-center bg-gray-50 border border-gray-200 rounded-full px-4 py-2 hover:bg-green-50 hover:border-emerald-200 transition-colors">
                    <input
                      type="checkbox"
                      value={c.id}
                      className="hidden"
                      {...register('categoryIds')}
                    />
                    <span className={`text-[13px] font-bold ${selectedCategoryIds?.includes(c.id) ? 'text-emerald-700' : 'text-slate-600'}`}>
                      {selectedCategoryIds?.includes(c.id) ? '✓ ' : ''}{c.displayName}
                    </span>
                  </label>
                ))
              )}
            </div>
            {errors.categoryIds && <span className="text-[11px] font-bold text-[var(--brand-wine-500)] mt-2 ml-1">{errors.categoryIds.message}</span>}
          </section>

          <div className={`${pairedRowClass} @min-[36rem]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]`}>
            <div className={pairedFieldClass}>
              <div className={countedLabelClass}>
                <label htmlFor="shortDescription" className={`${labelTextClass} flex items-center gap-2`}>Eslogan / frase corta (opcional)<InfoHint alignToLabel text="Resumen breve para captar atención inmediata." /></label>
                <span className={`text-[10px] font-bold ${sloganVal.length > 1000 ? 'text-red-500' : 'text-slate-400'}`}>
                  {sloganVal.length}/1.000
                </span>
              </div>
              <input
                id="shortDescription"
                type="text"
                placeholder="Una frase impactante que defina tu proyecto"
                className={`${controlClass} ${errors.shortDescription ? errorClass : ''}`}
                maxLength={1000}
                {...register('shortDescription')}
              />
              {errors.shortDescription && <span className="text-[11px] font-bold text-[var(--brand-wine-500)] mt-2 ml-1">{errors.shortDescription.message}</span>}
            </div>

            <div className={pairedFieldClass}>
              <label htmlFor="endDate" className={pairedLabelClass}>Fecha de cierre (opcional)<InfoHint alignToLabel text="Fecha límite para recibir aportes, en la zona horaria de tu dispositivo." /></label>
              <input
                id="endDate"
                type="datetime-local"
                className={`${controlClass} ${errors.endDate ? errorClass : ''}`}
                min={toLocalDateTime(new Date())}
                {...register('endDate')}
              />
              {errors.endDate && <span className="text-[11px] font-bold text-[var(--brand-wine-500)] mt-2 ml-1">{String(errors.endDate.message)}</span>}
            </div>
          </div>
        </section>

        <section aria-label="Presentación del proyecto" className={`${panelClass} space-y-5 sm:space-y-6`}>
          <h3 className={sectionTitleClass}>Presentación del proyecto</h3>
          <div className="flex flex-col">
            <label htmlFor="videoUrl" className={`${labelClass} flex items-center gap-2`}>URL de video pitch (YouTube / TikTok - opcional)<InfoHint alignToLabel text="Enlace de video para presentar el proyecto." /></label>
            <input
              id="videoUrl"
              type="text"
              placeholder="Ej: https://www.youtube.com/watch?v=dQw4w9WgXcQ o https://www.tiktok.com/@usuario/video/123456789"
              className={`${inputClass} ${errors.videoUrl ? errorClass : ''}`}
              {...register('videoUrl')}
            />
            {errors.videoUrl ? (
              <span className="text-[11px] font-bold text-[var(--brand-wine-500)] mt-2 ml-1">{errors.videoUrl.message}</span>
            ) : (
              <span className="text-[11px] text-slate-400 mt-2 ml-1 leading-relaxed">
                Agrega un enlace para mostrar el pitch de tu proyecto en <strong>DonaTok</strong>. 
                Soporta videos estándar de YouTube, Shorts de YouTube y videos de TikTok. 
                <em> Usa la URL directa del navegador.</em>
              </span>
            )}
          </div>

          <div className="flex flex-col">
            <label className={`${labelClass} flex items-center gap-2`}>Imagen de portada <InfoHint alignToLabel text="Sube una imagen horizontal de buena calidad (JPG/PNG)." /></label>
            <div 
              className={`relative h-[200px] rounded-2xl border-2 border-dashed transition-all flex flex-col items-center justify-center overflow-hidden cursor-pointer ${coverPreview ? 'border-[var(--brand-green)] bg-green-50/10' : 'border-gray-200 hover:border-emerald-300 hover:bg-green-50/30'}`}
              onClick={() => document.getElementById('cover-upload')?.click()}
            >
              {coverPreview ? (
                <img src={coverPreview} className="w-full h-full object-cover" alt="Preview" />
              ) : (
                <div className="flex flex-col items-center text-slate-400">
                  <div className="w-12 h-12 bg-gray-50 rounded-full flex items-center justify-center mb-2">
                    <Save size={24} className="text-slate-300" />
                  </div>
                  <p className="text-[13px] font-bold">Seleccionar imagen de portada</p>
                  <p className="text-[11px]">Recomendado: 1200x600px (JPG, PNG)</p>
                </div>
              )}
              <input 
                id="cover-upload" 
                type="file" 
                accept="image/*" 
                className="hidden" 
                onChange={handleFileChange} 
              />
              {coverPreview && (
                <div className="absolute inset-0 bg-black/40 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center">
                   <span className="bg-white text-[var(--neutral-900)] px-4 py-2 rounded-lg text-[12px] font-black tracking-widest">Cambiar imagen</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col">
            <div className={countedLabelClass}>
              <label htmlFor="description" className={`${labelTextClass} flex items-center gap-2`}>{CAMPAIGN_PROPOSAL_LABEL} <span className="text-[var(--brand-wine-500)] font-bold">*</span><InfoHint alignToLabel text="Explica problema, solución y uso de fondos." /></label>
              <span className={`text-[10px] font-bold ${descVal.length > MAX_PROPOSAL_LENGTH ? 'text-red-500' : 'text-slate-400'}`}>
                {descVal.length}/100.000
              </span>
            </div>
            <div role="group" aria-label="Formato de la propuesta" className="mb-2 flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1">
              {([
                ['bold', 'Negrita'],
                ['heading', 'Subtítulo'],
                ['bullet', 'Lista con viñetas'],
              ] as const).map(([format, label]) => (
                <button key={format} type="button" onClick={() => applyProposalFormat(format)}
                  className="cursor-pointer rounded-lg px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-green-700">
                  {label}
                </button>
              ))}
              <button type="button" aria-controls={proposalPreviewId} aria-expanded={showProposalPreview}
                onClick={() => setShowProposalPreview(show => !show)}
                className="cursor-pointer rounded-lg px-3 py-2 text-xs font-bold text-[var(--brand-green)] hover:bg-green-50 focus-visible:outline-2 focus-visible:outline-green-700">
                {showProposalPreview ? 'Ocultar vista previa del formato' : 'Ver vista previa del formato'}
              </button>
            </div>
            <textarea
              id="description"
              placeholder="Cuenta tu historia, el origen de tu idea y cómo planeas usar el capital..."
              className={`${inputClass} resize-none overflow-hidden ${errors.description ? errorClass : ''}`}
              maxLength={MAX_PROPOSAL_LENGTH}
              {...register('description', { onChange: () => setProposalFormatError(false) })}
              ref={(e) => {
                register('description').ref(e);
                descriptionRef.current = e;
              }}
            />
            {proposalFormatError && <p role="status" className="mt-2 text-xs text-red-700">El formato supera el límite de 100.000 caracteres.</p>}
            {errors.description && <span className="text-[11px] font-bold text-[var(--brand-wine-500)] mt-2 ml-1">{errors.description.message}</span>}
            <div id={proposalPreviewId} hidden={!showProposalPreview} role="region" aria-label="Vista previa del formato" className="mt-3 rounded-xl border border-slate-200 p-4 text-sm leading-relaxed text-slate-700">
              {showProposalPreview && <CampaignProposal value={descVal || 'Escribe la propuesta para ver el formato aplicado.'} />}
            </div>
          </div>
        </section>

        <section aria-label={CAMPAIGN_REWARDS_LABEL} className={panelClass}>
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-8">
            <div>
              <h3 className={`${sectionTitleClass} mb-1`}>
                {CAMPAIGN_REWARDS_LABEL}
                {requiresRewards && <span aria-hidden="true" className="ml-2 text-[var(--brand-wine-500)]">*</span>}
              </h3>
              <p className="text-[13px] text-slate-500 font-medium">
                {requiresRewards ? 'Agrega al menos un nivel de recompensa.' : 'Puedes agregar niveles de recompensa de forma opcional.'}{' '}
                Los rangos se expresan como porcentaje de la meta.
              </p>
            </div>
            <button
              type="button"
              ref={addRewardButton}
              aria-describedby={showRewardsError ? rewardsErrorId : undefined}
              onClick={() => setShowRewardForm(true)}
              className="bg-white hover:bg-green-50 text-[var(--brand-green)] font-black px-6 py-2.5 rounded-xl border border-green-100 shadow-sm transition-all active:scale-95 flex items-center gap-2 text-[13px]"
            >
              Agregar nivel
            </button>
          </div>
          {showRewardsError && (
            <p id={rewardsErrorId} role="alert" className="mb-4 text-sm font-medium text-[var(--brand-wine-500)]">
              Agrega al menos una recompensa para guardar o enviar a revisión una campaña con recompensas.
            </p>
          )}

          {/* Rewards List */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {rewards.length === 0 ? (
                <div className="md:col-span-2 py-12 text-center border-2 border-dashed border-slate-200 rounded-2xl bg-white/50">
                  <p className="text-slate-400 font-medium text-[14px]">No has definido recompensas aún.</p>
                </div>
              ) : (
                rewards.map((r, idx) => (
                  <div key={idx} className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm flex justify-between items-start group">
                    <div>
                      <h4 className="font-black text-[var(--neutral-900)] text-[15px] mb-1">{r.title}</h4>
                      <p className="text-[12px] text-slate-500 font-medium mb-3 line-clamp-1">{r.description}</p>
                      <div className="flex gap-4">
                        <div className="text-[11px] font-black text-[var(--brand-green)] bg-green-50 px-2 py-1 rounded-md">
                          {r.minPercentage}% - {r.maxPercentage}%
                        </div>
                      </div>
                    </div>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => editRewardItem(idx)}
                        className="p-2 text-slate-300 hover:text-emerald-600 transition-colors"
                        title="Editar nivel"
                      >
                        <Edit2 size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeReward(idx)}
                        className="p-2 text-slate-300 hover:text-red-500 transition-colors"
                        title="Eliminar nivel"
                      >
                        <Trash2 size={18} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Reward Add Form (Modal/Overlay style) */}
            {showRewardForm && (
              <div className="fixed inset-0 bg-[var(--neutral-900)]/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                <div className="bg-white rounded-[32px] w-full max-w-md p-8 shadow-2xl animate-in zoom-in-95 duration-300">
                  <h4 className="text-xl font-black text-[var(--neutral-900)] mb-6 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-green-50 flex items-center justify-center">
                      {editingRewardIndex !== null ? <Edit2 size={20} className="text-[var(--brand-green)]" /> : <Plus size={20} className="text-[var(--brand-green)]" />}
                    </div>
                    {editingRewardIndex !== null ? 'Editar nivel' : 'Nuevo nivel'}
                  </h4>
                  
                  <div className="space-y-5">
                    <div>
                      <label className={`${labelClass} flex items-center gap-2`}>Título * <InfoHint alignToLabel text="Nombre del nivel de recompensa." /></label>
                      <input 
                        type="text" 
                        className={inputClass}
                        value={rewardData.title}
                        onChange={e => setRewardData({...rewardData, title: e.target.value})}
                        placeholder="Ej. Acceso anticipado"
                        maxLength={100}
                      />
                    </div>
                    <div>
                      <label className={`${labelClass} flex items-center gap-2`}>Descripción * <InfoHint alignToLabel text="Beneficios concretos que recibirá el donante." /></label>
                      <textarea 
                        className={`${inputClass} resize-none`}
                        rows={3}
                        value={rewardData.description}
                        onChange={e => setRewardData({...rewardData, description: e.target.value})}
                        placeholder="Qué incluye este beneficio..."
                        maxLength={500}
                      />
                    </div>
                    <div className={`${pairedRowClass} @min-[36rem]:grid-cols-2`}>
                      <div className={pairedFieldClass}>
                        <label htmlFor="reward-min-percentage" className={pairedLabelClass}>Porcentaje mínimo (%) * <InfoHint alignToLabel text="Aporte mínimo para desbloquear este nivel." /></label>
                        <input 
                          id="reward-min-percentage"
                          type="number" 
                          className={controlClass}
                          value={rewardData.minPercentage}
                          onChange={e => {
                            setRewardData({...rewardData, minPercentage: Number(e.target.value)});
                          }}
                          placeholder="0"
                          min="0"
                          max="100"
                        />
                      </div>
                      <div className={pairedFieldClass}>
                        <label htmlFor="reward-max-percentage" className={pairedLabelClass}>Porcentaje máximo (%) * <InfoHint alignToLabel text="Tope de aporte para este nivel." /></label>
                        <input 
                          id="reward-max-percentage"
                          type="number" 
                          className={controlClass}
                          value={rewardData.maxPercentage}
                          onChange={e => {
                            setRewardData({...rewardData, maxPercentage: Number(e.target.value)});
                          }}
                          placeholder="100"
                          min="0"
                          max="100"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-3 mt-8">
                    <button
                      type="button"
                      onClick={() => {
                        setShowRewardForm(false);
                        setEditingRewardIndex(null);
                        setRewardData({ title: '', description: '', minPercentage: 0, maxPercentage: 10 });
                      }}
                      className="flex-1 px-6 py-3 rounded-xl bg-slate-100 text-slate-600 font-bold text-[14px] active:scale-95 transition-all"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={addReward}
                      className="flex-1 px-6 py-3 rounded-xl bg-[var(--brand-green)] text-white font-black text-[14px] active:scale-95 transition-all"
                    >
                      {editingRewardIndex !== null ? 'Guardar cambios' : 'Agregar'}
                    </button>
                  </div>
                </div>
              </div>
            )}
        </section>

        <section aria-label="Documentación de respaldo" className={panelClass}>
          <div className="mb-6">
            <h3 className={`${sectionTitleClass} mb-1 flex items-center gap-2`}>
              Documentación de respaldo <span className="text-[var(--brand-wine-500)] font-bold">*</span>
            </h3>
            <p className="text-[13px] text-slate-500 font-medium">
              Sube los documentos que certifican la veracidad de tu campaña (ej. cotizaciones, permisos, actas).
            </p>
            <p id={documentFieldId + '-help'} className="mt-2 text-sm text-slate-600">
              Selecciona un archivo, escribe su justificación y pulsa Añadir documento. Comprueba que aparezca en Documentos nuevos antes de guardar.
            </p>
            {docError && (
              <p id={documentFieldId + '-error'} role="alert" className="text-[12px] font-bold text-[var(--brand-wine-500)] mt-2 flex items-center gap-1">
                <AlertCircle size={13} /> {docError}
              </p>
            )}
          </div>

          {campaignId && <section aria-label="Documentos guardados" className="space-y-4 mb-6">
            <h4 className="font-bold text-sm text-[var(--neutral-900)]">Documentos guardados</h4>
            {savedDocuments.loading ? (
              <p role="status" className="text-sm text-slate-500">Cargando documentos guardados...</p>
            ) : savedDocuments.error ? (
              <div role="alert" className="rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">
                <p>No se pudieron cargar los documentos guardados. Reintenta la consulta para continuar.</p>
                <button type="button" disabled={busy || Boolean(saveProgress)} onClick={savedDocuments.retry} className="action-button mt-2 font-bold">Reintentar carga de documentos</button>
              </div>
            ) : <>
              {existingDocuments.length === 0 ? <p className="text-sm text-slate-500">Esta campaña no tiene documentos guardados.</p> : (
                <ul className="space-y-3">
                  {existingDocuments.map(doc => <li key={doc.id} className="bg-white p-4 rounded-xl border border-slate-200 text-sm space-y-2">
                    <p className="font-bold break-words">{doc.original_name}</p>
                    {doc.justification && <p className="text-slate-600 whitespace-pre-wrap break-words">{doc.justification}</p>}
                    <p className="font-semibold">{doc.status === 'approved' ? 'Aprobado' : doc.status === 'pending' ? 'Pendiente de revisión' : doc.status === 'rejected' ? 'Rechazado' : 'Estado no reconocido'}</p>
                    {doc.reviewer_notes && <p className="text-slate-600 whitespace-pre-wrap break-words">Observaciones: {doc.reviewer_notes}</p>}
                    <a href={doc.file_url} target="_blank" rel="noopener noreferrer" className="inline-block font-bold text-[var(--brand-green-700)] underline">Abrir documento</a>
                  </li>)}
                </ul>
              )}
              <RefreshButton label="Actualizar documentos guardados" onClick={savedDocuments.retry} disabled={busy || Boolean(saveProgress)} refreshing={savedDocuments.loading || savedDocuments.refreshing} />
              <p className="text-xs text-slate-500">Los documentos pendientes de revisión y aprobados cuentan como respaldo. Los rechazados se conservan para consulta y no cuentan como respaldo. Puedes actualizar esta lista para renovar los enlaces de descarga.</p>
            </>}
          </section>}

          <div className="space-y-4 mb-6" role="region" aria-label="Documentos nuevos">
            <h4 className="font-bold text-sm text-[var(--neutral-900)]">Documentos nuevos</h4>
            {documents.length === 0 ? (
              <p className="text-[13px] text-slate-500">No hay documentos nuevos seleccionados. Pulsa Añadir documento después de completar el archivo y la justificación.</p>
            ) : (
              documents.map((doc, idx) => (
                <div key={idx} className="flex justify-between items-center bg-white p-4 rounded-xl border border-slate-200">
                  <div>
                    <p className="font-bold text-[14px]">{doc.file.name}</p>
                    <p className="text-[12px] text-slate-500">{doc.justification}</p>
                    <p role="status" className="text-sm font-semibold text-green-800">Añadido. Se subirá al guardar la campaña.</p>
                  </div>
                  <button type="button" aria-label={`Quitar documento nuevo ${doc.file.name}`} onClick={() => removeDocument(idx)} className="text-red-500 hover:bg-red-50 p-2 rounded-lg">
                    <Trash2 size={16} />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200">
            {(docFile || pendingDocumentAction) && <div ref={documentNoticeRef} tabIndex={-1} className="mb-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-950">
              {docFile && <p role="status"><strong>{docFile.name}</strong> está pendiente de añadir a Documentos nuevos.</p>}
              {pendingDocumentAction && (
                <button type="button" disabled={busy || documentsUnavailable}
                  onClick={event => { void handleSubmit(data => requestAction(pendingDocumentAction, data, true))(event); }}
                  className="mt-3 rounded-lg bg-green-800 px-4 py-2 font-semibold text-white disabled:opacity-50">
                  Añadir documento y continuar
                </button>
              )}
            </div>}
            <div className={`${pairedRowClass} @min-[36rem]:grid-cols-2`}>
              <div className={pairedFieldClass}>
                <label htmlFor={documentFieldId + '-file'} className={pairedLabelClass}>Archivo * <InfoHint alignToLabel text="Documento de respaldo: permisos, cotizaciones, evidencias, etc." /></label>
                <input
                  id={documentFieldId + '-file'}
                  ref={documentFileRef}
                  aria-describedby={documentFieldId + '-help' + (docError ? ' ' + documentFieldId + '-error' : '')}
                  type="file"
                  className={controlClass}
                  onChange={e => {
                    documentAdditionPending.current = false;
                    setDocFile(e.target.files?.[0] || null);
                  }}
                />
              </div>
              <div className={pairedFieldClass}>
                <label htmlFor={documentFieldId + '-justification'} className={pairedLabelClass}>Justificación * <InfoHint alignToLabel text="Describe por qué este documento valida tu campaña." /></label>
                <input
                  id={documentFieldId + '-justification'}
                  ref={documentJustificationRef}
                  aria-describedby={documentFieldId + '-help' + (docError ? ' ' + documentFieldId + '-error' : '')}
                  type="text"
                  placeholder="Ej. Cotización oficial del proveedor"
                  className={controlClass}
                  value={docJustification}
                  onChange={e => setDocJustification(e.target.value)}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleAddDocument}
              className="mt-4 bg-green-800 hover:bg-green-900 text-white font-bold px-4 py-2 rounded-lg text-[13px] transition-colors"
            >
              Añadir documento
            </button>
          </div>
        </section>

        <section aria-label="Plan de fondos" tabIndex={-1} ref={disbursementSection} className={`${panelClass} space-y-4`}>
          <h3 className={sectionTitleClass}>Plan de fondos por hitos</h3>
          {disbursementError && <p role="alert" className="text-sm text-[var(--brand-wine-500)]">{disbursementError}</p>}
          <DisbursementPlanFields items={disbursementPlan} setItems={items => { setDisbursementPlan(items); setDisbursementError(''); }} />
        </section>

        {!saveProgress && <div className="flex flex-col md:flex-row justify-end items-center gap-4 mt-8 pt-8 border-t border-green-50">
          <button
            type="button"
            className="w-full md:w-auto bg-slate-50 hover:bg-red-50 text-slate-500 hover:text-[var(--brand-wine-500)] font-bold px-8 py-3.5 rounded-xl transition-all border-none active:scale-95 cursor-pointer text-[14px] flex items-center justify-center gap-2"
            onClick={() => setConfirmAction('discard')}
            disabled={busy}
          >
            Descartar
          </button>
          <button
            type="submit"
            disabled={busy || documentsUnavailable}
            className="w-full md:w-auto bg-white hover:bg-slate-100 text-[var(--neutral-900)] font-black px-8 py-3.5 rounded-xl transition-all active:scale-95 border border-slate-200 cursor-pointer text-[14px] flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {busy ? (<>
                Guardando...
              </>) : (<>
                Guardar borrador
              </>)}
          </button>
          {onSubmitForReview && (
            <button
              type="button"
              disabled={busy || documentsUnavailable}
              className="w-full md:w-auto bg-[var(--brand-green)] hover:bg-[var(--neutral-900)] text-white font-black px-8 py-3.5 rounded-xl transition-all active:scale-95 shadow-lg shadow-green-500/20 border-none cursor-pointer text-[14px] flex items-center justify-center gap-2 disabled:opacity-50"
              onClick={event => { void handleSubmit(data => requestAction('review', data))(event); }}
            >
              {busy ? (<>
                  Enviando...
                </>) : (<>
                  Enviar a revisión
                </>)}
            </button>
          )}
        </div>}
        </fieldset>
      </form>

      {/* Confirmation Dialog */}
      {confirmAction && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setConfirmAction(null)} />
          <div className="relative bg-white rounded-2xl shadow-2xl p-8 max-w-sm w-full animate-in fade-in zoom-in-95 duration-200">
            {confirmAction === 'discard' && (
              <>
                <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center mb-4">
                  <X size={24} className="text-[var(--brand-wine-500)]" />
                </div>
                <h3 className="text-lg font-black text-[var(--neutral-900)] mb-2">{saveProgress ? '¿Cerrar el editor?' : '¿Descartar cambios?'}</h3>
                <p className="text-[14px] text-slate-500 mb-6">{saveProgress ? 'La campaña y los archivos recibidos se conservarán. Las subidas pendientes no se completarán al cerrar; tendrás que seleccionar esos archivos nuevamente.' : 'Se perderán todos los datos ingresados. Esta acción no se puede deshacer.'}</p>
              </>
            )}
            {confirmAction === 'draft' && (
              <>
                <div className="w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center mb-4">
                  <Save size={24} className="text-slate-600" />
                </div>
                <h3 className="text-lg font-black text-[var(--neutral-900)] mb-2">¿Guardar como borrador?</h3>
                <p className="text-[14px] text-slate-500 mb-6">La campaña quedará guardada como borrador. Podrás editarla y enviarla a revisión más adelante.</p>
              </>
            )}
            {confirmAction === 'review' && (
              <>
                <div className="w-12 h-12 bg-green-100 rounded-full flex items-center justify-center mb-4">
                  <Send size={24} className="text-[var(--brand-green)]" />
                </div>
                <h3 className="text-lg font-black text-[var(--neutral-900)] mb-2">¿Enviar a revisión?</h3>
                <p className="text-[14px] text-slate-500 mb-6">Se guardará la campaña y se enviará al equipo de revisión. Recibirás una notificación con el resultado.</p>
              </>
            )}
            <div className="flex gap-3">
              <button
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-3 rounded-xl text-[14px] transition-colors border-none cursor-pointer"
                onClick={() => setConfirmAction(null)}
              >
                Cancelar
              </button>
              <button
                className={`flex-1 font-black py-3 rounded-xl text-[14px] transition-colors border-none cursor-pointer text-white ${
                  confirmAction === 'discard'
                    ? 'bg-[var(--brand-wine-500)] hover:bg-red-800'
                    : confirmAction === 'review'
                    ? 'bg-[var(--brand-green)] hover:bg-[var(--neutral-900)]'
                    : 'bg-[var(--neutral-900)] hover:bg-slate-700'
                }`}
                onClick={handleConfirm}
              >
                {confirmAction === 'discard' ? saveProgress ? 'Sí, cerrar' : 'Sí, descartar' : confirmAction === 'review' ? 'Sí, enviar' : 'Sí, guardar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
