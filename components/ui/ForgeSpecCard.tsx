import React from "react";
import { cn } from "../../lib/utils";
import { AnimatedNumber, parseMetricFigure } from "./AnimatedNumber";

export interface ForgeSpecTag {
  label: React.ReactNode;
  accent?: boolean;
  icon?: React.ReactNode;
}

export interface ForgeSpecCardProps {
  id?: string;
  title: string;
  status?: string;
  statusLive?: boolean;
  eyebrow?: string;
  figure?: React.ReactNode;
  unit?: string;
  tags?: ForgeSpecTag[];
  headerSummary?: React.ReactNode;
  barClassName?: string;
  className?: string;
  children?: React.ReactNode;
  onClick?: () => void;
  animate?: boolean;
  animationKey?: string | number | boolean;
  animationDuration?: number;
}

const PRESERVED_ACRONYMS = new Set([
  "CRM",
  "PIX",
  "PDF",
  "IA",
  "GM",
  "URL",
  "HEX",
  "PRO",
  "VIP",
  "ADM",
  "KPI",
  "ROI",
  "NFC",
  "QR",
  "SQL",
  "API",
  "CNPJ",
  "CPF",
  "WHATSAPP",
]);

const LOWERCASE_CONNECTORS = new Set([
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
  "em",
  "no",
  "na",
  "nos",
  "nas",
  "por",
  "para",
  "com",
  "sem",
  "ou",
  "ao",
  "aos",
  "a",
  "o",
]);

function isMechanicalAllCaps(input: string): boolean {
  const letters = input.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, "");
  if (letters.length < 3) return false;
  return letters === letters.toUpperCase();
}

function formatAppleTitle(input: string): string {
  if (!isMechanicalAllCaps(input)) return input;
  const words = input.split(/(\s+|[·/|–-])/);
  let wordIndex = 0;
  return words
    .map((part) => {
      if (!part || /^(\s+|[·/|–-])$/.test(part)) return part;
      const upper = part.toUpperCase();
      if (PRESERVED_ACRONYMS.has(upper)) {
        wordIndex++;
        return upper === "WHATSAPP" ? "WhatsApp" : upper;
      }
      const lower = part.toLowerCase();
      const idx = wordIndex++;
      if (idx > 0 && LOWERCASE_CONNECTORS.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join("");
}

function formatAppleSentence(input: string): string {
  if (!isMechanicalAllCaps(input)) return input;
  const lower = input.toLowerCase();
  const formatted = lower.charAt(0).toUpperCase() + lower.slice(1);
  return formatted.replace(/\b(crm|pix|pdf|ia|gm|url|hex|pro|vip|adm|cnpj|cpf)\b/gi, (m) =>
    m.toUpperCase()
  );
}

export const ForgeSpecCard: React.FC<ForgeSpecCardProps> = ({
  id = "01",
  title,
  status = "LIVE",
  statusLive = true,
  eyebrow,
  figure,
  unit,
  tags = [],
  headerSummary,
  barClassName,
  className,
  children,
  onClick,
  animate = true,
  animationKey,
  animationDuration = 820,
}) => {
  const parsedFigure = animate ? parseMetricFigure(figure) : null;
  const displayTitle = formatAppleTitle(title);
  const displayStatus = status ? formatAppleTitle(status) : undefined;
  const displayEyebrow = eyebrow ? formatAppleSentence(eyebrow) : undefined;
  const displayUnit = unit ? (isMechanicalAllCaps(unit) ? unit.toLowerCase() : unit) : undefined;

  return (
    <div
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      data-no-scale={onClick ? "true" : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={cn(
        "forge-spec",
        onClick &&
          "cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gm-primary,#FE540B)]/70",
        className
      )}
    >
      {/* CABEÇALHO APPLE iOS WIDGET */}
      <div className={cn("forge-spec__bar", barClassName)}>
        {id && <span className="forge-spec__id shrink-0">{id}</span>}
        <span className="forge-spec__title min-w-0 truncate">{displayTitle}</span>
        {headerSummary !== undefined && (
          <span className="lg:hidden text-[12px] font-semibold text-[#F5F5F7] tabular-nums shrink-0">
            {typeof headerSummary === "string"
              ? formatAppleSentence(headerSummary)
              : headerSummary}
          </span>
        )}
        {displayStatus && (
          <span
            className={cn(
              "forge-spec__status shrink-0",
              statusLive && "forge-spec__status--live"
            )}
          >
            {displayStatus}
          </span>
        )}
      </div>

      {/* CORPO DO WIDGET */}
      <div className="forge-spec__body flex-1 flex flex-col justify-between">
        <div>
          {displayEyebrow && <div className="forge-spec__eyebrow">{displayEyebrow}</div>}

          {figure !== undefined && (
            <div className="forge-spec__figure flex items-baseline gap-1.5 tabular-nums flex-wrap">
              <span className="tabular-nums">
                {parsedFigure ? (
                  <AnimatedNumber
                    value={parsedFigure.numericValue}
                    decimals={parsedFigure.decimals}
                    currency={parsedFigure.isCurrency}
                    currencyPrefix={parsedFigure.currencyPrefix}
                    prefix={parsedFigure.prefix}
                    suffix={parsedFigure.suffix}
                    replayKey={animationKey}
                    duration={animationDuration}
                  />
                ) : (
                  figure
                )}
              </span>
              {displayUnit && <span className="forge-spec__unit tabular-nums">{displayUnit}</span>}
            </div>
          )}

          {children}
        </div>

        {tags && tags.length > 0 && (
          <div className="forge-spec__tags mt-auto pt-2">
            {tags.map((tag, idx) => (
              <React.Fragment key={idx}>
                {idx > 0 && (
                  <span aria-hidden="true" className="text-white/20 text-[11px] select-none">
                    ·
                  </span>
                )}
                <span
                  className={cn(
                    "forge-spec__tag tabular-nums",
                    tag.accent && "forge-spec__tag--accent"
                  )}
                >
                  {tag.icon && <span className="shrink-0 flex items-center">{tag.icon}</span>}
                  <span>
                    {typeof tag.label === "string" ? formatAppleSentence(tag.label) : tag.label}
                  </span>
                </span>
              </React.Fragment>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default ForgeSpecCard;
