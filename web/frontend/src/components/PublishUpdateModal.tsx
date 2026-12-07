import type { CampaignAttachment } from '../types/campaign-content.types';
import { getApiErrorMessage } from '../utils/apiError.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useModalSession } from '../hooks/useModalSession';
import { X, Send, Image, Video, FileText, Loader2 } from 'lucide-react';
import { createRequestId } from '../utils/requestId';
import { createCampaignUpdate } from '../api/campaign.api';

interface Props {
  campaignId: string;
  campaignTitle: string;
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  collaboration?: boolean;
}

export function PublishUpdateModal(props: Props) {
  return props.open ? <PublishUpdateContent key={props.campaignId} {...props} /> : null;
}

function PublishUpdateContent({ campaignId, campaignTitle, onClose, onSuccess, collaboration = false }: Props) {
  const session = useModalSession(onClose);
  const [clientId] = useState(createRequestId);
  const pending = useRef(false);
  const confirmed = useRef(false);
  const previewReader = useRef<FileReader | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [attachmentType, setAttachmentType] = useState<'text' | 'image' | 'video'>('text');
  const [attachmentValue, setAttachmentValue] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const cancelPreview = useCallback(() => {
    const reader = previewReader.current;
    previewReader.current = null;
    if (reader?.readyState === FileReader.LOADING) reader.abort();
  }, []);
  useEffect(() => cancelPreview, [cancelPreview]);
  const locked = loading || successMsg !== null;

  const handleClose = () => {
    if (pending.current) return;
    cancelPreview();
    session.close();
  };

  const handleTabChange = (type: 'text' | 'image' | 'video') => {
    if (pending.current || confirmed.current) return;
    cancelPreview();
    setAttachmentType(type);
    setAttachmentValue('');
    setSelectedFile(null);
    setFilePreview(null);
    setError(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (pending.current || confirmed.current) return;
    const file = e.target.files?.[0];
    if (file) {
      cancelPreview();
      setSelectedFile(file);
      setFilePreview(null);
      const reader = new FileReader();
      previewReader.current = reader;
      reader.onloadend = () => {
        if (session.isActive() && previewReader.current === reader) {
          setFilePreview(typeof reader.result === 'string' ? reader.result : null);
        }
      };
      reader.readAsDataURL(file);
      setError(null);
    }
  };

  const removeFile = () => {
    if (pending.current || confirmed.current) return;
    cancelPreview();
    setSelectedFile(null);
    setFilePreview(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pending.current || confirmed.current || !session.isActive()) return;
    if (!title.trim() || title.length < 3) {
      setError('El título debe tener al menos 3 caracteres.');
      return;
    }
    if (!content.trim() || content.length < 10) {
      setError('El contenido debe tener al menos 10 caracteres.');
      return;
    }
    if (attachmentType !== 'text' && !selectedFile) {
      setError(`Debes seleccionar un archivo de ${attachmentType === 'image' ? 'imagen' : 'video'} para continuar.`);
      return;
    }

    pending.current = true;
    setLoading(true);
    setError(null);
    setSuccessMsg(null);

    const attachments: CampaignAttachment[] = [];
    if (attachmentType === 'text' && attachmentValue.trim()) {
      attachments.push({ type: 'text', text: attachmentValue.trim() });
    }

    try {
      await createCampaignUpdate(
        campaignId,
        {
          clientId,
          title: title.trim(),
          content: content.trim(),
          isPublic: true,
          attachments,
        },
        attachmentType !== 'text' && selectedFile ? selectedFile : undefined,
        collaboration
      );
    } catch (err: unknown) {
      if (!session.isActive()) return;
      setError(
        getApiErrorMessage(err, '') ||
        'Ocurrió un error al intentar publicar la novedad.'
      );
      return;
    } finally {
      pending.current = false;
      if (session.isActive()) setLoading(false);
    }
    if (!session.isActive()) return;
    confirmed.current = true;
    cancelPreview();
    setSuccessMsg('Novedad publicada exitosamente.');
    session.closeAfter(1500);
    onSuccess?.();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="publish-update-title"
      className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4 animate-in fade-in duration-250"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        className="w-full max-w-lg bg-white rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-250"
        style={{ border: '1px solid var(--neutral-200)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 md:px-6 py-4 border-b border-slate-100 bg-slate-50/50 shrink-0">
          <div>
            <h3 id="publish-update-title" className="text-lg font-black text-slate-800 tracking-tight">Publicar novedad</h3>
            <p className="text-xs font-semibold text-[var(--brand-green)] line-clamp-1">{campaignTitle}</p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={loading}
            aria-label="Cerrar publicación de novedad"
            className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 transition-colors shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 md:p-6 flex flex-col gap-4">
          {error && (
            <div role="alert" className="p-3.5 bg-red-50 border border-red-100 rounded-2xl text-[12px] font-bold text-red-600">
              {error}
            </div>
          )}

          {successMsg && (
            <div role="status" className="p-3.5 bg-[var(--brand-green-50)] border border-gray-100 rounded-2xl text-[12px] font-bold text-[var(--brand-green-700)]">
              {successMsg}
            </div>
          )}

          {/* Title */}
          <div>
            <label className="block text-[11px] font-black text-slate-400 tracking-widest mb-1.5">
              Título
            </label>
            <input
              type="text"
              required
              disabled={locked}
              placeholder="Ej. ¡Llegamos al 50% de nuestra meta!"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-[13px] font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-[var(--brand-green)]/20 focus:border-[var(--brand-green)] transition-all"
            />
          </div>

          {/* Content */}
          <div>
            <label className="block text-[11px] font-black text-slate-400 tracking-widest mb-1.5">
              Contenido de la novedad
            </label>
            <textarea
              required
              disabled={locked}
              rows={4}
              placeholder="Describe la actualización o avance reciente de tu proyecto..."
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-[13px] font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-[var(--brand-green)]/20 focus:border-[var(--brand-green)] transition-all resize-none"
            />
          </div>

          {/* Attachment Selector */}
          <div>
            <label className="block text-[11px] font-black text-slate-400 tracking-widest mb-2">
              Agregar adjunto (opcional)
            </label>
            <div className="flex flex-col sm:flex-row bg-slate-100 p-1.5 rounded-2xl gap-1 mb-3">
              <button
                type="button"
                onClick={() => handleTabChange('text')}
                disabled={locked}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-[12px] font-bold transition-all ${
                  attachmentType === 'text' ? 'bg-white text-[var(--brand-green-700)] shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <FileText size={14} /> Texto extra
              </button>
              <button
                type="button"
                onClick={() => handleTabChange('image')}
                disabled={locked}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-[12px] font-bold transition-all ${
                  attachmentType === 'image' ? 'bg-white text-[var(--brand-green-700)] shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Image size={14} /> Imagen (local)
              </button>
              <button
                type="button"
                onClick={() => handleTabChange('video')}
                disabled={locked}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-[12px] font-bold transition-all ${
                  attachmentType === 'video' ? 'bg-white text-[var(--brand-green-700)] shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Video size={14} /> Video (local)
              </button>
            </div>

            {attachmentType === 'text' ? (
              <input
                type="text"
                disabled={locked}
                placeholder="Texto descriptivo adicional o pie de foto..."
                value={attachmentValue}
                onChange={(e) => setAttachmentValue(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-[13px] font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-[var(--brand-green)]/20 focus:border-[var(--brand-green)] transition-all"
              />
            ) : (
              <div 
                className={`relative h-[160px] rounded-2xl border-2 border-dashed transition-all flex flex-col items-center justify-center overflow-hidden cursor-pointer ${
                  filePreview ? 'border-[var(--brand-green)] bg-[var(--brand-green-50)]/10' : 'border-slate-200 hover:border-[var(--brand-green-200)] hover:bg-slate-50/50'
                }`}
                onClick={() => { if (!locked) document.getElementById('update-file-upload')?.click(); }}
              >
                {filePreview ? (
                  attachmentType === 'image' ? (
                    <img src={filePreview} className="w-full h-full object-cover" alt="Preview" />
                  ) : (
                    <video src={filePreview} className="w-full h-full object-cover" muted playsInline />
                  )
                ) : (
                  <div className="flex flex-col items-center text-slate-400 px-4 text-center">
                    <div className="w-10 h-10 bg-slate-50 rounded-full flex items-center justify-center mb-2 border border-slate-100">
                      {attachmentType === 'image' ? <Image size={18} className="text-slate-400" /> : <Video size={18} className="text-slate-400" />}
                    </div>
                    <p className="text-[12px] font-bold text-slate-600">
                      Seleccionar {attachmentType === 'image' ? 'imagen' : 'video'} local
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      Soporta JPG, PNG, WEBP, MP4, WEBM
                    </p>
                  </div>
                )}
                <input 
                  id="update-file-upload" 
                  type="file" 
                  accept={attachmentType === 'image' ? 'image/*' : 'video/*'} 
                  className="hidden" 
                  disabled={locked}
                  onChange={handleFileChange} 
                />
                {filePreview && (
                  <button
                    type="button"
                    disabled={locked}
                    aria-label="Quitar adjunto"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeFile();
                    }}
                    className="absolute top-2 right-2 p-1.5 bg-slate-900/60 hover:bg-slate-900/80 rounded-lg text-white transition-colors"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Action buttons */}
          <div className="flex flex-col sm:flex-row gap-3 mt-4 border-t border-slate-100 pt-5 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={handleClose}
              className="flex-1 py-3 rounded-2xl border border-slate-200 text-slate-700 font-bold text-[13px] transition-all hover:bg-slate-50 active:scale-95 text-center"
            >
              {successMsg ? 'Cerrar' : 'Cancelar'}
            </button>
            <button
              type="submit"
              disabled={locked}
              className="flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl bg-[var(--brand-green)] hover:bg-[var(--brand-green-700)] text-white font-bold text-[13px] transition-all active:scale-95 shadow-lg shadow-[var(--brand-green-50)]/20 disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 size={16} className="animate-spin" /> Publicando...
                </>
              ) : (
                <>
                  <Send size={15} /> Publicar
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
