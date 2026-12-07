import { 
  Info, 
  Heart, 
  Wallet 
} from 'lucide-react';

interface Props {
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

export function ProfileTabs({ activeTab, setActiveTab }: Props) {
  const tabs = [
    { id: 'donations', label: 'Donaciones', icon: Heart },
    { id: 'info', label: 'Información', icon: Info },
    { id: 'capital', label: 'Capital / fondos', icon: Wallet },
  ];

  return (
    <div className="bg-white border-t border-gray-100">
      <div className="max-w-[1100px] mx-auto px-4 sm:px-6 grid grid-cols-2 sm:flex sm:flex-wrap gap-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`
                whitespace-nowrap px-2 sm:px-6 py-3 sm:py-4 text-[12px] sm:text-[14px] font-bold transition-all duration-300 border-none bg-transparent cursor-pointer relative flex items-center justify-center sm:justify-start gap-2 group
                ${isActive 
                  ? 'text-[var(--brand-green)]'
                  : 'text-slate-400 hover:text-slate-900'
                }
              `}
            >
              <Icon size={18} strokeWidth={isActive ? 3 : 2} className={`transition-transform duration-300 ${isActive ? 'scale-110' : 'group-hover:scale-110'}`} />
              <span>{tab.label}</span>
              {isActive && (
                <div className="absolute bottom-0 left-0 right-0 h-1 bg-[var(--brand-green)] rounded-t-full shadow-[0_-2px_8px_color-mix(in_srgb,var(--brand-green-500)_30%,transparent)] animate-in fade-in slide-in-from-bottom-1 duration-500"></div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
