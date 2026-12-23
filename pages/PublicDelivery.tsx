import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import {
  Download,
  ExternalLink,
  Copy,
  Check,
  Loader2,
  FolderOpen,
  ShieldCheck,
  AlertCircle,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import {
  DEFAULT_DELIVERY_HEADLINE,
  normalizeExternalDownloadUrl,
  readBudgetDeliveryLocal,
  type BudgetDeliveryShareRecord,
} from "../lib/budgetDelivery";

export default function PublicDelivery() {
  const { budgetId } = useParams<{ budgetId: string }>();
  const [loading, setLoading] = useState(true);
  const [share, setShare] = useState<BudgetDeliveryShareRecord | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!budgetId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        // 1. Tenta via API do servidor (retorna dados públicos com fallback completo)
        const apiRes = await fetch(`/api/delivery-share/${encodeURIComponent(budgetId)}`).catch(
          () => null
        );
        if (apiRes && apiRes.ok) {
          const json = await apiRes.json().catch(() => null);
          if (active && json?.ok && json?.data) {
            setShare(json.data as BudgetDeliveryShareRecord);
            setLoading(false);
            return;
          }
        }

        // 2. Consulta direta à tabela pública budget_delivery_shares
        const { data } = await supabase
          .from("budget_delivery_shares")
          .select("*")
          .eq("budget_id", budgetId)
          .maybeSingle();

        if (active && data) {
          setShare(data as BudgetDeliveryShareRecord);
          setLoading(false);
          return;
        }

        // 3. Fallback local caso aberto no mesmo dispositivo antes do SQL ser executado
        const local = readBudgetDeliveryLocal(budgetId);
        if (active && local?.deliveryLink) {
          setShare({
            budget_id: budgetId,
            tenant_id: "",
            client_name: "Cliente",
            project_title: "Arquivos do Projeto",
            company_name: "Agência & Design",
            company_logo_url: null,
            brand_primary: "#FE540B",
            delivery_card_url: local.deliveryCardUrl || null,
            delivery_headline: DEFAULT_DELIVERY_HEADLINE,
            delivery_message: local.deliveryMessage || "",
            delivery_link: local.deliveryLink,
          });
        }
      } catch {
        // handled below
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [budgetId]);

  useEffect(() => {
    if (!share) return;
    document.title = `${share.delivery_headline || DEFAULT_DELIVERY_HEADLINE} · ${
      share.company_name || "Agência & Design"
    }`;
  }, [share]);

  const brand = share?.brand_primary || "#FE540B";
  const downloadUrl = share?.delivery_link
    ? normalizeExternalDownloadUrl(share.delivery_link)
    : "";

  const handleCopy = async () => {
    if (!downloadUrl) return;
    try {
      await navigator.clipboard.writeText(downloadUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div
      className="min-h-[100dvh] w-full flex items-center justify-center px-4 py-8 sm:py-12 text-white"
      style={{
        background: `radial-gradient(circle at 80% 10%, ${brand}26 0%, transparent 45%), #09090B`,
      }}
    >
      {loading ? (
        <div className="flex flex-col items-center gap-3 text-zinc-400">
          <Loader2 size={28} className="animate-spin" style={{ color: brand }} />
          <p className="text-sm font-medium">Carregando seus arquivos...</p>
        </div>
      ) : !share || !downloadUrl ? (
        <div className="w-full max-w-[440px] rounded-[26px] bg-[#141418]/90 border border-white/10 p-8 text-center space-y-4 shadow-2xl">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <AlertCircle size={26} />
          </div>
          <h1 className="text-xl font-extrabold text-white">
            Entrega não encontrada
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Este link de entrega ainda não foi publicado ou foi removido pelo remetente.
          </p>
        </div>
      ) : (
        <main className="w-full max-w-[460px] rounded-[28px] overflow-hidden bg-[#141418]/92 border border-white/14 shadow-[0_28px_70px_rgba(0,0,0,0.65)] backdrop-blur-xl">
          {/* 1080x1080 Square Cover Card */}
          {share.delivery_card_url ? (
            <div className="relative w-full aspect-square bg-[#0D0D10] overflow-hidden">
              <img
                src={share.delivery_card_url}
                alt={share.project_title || "Card de entrega"}
                className="w-full h-full object-cover block"
              />
            </div>
          ) : (
            <div
              className="w-full aspect-square flex flex-col items-center justify-center p-8 text-center gap-4"
              style={{
                background: `linear-gradient(135deg, #121216 0%, ${brand}33 100%)`,
              }}
            >
              <div
                className="w-20 h-20 rounded-3xl flex items-center justify-center text-white shadow-xl"
                style={{ backgroundColor: brand }}
              >
                <FolderOpen size={36} />
              </div>
              <p className="text-lg font-extrabold tracking-tight">
                {share.project_title || "Seus arquivos estão prontos"}
              </p>
            </div>
          )}

          {/* Details + CTA */}
          <div className="p-6 sm:p-7 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {share.company_logo_url && (
                  <img
                    src={share.company_logo_url}
                    alt={share.company_name}
                    className="w-8 h-8 rounded-full object-cover border border-white/15 shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <p
                    className="text-[11px] font-extrabold uppercase tracking-[0.1em] truncate"
                    style={{ color: brand }}
                  >
                    {share.company_name || "Agência & Design"}
                  </p>
                  {share.client_name && (
                    <p className="text-[12px] text-zinc-400 truncate">
                      Para: <strong className="text-zinc-200">{share.client_name}</strong>
                    </p>
                  )}
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 shrink-0">
                <ShieldCheck size={14} />
                Verificado
              </span>
            </div>

            <div className="space-y-2">
              <h1 className="text-[21px] sm:text-[23px] font-black tracking-[-0.02em] leading-tight text-white">
                {share.delivery_headline || DEFAULT_DELIVERY_HEADLINE}
              </h1>
              {share.delivery_message && (
                <p className="text-[14px] text-zinc-300 leading-relaxed whitespace-pre-line">
                  {share.delivery_message}
                </p>
              )}
            </div>

            <div className="space-y-2.5 pt-1">
              <a
                href={downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-12 rounded-full font-extrabold text-[14.5px] text-white flex items-center justify-center gap-2.5 transition-transform active:scale-[0.98] hover:brightness-110"
                style={{
                  backgroundColor: brand,
                  boxShadow: `0 14px 32px -10px ${brand}AA`,
                }}
              >
                <Download size={18} />
                <span>Baixar Arquivos Agora</span>
                <ExternalLink size={15} />
              </a>

              <button
                type="button"
                onClick={handleCopy}
                className="w-full h-10 rounded-full bg-white/[0.06] hover:bg-white/[0.10] border border-white/12 text-[12.5px] font-semibold text-zinc-200 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check size={14} className="text-emerald-400" />
                    <span className="text-emerald-400">Link copiado!</span>
                  </>
                ) : (
                  <>
                    <Copy size={14} />
                    <span>Copiar link de download</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
