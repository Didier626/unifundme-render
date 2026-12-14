import { PaginationArrow } from './PaginationArrow';
import { RefreshButton } from './RefreshButton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cancelCampaignInvitation, getCampaignTeam, inviteCampaignMember, removeCampaignMember, saveTeamPermissions, teamPermissionLabels, type TeamMember, type TeamPermissions, type TeamInvitation } from '../api/campaign-team.api';
import { useAsyncResource } from '../hooks/useAsyncResource';
import { createRequestId } from '../utils/requestId';
import { RequestErrorNotice } from './RequestErrorNotice';
import { TeamInvitationDetails } from './TeamInvitationDetails';

type TeamAction = { kind: 'invite'; email: string; requestId: string; resendOf?: string } | { kind: 'cancel'; id: string } | { kind: 'remove'; id: string };

const actions: Record<string, string> = { invited: 'Invitación enviada', resent: 'Invitación reenviada',
  cancelled: 'Invitación cancelada', accepted: 'Invitación aceptada', rejected: 'Invitación rechazada', removed: 'Integrante retirado',
  permissions_changed: 'Permisos modificados', update_published: 'Novedad publicada', milestone_created: 'Hito creado',
  milestone_updated: 'Hito actualizado', milestone_deleted: 'Hito eliminado', milestone_evidence_added: 'Evidencia añadida',
  reward_delivery_updated: 'Entrega de recompensa actualizada', reward_incident_resolved: 'Incidencia de recompensa resuelta' };

export function CampaignTeamPanel({ campaignId }: { campaignId: string }) {
  const token = localStorage.getItem('accessToken');
  return <TeamEditor key={`${token}:${campaignId}`} campaignId={campaignId} />;
}

