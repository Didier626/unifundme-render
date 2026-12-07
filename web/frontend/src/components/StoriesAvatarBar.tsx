import { useAsyncResource } from '../hooks/useAsyncResource.ts';
import { useEffect, useRef, useState, useCallback } from 'react';
import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  getRecentStories,
  type CampaignStoryGroup,
  type StoryItem,
} from '../api/public-campaigns.api';
import { getImageUrl } from '../utils/image.utils';
import { RequestErrorNotice } from './RequestErrorNotice';

// ─── localStorage helpers ────────────────────────────────────────────────────
const STORAGE_KEY = 'cf_story_seen';

function latestStoryDate(stories: StoryItem[]): string | undefined {
  let latest: string | undefined;
  let latestTimestamp = -Infinity;
  for (const story of stories) {
    const timestamp = new Date(story.createdAt).getTime();
    if (timestamp > latestTimestamp) {
      latest = story.createdAt;
      latestTimestamp = timestamp;
    }
  }
  return latest;
}

function getSeenMap(): Record<string, string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
    return Object.fromEntries(Object.entries(stored).filter(([, value]) =>
      typeof value === 'string' && Number.isFinite(Date.parse(value)),
    ));
  } catch {
    return {};
  }
}

function markSeen(campaignId: string, latestAt: string) {
  const map = getSeenMap();
  map[campaignId] = latestAt;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // The component keeps the seen state for this session when persistence is unavailable.
  }
}

function isUnseen(campaignId: string, latestAt: string): boolean {
  const map = getSeenMap();
  const seen = map[campaignId];
  if (!seen) return true;
  return new Date(latestAt).getTime() > new Date(seen).getTime();
}

// ─── Avatar ───────────────────────────────────────────────────────────────────

interface AvatarProps {
  group: CampaignStoryGroup;
  unseen: boolean;
  onClick: () => void;
}

function StoryAvatar({ group, unseen, onClick }: AvatarProps) {
  const imgSrc = getImageUrl(group.entrepreneurAvatar) || getImageUrl(group.campaignCoverImageUrl);
  const initials = group.entrepreneurName
    .split(' ')
    .map(w => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <button
      onClick={onClick}
      id={`story-avatar-${group.campaignId}`}
      title={group.campaignTitle}
      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', flexShrink: 0 }}
      className="flex flex-col items-center gap-2"
    >
      <div
        style={{
          padding: '3px',
          borderRadius: '50%',
          background: unseen
            ? 'linear-gradient(135deg, var(--brand-green-400), var(--brand-green-500), var(--brand-green-400))'
            : 'transparent',
          border: unseen ? 'none' : '2px solid var(--neutral-300)',
          transition: 'all 0.3s ease',
        }}
      >
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: '50%',
            background: unseen ? 'var(--neutral-white)' : 'var(--neutral-100)',
            padding: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          {imgSrc ? (
            <img
              src={imgSrc}
              alt={group.entrepreneurName}
              style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }}
            />
          ) : (
            <span
              style={{
                width: '100%',
                height: '100%',
                borderRadius: '50%',
                background: unseen
                  ? 'linear-gradient(135deg, var(--brand-green-400), var(--brand-green-500))'
                  : 'linear-gradient(135deg, var(--neutral-900), var(--brand-green))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--neutral-white)',
                fontSize: 16,
                fontWeight: 900,
                letterSpacing: 1,
              }}
            >
              {initials}
            </span>
          )}
        </div>
      </div>
      <span
        style={{
          fontSize: 10,
          fontWeight: 700,
          color: 'var(--neutral-700)',
          maxWidth: 66,
          textAlign: 'center',
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
        }}
      >
        {group.campaignTitle}
      </span>
    </button>
  );
}

// ─── Story Viewer Modal ───────────────────────────────────────────────────────

interface ViewerProps {
  group: CampaignStoryGroup;
  onClose: () => void;
  onPrevGroup: (() => void) | null;
  onNextGroup: (() => void) | null;
}

