import { useAsyncResource } from './useAsyncResource.ts';
import { useState, useCallback, useEffect, useRef } from 'react';
import {
  getAllMyCampaigns,
  createCampaign,
  updateCampaign as updateCampaignApi,
  submitCampaignForReview,
  publishCampaign as publishCampaignApi,
  uploadCampaignImage as uploadCampaignImageApi,
  deleteCampaign as deleteCampaignApi,
  finalizeCampaign as finalizeCampaignApi,
    returnCampaignToDraft as returnCampaignToDraftApi,
  uploadCampaignDocument as uploadCampaignDocumentApi,
} from '../api/campaign.api';
import type {
  EntrepreneurCampaign,
  CreateCampaignDto,
  QueryCampaignsDto,
} from '../types/campaign.types';
import { getApiErrorMessage } from '../utils/apiError';
import { CampaignUploadSession } from '../utils/campaignUploads.ts';
import type { CampaignDocumentUpload, CampaignUploadProgress } from '../utils/campaignUploads.ts';

const DEFAULT_QUERY: QueryCampaignsDto = {
    page: 1,
    limit: 12,
    sortBy: 'created_at',
    sortOrder: 'DESC',
    filterPreset: 'all',
};

export function useCampaigns() {
    const [query, setQuery] = useState<QueryCampaignsDto>(DEFAULT_QUERY);
    const [error, setError] = useState<string | null>(null);
    const [adding, setAdding] = useState(false);
    const [addError, setAddError] = useState<string | null>(null);
    const saveInFlight = useRef(false);
    const transitionInFlight = useRef(false);
    const coverInFlight = useRef(false);
    const uploadSession = useRef<{ key: string; session: CampaignUploadSession } | null>(null);
    const saveMounted = useRef(false);
    const [saveProgress, setSaveProgress] = useState<CampaignUploadProgress | null>(null);
    const resetSaveState = useCallback(() => {
        if (saveInFlight.current) return;
        uploadSession.current = null;
        setSaveProgress(null);
        setAddError(null);
    }, []);
    useEffect(() => {
        saveMounted.current = true;
        return () => {
            saveMounted.current = false;
            uploadSession.current?.session.cancel();
        };
    }, []);
    const [actionCampaignId, setActionCampaignId] = useState<string | null>(null);

    const load = useCallback(() => getAllMyCampaigns(query), [query]);
    const resource = useAsyncResource(load);
    const campaigns = resource.data?.data ?? [];
    const meta = resource.data?.meta ?? null;
    const loading = resource.loading;
    const setCampaigns = (
        update:
            | EntrepreneurCampaign[]
            | ((previous: EntrepreneurCampaign[]) => EntrepreneurCampaign[]),
    ) =>
        resource.setData((previous) => ({
            data: typeof update === 'function' ? update(previous?.data ?? []) : update,
            meta: previous?.meta ?? {
                totalItems: 0,
                itemCount: 0,
                itemsPerPage: query.limit ?? 12,
                totalPages: 1,
                currentPage: query.page ?? 1,
            },
        }));
    const updateQuery = useCallback((patch: Partial<QueryCampaignsDto>) => {
        setQuery((prev) => {
            const next: QueryCampaignsDto = { ...prev, ...patch };
            if (patch.filterPreset !== undefined) {
                delete next.status;
            }
            if (patch.status !== undefined) {
                delete next.filterPreset;
            }
            return next;
        });
    }, []);

    const fetchCampaigns = resource.retry;

    const saveCampaign = async (
        campaignId: string | null,
        dto: Partial<CreateCampaignDto>,
        coverFile?: File,
        documents?: CampaignDocumentUpload[],
    ): Promise<string | null> => {
        if (saveInFlight.current) return null;
        saveInFlight.current = true;
        setAdding(true);
        setAddError(null);
        try {
            const key = campaignId ? 'edit:' + campaignId : 'create';
            let current = uploadSession.current;
            if (current && current.key !== key) {
                throw new Error('Cierra el editor anterior antes de guardar otra campaña.');
            }
            if (!current) {
                const saved = campaignId
                    ? await updateCampaignApi(campaignId, dto)
                    : await createCampaign(dto as CreateCampaignDto);
                if (!saveMounted.current) return null;
                current = { key, session: new CampaignUploadSession(saved.id, coverFile, documents) };
                uploadSession.current = current;
                setSaveProgress(current.session.progress);
            }
            await current.session.upload(
                { cover: uploadCampaignImageApi, document: uploadCampaignDocumentApi },
                progress => {
                    if (saveMounted.current) setSaveProgress(progress);
                },
            );
            if (!saveMounted.current) return null;
            // A list refresh is not another write and must not turn a saved record into a failure.
            if (!campaignId) {
                setQuery({ ...DEFAULT_QUERY });
                resource.retry();
            } else {
                await resource.refetch();
            }
            return current.session.progress.complete ? current.session.campaignId : null;
        } catch (failure) {
            if (saveMounted.current) {
                setAddError(getApiErrorMessage(failure, 'No se pudo guardar la campaña. Intenta nuevamente.'));
            }
            return null;
        } finally {
            saveInFlight.current = false;
            if (saveMounted.current) setAdding(false);
        }
    };

    const addCampaign = (dto: CreateCampaignDto, coverFile?: File, documents?: CampaignDocumentUpload[]) =>
        saveCampaign(null, dto, coverFile, documents);

    const updateCampaign = async (campaignId: string, dto: Partial<CreateCampaignDto>, coverFile?: File, documents?: CampaignDocumentUpload[]) =>
        (await saveCampaign(campaignId, dto, coverFile, documents)) !== null;

    const submitForReview = async (campaignId: string): Promise<boolean> => {
        try {
            setError(null);
            setActionCampaignId(campaignId);
            const confirmed = await submitCampaignForReview(campaignId);
            setCampaigns(previous => previous.map(campaign =>
                campaign.id === campaignId ? confirmed : campaign,
            ));
            await resource.refetch();
            return true;
        } catch (err: unknown) {
            console.error(err);
            setError(getApiErrorMessage(err, 'No se pudo enviar a revisión'));
            return false;
        } finally {
            setActionCampaignId(null);
        }
    };

    const publishCampaign = async (campaignId: string): Promise<boolean> => {
        try {
            setError(null);
            setActionCampaignId(campaignId);
            const confirmed = await publishCampaignApi(campaignId);
            setCampaigns(previous => previous.map(campaign =>
                campaign.id === campaignId ? confirmed : campaign,
            ));
            await resource.refetch();
            return true;
        } catch (err: unknown) {
            console.error(err);
            setError(getApiErrorMessage(err, 'No se pudo publicar'));
            return false;
        } finally {
            setActionCampaignId(null);
        }
    };

    const uploadCampaignImage = async (campaignId: string, file: File): Promise<EntrepreneurCampaign | null> => {
        if (coverInFlight.current) return null;
        coverInFlight.current = true;
        try {
            setError(null);
            setActionCampaignId(campaignId);
            const confirmed = await uploadCampaignImageApi(campaignId, file);
            if (!saveMounted.current) return null;
            setCampaigns(previous => previous.map(campaign => campaign.id === campaignId ? confirmed : campaign));
            // The write is already confirmed. Refresh failures have their own retry path.
            void resource.refetch();
            return confirmed;
        } catch (err: unknown) {
            console.error(err);
            if (saveMounted.current) setError(getApiErrorMessage(err, 'Error al subir la imagen'));
            return null;
        } finally {
            coverInFlight.current = false;
            if (saveMounted.current) setActionCampaignId(null);
        }
    };

    const deleteCampaign = async (campaignId: string): Promise<boolean> => {
        try {
            setError(null);
            setActionCampaignId(campaignId);
            await deleteCampaignApi(campaignId);
            setCampaigns((prev) => prev.filter((c) => c.id !== campaignId));
            return true;
        } catch (err: unknown) {
            console.error(err);
            setError(getApiErrorMessage(err, 'No se pudo eliminar la campaña'));
            return false;
        } finally {
            setActionCampaignId(null);
        }
    };

    const finalizeCampaign = async (campaignId: string): Promise<boolean> => {
        if (transitionInFlight.current) return false;
        transitionInFlight.current = true;
        try {
            setError(null);
            setActionCampaignId(campaignId);
            const confirmed = await finalizeCampaignApi(campaignId);
            setCampaigns(previous => previous.map(campaign => campaign.id === campaignId ? confirmed : campaign));
            await resource.refetch();
            return true;
        } catch (err: unknown) {
            console.error(err);
            setError(getApiErrorMessage(err, 'No se pudo finalizar la campaña'));
            return false;
        } finally {
            transitionInFlight.current = false;
            setActionCampaignId(null);
        }
    };

    const returnToDraft = async (campaignId: string): Promise<boolean> => {
        if (transitionInFlight.current) return false;
        if (!window.confirm('¿Devolver esta campaña a borrador? Podrás corregirla y deberás enviarla nuevamente a revisión.')) return false;
        transitionInFlight.current = true;
        try {
            setError(null);
            setActionCampaignId(campaignId);
            const confirmed = await returnCampaignToDraftApi(campaignId);
            setCampaigns(previous => previous.map(campaign => campaign.id === campaignId ? confirmed : campaign));
            await resource.refetch();
            return true;
        } catch (err: unknown) {
            setError(getApiErrorMessage(err, 'No se pudo devolver la campaña a borrador'));
            return false;
        } finally {
            transitionInFlight.current = false;
            setActionCampaignId(null);
        }
    };

    return {
        campaigns,
        meta,
        query,
        updateQuery,
        loading,
        error:
            error ??
            (resource.error && resource.data === null
                ? getApiErrorMessage(resource.error, 'Error al obtener campañas')
                : null),
        setError,
        loadError: resource.data === null ? resource.error : null,
        refreshError: resource.data !== null ? resource.error : null,
        refreshing: resource.refreshing,
        refreshCampaigns: resource.refetch,
        adding,
        addError,
        resetSaveState,
        saveProgress,
        fetchCampaigns,
        addCampaign,
        updateCampaign,
        submitForReview,
        publishCampaign,
        uploadCampaignImage,
        deleteCampaign,
        finalizeCampaign,
        returnToDraft,
        actionCampaignId,
    };
}