function TeamEditor({ campaignId }: { campaignId: string }) {
  const [page, setPage] = useState(1);
  const load = useCallback(() => getCampaignTeam(campaignId, page), [campaignId, page]);
  const resource = useAsyncResource(load);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState<TeamAction | null>(null);
  const [confirm, setConfirm] = useState<TeamAction | null>(null);
  const requestIdentity = useRef<{ email: string; id: string; resendOf?: string } | null>(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function perform(action: TeamAction) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    setNotice('');
    setFailed(action);
    try {
      let invitation: TeamInvitation | null = null;
      if (action.kind === 'invite') invitation = await inviteCampaignMember(campaignId, action.email, action.requestId, action.resendOf);
      else if (action.kind === 'cancel') invitation = await cancelCampaignInvitation(campaignId, action.id);
      else await removeCampaignMember(campaignId, action.id);
      if (!mounted.current) return;
      const confirmed = invitation;
      resource.setData(previous => {
        if (!previous) return previous;
        const removedEmail = action.kind === 'remove' ? previous.members.find(member => member.userId === action.id)?.email : null;
        let invitations = previous.invitations.data.map<TeamInvitation>(item => {
          if (confirmed && item.id === confirmed.id) return confirmed;
          if (confirmed && action.kind === 'invite' && item.recipientEmail === confirmed.recipientEmail) {
            return { ...item, canResend: false,
              status: item.id === action.resendOf && item.status === 'pending' ? 'cancelled' : item.status };
          }
          if (removedEmail === item.recipientEmail) return { ...item, canRead: false, canResend: false };
          return item;
        });
        const added = Boolean(confirmed && action.kind === 'invite' && !invitations.some(item => item.id === confirmed.id));
        if (added && confirmed && page === 1) invitations = [confirmed, ...invitations].slice(0, previous.invitations.meta.itemsPerPage);
        const totalItems = previous.invitations.meta.totalItems + (added ? 1 : 0);
        return { ...previous,
          members: action.kind === 'remove' ? previous.members.filter(item => item.userId !== action.id) : previous.members,
          invitations: { data: invitations, meta: { ...previous.invitations.meta, totalItems, itemCount: invitations.length,
            totalPages: Math.max(1, Math.ceil(totalItems / previous.invitations.meta.itemsPerPage)) } },
        };
      });
      if (action.kind === 'invite') { setEmail(''); requestIdentity.current = null; }
      setFailed(null);
      setConfirm(null);
      const notices = { invite: 'Invitación enviada.', cancel: 'Invitación cancelada.', remove: 'Integrante retirado.' };
      setNotice(action.kind === 'invite' && confirmed?.status !== 'pending'
        ? 'La invitación ya se procesó. Se actualizó su estado.' : notices[action.kind]);
      if (action.kind === 'invite' && page !== 1) setPage(1);
      void resource.refetch();
    } catch (failure) {
      if (mounted.current) setError(failure);
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function invite(address: string, resendOf?: string) {
    const normalized = address.trim().toLowerCase();
    if (requestIdentity.current?.email !== normalized || requestIdentity.current?.resendOf !== resendOf) {
      requestIdentity.current = { email: normalized, id: createRequestId(), resendOf };
    }
    void perform({ kind: 'invite', email: normalized, requestId: requestIdentity.current.id, resendOf });
  }

  return <section aria-label="Equipo de campaña" className="space-y-6 p-5 md:p-8">
    <h2 className="text-xl font-bold">Equipo</h2>
    <RefreshButton label="Actualizar equipo" onClick={() => { setError(null); setFailed(null); void resource.refetch(); }} disabled={busy} refreshing={resource.loading || resource.refreshing} />
    <form onSubmit={event => { event.preventDefault(); invite(email); }} className="space-y-3 rounded-xl border bg-white p-5">
      <label className="block text-sm font-semibold">Correo de la cuenta registrada
        <input type="email" required maxLength={255} value={email} disabled={busy}
          onChange={event => setEmail(event.target.value)} className="mt-2 block w-full rounded-lg border px-3 py-2" />
      </label>
      <p className="text-sm text-gray-600">La invitación vence en siete días. Al aceptarla, la persona podrá consultar la campaña desde su área de colaboración. Reenviar deja sin efecto una invitación pendiente anterior y renueva el plazo.</p>
      <button type="submit" disabled={busy || resource.loading || Boolean(resource.error)}
        className="rounded-lg bg-green-800 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? 'Procesando equipo...' : 'Enviar invitación'}</button>
    </form>
    {notice && <p role="status" className="text-green-800">{notice}</p>}
    {Boolean(error) && <RequestErrorNotice error={error} fallback="No se pudo completar la operación. Puedes volver a intentarlo."
      onRetry={failed ? () => void perform(failed) : undefined} retrying={busy} />}
    {resource.loading && <p role="status">Cargando equipo...</p>}
    {Boolean(resource.error) && <RequestErrorNotice error={resource.error} fallback="No se pudo cargar el equipo. Los cambios confirmados se conservaron."
      stale={Boolean(resource.data)} onRetry={resource.refetch} retrying={resource.refreshing} />}
    {confirm && <div role="group" aria-label="Confirmar cambio de equipo" className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4">
      <p>{confirm.kind === 'remove' ? '¿Retirar a esta persona del equipo? Perderá el acceso a la campaña.' : '¿Cancelar esta invitación?'}</p>
      <button type="button" disabled={busy} onClick={() => void perform(confirm)} className="mr-4 font-semibold text-red-800">Confirmar</button>
      <button type="button" disabled={busy} onClick={() => setConfirm(null)} className="action-button ">Volver</button>
    </div>}
    {resource.data && <>
      <section aria-label="Integrantes del equipo" className="space-y-3">
        <h3 className="font-bold">Integrantes</h3>
        {!resource.data.members.length && !resource.error && <p className="text-gray-600">Todavía no hay colaboradores en el equipo.</p>}
        {resource.data.members.map(member => <article key={member.userId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4">
          <div><h4 className="font-semibold">{member.email}</h4><p className="text-sm text-gray-600">Integrante desde {new Date(member.joinedAt).toLocaleString('es-BO')}</p></div>
          <button type="button" disabled={busy || resource.refreshing} onClick={() => setConfirm({ kind: 'remove', id: member.userId })} className="font-semibold text-red-700">Retirar integrante</button>
          <MemberPermissions key={`${member.userId}:${member.permissionsVersion}`} campaignId={campaignId} member={member} disabled={busy || resource.refreshing}
            onSaved={saved => {
              setNotice('Permisos actualizados.');
              resource.setData(previous => previous ? { ...previous, members: previous.members.map(item => item.userId === member.userId ? { ...item, ...saved } : item) } : null);
              void resource.refetch();
            }} />
        </article>)}
      </section>
      <section aria-label="Invitaciones del equipo" className="space-y-3">
        <h3 className="font-bold">Invitaciones</h3>
        {!resource.data.invitations.data.length && !resource.error && <p className="text-gray-600">Todavía no enviaste invitaciones.</p>}
        {resource.data.invitations.data.map(item => <article key={item.id} className="space-y-3 rounded-xl border bg-white p-4">
          <h4 className="font-semibold">{item.recipientEmail}</h4>
          <TeamInvitationDetails invitation={item} />
          <div className="flex flex-wrap gap-4">
            {item.status === 'pending' && <button type="button" disabled={busy || resource.refreshing} onClick={() => setConfirm({ kind: 'cancel', id: item.id })} className="font-semibold text-red-700">Cancelar invitación</button>}
            {item.canResend && <button type="button" disabled={busy || resource.refreshing} onClick={() => invite(item.recipientEmail, item.id)} className="font-semibold text-green-800">Reenviar invitación</button>}
          </div>
        </article>)}
        {resource.data.invitations.meta.totalPages > 1 && <nav aria-label="Páginas de invitaciones del equipo" className="flex items-center gap-4">
          <PaginationArrow direction="previous" disabled={busy || page <= 1} onClick={() => setPage(page - 1)} />
          <span>Página {page} de {resource.data.invitations.meta.totalPages}</span>
          <PaginationArrow direction="next" disabled={busy || page >= resource.data.invitations.meta.totalPages} onClick={() => setPage(page + 1)} />
        </nav>}
      </section>
      <section aria-label="Actividad reciente del equipo" className="space-y-3">
        <h3 className="font-bold">Actividad reciente del equipo</h3>
        <ul className="space-y-2 text-sm text-gray-600">{resource.data.recentEvents.map(event =>
          <li key={event.id}>{actions[event.action] ?? event.action} · {event.actorEmail ?? 'Cuenta retirada'} · {event.recipientEmail ?? 'Cuenta retirada'} · {new Date(event.createdAt).toLocaleString('es-BO')}
            {event.entityId && <span className="block break-all">{event.details?.title ?? event.entityType}: {event.entityId}{event.details?.status ? ` · ${event.details.status}` : ''}</span>}
            {event.details?.after && <span className="block">{(Object.keys(teamPermissionLabels) as (keyof TeamPermissions)[]).map(permission => `${teamPermissionLabels[permission]}: ${event.details?.before?.[permission] ? 'sí' : 'no'} → ${event.details?.after?.[permission] ? 'sí' : 'no'}`).join(' · ')}</span>}
          </li>)}</ul>
      </section>
    </>}
  </section>;
}

function MemberPermissions({ campaignId, member, disabled, onSaved }: {
  campaignId: string; member: TeamMember; disabled: boolean; onSaved: (saved: Pick<TeamMember, 'permissions' | 'permissionsVersion'>) => void;
}) {
  const [draft, setDraft] = useState(member.permissions);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function save() {
    if (pending.current || disabled) return;
    pending.current = true; setBusy(true); setError(null);
    try {
      const saved = await saveTeamPermissions(campaignId, member, draft);
      if (mounted.current) onSaved(saved);
    } catch (failure) { if (mounted.current) setError(failure); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }
  return <form aria-label={`Permisos de ${member.email}`} className="w-full space-y-3 border-t pt-3" onSubmit={event => { event.preventDefault(); void save(); }}>
    <fieldset disabled={disabled || busy} className="space-y-2">
      <legend className="font-semibold">Tareas permitidas</legend>
      {(Object.keys(teamPermissionLabels) as (keyof TeamPermissions)[]).map(permission => <label key={permission} className="flex items-center gap-2">
        <input type="checkbox" checked={draft[permission]} onChange={event => setDraft(previous => ({ ...previous, [permission]: event.target.checked }))} />{teamPermissionLabels[permission]}
      </label>)}
      <button type="submit" className="action-button font-semibold text-green-800">{busy ? 'Guardando permisos...' : 'Guardar permisos'}</button>
    </fieldset>
    {Boolean(error) && <RequestErrorNotice error={error} fallback="No se pudieron guardar los permisos. Tu selección se conserva. Si cambiaron en otra sesión, actualiza el equipo." onRetry={save} retrying={busy} />}
  </form>;
}
