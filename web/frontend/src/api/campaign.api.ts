import type {
  CampaignDocument,
  FundingPlanItem,
  CreateFundingPlanItemDto,
  FinancialLedgerResponse,
  CampaignFinancialMovement,
  CreateFinancialMovementDto,
  CampaignMilestone,
  CreateCampaignMilestoneDto,
  UpdateCampaignMilestoneDto,
} from '../types/campaign.types';
import type { CampaignUpdate, CampaignAttachment } from '../types/campaign-content.types';
import axios from 'axios';
import type {
  EntrepreneurCampaign,
  CreateCampaignDto,
  QueryCampaignsDto,
  PaginatedResponse,
  CampaignFinancialProgress,
  CampaignInvestor,
  RewardTier,
  CreateRewardTierDto,
  UpdateRewardTierDto,
  RewardClaim,
} from '../types/campaign.types';
import type { CampaignHistoryItem, FinancialMovementHistoryEntry } from '../types/admin.types';
import { collectCampaignPages } from '../utils/campaignPages';

interface ApiSuccessResponse<T> {
  statusCode: number;
  message: string;
  data: T;
  timestamp: string;
  path: string;
}

const api = axios.create({
  baseURL: '/api/v1',
  headers: { 'Content-Type': 'application/json' },
});

export interface CampaignWithdrawalSummary {
  currency: string;
  raisedCents: number;
  availableCents: number;
  reservedCents: number;
  eligible: boolean;
  readyToFinalize: boolean;
  withdrawals: { id: string; amountCents: number; currency: string; createdAt: string }[];
}

type DisbursementExpense = { id: string; concept: string; amount: number; currency: string; receiptUrl: string };

export interface CampaignDisbursementContext {
  currency: string;
  canRequest: boolean;
  nextStageId: string | null;
  previousIncomplete: boolean;
  expenses: DisbursementExpense[];
  stages: {
    id: string;
    title: string;
    description: string;
    disbursementCents: number;
    disbursementEvidence: string;
    disbursementOrder: number;
    request: { status: 'pending' | 'approved' | 'rejected'; revision: number; evidence: string | null; reviewNotes: string | null; expenseId: string | null } | null;
    receipt: Omit<DisbursementExpense, 'id'> | null;
  }[];
}

export async function getCampaignDisbursements(campaignId: string, admin: boolean) {
  const base = admin ? '/admin' : '/entrepreneurs/me';
  const { data } = await api.get<ApiSuccessResponse<CampaignDisbursementContext>>(`${base}/campaigns/${campaignId}/disbursements`);
  return data.data;
}

export async function requestCampaignDisbursement(campaignId: string, milestoneId: string, evidence: string, expenseId: string) {
  await api.post(`/entrepreneurs/me/campaigns/${campaignId}/disbursements/${milestoneId}`, { evidence: evidence || null, expenseId: expenseId || null });
}

export async function reviewCampaignDisbursement(campaignId: string, milestoneId: string, decision: 'approve' | 'reject', revision: number, notes: string) {
  await api.patch(`/admin/campaigns/${campaignId}/disbursements/${milestoneId}`, { decision, revision, notes: notes || null });
}

export async function getCampaignWithdrawals(campaignId: string) {
  const { data } = await api.get<ApiSuccessResponse<CampaignWithdrawalSummary>>(
    `/entrepreneurs/me/campaigns/${campaignId}/withdrawals`,
  );
  return data.data;
}

export async function withdrawCampaignFunds(campaignId: string, request: { requestId: string; amountCents: number }) {
  const { data } = await api.post<ApiSuccessResponse<CampaignWithdrawalSummary>>(
    `/entrepreneurs/me/campaigns/${campaignId}/withdrawals`, request,
  );
  return data.data;
}

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

function buildCampaignQueryParams(query?: QueryCampaignsDto): Record<string, string | number> | undefined {
  if (!query) return undefined;
  const params: Record<string, string | number> = {};
  (Object.entries(query) as [keyof QueryCampaignsDto, unknown][]).forEach(([key, value]) => {
    if (value === undefined || value === '' || value === null) return;
    params[key as string] = value as string | number;
  });
  return Object.keys(params).length ? params : undefined;
}

export async function getMyCampaigns(
  query?: QueryCampaignsDto,
): Promise<PaginatedResponse<EntrepreneurCampaign>> {
  const { data } = await api.get<ApiSuccessResponse<PaginatedResponse<EntrepreneurCampaign>>>(
    '/entrepreneurs/me/campaigns',
    { params: buildCampaignQueryParams(query), timeout: 15000 },
  );
  return data.data;
}

