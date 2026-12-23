import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, CloudUpload, Save, Loader2, BookmarkCheck } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { fetchSettingsSupabase, readSettingsLocal } from "../../lib/settings";
import {
  loadUserDeliveryDefaults,
  normalizeExternalDownloadUrl,
  readBudgetDeliveryLocal,
  saveUserDeliveryDefaults,
  syncPublicDeliveryShare,
  writeBudgetDeliveryLocal,
} from "../../lib/budgetDelivery";
import AgencyDeliverySection from "./AgencyDeliverySection";
import { pushToast } from "../../store/toast";

interface BudgetDeliveryModalProps {
  open: boolean;
  budget: {
    id: string;
    tenant_id: string;
    client_name: string;
    title?: string | null;
    delivery_link?: string | null;
    delivery_card_url?: string | null;
    delivery_message?: string | null;
  } | null;
  onClose: () => void;
  onSaved?: () => void;
}

export default function BudgetDeliveryModal({
  open,
  budget,
  onClose,
  onSaved,
}: BudgetDeliveryModalProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingDefaultNow, setSavingDefaultNow] = useState(false);
  const [deliveryLink, setDeliveryLink] = useState("");
  const [deliveryCardUrl, setDeliveryCardUrl] = useState("");
  const [deliveryMessage, setDeliveryMessage] = useState("");
  const [saveAsDefault, setSaveAsDefault] = useState(true);
  const [clientPhone, setClientPhone] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState<string>("");
  const [brandPrimary, setBrandPrimary] = useState<string>("#FE540B");

  useEffect(() => {
    if (!open || !budget?.id) return;
    let alive = true;

    const loadAll = async () => {
      setLoading(true);
      try {
        const localDel = readBudgetDeliveryLocal(budget.id);
        const [defaults, settingsRemote, budgetRes] = await Promise.all([
          loadUserDeliveryDefaults(budget.tenant_id),
          fetchSettingsSupabase(budget.tenant_id).catch(() => null),
          supabase
            .from("budgets")
            .select(
              "id, client_id, client_name, title, delivery_link, delivery_card_url, delivery_message"
            )
            .eq("id", budget.id)
            .maybeSingle(),
        ]);

        if (!alive) return;

        const settings = settingsRemote || readSettingsLocal();
        setCompanyName(settings?.company_name || "");
        setBrandPrimary(
          (settings as any)?.brand_primary ||
            (settings as any)?.primary_color ||
            "#FE540B"
        );

        const full = budgetRes.data as any;
        const resolvedLink = String(
          full?.delivery_link || budget.delivery_link || localDel?.deliveryLink || ""
        ).trim();
        const resolvedCard = String(
          full?.delivery_card_url ||
            budget.delivery_card_url ||
            localDel?.deliveryCardUrl ||
            defaults.cardUrl ||
            ""
        ).trim();
        const resolvedMsg = String(
          full?.delivery_message ??
            budget.delivery_message ??
            localDel?.deliveryMessage ??
            defaults.customMessage ??
            ""
        );

        setDeliveryLink(resolvedLink);
        setDeliveryCardUrl(resolvedCard);
        setDeliveryMessage(resolvedMsg);

        if (full?.client_id) {
          const { data: cl } = await supabase
            .from("clients")
            .select("whatsapp, phone")
            .eq("id", full.client_id)
            .maybeSingle();
          if (alive) {
            setClientPhone(
              String(cl?.whatsapp || cl?.phone || "").trim() || null
            );
          }
        } else {
          setClientPhone(null);
        }
      } catch (err) {
        console.warn("[BudgetDeliveryModal] erro ao carregar entrega:", err);
      } finally {
        if (alive) setLoading(false);
      }
    };

    loadAll();
    return () => {
      alive = false;
    };
  }, [open, budget?.id, budget?.tenant_id]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !budget) return null;

  const persistDelivery = async (showToast = true) => {
    const cleanLink = normalizeExternalDownloadUrl(deliveryLink);
    const cleanCard = deliveryCardUrl.trim();
    const cleanMsg = deliveryMessage.trim();

    writeBudgetDeliveryLocal(budget.id, {
      deliveryLink: cleanLink,
      deliveryCardUrl: cleanCard,
      deliveryMessage: cleanMsg,
    });

    const updatePayload: Record<string, any> = {
      delivery_link: cleanLink || null,
      delivery_card_url: cleanCard || null,
      delivery_message: cleanMsg || null,
      delivery_updated_at: cleanLink ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
      .from("budgets")
      .update(updatePayload)
      .eq("id", budget.id);

    if (error) {
      console.warn("[BudgetDeliveryModal] aviso ao atualizar budgets:", error.message);
    }

    await syncPublicDeliveryShare({
      budgetId: budget.id,
      tenantId: budget.tenant_id,
      clientName: budget.client_name,
      projectTitle: budget.title || "Orçamento",
      deliveryCardUrl: cleanCard,
      deliveryMessage: cleanMsg,
      deliveryLink: cleanLink,
    });

    if (saveAsDefault) {
      await saveUserDeliveryDefaults(budget.tenant_id, {
        cardUrl: cleanCard,
        customMessage: cleanMsg,
      });
    }

    onSaved?.();

    if (showToast) {
      pushToast({
        type: "success",
        title: "Entrega salva!",
        message: cleanLink
          ? "Card 1080×1080 e link prontos para compartilhar no WhatsApp ou Telegram."
          : "Preferências de entrega atualizadas.",
      });
    }
  };

  const handleSaveDefaultQuick = async () => {
    if (!budget?.tenant_id) return;
    setSavingDefaultNow(true);
    try {
      await saveUserDeliveryDefaults(budget.tenant_id, {
        cardUrl: deliveryCardUrl.trim(),
        customMessage: deliveryMessage.trim(),
      });
      pushToast({
        type: "success",
        title: "Padrão individual salvo!",
        message:
          "Sua capa 1080×1080 e mensagem serão aplicadas automaticamente nas próximas entregas.",
      });
    } catch (err: any) {
      pushToast({
        type: "error",
        title: "Erro ao salvar padrão",
        message: err?.message || "Tente novamente.",
      });
    } finally {
      setSavingDefaultNow(false);
    }
  };

  const handleSaveClick = async () => {
    setSaving(true);
    try {
      await persistDelivery(true);
      onClose();
    } catch (err: any) {
      pushToast({
        type: "error",
        title: "Erro ao salvar entrega",
        message: err?.message || "Tente novamente.",
      });
    } finally {
      setSaving(false);
    }
  };

  const modalContent = (
    <div
      className="gm-delivery-overlay fixed inset-0 z-[10020] flex items-center justify-center bg-black/72 backdrop-blur-md p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Enviar Arquivos do Orçamento"
        onClick={(e) => e.stopPropagation()}
        className="gm-delivery-modal gm-nb-editor-modal w-full max-w-[960px] max-h-[92dvh] flex flex-col rounded-[26px] overflow-hidden"
      >
        {/* Seamless Single-Row Topbar */}
        <header className="gm-nb-topbar gm-delivery-topbar px-5 sm:px-7 py-4 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="gm-delivery-header-icon w-11 h-11 rounded-[14px] flex items-center justify-center text-[var(--gm-primary,#FE540B)] shrink-0">
              <CloudUpload size={20} strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <h2 className="gm-nb-title text-[17px] sm:text-[19px] font-extrabold tracking-[-0.02em] leading-tight truncate">
                Enviar Arquivos
              </h2>
              <div className="flex items-center gap-1.5 text-[12px] gm-nb-muted mt-0.5 truncate">
                <span className="font-semibold truncate">{budget.client_name}</span>
                {budget.title ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{budget.title}</span>
                  </>
                ) : null}
                <span aria-hidden="true" className="hidden sm:inline">
                  ·
                </span>
                <span className="hidden sm:inline shrink-0 text-[var(--gm-primary,#FE540B)] font-semibold">
                  Agência &amp; Design
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={savingDefaultNow || loading}
              onClick={handleSaveDefaultQuick}
              title="Salvar capa 1080×1080 e mensagem como padrão da sua conta"
              className="gm-delivery-btn gm-delivery-glass-btn hidden sm:inline-flex px-4 text-[12.5px] font-bold items-center justify-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              {savingDefaultNow ? (
                <Loader2 size={14} className="animate-spin shrink-0" />
              ) : (
                <BookmarkCheck size={14} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
              )}
              <span>Salvar padrão</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar modal"
              title="Fechar"
              className="gm-delivery-btn-icon gm-delivery-glass-btn flex items-center justify-center cursor-pointer shrink-0"
            >
              <X size={17} />
            </button>
          </div>
        </header>

        {/* Body — Single Elevation, Spacious Padding, No Double Card Nesting */}
        <div className="gm-nb-modal-body px-5 sm:px-7 py-5 sm:py-6 overflow-y-auto flex-1">
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 gm-nb-muted">
              <Loader2 size={26} className="animate-spin text-[var(--gm-primary,#FE540B)]" />
              <span className="text-[13px] font-semibold">
                Carregando capa e link de entrega...
              </span>
            </div>
          ) : (
            <AgencyDeliverySection
              variant="modal"
              tenantId={budget.tenant_id}
              budgetId={budget.id}
              clientName={budget.client_name}
              clientPhone={clientPhone}
              projectTitle={budget.title || "Orçamento"}
              companyName={companyName}
              brandPrimary={brandPrimary}
              deliveryLink={deliveryLink}
              onDeliveryLinkChange={setDeliveryLink}
              deliveryCardUrl={deliveryCardUrl}
              onDeliveryCardUrlChange={setDeliveryCardUrl}
              deliveryMessage={deliveryMessage}
              onDeliveryMessageChange={setDeliveryMessage}
              saveAsDefault={saveAsDefault}
              onSaveAsDefaultChange={setSaveAsDefault}
              onBeforeShare={() => persistDelivery(false)}
              hideNumberPrefix={true}
            />
          )}
        </div>

        {/* Footer — Refined Glass Bar with Unmistakable Primary Orange CTA */}
        <footer className="gm-nb-modal-footer gm-delivery-footer px-5 sm:px-7 py-4 flex items-center justify-between gap-3 shrink-0">
          <p className="gm-nb-muted text-[12px] hidden sm:block truncate">
            Alterações também são salvas automaticamente ao compartilhar.
          </p>

          <div className="flex items-center gap-2.5 ml-auto shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="gm-delivery-btn gm-delivery-glass-btn px-5 text-[13px] font-bold inline-flex items-center justify-center cursor-pointer whitespace-nowrap"
            >
              Fechar
            </button>

            <button
              type="button"
              disabled={saving || loading}
              onClick={handleSaveClick}
              className="gm-delivery-btn gm-delivery-primary-cta px-6 text-[13px] font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap transition-all active:scale-[0.98] disabled:opacity-50"
            >
              {saving ? (
                <Loader2 size={15} className="animate-spin shrink-0" />
              ) : (
                <Save size={15} className="shrink-0" />
              )}
              <span>{saving ? "Salvando..." : "Salvar Entrega"}</span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(modalContent, document.body)
    : modalContent;
}
