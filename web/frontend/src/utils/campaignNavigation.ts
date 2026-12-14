export type CampaignTab = 'historia' | 'transparencia' | 'actualizaciones' | 'comentarios';
export type CampaignTrackingSection = 'hitos' | 'bitacora';

export function campaignNavigation(params: URLSearchParams, hash = ''): { tab: CampaignTab; trackingSection: CampaignTrackingSection } {
  const requestedTab = params.get('tab');
  const section = params.get('section') ?? params.get('subtab') ?? params.get('subTab') ?? hash.replace(/^#/, '');
  const trackingSection = section === 'bitacora' ? 'bitacora' : 'hitos';
  // Preserve old tracking destinations inside the transparency section.
  if (requestedTab === 'transparencia' && (section === 'hitos' || section === 'bitacora')) {
    return { tab: 'actualizaciones', trackingSection };
  }
  const tab = requestedTab === 'transparencia' || requestedTab === 'actualizaciones' || requestedTab === 'comentarios'
    ? requestedTab : 'historia';

  return { tab, trackingSection };
}
