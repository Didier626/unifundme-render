import type {
  CampaignFinancialProgress,
  PaginatedResponse,
  CampaignInvestor,
  RewardClaim,
  CampaignDocument,
} from '../types/campaign.types';
import type { CampaignFinancialAudit } from '../types/admin.types';
import axios from 'axios';
import type { KycReviewData } from '../types/kyc.types';
import type {
  DashboardStats,
  SystemUser,
  UserStatusHistoryPage,
  SystemCampaign,
  AdminUser,
  PendingCampaign,
  PendingCampaignDetail,
  CampaignHistoryItem,
  FinancialMovementAuditItem,
  FinancialAuditSummary,
} from '../types/admin.types';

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

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Admin endpoints
export async function getDashboardStats(): Promise<DashboardStats> {
  const { data } = await api.get<ApiSuccessResponse<DashboardStats>>('/admin/dashboard-stats');
  return data.data;
}

export async function getAllUsers(): Promise<SystemUser[]> {
  const { data } = await api.get<ApiSuccessResponse<SystemUser[]>>('/admin/users');
  return data.data;
}

export async function getAllCampaigns(): Promise<SystemCampaign[]> {
  const { data } = await api.get<ApiSuccessResponse<SystemCampaign[]>>('/admin/campaigns');
  return data.data;
}

export async function updateCampaignStatus(id: string, status: string, feedback?: string): Promise<SystemCampaign> {
  const { data } = await api.patch<ApiSuccessResponse<SystemCampaign>>(`/admin/campaigns/${id}/status`, {
    status,
    feedback 
  });
  return data.data;
}

// SuperAdmin endpoints
export async function createAdmin(dto: {email: string; password: string; firstName?: string; lastName?: string; accessLevel?: string}): Promise<AdminUser> {
  const { data } = await api.post<ApiSuccessResponse<AdminUser>>('/superadmin/admins', dto);
  return data.data;
}

export async function getAllAdmins(): Promise<AdminUser[]> {
  const { data } = await api.get<ApiSuccessResponse<AdminUser[]>>('/superadmin/admins');
  return data.data;
}

export async function softDeleteUser(id: string, reason: string, expectedVersion?: number): Promise<SystemUser> {
  const { data } = await api.delete<ApiSuccessResponse<SystemUser>>(`/admin/users/${id}`, { data: { reason, expectedVersion }, timeout: 15000 });
  return data.data;
}

export async function updateUserStatus(id: string, isActive: boolean, reason: string, expectedVersion: number): Promise<SystemUser> {
  const { data } = await api.patch<ApiSuccessResponse<SystemUser>>(`/admin/users/${id}/status`, { isActive, reason, expectedVersion }, { timeout: 15000 });
  return data.data;
}

export async function getUserStatusHistory(id: string, page = 1): Promise<UserStatusHistoryPage> {
  const { data } = await api.get<ApiSuccessResponse<UserStatusHistoryPage>>(`/admin/users/${id}/status-history`, { params: { page }, timeout: 15000 });
  return data.data;
}

export async function hardDeleteCampaign(id: string): Promise<unknown> {
  const { data } = await api.delete<ApiSuccessResponse<unknown>>(`/admin/campaigns/${id}`);
  return data.data;
}

export async function deleteAdmin(id: string): Promise<unknown> {
  const { data } = await api.delete<ApiSuccessResponse<unknown>>(`/superadmin/admins/${id}`);
  return data.data;
}

export async function getPendingCampaigns(params: {
  page: number;
  limit: number;
  search?: string;
  type?: string;
  status?: string;
}): Promise<{campaigns: PendingCampaign[]; total: number}> {
  const { data } = await api.get<ApiSuccessResponse<{data: AdminCampaignWire[]; meta: {totalItems: number}}>>('/admin/campaigns/pending', {
    params: {
      page: params.page,
      limit: params.limit,
      q: params.search,
      status: params.status,
    },
  });

  return {
    campaigns: data.data.data.map((c) => ({
      id: c.id,
      title: c.title ?? 'Campaña sin título',
      campaign_type: c.campaign_type ?? c.campaignType ?? '',
      entrepreneur_name: c.entrepreneur_name ?? '',
      category_name: c.category_name || 'Sin categoría',
      goal_amount: c.goal_amount.toString(),
      created_at: c.created_at ?? '',
      audit_score: c.audit_score,
    })),
    total: data.data.meta.totalItems,
  };
}