export async function getAllMyCampaigns(query?: QueryCampaignsDto): Promise<PaginatedResponse<EntrepreneurCampaign>> {
  return collectCampaignPages(page => getMyCampaigns({ ...query, page, limit: 100 }));
}

export async function getMyCampaignById(
  id: string,
): Promise<EntrepreneurCampaign> {
  const { data } = await api.get<ApiSuccessResponse<EntrepreneurCampaign>>(
    `/entrepreneurs/me/campaigns/${id}`,
  );
  return data.data;
}

export async function createCampaign(
  dto: CreateCampaignDto,
): Promise<EntrepreneurCampaign> {
  const { data } = await api.post<ApiSuccessResponse<EntrepreneurCampaign>>(
    '/entrepreneurs/me/campaigns',
    dto,
  );
  return data.data;
}

export async function updateCampaign(
  campaignId: string,
  dto: Partial<CreateCampaignDto>,
): Promise<EntrepreneurCampaign> {
  const { data } = await api.patch<ApiSuccessResponse<EntrepreneurCampaign>>(
    `/entrepreneurs/me/campaigns/${campaignId}`,
    dto,
  );
  return data.data;
}

export async function submitCampaignForReview(
  campaignId: string,
): Promise<EntrepreneurCampaign> {
  const { data } = await api.post<ApiSuccessResponse<EntrepreneurCampaign>>(
    `/entrepreneurs/me/campaigns/${campaignId}/submit-for-review`,
  );
  return data.data;
}

export async function publishCampaign(
  campaignId: string,
): Promise<EntrepreneurCampaign> {
  const { data } = await api.post<ApiSuccessResponse<EntrepreneurCampaign>>(
    `/entrepreneurs/me/campaigns/${campaignId}/publish`,
  );
  return data.data;
}

export async function returnCampaignToDraft(campaignId: string): Promise<EntrepreneurCampaign> {
  const { data } = await api.post<ApiSuccessResponse<EntrepreneurCampaign>>(
    `/entrepreneurs/me/campaigns/${campaignId}/return-to-draft`,
  );
  return data.data;
}

export async function getCampaignFinancialProgress(
  campaignId: string,
): Promise<CampaignFinancialProgress> {
  const { data } = await api.get<ApiSuccessResponse<CampaignFinancialProgress>>(
    `/entrepreneurs/me/campaigns/${campaignId}/financial-progress`,
  );
  return data.data;
}

export async function getPublicCampaignFinancialProgress(
  campaignId: string,
): Promise<CampaignFinancialProgress> {
  const { data } = await api.get<ApiSuccessResponse<CampaignFinancialProgress>>(
    `/campaigns/public/${campaignId}/financial-progress`,
  );
  return data.data;
}

export async function uploadCampaignImage(
  campaignId: string,
  file: File,
  signal?: AbortSignal,
): Promise<EntrepreneurCampaign> {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await api.post<ApiSuccessResponse<EntrepreneurCampaign>>(
    `/entrepreneurs/me/campaigns/${campaignId}/cover`,
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' }, signal, timeout: 60000 },
  );
  return data.data;
}

export async function getCampaignHistory(
  campaignId: string,
): Promise<CampaignHistoryItem[]> {
  const { data } = await api.get<ApiSuccessResponse<CampaignHistoryItem[]>>(
    `/entrepreneurs/me/campaigns/${campaignId}/history`,
  );
  return data.data;
}

export async function getCampaignInvestors(
  campaignId: string,
  page: number = 1,
  limit: number = 20,
): Promise<PaginatedResponse<CampaignInvestor>> {
  const { data } = await api.get<ApiSuccessResponse<PaginatedResponse<CampaignInvestor>>>(
    `/entrepreneurs/me/campaigns/${campaignId}/investors`,
    { params: { page, limit } },
  );
  return data.data;
}

export async function getRewardTiers(
  campaignId: string,
): Promise<RewardTier[]> {
  const { data } = await api.get<ApiSuccessResponse<RewardTier[]>>(
    `/campaigns/${campaignId}/rewards/all`,
  );
  return data.data;
}

export async function createRewardTier(
  campaignId: string,
  dto: CreateRewardTierDto,
): Promise<RewardTier> {
  const { data } = await api.post<ApiSuccessResponse<RewardTier>>(
    `/campaigns/${campaignId}/rewards`,
    dto,
  );
  return data.data;
}

export async function updateRewardTier(
  campaignId: string,
  rewardId: string,
  dto: UpdateRewardTierDto,
): Promise<RewardTier> {
  const { data } = await api.patch<ApiSuccessResponse<RewardTier>>(
    `/campaigns/${campaignId}/rewards/${rewardId}`,
    dto,
  );
  return data.data;
}

