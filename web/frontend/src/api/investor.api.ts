import type { CampaignAttachment } from '../types/campaign-content.types';
import axios from 'axios';
import type { PaginatedResponse } from '../types/campaign.types';
import type {
  ApiSuccessResponse,
  CapitalOverview,
  CreateInvestorProfileDto,
  InvestorProfile,
  LoginDto,
  LoginResponse,
  UpdateInvestorProfileDto,
} from '../types/investor.types';

// Base URL usa el proxy de Vite en dev, sin CORS
const api = axios.create({
  baseURL: '/api/v1',
  headers: { 'Content-Type': 'application/json' },
});

// Inyectar token JWT en cada petición si existe
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// ============================================================
// AUTH
// ============================================================

export async function login(dto: LoginDto): Promise<LoginResponse> {
  const { data } = await api.post<ApiSuccessResponse<LoginResponse>>('/auth/login', dto);
  return data.data;
}

// ============================================================
// INVESTOR PROFILE
// ============================================================

export async function getMyInvestorProfile(): Promise<InvestorProfile> {
  const { data } = await api.get<ApiSuccessResponse<InvestorProfile>>(
    '/investors/me/profile',
  );
  return data.data;
}

export async function createInvestorProfile(
  dto: CreateInvestorProfileDto,
): Promise<InvestorProfile> {
  const { data } = await api.post<ApiSuccessResponse<InvestorProfile>>(
    '/investors/me/profile',
    dto,
  );
  return data.data;
}

export async function updateInvestorProfile(
  dto: UpdateInvestorProfileDto,
): Promise<InvestorProfile> {
  const { data } = await api.put<ApiSuccessResponse<InvestorProfile>>(
    '/investors/me/profile',
    dto,
  );
  return data.data;
}

export async function deleteInvestorProfile(): Promise<void> {
  await api.delete<ApiSuccessResponse<null>>('/investors/me/profile');
}

export async function getCapitalOverview(): Promise<CapitalOverview> {
  const { data } = await api.get<ApiSuccessResponse<CapitalOverview>>(
    '/investors/me/capital',
  );
  return data.data;
}

export async function uploadInvestorAvatar(file: File): Promise<InvestorProfile> {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await api.post<ApiSuccessResponse<InvestorProfile>>(
    '/investors/me/profile/avatar',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  );
  return data.data;
}

export async function uploadInvestorCover(file: File): Promise<InvestorProfile> {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await api.post<ApiSuccessResponse<InvestorProfile>>(
    '/investors/me/profile/cover',
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  );
  return data.data;
}

// ============================================================
// INVESTMENTS
// ============================================================

export interface CreateInvestmentDto {
  campaignId: string;
  amount: number;
  rewardTierId?: string;
}

export interface RewardClaimIncidentSummary {
  id: string;
  status: 'open' | 'resolved';
  description: string;
  reportedAt: string;
  resolution: string | null;
  resolvedAt: string | null;
}

export async function createInvestment(dto: CreateInvestmentDto): Promise<{ticket: {id: string}; id?: string}> {
  const { data } = await api.post<ApiSuccessResponse<{ticket: {id: string}; id?: string}>>(
    '/investments',
    dto,
  );
  return data.data;
}

export interface InvestmentHistoryItem {
  id: string;
  amount: number;
  currency?: string;
  investmentStatus: string;
  refundedAmount?: number;
  createdAt: string;
  campaignId: string;
  campaignTitle: string;
  campaignType: string;
  campaignGoal: number;
  campaignCurrentAmount?: number;
  campaignCoverImage: string | null;
  campaignStatus: string;
  rewardTierId?: string | null;
  rewardTitle: string | null;
  rewardDescription?: string | null;
  rewardEstimatedDelivery?: string | null;
  rewardImageUrl?: string | null;
  rewardClaimStatus?: string | null;
  rewardClaimId?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  shippedAt?: string | null;
  deliveredAt?: string | null;
  rewardIncidents?: RewardClaimIncidentSummary[];
}

export interface BackedCampaignUpdate {
  id: string;
  campaignId: string;
  title: string;
  content: string;
  attachments: CampaignAttachment[];
  createdAt: string;
  updatedAt: string;
  campaignTitle: string;
  campaignCoverImage: string | null;
  campaignCurrentAmount: number;
  campaignGoalAmount: number;
  entrepreneurName: string;
  entrepreneurDisplayName: string | null;
  entrepreneurAvatar: string | null;
}

export async function getMyInvestments(): Promise<InvestmentHistoryItem[]> {
  const { data } = await api.get<ApiSuccessResponse<InvestmentHistoryItem[]>>(
    '/investments/me',
  );
  return data.data;
}

export async function createRewardClaimIncident(claimId: string, description: string): Promise<RewardClaimIncidentSummary> {
  const { data } = await api.post<ApiSuccessResponse<RewardClaimIncidentSummary>>(
    `/investments/me/reward-claims/${claimId}/incidents`,
    { description },
  );
  return data.data;
}

export interface BackedCampaignUpdatesPage extends PaginatedResponse<BackedCampaignUpdate> {
  campaigns: { id: string; title: string }[];
}

export async function getBackedCampaignUpdates(query: { page?: number; limit?: number; campaignId?: string } = {}): Promise<BackedCampaignUpdatesPage> {
  const { data } = await api.get<ApiSuccessResponse<BackedCampaignUpdatesPage>>(
    '/investments/backed-campaigns/updates',
    { params: { page: query.page ?? 1, limit: query.limit ?? 10, ...(query.campaignId ? { campaignId: query.campaignId } : {}) }, timeout: 15000 },
  );
  if (!Array.isArray(data.data?.data) || !data.data.meta || !Array.isArray(data.data.campaigns)) {
    throw new Error('La respuesta de novedades no es válida.');
  }
  return data.data;
}

export async function downloadInvestmentReceipt(id: string): Promise<void> {
  const response = await api.get(`/investments/${id}/receipt`, {
    responseType: 'blob',
  });
  
  const url = window.URL.createObjectURL(new Blob([response.data]));
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `recibo_inversion_${id}.pdf`);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

// ============================================================
// CAPITAL — Aumentar
// ============================================================

export interface AddCapitalResponse {
  newMax: number;
  availableCapital: number;
}

export async function addCapital(amount: number, notes?: string): Promise<AddCapitalResponse> {
  const { data } = await api.post<ApiSuccessResponse<AddCapitalResponse>>(
    '/investors/me/capital/add',
    { amount, notes },
  );
  return data.data;
}


