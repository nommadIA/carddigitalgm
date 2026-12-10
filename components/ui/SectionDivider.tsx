import React from "react";

/**
 * Separador de seção limpo com tipografia estruturada (13px Semibold) e hairline discreta.
 */
export function SectionDivider({ label, className = "" }: { label: string; className?: string }) {
  return (
    <div className={`gm-section-divider ${className}`}>
      <h2 className="gm-section-title m-0 shrink-0">{label}</h2>
      <div className="gm-section-line flex-1" aria-hidden="true" />
    </div>
  );
}
