import axios from 'axios';

const api = axios.create({ baseURL: '/api/v1', timeout: 15000 });
const path = '/users/me/saved-campaigns';
const authorization = () => ({ Authorization: `Bearer ${localStorage.getItem('accessToken')}` });

export interface SavedCampaignEntry {
  campaignId: string;
  savedAt: string;
  campaign: {
    id: string;
    title: string;
    shortDescription: string | null;
    coverImageUrl: string | null;
    status: string;
  } | null;
}

export interface SavedCampaignPage {
  data: SavedCampaignEntry[];
  meta: { currentPage: number; totalPages: number; totalItems: number; itemsPerPage: number; itemCount: number };
}

export async function getSavedCampaigns(page: number): Promise<SavedCampaignPage> {
  const response = await api.get(path, { headers: authorization(), params: { page, limit: 12 } });
  return response.data.data;
}

export async function getSavedCampaignState(campaignId: string): Promise<{ saved: boolean }> {
  const response = await api.get(`${path}/${campaignId}`, { headers: authorization() });
  return response.data.data;
}

export async function setCampaignSaved(campaignId: string, saved: boolean): Promise<{ saved: boolean }> {
  const response = saved
    ? await api.put(`${path}/${campaignId}`, {}, { headers: authorization() })
    : await api.delete(`${path}/${campaignId}`, { headers: authorization() });
  return response.data.data;
}
