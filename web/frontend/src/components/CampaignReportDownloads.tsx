import { useRef, useState } from 'react';
import { downloadCampaignReport } from '../api/campaign.api';
import { RequestErrorNotice } from './RequestErrorNotice';

export function CampaignReportDownloads({ campaignId }: { campaignId: string }) {
  const lock = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(null);

  async function download(format: 'pdf' | 'csv') {
    if (lock.current) return;
    lock.current = true;
    setPending(format);
    setFailure(null);
    try {
      await downloadCampaignReport(campaignId, format);
    } catch (error) {
      setFailure(error);
    } finally {
      lock.current = false;
      setPending(null);
    }
  }

  return <section aria-label="Reportes de campaña" className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
    <h3 className="font-bold text-slate-900">Reporte general de campaña</h3>
    <div className="flex flex-wrap gap-3">
      {(['pdf', 'csv'] as const).map(format => <button key={format} type="button" disabled={pending !== null}
        onClick={() => void download(format)} className="rounded-xl border border-green-200 px-4 py-2 font-semibold disabled:opacity-50">
        {pending === format ? 'Preparando reporte…' : `Descargar reporte ${format.toUpperCase()}`}
      </button>)}
    </div>
    {failure !== null && <RequestErrorNotice error={failure} fallback="No se pudo descargar el reporte. Vuelve a elegir el formato para reintentar." />}
  </section>;
}
