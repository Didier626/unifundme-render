import axios from 'axios';
import type { CampaignUpdate } from '../types/campaign-content.types';

const api = axios.create({ baseURL: '/api/v1', timeout: 15000 });
const headers = () => ({ Authorization: `Bearer ${localStorage.getItem('accessToken')}` });
export async function getTeamUpdates(id: string): Promise<CampaignUpdate[]> {
  return (await api.get(`/campaigns/${id}/collaboration/updates`, { headers: headers() })).data.data;
}
export async function getTeamUpdateAttachment(campaignId: string, updateId: string, file: string): Promise<Blob> {
  return (await api.get(`/campaigns/${campaignId}/updates/${updateId}/attachments/${encodeURIComponent(file)}`,
    { headers: headers(), responseType: 'blob' })).data;
}

export interface TeamInvitation {
  id: string;
  campaignId: string;
  campaignTitle: string;
  recipientEmail: string;
  inviterEmail: string;
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'expired';
  createdAt: string;
  expiresAt: string;
  respondedAt: string | null;
  canRead: boolean;
  canResend: boolean;
}

export interface TeamPage<T> {
  data: T[];
  meta: { totalItems: number; totalPages: number; currentPage: number; itemsPerPage: number; itemCount: number };
}

export interface CampaignTeam {
  members: TeamMember[];
  invitations: TeamPage<TeamInvitation>;
  recentEvents: { id: string; actorEmail: string | null; recipientEmail: string | null; action: string; createdAt: string;
    entityType: string | null; entityId: string | null; details: { title?: string; status?: string; before?: TeamPermissions; after?: TeamPermissions } | null }[];
}

export type TeamPermissions = { publishUpdates: boolean; manageMilestones: boolean; manageRewards: boolean };
export interface TeamMember { userId: string; email: string; joinedAt: string; permissions: TeamPermissions; permissionsVersion: number }
export const teamPermissionLabels: Record<keyof TeamPermissions, string> = {
  publishUpdates: 'Publicar novedades', manageMilestones: 'Gestionar hitos y evidencias', manageRewards: 'Gestionar entregas de recompensas',
};

export interface TeamAccess {
  campaign: {
    id: string; title: string; description: string | null; shortDescription: string | null;
    status: string; campaignType: string; goalAmount: number; currency: string; endDate: string | null;
  };
  ownerEmail: string;
  permissions: TeamPermissions;
  capabilities: TeamPermissions;
}

export async function saveTeamPermissions(id: string, member: TeamMember, permissions: TeamPermissions): Promise<Pick<TeamMember, 'permissions' | 'permissionsVersion'>> {
  return (await api.patch(`/campaigns/${id}/team/members/${member.userId}/permissions`,
    { permissions, expectedVersion: member.permissionsVersion }, { headers: headers() })).data.data;
}

export interface SharedCampaign { id: string; title: string; shortDescription: string | null; status: string; campaignType: string }
export async function getSharedCampaigns(page: number): Promise<TeamPage<SharedCampaign>> {
  return (await api.get('/users/me/shared-campaigns', { headers: headers(), params: { page, limit: 12 } })).data.data;
}

export async function getCampaignTeam(id: string, page: number): Promise<CampaignTeam> {
  return (await api.get(`/campaigns/${id}/team`, { headers: headers(), params: { page, limit: 12 } })).data.data;
}

export async function inviteCampaignMember(id: string, email: string, requestId: string, resendOf?: string): Promise<TeamInvitation> {
  return (await api.post(`/campaigns/${id}/team/invitations`, { email, requestId, resendOf }, { headers: headers() })).data.data;
}

export async function cancelCampaignInvitation(id: string, invitationId: string): Promise<TeamInvitation> {
  return (await api.post(`/campaigns/${id}/team/invitations/${invitationId}/cancel`, {}, { headers: headers() })).data.data;
}

export async function removeCampaignMember(id: string, userId: string): Promise<void> {
  await api.delete(`/campaigns/${id}/team/members/${userId}`, { headers: headers() });
}

export async function getCampaignInvitations(page: number): Promise<TeamPage<TeamInvitation>> {
  return (await api.get('/users/me/campaign-invitations', { headers: headers(), params: { page, limit: 12 } })).data.data;
}

export async function respondCampaignInvitation(id: string, decision: 'accepted' | 'rejected'): Promise<TeamInvitation> {
  return (await api.post(`/users/me/campaign-invitations/${id}/response`, { decision }, { headers: headers() })).data.data;
}

export async function getCampaignTeamAccess(id: string): Promise<TeamAccess> {
  return (await api.get(`/campaigns/${id}/team-access`, { headers: headers() })).data.data;
}