export async function deleteRewardTier(
  campaignId: string,
  rewardId: string,
): Promise<void> {
  await api.delete(`/campaigns/${campaignId}/rewards/${rewardId}`);
}

export async function getRewardClaims(
  campaignId: string,
): Promise<RewardClaim[]> {
  const { data } = await api.get<ApiSuccessResponse<RewardClaim[]>>(
    `/campaigns/${campaignId}/rewards/claims`,
  );
  return data.data;
}

export async function updateRewardClaim(
  campaignId: string,
  claimId: string,
  dto: { status?: string; trackingNumber?: string | null; trackingUrl?: string | null; notes?: string },
): Promise<{ id: string; status: string; allowedStatuses: string[]; trackingNumber: string | null; trackingUrl: string | null }> {
  const { data } = await api.patch<ApiSuccessResponse<{ id: string; status: string; allowedStatuses: string[]; trackingNumber: string | null; trackingUrl: string | null }>>(
    `/campaigns/${campaignId}/rewards/claims/${claimId}`,
    dto,
  );
  return data.data;
}

export async function resolveRewardClaimIncident(
  campaignId: string,
  claimId: string,
  incidentId: string,
  resolution: string,
): Promise<{ incident: NonNullable<RewardClaim['incidents']>[number]; claim_status: string; allowed_statuses: string[] }> {
  const { data } = await api.patch<ApiSuccessResponse<{ incident: NonNullable<RewardClaim['incidents']>[number]; claim_status: string; allowed_statuses: string[] }>>(
    `/campaigns/${campaignId}/rewards/claims/${claimId}/incidents/${incidentId}`,
    { resolution },
  );
  return data.data;
}

export async function deleteCampaign(campaignId: string): Promise<void> {
  await api.delete(`/entrepreneurs/me/campaigns/${campaignId}`);
}

export async function finalizeCampaign(campaignId: string): Promise<EntrepreneurCampaign> {
  const { data } = await api.post<ApiSuccessResponse<EntrepreneurCampaign>>(
    `/entrepreneurs/me/campaigns/${campaignId}/finalize`
  );
  return data.data;
}

export async function uploadCampaignDocument(
  campaignId: string,
  file: File,
  justification: string,
  uploadId?: string,
  signal?: AbortSignal,
): Promise<CampaignDocument> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('justification', justification);
  if (uploadId) formData.append('uploadId', uploadId);
  const { data } = await api.post<ApiSuccessResponse<CampaignDocument>>(
    `/entrepreneurs/me/campaigns/${campaignId}/documents`,
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' }, signal },
  );
  return data.data;
}

export async function getCampaignDocuments(
  campaignId: string,
): Promise<CampaignDocument[]> {
  const { data } = await api.get<ApiSuccessResponse<CampaignDocument[]>>(
    `/entrepreneurs/me/campaigns/${campaignId}/documents`,
    { timeout: 15000 },
  );
  return data.data;
}

export async function deleteCampaignDocument(
  campaignId: string,
  docId: string,
): Promise<void> {
  await api.delete(`/entrepreneurs/me/campaigns/${campaignId}/documents/${docId}`, { timeout: 15000 });
}

export async function createCampaignUpdate(
  campaignId: string,
  dto: {clientId?: string; title: string; content: string; isPublic?: boolean; attachments?: CampaignAttachment[]},
  file?: File,
  collaboration = false,
): Promise<CampaignUpdate> {
  const path = collaboration ? `/campaigns/${campaignId}/collaboration/updates` : `/entrepreneurs/me/campaigns/${campaignId}/updates`;
  if (file) {
    const formData = new FormData();
    if (dto.clientId) formData.append('clientId', dto.clientId);
    formData.append('title', dto.title);
    formData.append('content', dto.content);
    if (dto.isPublic !== undefined) {
      formData.append('isPublic', String(dto.isPublic));
    }
    formData.append('file', file);
    const { data } = await api.post<ApiSuccessResponse<CampaignUpdate>>(
      path,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    );
    return data.data;
  } else {
    const { data } = await api.post<ApiSuccessResponse<CampaignUpdate>>(
      path,
      dto,
    );
    return data.data;
  }
}

export async function getCampaignFundingPlan(campaignId: string): Promise<FundingPlanItem[]> {
  const { data } = await api.get<ApiSuccessResponse<FundingPlanItem[]>>(
    `/entrepreneurs/me/campaigns/${campaignId}/funding-plan`
  );
  return data.data;
}

