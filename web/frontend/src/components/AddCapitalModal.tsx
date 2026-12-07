import { getApiErrorMessage } from '../utils/apiError.ts';
import { useRef, useState } from 'react';
import { useModalSession } from '../hooks/useModalSession';
import { addCapital } from '../api/investor.api';
import {
  X,
  TrendingUp,
  DollarSign,
  StickyNote,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowUpCircle,
} from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  currentAvailable: number | null;
  currentMax: number | null;
}

export function AddCapitalModal(props: Props) {
  return props.isOpen ? <AddCapitalContent {...props} /> : null;
}

function AddCapitalContent({ onClose, onSuccess, currentAvailable, currentMax }: Props) {
  const session = useModalSession(onClose);
  const pending = useRef(false);
  const confirmed = useRef(false);
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ newMax: number; availableCapital: number } | null>(null);

  const presetAmounts = [5000, 10000, 25000, 50000];

  const formatCurrency = (val: number) => {
    const formatted = new Intl.NumberFormat('es-BO', {
      maximumFractionDigits: 0,
    }).format(val);
    return `Bs. ${formatted}`;
  };

  const parsedAmount = Number(amount) || 0;
  const previewNewMax = (currentMax || 0) + parsedAmount;
  const previewAvailable = (currentAvailable || 0) + parsedAmount;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pending.current || confirmed.current || !session.isActive()) return;
    if (parsedAmount < 100) {
      setError('El monto mínimo es Bs. 100');
      return;
    }
    setError(null);
    pending.current = true;
    setLoading(true);

    let result;
    try {
      result = await addCapital(parsedAmount, notes || undefined);
    } catch (err: unknown) {
      if (!session.isActive()) return;
      const msg = getApiErrorMessage(err, '') || 'Error al procesar la solicitud.';
      setError(Array.isArray(msg) ? msg[0] : msg);
      return;
    } finally {
      pending.current = false;
      if (session.isActive()) setLoading(false);
    }
    if (!session.isActive()) return;
    confirmed.current = true;
    setSuccess(result);
    // The saved balance is refreshed even if the success screen is closed early.
    session.closeAfter(2200);
    onSuccess();
  };

  const handleClose = () => {
    if (pending.current) return;
    session.close();
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="add-capital-title" className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-sm animate-in fade-in duration-200"
        onClick={handleClose}
      />

      {/* Modal */}
      <div className="relative bg-white rounded-[28px] w-full max-w-[480px] max-h-[90vh] flex flex-col shadow-2xl shadow-[var(--neutral-900)]/20/10 animate-in zoom-in-95 fade-in slide-in-from-bottom-4 duration-300 overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-r from-[var(--neutral-900)] to-[var(--brand-green)] p-6 pb-8 relative overflow-hidden shrink-0">
          <div className="absolute inset-0 opacity-10" style={{
            backgroundImage: 'radial-gradient(circle at 20% 50%, color-mix(in srgb,var(--neutral-white) 30%,transparent) 0%, transparent 50%), radial-gradient(circle at 80% 20%, color-mix(in srgb,var(--neutral-white) 20%,transparent) 0%, transparent 40%)',
          }} />
          <button
            onClick={handleClose}
            type="button"
            aria-label="Cerrar aumento de capital"
            disabled={loading}
            className="absolute top-4 right-4 z-20 w-8 h-8 flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-all border-none cursor-pointer disabled:opacity-50"
          >
            <X size={16} strokeWidth={3} />
          </button>
          <div className="flex items-center gap-3 pr-8 relative z-10">
            <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
              <ArrowUpCircle size={22} className="text-white" strokeWidth={2.5} />
            </div>
            <div>
              <h2 id="add-capital-title" className="text-white font-black text-[18px] tracking-tight leading-none mb-1">
                Aumentar capital
              </h2>
              <p className="text-white/60 text-[12px] font-bold">
                Inyecta fondos a tu cuenta de donador
              </p>
            </div>
          </div>
        </div>

        {/* Success State */}
        {success ? (
          <div role="status" className="p-10 text-center animate-in zoom-in-95 fade-in duration-300 overflow-y-auto">
            <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-[var(--brand-green-50)] flex items-center justify-center">
              <CheckCircle2 size={32} className="text-[var(--brand-green)]" strokeWidth={2.5} />
            </div>
            <h3 className="text-xl font-black text-[var(--neutral-900)] tracking-tight mb-2">
              ¡Capital aumentado!
            </h3>
            <p className="text-[14px] text-slate-500 font-medium mb-4">
              Tu nuevo capital disponible es
            </p>
            <p className="text-3xl font-black text-[var(--brand-green)] tracking-tighter">
              {formatCurrency(success.availableCapital)}
            </p>
          </div>
        ) : (
          /* Form */
          <form onSubmit={handleSubmit} className="p-6 overflow-y-auto">
            {/* Current Balance Display */}
            <div className="bg-slate-50 rounded-2xl p-4 mb-6 flex items-center justify-between">
              <div className="text-[11px] font-black text-slate-400 tracking-widest">
                Capital actual
              </div>
              <div className="text-[18px] font-black text-[var(--neutral-900)] tracking-tight">
                {currentAvailable !== null ? formatCurrency(currentAvailable) : 'N/D'}
              </div>
            </div>

            {/* Amount Input */}
            <label className="block mb-2">
              <span className="text-[11px] font-black text-slate-400 tracking-widest flex items-center gap-1.5 mb-2">
                <DollarSign size={12} strokeWidth={3} />
                Monto a agregar
              </span>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-black text-[15px]">Bs.</span>
                <input
                  type="number"
                  value={amount}
                  onChange={(e) => { setAmount(e.target.value); setError(null); }}
                  placeholder="10.000"
                  min={100}
                  step={100}
                  required
                  disabled={loading}
                  className="w-full pl-14 pr-4 py-3.5 rounded-xl border-2 border-slate-200 focus:border-[var(--brand-green)] focus:ring-2 focus:ring-[var(--brand-green-50)] text-[18px] font-black text-[var(--neutral-900)] tracking-tight transition-all outline-none disabled:opacity-50 bg-white"
                  style={{ appearance: 'textfield' }}
                />
              </div>
            </label>

            {/* Quick Amounts */}
            <div className="flex gap-2 mb-6 mt-3">
              {presetAmounts.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => { setAmount(String(preset)); setError(null); }}
                  disabled={loading}
                  className={`flex-1 py-2 rounded-xl text-[12px] font-black tracking-tight transition-all border-2 cursor-pointer disabled:opacity-50 ${
                    parsedAmount === preset
                      ? 'bg-[var(--brand-green)] text-white border-[var(--brand-green)]'
                      : 'bg-white text-slate-500 border-slate-200 hover:border-[var(--brand-green)] hover:text-[var(--brand-green)]'
                  }`}
                >
                  {formatCurrency(preset)}
                </button>
              ))}
            </div>

            {/* Notes */}
            <label className="block mb-6">
              <span className="text-[11px] font-black text-slate-400 tracking-widest flex items-center gap-1.5 mb-2">
                <StickyNote size={12} strokeWidth={3} />
                Notas (opcional)
              </span>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ej: Recarga para Q2 2026"
                maxLength={500}
                disabled={loading}
                className="w-full px-4 py-3 rounded-xl border-2 border-slate-200 focus:border-[var(--brand-green)] focus:ring-2 focus:ring-[var(--brand-green-50)] text-[14px] font-medium text-[var(--neutral-900)] transition-all outline-none disabled:opacity-50 bg-white"
              />
            </label>

            {/* Preview */}
            {parsedAmount >= 100 && (
              <div className="bg-[var(--brand-green-50)] rounded-2xl p-4 mb-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
                <div className="flex items-center gap-2 mb-3">
                  <TrendingUp size={14} className="text-[var(--brand-green)]" strokeWidth={3} />
                  <span className="text-[11px] font-black text-[var(--brand-green)] tracking-widest">
                    Previsualización
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="text-[10px] font-bold text-[var(--brand-green)]/60 tracking-widest mb-1">
                      Nuevo límite
                    </div>
                    <div className="text-[16px] font-black text-[var(--neutral-900)] tracking-tight">
                      {formatCurrency(previewNewMax)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold text-[var(--brand-green)]/60 tracking-widest mb-1">
                      Nuevo disponible
                    </div>
                    <div className="text-[16px] font-black text-[var(--brand-green)] tracking-tight">
                      {formatCurrency(previewAvailable)}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Error */}
            {error && (
              <div role="alert" className="bg-red-50 border border-red-100 text-red-700 text-[13px] font-bold rounded-xl px-4 py-3 mb-4 flex items-center gap-2 animate-in fade-in duration-200">
                <AlertCircle size={16} strokeWidth={2.5} />
                {error}
              </div>
            )}

            {/* Submit */}
            <button
              type="submit"
              disabled={loading || parsedAmount < 100}
              className="w-full py-4 rounded-2xl bg-[var(--brand-green)] hover:bg-[var(--neutral-900)] text-white font-black text-[15px] tracking-tight transition-all shadow-lg shadow-[var(--brand-green)]/20/20 border-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98] flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <Loader2 size={18} className="animate-spin" strokeWidth={3} />
                  Procesando...
                </>
              ) : (
                <>
                  <ArrowUpCircle size={18} strokeWidth={2.5} />
                  Confirmar +{parsedAmount >= 100 ? formatCurrency(parsedAmount) : 'Bs. 0'}
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
