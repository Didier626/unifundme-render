import axios from 'axios';

export interface AdministrativeProfile {
  firstName: string | null;
  lastName: string | null;
  displayName: string | null;
  bio: string | null;
  email: string;
  accessLevel: 'admin' | 'super_admin';
  createdAt: string | null;
}
export type AdministrativeProfileFields = Pick<AdministrativeProfile, 'firstName' | 'lastName' | 'displayName' | 'bio'>;
const options = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('accessToken')}` }, timeout: 15000 });

export async function getAdministrativeProfile(): Promise<AdministrativeProfile> {
  return (await axios.get('/api/v1/admin/me/profile', options())).data.data;
}
export async function updateAdministrativeProfile(fields: AdministrativeProfileFields): Promise<AdministrativeProfile> {
  const { firstName, lastName, displayName, bio } = fields;
  return (await axios.put('/api/v1/admin/me/profile', { firstName, lastName, displayName, bio }, options())).data.data;
}