function StoryViewer({ group, onClose, onPrevGroup, onNextGroup }: ViewerProps) {
  const [currentIdx, setCurrentIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const DURATION = 6000;
  const TICK = 50;

  const story: StoryItem = group.stories[currentIdx];
  const totalStories = group.stories.length;
  const attachment = story.attachments?.[0];

  const next = useCallback(() => {
    if (currentIdx < totalStories - 1) {
      setCurrentIdx(idx => idx + 1);
      setProgress(0);
    } else {
      if (onNextGroup) onNextGroup();
      else onClose();
    }
  }, [currentIdx, totalStories, onNextGroup, onClose]);

  const prev = () => {
    if (currentIdx > 0) {
      setCurrentIdx(idx => idx - 1);
      setProgress(0);
    } else if (onPrevGroup) {
      onPrevGroup();
    }
  };

  useEffect(() => {
    let elapsed = 0;
    const interval = setInterval(() => {
      elapsed += TICK;
      if (elapsed >= DURATION) {
        clearInterval(interval);
        next();
        return;
      }
      setProgress((elapsed / DURATION) * 100);
    }, TICK);
    return () => clearInterval(interval);
  }, [currentIdx, next]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  const imgSrc = getImageUrl(group.entrepreneurAvatar) || getImageUrl(group.campaignCoverImageUrl);
  const initials = group.entrepreneurName.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();

  return (
    <div
      id="story-viewer-overlay"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'color-mix(in srgb,var(--neutral-black) 85%,transparent)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
      }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: 420,
          height: '80vh',
          maxHeight: 720,
          borderRadius: 24,
          overflow: 'hidden',
          background: 'var(--neutral-900)',
          boxShadow: '0 32px 64px color-mix(in srgb,var(--neutral-black) 60%,transparent)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Progress bars */}
        <div style={{ display: 'flex', gap: 4, padding: '14px 14px 0', zIndex: 10, position: 'relative' }}>
          {group.stories.map((_, i) => (
            <div
              key={i}
              style={{ flex: 1, height: 3, borderRadius: 4, background: 'color-mix(in srgb,var(--neutral-white) 25%,transparent)', overflow: 'hidden' }}
            >
              <div
                style={{
                  height: '100%',
                  background: 'linear-gradient(90deg, var(--brand-green-400), var(--brand-green-500))',
                  width: i < currentIdx ? '100%' : i === currentIdx ? `${progress}%` : '0%',
                  transition: i === currentIdx ? 'none' : 'width 0.1s',
                  borderRadius: 4,
                }}
              />
            </div>
          ))}
        </div>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', zIndex: 10, position: 'relative' }}>
          <div style={{ width: 38, height: 38, borderRadius: '50%', overflow: 'hidden', flexShrink: 0 }}>
            {imgSrc ? (
              <img src={imgSrc} alt={group.entrepreneurName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <div style={{ width: '100%', height: '100%', background: 'linear-gradient(135deg,var(--brand-green-400),var(--brand-green-500))', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--neutral-white)', fontWeight: 900, fontSize: 14 }}>
                {initials}
              </div>
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 800, color: 'var(--neutral-white)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{group.campaignTitle}</p>
            <p style={{ margin: 0, fontSize: 11, color: 'color-mix(in srgb,var(--neutral-white) 50%,transparent)', fontWeight: 500 }}>{group.entrepreneurName}</p>
          </div>
          <button
            id="story-viewer-close"
            onClick={onClose}
            style={{ background: 'color-mix(in srgb,var(--neutral-white) 10%,transparent)', border: 'none', borderRadius: 8, width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--neutral-white)', flexShrink: 0 }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Content */}
        <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
          {attachment?.type === 'image' && getImageUrl(attachment.url) ? (
            <img src={getImageUrl(attachment.url)} alt={story.title} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : attachment?.type === 'video' && attachment.url ? (
            <video key={attachment.url} src={attachment.url} autoPlay muted playsInline loop style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(160deg, var(--neutral-900), var(--neutral-800), var(--neutral-800))' }} />
          )}

          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, color-mix(in srgb,var(--neutral-black) 85%,transparent) 0%, transparent 55%)' }} />

          <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: '0 20px 28px' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 900, color: 'var(--neutral-white)', lineHeight: 1.2, textShadow: '0 2px 8px color-mix(in srgb,var(--neutral-black) 50%,transparent)' }}>
              {story.title}
            </h3>
            <p style={{ margin: 0, fontSize: 14, color: 'color-mix(in srgb,var(--neutral-white) 80%,transparent)', lineHeight: 1.5, textShadow: '0 1px 4px color-mix(in srgb,var(--neutral-black) 50%,transparent)' }}>
              {story.content}
            </p>
            {attachment?.type === 'text' && attachment.text && (
              <p style={{ marginTop: 10, fontSize: 13, color: 'color-mix(in srgb,var(--brand-green-400) 90%,transparent)', fontWeight: 600 }}>
                {attachment.text}
              </p>
            )}
          </div>
        </div>

        {/* Tap zones */}
        <button onClick={prev} style={{ position: 'absolute', left: 0, top: 0, width: '35%', height: '100%', background: 'transparent', border: 'none', cursor: 'pointer', zIndex: 5 }} aria-label="Historia anterior" />
        <button onClick={next} style={{ position: 'absolute', right: 0, top: 0, width: '35%', height: '100%', background: 'transparent', border: 'none', cursor: 'pointer', zIndex: 5 }} aria-label="Historia siguiente" />
      </div>

      {onPrevGroup && (
        <button id="story-prev-campaign" onClick={onPrevGroup} style={{ position: 'absolute', left: 'max(12px, calc(50% - 252px))', top: '50%', transform: 'translateY(-50%)', background: 'color-mix(in srgb,var(--neutral-white) 12%,transparent)', backdropFilter: 'blur(8px)', border: '1px solid color-mix(in srgb,var(--neutral-white) 20%,transparent)', borderRadius: 12, width: 40, height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--neutral-white)' }}>
          <ChevronLeft size={20} />
        </button>
      )}
      {onNextGroup && (
        <button id="story-next-campaign" onClick={onNextGroup} style={{ position: 'absolute', right: 'max(12px, calc(50% - 252px))', top: '50%', transform: 'translateY(-50%)', background: 'color-mix(in srgb,var(--neutral-white) 12%,transparent)', backdropFilter: 'blur(8px)', border: '1px solid color-mix(in srgb,var(--neutral-white) 20%,transparent)', borderRadius: 12, width: 40, height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--neutral-white)' }}>
          <ChevronRight size={20} />
        </button>
      )}
    </div>
  );
}

// ─── Main StoriesAvatarBar ────────────────────────────────────────────────────

export function StoriesAvatarBar({ style }: { style?: React.CSSProperties }) {


  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [seenOverrides, setUnseenMap] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const groups = (await getRecentStories()).slice(0,8);
    const unseen: Record<string,boolean> = {};
    for (const group of groups) {
      const latest = latestStoryDate(group.stories);
      if (latest) unseen[group.campaignId] = isUnseen(group.campaignId, latest);
    }
    return {groups,unseen};
  }, []);
  const resource = useAsyncResource(load);
  const groups = resource.data?.groups ?? [];
  const loading = resource.loading;
  const unseenMap = {...resource.data?.unseen, ...seenOverrides};
  const openStory = (idx: number) => {
    setActiveIdx(idx);
    const g = groups[idx];
    const latest = latestStoryDate(g.stories);
    if (latest) markSeen(g.campaignId, latest);
    setUnseenMap(prev => ({ ...prev, [g.campaignId]: false }));
  };

  const goToGroup = (idx: number) => {
    if (idx >= 0 && idx < groups.length) openStory(idx);
    else setActiveIdx(null);
  };

  if (loading) {
    return (
      <div role="status" aria-label="Cargando novedades" style={{ display: 'flex', gap: 16, padding: '0 4px', overflowX: 'auto', ...style }}>
        {[1, 2, 3, 4].map(i => (
          <div key={i} style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 62, height: 62, borderRadius: '50%', background: 'linear-gradient(135deg,var(--neutral-200),var(--neutral-300))', animation: 'pulse 1.5s infinite' }} />
            <div style={{ width: 48, height: 8, borderRadius: 4, background: 'var(--neutral-200)' }} />
          </div>
        ))}
      </div>
    );
  }

  if (resource.error !== null) {
    return (
      <section aria-label="Novedades" style={style}>
        <h2 className="text-sm font-black text-[var(--neutral-900)]">Novedades</h2>
        <RequestErrorNotice
          error={resource.error}
          fallback="No se pudieron cargar las novedades. Intenta nuevamente."
          onRetry={resource.retry}
        />
      </section>
    );
  }

  if (groups.length === 0) return null;

  return (
    <>
      <div
        style={{
          background: 'var(--neutral-white)',
          borderRadius: 24,
          border: '1px solid var(--neutral-100)',
          boxShadow: '0 2px 12px color-mix(in srgb,var(--neutral-black) 4%,transparent)',
          padding: '18px 20px',
          ...style,
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
          <div>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 900, color: 'var(--neutral-900)', letterSpacing: 0.5, textTransform: 'none' }}>
              Novedades
            </p>
            <p style={{ margin: 0, fontSize: 11, color: 'var(--neutral-400)', fontWeight: 500 }}>
              Actualizaciones de las últimas 24h · {groups.length} campaña{groups.length !== 1 ? 's' : ''}
            </p>
          </div>
        </div>

        {/* Avatar scroll */}
        <div
          ref={scrollRef}
          style={{ display: 'flex', gap: 20, overflowX: 'auto', paddingBottom: 6 }}
          className="hide-scrollbar"
        >
          {groups.map((g, idx) => (
            <StoryAvatar
              key={g.campaignId}
              group={g}
              unseen={unseenMap[g.campaignId] ?? true}
              onClick={() => openStory(idx)}
            />
          ))}
        </div>
      </div>

      {activeIdx !== null && groups[activeIdx] && (
        <StoryViewer
          key={groups[activeIdx].campaignId}
          group={groups[activeIdx]}
          onClose={() => setActiveIdx(null)}
          onPrevGroup={activeIdx > 0 ? () => goToGroup(activeIdx - 1) : null}
          onNextGroup={activeIdx < groups.length - 1 ? () => goToGroup(activeIdx + 1) : null}
        />
      )}
    </>
  );
}
