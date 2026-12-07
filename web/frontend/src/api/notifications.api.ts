import axios from 'axios';

export type NotificationCategory = 'campaign' | 'investment' | 'kyc' | 'chat' | 'financial' | 'system';

export interface AppNotification {
  id: string;
  userId: string;
  typeId?: string | null;
  typeCode: string | null;
  category: NotificationCategory;
  title: string;
  body: string;
  channel: string;
  isRead: boolean;
  readAt: string | null;
  actionUrl: string | null;
  referenceType: string | null;
  referenceId: string | null;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt?: string;
}

export interface NotificationsResponse {
  notifications: AppNotification[];
  unreadCount: number;
  totalCount?: number;
  total?: number;
  page?: number;
  perPage?: number;
  totalPages?: number;
}

export interface NotificationPreferences {
  inAppEnabled: boolean;
  emailEnabled: boolean;
  campaignStatusUpdates: boolean;
  investmentAlerts: boolean;
  commentAlerts: boolean;
  milestoneUpdates: boolean;
  categories?: Record<string, boolean>;
  emailChannel?: { available: boolean; reason: 'available' | 'unverified' | 'inactive' | 'disabled' | 'not_configured' };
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

export async function getMyNotifications(params?: {
  page?: number;
  limit?: number;
  unread?: boolean;
  category?: NotificationCategory;
  typeCode?: string;
  q?: string;
}): Promise<NotificationsResponse> {
  const { data } = await api.get<{ data: NotificationsResponse }>('/notifications/me', {
    params,
    timeout: 15000,
  });
  return data.data;
}

export async function getNotifications(params?: {
  page?: number;
  limit?: number;
  unread?: boolean;
  category?: NotificationCategory;
  typeCode?: string;
  q?: string;
}): Promise<NotificationsResponse> {
  const { data } = await api.get<{ data: NotificationsResponse }>('/notifications', {
    params,
  });
  return data.data;
}

export async function getUnreadCount(): Promise<number> {
  const { data } = await api.get<{ data: { unreadCount: number } }>('/notifications/unread-count');
  return data.data.unreadCount;
}

export async function markNotificationAsRead(id: string): Promise<AppNotification> {
  const token = localStorage.getItem('accessToken');
  const { data } = await api.patch<{ data: AppNotification }>(`/notifications/${id}/read`, undefined, { timeout: 15000 });
  notifyNotificationsChanged(token);
  return data.data;
}

const NOTIFICATIONS_READ_EVENT = 'app:notifications-read';

interface NotificationsReadResult {
  updatedCount: number;
  unreadCount: number;
  typeCode?: string;
}

export function subscribeToNotificationsRead(listener: (result: NotificationsReadResult) => void): () => void {
  const handleRead = (event: Event) => listener((event as CustomEvent<NotificationsReadResult>).detail);
  window.addEventListener(NOTIFICATIONS_READ_EVENT, handleRead);
  return () => window.removeEventListener(NOTIFICATIONS_READ_EVENT, handleRead);
}

export async function markAllNotificationsAsRead(typeCode?: string): Promise<{ updatedCount: number; unreadCount: number }> {
  const token = localStorage.getItem('accessToken');
  const { data } = await api.patch<{ data: { updatedCount: number; unreadCount: number } }>('/notifications/read-all', {
    typeCode,
  }, { timeout: 15000 });
  if (typeof window !== 'undefined' && localStorage.getItem('accessToken') === token) {
    window.dispatchEvent(new window.CustomEvent(NOTIFICATIONS_READ_EVENT, { detail: { ...data.data, typeCode } }));
  }
  return data.data;
}

const NOTIFICATIONS_CHANGED_EVENT = 'app:notifications-changed';

export function subscribeToNotificationsChanged(listener: () => void): () => void {
  window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, listener);
  return () => window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, listener);
}

function notifyNotificationsChanged(token: string | null): void {
  if (typeof window !== 'undefined' && localStorage.getItem('accessToken') === token) window.dispatchEvent(new window.Event(NOTIFICATIONS_CHANGED_EVENT));
}

export async function deleteNotification(id: string): Promise<void> {
  const token = localStorage.getItem('accessToken');
  try {
    await api.delete(`/notifications/${id}`, { timeout: 15000 });
  } catch (error: unknown) {
    if (!axios.isAxiosError(error) || error.response?.status !== 404) throw error;
  }
  notifyNotificationsChanged(token);
}

export async function clearReadNotifications(): Promise<{ deletedCount: number }> {
  const token = localStorage.getItem('accessToken');
  const { data } = await api.delete<{ data: { deletedCount: number } }>('/notifications/clear-read', { timeout: 15000 });
  notifyNotificationsChanged(token);
  return data.data;
}

export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  const { data } = await api.get<{ data: NotificationPreferences }>('/notifications/preferences');
  return data.data;
}

export async function updateNotificationPreferences(
  preferences: Partial<NotificationPreferences>
): Promise<NotificationPreferences> {
  const settings = { ...preferences };
  delete settings.emailChannel;
  const { data } = await api.put<{ data: NotificationPreferences }>('/notifications/preferences', settings);
  return data.data;
}
