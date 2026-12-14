import { AdminLayout } from '../../components/admin/AdminLayout';
import { ChatPage } from '../ChatPage';

export function AdminChatPage() {
  return <AdminLayout><ChatPage administrative /></AdminLayout>;
}