export async function updateCampaignFundingPlan(
  campaignId: string,
  fundingPlan: CreateFundingPlanItemDto[]
): Promise<FundingPlanItem[]> {
  const { data } = await api.put<ApiSuccessResponse<FundingPlanItem[]>>(
    `/entrepreneurs/me/campaigns/${campaignId}/funding-plan`,
    { fundingPlan }
  );
  return data.data;
}

export interface FundingPlanContext {
  items: FundingPlanItem[];
  goalAmount: number;
  currency: string;
  status: EntrepreneurCampaign['status'];
}

export async function getFundingPlanContext(campaignId: string, admin = false): Promise<FundingPlanContext> {
  const path = admin ? `/admin/campaigns/${campaignId}` : `/entrepreneurs/me/campaigns/${campaignId}`;
  const [plan,campaign] = await Promise.all([
    api.get<ApiSuccessResponse<FundingPlanItem[]>>(path+'/funding-plan'),
    api.get<ApiSuccessResponse<{goalAmount?:number;goal_amount?:number;currency:string;status:EntrepreneurCampaign['status']}>>(path),
  ]);
  const metadata = campaign.data.data;
  return {items:plan.data.data,goalAmount:metadata.goalAmount??metadata.goal_amount??0,currency:metadata.currency,status:metadata.status};
}

export async function addCampaignFundingPlanItem(
  campaignId: string,
  item: CreateFundingPlanItemDto
): Promise<FundingPlanItem> {
  const { data } = await api.post<ApiSuccessResponse<FundingPlanItem>>(
    `/entrepreneurs/me/campaigns/${campaignId}/funding-plan`,
    item
  );
  return data.data;
}

export async function deleteCampaignFundingPlanItem(
  campaignId: string,
  itemId: string
): Promise<void> {
  await api.delete(`/entrepreneurs/me/campaigns/${campaignId}/funding-plan/${itemId}`);
}

export async function getCampaignFinancialLedger(campaignId: string): Promise<FinancialLedgerResponse> {
  const { data } = await api.get<ApiSuccessResponse<FinancialLedgerResponse>>(
    `/campaigns/${campaignId}/financial-ledger`
  );
  return data.data;
}

export async function getCampaignFinancialMovements(
  campaignId: string,
  params?: Record<string, string | number | boolean | undefined>
): Promise<PaginatedResponse<CampaignFinancialMovement>> {
  const { data } = await api.get<ApiSuccessResponse<PaginatedResponse<CampaignFinancialMovement>>>(
    `/entrepreneurs/me/campaigns/${campaignId}/financial-movements`,
    { params, timeout: 15000 }
  );
  return data.data;
}

export async function getFinancialMovementHistory(campaignId: string, movementId: string): Promise<FinancialMovementHistoryEntry[]> {
  const { data } = await api.get<ApiSuccessResponse<FinancialMovementHistoryEntry[]>>(
    `/entrepreneurs/me/campaigns/${campaignId}/financial-movements/${movementId}/history`,
    { timeout: 15000 },
  );
  // The history renderer also serves administrative snapshots, which use database field names.
  function snapshotFields(snapshot: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(Object.entries(snapshot).map(([key, value]) => [
      key.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase()), value,
    ]));
  }
  return data.data.map(entry => ({
    ...entry,
    before: entry.before === null ? null : snapshotFields(entry.before),
    after: snapshotFields(entry.after),
  }));
}

