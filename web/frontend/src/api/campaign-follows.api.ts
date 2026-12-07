import axios from 'axios';

const api = axios.create({ baseURL: '/api/v1', timeout: 15000 });
const authorization = () => ({ Authorization: `Bearer ${localStorage.getItem('accessToken')}` });

export interface FollowPreferences {
  following: boolean;
  updates: boolean;
  closingReminder: boolean;
}

export interface CampaignFollowState extends FollowPreferences {
  canFollow: boolean;
}

export async function getCampaignFollow(campaignId: string): Promise<CampaignFollowState> {
  const response = await api.get(`/users/me/campaign-follows/${campaignId}`, { headers: authorization() });
  return response.data.data;
}

export async function saveCampaignFollow(campaignId: string, preferences: FollowPreferences): Promise<CampaignFollowState> {
  const response = await api.put(`/users/me/campaign-follows/${campaignId}`, preferences, { headers: authorization() });
  return response.data.data;
}
