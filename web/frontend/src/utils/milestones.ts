import type {CampaignMilestone, MilestoneStatus} from '../types/campaign.types';

export const milestoneStatusLabels: Record<MilestoneStatus,string> = {
  pending:'Pendiente', in_progress:'En progreso', completed:'Completado', delayed:'Retrasado',
};

export function orderMilestones(items: CampaignMilestone[]): CampaignMilestone[] {
  return [...items].sort((a,b)=>a.sortOrder-b.sortOrder || (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999') || a.id.localeCompare(b.id));
}

export function milestoneDate(value: string | null): string {
  if (!value) return 'Sin fecha';
  const date = new Date(value.slice(0,10)+'T12:00:00');
  return Number.isNaN(date.getTime()) ? 'Sin fecha' : date.toLocaleDateString('es-BO');
}

export function safeEvidenceUrl(value: string): string | undefined {
  return /^(?:https?:\/\/|\/(?!\/))/i.test(value) ? value : undefined;
}
