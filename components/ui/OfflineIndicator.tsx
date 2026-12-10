import React from "react";
import { WifiOff } from "lucide-react";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-1/2 -translate-x-1/2 z-[1000004] gm-liquid-glass-surface px-4 py-2 rounded-full flex items-center gap-2 text-xs font-semibold text-amber-200 pointer-events-none select-none"
      style={{
        top: "calc(12px + env(safe-area-inset-top, 0px))",
      }}
    >
      <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
      <WifiOff size={14} className="text-amber-300 shrink-0" />
      <span className="whitespace-nowrap">Modo Offline — exibindo dados em cache</span>
    </div>
  );
};

export default OfflineIndicator;
