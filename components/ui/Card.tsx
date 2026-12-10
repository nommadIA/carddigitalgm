import React from "react";
import { BorderBeam } from "./BorderBeam";
import { cn } from "../../lib/utils";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  title?: string;
  right?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  onClick?: (e?: any) => void;
  style?: React.CSSProperties;
  key?: React.Key | null | undefined;
  id?: string;
  borderBeam?: boolean;
  /** Superfície intercalada ENFapp: 'raised' (#12191d), 'elevated' (#172227) ou 'accent' (destaque atmosférico esmeralda) */
  tone?: "raised" | "elevated" | "accent";
}

export const Card = ({
  title,
  right,
  children,
  className = "",
  style,
  onClick,
  id,
  borderBeam = false,
  tone = "raised",
  ...rest
}: CardProps) => {
  const toneClass =
    tone === "elevated"
      ? "gm-card--elevated gm-surface-alt"
      : tone === "accent"
        ? "gm-card--accent gm-surface-accent"
        : "";

  return (
    <div
      id={id}
      className={cn(
        "gm-card relative overflow-hidden transition-all",
        toneClass,
        onClick && "cursor-pointer active:scale-[0.985] transition-transform duration-150",
        className
      )}
      onClick={onClick}
      style={style}
      {...rest}
    >
      {borderBeam && (
        <BorderBeam duration={6} borderWidth={1.1} color="var(--gm-primary, #FE540B)" />
      )}

      {(title || right) && (
        <div className="forge-spec__bar flex items-center justify-between gap-3">
          <div className="forge-spec__title min-w-0 truncate">
            {title ? <h3 className="truncate font-semibold text-white">{title}</h3> : null}
          </div>
          {right ? <div className="ml-auto shrink-0">{right}</div> : null}
        </div>
      )}
      <div className="relative z-10 w-full p-5 sm:p-6">
        {children}
      </div>
    </div>
  );
};

export default Card;