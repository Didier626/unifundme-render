import type { TeamInvitation } from '../api/campaign-team.api';

const invitationLabels: Record<TeamInvitation['status'], string> = {
  pending: 'Pendiente', accepted: 'Aceptada', rejected: 'Rechazada', cancelled: 'Cancelada', expired: 'Vencida',
};

export function TeamInvitationDetails({ invitation }: { invitation: TeamInvitation }) {
  return <div className="space-y-4">
    <span className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${invitation.status === 'accepted' && invitation.canRead
      ? 'bg-green-50 text-green-800' : invitation.status === 'pending' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>
      {invitationLabels[invitation.status]}{invitation.status === 'accepted' && !invitation.canRead ? ' · Acceso retirado' : ''}
    </span>
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="collaboration-field"><dt>Invitada por</dt><dd>{invitation.inviterEmail}</dd></div>
      <div className="collaboration-field"><dt>Fecha de invitación</dt><dd><time dateTime={invitation.createdAt}>{new Date(invitation.createdAt).toLocaleString('es-BO')}</time></dd></div>
      <div className="collaboration-field"><dt>Vencimiento</dt><dd><time dateTime={invitation.expiresAt}>{new Date(invitation.expiresAt).toLocaleString('es-BO')}</time></dd></div>
      {invitation.respondedAt && <div className="collaboration-field"><dt>Resuelta</dt><dd><time dateTime={invitation.respondedAt}>{new Date(invitation.respondedAt).toLocaleString('es-BO')}</time></dd></div>}
    </dl>
  </div>;
}