export async function downloadCampaignReport(campaignId: string, format: 'pdf' | 'csv'): Promise<void> {
  const response = await api.get(`/campaigns/${campaignId}/report`, {
    params: { format }, responseType: 'blob', timeout: 30000,
  });
  const url = URL.createObjectURL(response.data);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = `reporte_${campaignId}.${format}`;
    document.body.append(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function addCampaignFinancialMovement(
  campaignId: string,
  dto: CreateFinancialMovementDto,
  receiptFile?: File
): Promise<CampaignFinancialMovement> {
  if (receiptFile) {
    const formData = new FormData();
    Object.entries(dto).forEach(([k, v]) => {
      if (v !== undefined && v !== null) formData.append(k, String(v));
    });
    formData.append('receipt', receiptFile);
    const { data } = await api.post<ApiSuccessResponse<CampaignFinancialMovement>>(
      `/entrepreneurs/me/campaigns/${campaignId}/financial-movements`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 30000 }
    );
    return data.data;
  }

  const { data } = await api.post<ApiSuccessResponse<CampaignFinancialMovement>>(
    `/entrepreneurs/me/campaigns/${campaignId}/financial-movements`,
    dto,
    { timeout: 30000 },
  );
  return data.data;
}

export async function updateCampaignFinancialMovement(
  campaignId: string,
  movementId: string,
  dto: Partial<CreateFinancialMovementDto>
): Promise<CampaignFinancialMovement> {
  const { data } = await api.patch<ApiSuccessResponse<CampaignFinancialMovement>>(
    `/entrepreneurs/me/campaigns/${campaignId}/financial-movements/${movementId}`,
    dto,
    { timeout: 30000 },
  );
  return data.data;
}

export async function deleteCampaignFinancialMovement(
  campaignId: string,
  movementId: string
): Promise<void> {
  await api.delete(
    `/entrepreneurs/me/campaigns/${campaignId}/financial-movements/${movementId}`,
    { timeout: 15000 },
  );
}

export async function uploadMovementReceipt(
  campaignId: string,
  movementId: string,
  receiptFile: File,
  clientId?: string,
): Promise<CampaignFinancialMovement> {
  const formData = new FormData();
  formData.append('receipt', receiptFile);
  if (clientId) formData.append('clientId', clientId);
  const { data } = await api.post<ApiSuccessResponse<CampaignFinancialMovement>>(
    `/entrepreneurs/me/campaigns/${campaignId}/financial-movements/${movementId}/receipt`,
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 30000 }
  );
  return data.data;
}

const milestonesPath = (id: string, collaboration: boolean) => collaboration ? `/campaigns/${id}/collaboration/milestones` : `/entrepreneurs/me/campaigns/${id}/milestones`;

export async function getCampaignMilestones(campaignId: string, collaboration = false): Promise<CampaignMilestone[]> {
  const { data } = await api.get<ApiSuccessResponse<CampaignMilestone[]>>(
    `${milestonesPath(campaignId, collaboration)}`
  );
  return data.data;
}

export async function getCampaignMilestoneById(
  campaignId: string,
  milestoneId: string,
  collaboration = false
): Promise<CampaignMilestone> {
  const { data } = await api.get<ApiSuccessResponse<CampaignMilestone>>(
    `${milestonesPath(campaignId, collaboration)}/${milestoneId}`
  );
  return data.data;
}

export async function addCampaignMilestone(
  campaignId: string,
  dto: CreateCampaignMilestoneDto,
  collaboration = false
): Promise<CampaignMilestone> {
  const { data } = await api.post<ApiSuccessResponse<CampaignMilestone>>(
    `${milestonesPath(campaignId, collaboration)}`,
    dto
  );
  return data.data;
}

export async function updateCampaignMilestone(
  campaignId: string,
  milestoneId: string,
  dto: UpdateCampaignMilestoneDto,
  collaboration = false
): Promise<CampaignMilestone> {
  const { data } = await api.patch<ApiSuccessResponse<CampaignMilestone>>(
    `${milestonesPath(campaignId, collaboration)}/${milestoneId}`,
    dto
  );
  return data.data;
}

export async function deleteCampaignMilestone(
  campaignId: string,
  milestoneId: string,
  collaboration = false
): Promise<void> {
  await api.delete(
    `${milestonesPath(campaignId, collaboration)}/${milestoneId}`
  );
}

export async function uploadMilestoneEvidence(
  campaignId: string,
  milestoneId: string,
  file: File,
  title: string,
  description?: string,
  uploadId?: string,
  collaboration = false,
): Promise<CampaignMilestone> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('title', title);
  if (description) formData.append('description', description);
  if (uploadId) formData.append('uploadId', uploadId);

  const { data } = await api.post<ApiSuccessResponse<CampaignMilestone>>(
    `${milestonesPath(campaignId, collaboration)}/${milestoneId}/evidence`,
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } }
  );
  return data.data;
}

export async function getCampaignUpdates(campaignId: string): Promise<CampaignUpdate[]> {
  const { data } = await api.get<ApiSuccessResponse<CampaignUpdate[]>>(
    `/campaigns/${campaignId}/updates`
  );
  return data.data;
}

export async function getAdminMilestones(campaignId: string): Promise<CampaignMilestone[]> {
  const {data} = await api.get<ApiSuccessResponse<CampaignMilestone[]>>(`/admin/campaigns/${campaignId}/milestones`);
  return data.data;
}

export async function fetchMilestoneEvidence(campaignId: string, milestoneId: string, evidenceId: string): Promise<Blob> {
  const {data} = await api.get<Blob>(`/campaigns/${campaignId}/milestones/${milestoneId}/evidence/${evidenceId}`, {responseType:'blob'});
  return data;
}