export async function getCampaignDetail(id: string): Promise<PendingCampaignDetail> {
  try {
    const { data } = await api.get<ApiSuccessResponse<AdminCampaignWire>>(`/admin/campaigns/${id}`);
    const c = data.data;

    if (!c) {
      throw new Error('No se recibió información de la campaña');
    }

    // Safely extract names
    const firstName = c.entrepreneur_first_name || '';
    const lastName = c.entrepreneur_last_name || '';

    // Handle Image: check cover_image_url first, then first media item
    let mainImageUrl = c.cover_image_url || c.coverImageUrl;
    if (!mainImageUrl && c.media && c.media.length > 0) {
      mainImageUrl = c.media[0].url;
    }

    return {
      id: c.id || id,
      title: c.title || 'Campaña sin título',
      slug: c.slug || c.id,
      status: c.status || 'pending_review',
      campaign_type: c.campaign_type ?? c.campaignType ?? '',
      currency: c.currency || 'BOB',
      audit_score: c.audit_score,
      main_image_url: mainImageUrl,
      short_description: c.short_description || c.shortDescription || '',
      description: c.description || '',
      reward_tiers: (c.reward_tiers || c.rewardTiers || []).map((t) => ({
        title: t.title || 'Recompensa',
        min_percentage: Number(t.min_percentage || t.minPercentage || 0),
        max_percentage: Number(t.max_percentage || t.maxPercentage || 100),
        description: t.description || '',
        delivery_date: t.delivery_date || t.deliveryDate || new Date().toISOString(),
      })),
      goal_amount: (c.goal_amount || c.goalAmount || 0).toString(),
      current_amount: Number(c.current_amount || c.currentAmount || 0),
      investor_count: Number(c.investor_count || c.investorsCount || 0),
      start_date: c.start_date || c.startDate || new Date().toISOString(),
      end_date: c.end_date || c.endDate || null,
      location: c.location || 'Global',
      category_name: c.category_name || c.categoryName || 'General',
      entrepreneur_first_name: firstName,
      entrepreneur_last_name: lastName,
      entrepreneur_email: c.entrepreneur_email || c.creator_email || '',
      entrepreneur_bio: c.entrepreneur_bio || '',
      entrepreneur_avatar: c.entrepreneur_avatar || c.avatar_url,
      entrepreneur_linkedin: c.entrepreneur_linkedin || c.metadata?.social_links?.linkedin,
      entrepreneur_website: c.entrepreneur_website || c.metadata?.social_links?.website,
      media: c.media || [],
      min_investment: Number(c.min_investment || 0),
      max_investment: c.max_investment ? Number(c.max_investment) : undefined,
      subtitle: c.subtitle || '',
      risks_and_challenges: c.risks_and_challenges || '',
      video_url: c.video_url || '',
      tags: c.tags || [],
      social_links: c.social_links || {},
    };
  } catch (error) {
    console.error('Error in getPendingCampaignById:', error);
    throw error;
  }
}
export async function getCampaignHistory(id: string): Promise<CampaignHistoryItem[]> {
  const { data } = await api.get<ApiSuccessResponse<CampaignHistoryItem[]>>(`/admin/campaigns/${id}/history`);
  return data.data;
}

export async function getCampaignFinancialProgress(id: string): Promise<CampaignFinancialProgress> {
  const { data } = await api.get<ApiSuccessResponse<CampaignFinancialProgress>>(`/admin/campaigns/${id}/financial-progress`);
  return data.data;
}

export async function getAdminCampaignInvestors(id: string, page: number = 1, limit: number = 20): Promise<PaginatedResponse<CampaignInvestor>> {
  const { data } = await api.get<ApiSuccessResponse<PaginatedResponse<CampaignInvestor>>>(`/admin/campaigns/${id}/investors`, {
    params: { page, limit }
  });
  return data.data;
}

export async function getAdminRewardClaims(id: string): Promise<RewardClaim[]> {
  const { data } = await api.get<ApiSuccessResponse<RewardClaim[]>>(`/admin/campaigns/${id}/rewards/claims`);
  return data.data;
}

export async function getAdminCampaignDocuments(id: string): Promise<CampaignDocument[]> {
  const { data } = await api.get<ApiSuccessResponse<CampaignDocument[]>>(`/admin/campaigns/${id}/documents`);
  return data.data;
}

