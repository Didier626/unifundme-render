import { AdminLayout } from '../../components/admin/AdminLayout';
import { AccountSettingsPage } from '../AccountSettingsPage';

export function AdminAccountSettingsPage() {
  return <AdminLayout><AccountSettingsPage administrative /></AdminLayout>;
}