export async function reviewAdminCampaignDocument(
  campaignId: string,
  docId: string,
  status: 'approved' | 'rejected',
  reviewerNotes?: string,
  isPublic?: boolean
): Promise<CampaignDocument> {
  const { data } = await api.patch<ApiSuccessResponse<CampaignDocument>>(
    `/admin/campaigns/${campaignId}/documents/${docId}/review`,
    { status, ...(reviewerNotes !== undefined ? { reviewerNotes } : {}), ...(isPublic !== undefined ? { isPublic } : {}) }
  );
  return data.data;
}

export async function getPendingKyc(): Promise<KycReviewData[]> {
  const { data } = await api.get<ApiSuccessResponse<KycReviewData[]>>('/admin/kyc/pending');
  return data.data;
}

export async function getKycProfile(id: string): Promise<KycReviewData> {
  const { data } = await api.get<ApiSuccessResponse<KycReviewData>>(`/admin/kyc/${id}`, { timeout: 15000 });
  return data.data;
}

export async function reviewKyc(entrepreneurId: string, action: 'approve' | 'reject', reason?: string): Promise<unknown> {
  const { data } = await api.post<ApiSuccessResponse<unknown>>(`/admin/kyc/${entrepreneurId}/review`, { action, reason });
  return data.data;
}

export async function getAdminFinancialMovements(params: {
  page?: number;
  limit?: number;
  campaignId?: string;
  type?: string;
  status?: string;
  category?: string;
  hasReceipt?: boolean;
  flagged?: boolean;
  q?: string;
  sortBy?: string;
  sortOrder?: string;
  dateFrom?: string;
  dateTo?: string;
}): Promise<{data: FinancialMovementAuditItem[]; total: number; page: number; perPage: number}> {
  const { data } = await api.get<ApiSuccessResponse<{data: FinancialMovementAuditItem[]; total: number; page: number; perPage: number}>>('/admin/financial-movements', {
    params,
  });
  return data.data;
}

export async function getAdminFinancialMovement(id: string): Promise<FinancialMovementAuditItem> {
  const { data } = await api.get<ApiSuccessResponse<FinancialMovementAuditItem>>(`/admin/financial-movements/${id}`, { timeout: 15000 });
  return data.data;
}

export async function reviewAdminFinancialMovement(
  id: string,
  action: 'approve' | 'flag' | 'reject' | 'reset',
  version: number,
  notes?: string
): Promise<FinancialMovementAuditItem> {
  const { data } = await api.post<ApiSuccessResponse<FinancialMovementAuditItem>>(
    `/admin/financial-movements/${id}/review`,
    { action, notes, version },
    { timeout: 30000 },
  );
  return data.data;
}

export async function getAdminFinancialAuditSummary(): Promise<FinancialAuditSummary> {
  const { data } = await api.get<ApiSuccessResponse<FinancialAuditSummary>>('/admin/financial-audit/summary');
  return data.data;
}

export async function getAdminCampaignFinancialAudit(campaignId: string): Promise<CampaignFinancialAudit> {
  const { data } = await api.get<ApiSuccessResponse<CampaignFinancialAudit>>(`/admin/campaigns/${campaignId}/financial-audit`, { timeout: 15000 });
  return data.data;
}


interface AdminRewardWire {
  title?: string;
  description?: string;
  min_percentage?: number | string;
  minPercentage?: number;
  max_percentage?: number | string;
  maxPercentage?: number;
  delivery_date?: string;
  deliveryDate?: string;
}
interface AdminCampaignWire extends Omit<
  Partial<PendingCampaignDetail>,
  'goal_amount' | 'current_amount' | 'investor_count' | 'reward_tiers'
> {
  id: string;
  created_at?: string;
  goal_amount: number | string;
  current_amount?: number | string;
  investor_count?: number | string;
  campaignType?: string;
  coverImageUrl?: string;
  shortDescription?: string;
  reward_tiers?: AdminRewardWire[];
  rewardTiers?: AdminRewardWire[];
  goalAmount?: number;
  currentAmount?: number;
  investorsCount?: number;
  startDate?: string;
  endDate?: string | null;
  categoryName?: string;
  creator_email?: string;
  avatar_url?: string;
  entrepreneur_name?: string;
  metadata?: { social_links?: { linkedin?: string; website?: string } };
}
