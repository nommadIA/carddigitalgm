import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Palette,
  Printer,
  X,
  Plus,
  Trash2,
  ArrowLeft,
  ArrowRight,
  UserPlus,
  CheckCircle2,
  Wallet,
  CreditCard,
  Link as LinkIcon,
  Calendar,
  Clock,
  Brush,
  Ruler,
  Percent,
  ChevronDown,
  Loader2,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../store/AuthContext";
import { pushToast } from "../../store/toast";
import { fetchSettingsSupabase, readSettingsLocal } from "../../lib/settings";
import AgencyDeliverySection from "../../components/budgets/AgencyDeliverySection";
import {
  DEFAULT_DELIVERY_CUSTOM_MESSAGE,
  loadUserDeliveryDefaults,
  normalizeExternalDownloadUrl,
  readBudgetDeliveryLocal,
  saveUserDeliveryDefaults,
  syncPublicDeliveryShare,
} from "../../lib/budgetDelivery";

interface NewBudgetModalProps {
  open?: boolean;
  isOpen?: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  onSaved?: () => void;
  budgetToEditId?: string | null;
  duplicateFromBudgetId?: string | null;
}

type BudgetType = "agency" | "print";
type PrintCategory = "visual" | "graphic";
type PaymentMethod = "pix" | "credit_card";
type InterestType = "none" | "simple" | "compound";

interface ClientOption {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  document?: string | null;
}

interface BudgetItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
  artIncluded: boolean;
  printCategory?: PrintCategory;
  widthCm?: number;
  heightCm?: number;
  areaM2?: number;
  pricePerM2?: number;
}

const formatMoney = (v: number) =>
  new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number.isFinite(v) ? v : 0);

const parseNumber = (val: string) => {
  if (!val) return 0;
  const cleaned = val.replace(",", ".").replace(/[^0-9.]/g, "");
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
};

function getBudgetErrorMessage(err: any): string {
  if (!err) return "Erro desconhecido";
  if (typeof err === "string") return err;
  return String(
    err.message ||
      err.details ||
      err.hint ||
      err.error_description ||
      err.code ||
      "Erro desconhecido"
  );
}

/**
 * Executa insert/update na tabela `budgets` removendo automaticamente colunas que
 * eventualmente ainda não existam no banco Supabase (PGRST204 / column does not exist).
 */
async function upsertBudgetWithAutoStrip(
  payload: Record<string, any>,
  budgetToEditId?: string | null
): Promise<{ id: string }> {
  const safePayload: Record<string, any> = { ...payload };
  const strippedCols: string[] = [];

  for (let attempt = 0; attempt < 20; attempt++) {
    if (budgetToEditId) {
      const { error } = await supabase
        .from("budgets")
        .update(safePayload)
        .eq("id", budgetToEditId);
      if (!error) return { id: budgetToEditId };

      const msg = getBudgetErrorMessage(error);
      const m =
        msg.match(/Could not find the '([^']+)' column/i) ||
        msg.match(/column "([^"]+)" of relation/i) ||
        msg.match(/column budgets\.([a-zA-Z0-9_]+) does not exist/i);
      if (m && m[1] && m[1] in safePayload) {
        strippedCols.push(m[1]);
        delete safePayload[m[1]];
        continue;
      }
      throw error;
    } else {
      const { data, error } = await supabase
        .from("budgets")
        .insert([safePayload])
        .select("id")
        .single();
      if (!error && data?.id) return { id: data.id };

      const msg = getBudgetErrorMessage(error);
      const m =
        msg.match(/Could not find the '([^']+)' column/i) ||
        msg.match(/column "([^"]+)" of relation/i) ||
        msg.match(/column budgets\.([a-zA-Z0-9_]+) does not exist/i);
      if (m && m[1] && m[1] in safePayload) {
        strippedCols.push(m[1]);
        delete safePayload[m[1]];
        continue;
      }
      throw error || new Error("Não foi possível criar o orçamento.");
    }
  }

  throw new Error(
    `Falha ao salvar orçamento após ajustar colunas (${strippedCols.join(", ")}).`
  );
}

/**
 * Insere itens na tabela `budget_items` removendo automaticamente colunas opcionais
 * ausentes no schema do Supabase.
 */
async function insertItemsWithAutoStrip(rows: Record<string, any>[]): Promise<void> {
  if (!rows.length) return;
  let safeRows = rows.map((r) => ({ ...r }));

  for (let attempt = 0; attempt < 15; attempt++) {
    const { error } = await supabase.from("budget_items").insert(safeRows);
    if (!error) return;

    const msg = getBudgetErrorMessage(error);
    const m =
      msg.match(/Could not find the '([^']+)' column/i) ||
      msg.match(/column "([^"]+)" of relation/i) ||
      msg.match(/column budget_items\.([a-zA-Z0-9_]+) does not exist/i);
    if (m && m[1] && m[1] in safeRows[0]) {
      const badCol = m[1];
      safeRows = safeRows.map((r) => {
        const copy = { ...r };
        delete copy[badCol];
        return copy;
      });
      continue;
    }
    throw error;
  }
}

/**
 * Cadastro rápido de cliente com auto-strip de colunas opcionais.
 */
async function insertQuickClientWithAutoStrip(
  payload: Record<string, any>
): Promise<any> {
  const safePayload: Record<string, any> = { ...payload };

  for (let attempt = 0; attempt < 12; attempt++) {
    const { data, error } = await supabase
      .from("clients")
      .insert([safePayload])
      .select("*")
      .single();
    if (!error && data) return data;

    const msg = getBudgetErrorMessage(error);
    const m =
      msg.match(/Could not find the '([^']+)' column/i) ||
      msg.match(/column "([^"]+)" of relation/i) ||
      msg.match(/column clients\.([a-zA-Z0-9_]+) does not exist/i);
    if (m && m[1] && m[1] in safePayload) {
      delete safePayload[m[1]];
      continue;
    }
    throw error || new Error("Erro ao cadastrar cliente.");
  }

  throw new Error("Não foi possível cadastrar o cliente.");
}

export function NewBudgetModal({
  open,
  isOpen,
  onClose,
  onSuccess,
  onSaved,
  budgetToEditId,
  duplicateFromBudgetId,
}: NewBudgetModalProps) {
  const modalOpen = Boolean(open ?? isOpen);
  const { user, tenantId } = useAuth();
  const effectiveTenantId = tenantId || user?.id || "";

  const [step, setStep] = useState<"pick" | "form">("pick");
  const [budgetType, setBudgetType] = useState<BudgetType>("agency");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Clientes
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [selectedClientId, setSelectedClientId] = useState("");
  const [showQuickClient, setShowQuickClient] = useState(false);
  const [quickName, setQuickName] = useState("");
  const [quickPhone, setQuickPhone] = useState("");
  const [quickEmail, setQuickEmail] = useState("");
  const [quickDoc, setQuickDoc] = useState("");
  const [savingQuickClient, setSavingQuickClient] = useState(false);

  // Itens
  const [items, setItems] = useState<BudgetItem[]>([
    {
      id: "1",
      description: "",
      quantity: 1,
      unitPrice: 0,
      total: 0,
      artIncluded: true,
      printCategory: "visual",
      widthCm: 100,
      heightCm: 100,
      areaM2: 1,
      pricePerM2: 0,
    },
  ]);

  // Pagamento & Financeiro
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("pix");
  const [installments, setInstallments] = useState<number>(1);
  const [interestType, setInterestType] = useState<InterestType>("none");
  const [interestRate, setInterestRate] = useState<number>(0);
  const [paymentLink, setPaymentLink] = useState<string>("");
  const [discount, setDiscount] = useState<number>(0);
  const [validityDays, setValidityDays] = useState<number>(5);
  const [deliveryDays, setDeliveryDays] = useState<number>(5);

  // Entrega de Arquivos — Exclusivo Agência & Design (Card 1080×1080 + Texto + Link Drive/Site)
  const [deliveryLink, setDeliveryLink] = useState<string>("");
  const [deliveryCardUrl, setDeliveryCardUrl] = useState<string>("");
  const [deliveryMessage, setDeliveryMessage] = useState<string>(DEFAULT_DELIVERY_CUSTOM_MESSAGE);
  const [saveDeliveryAsDefault, setSaveDeliveryAsDefault] = useState<boolean>(true);
  const [userBrandMeta, setUserBrandMeta] = useState<{
    companyName?: string | null;
    brandPrimary?: string | null;
  }>({});

  const fetchClientsList = useCallback(async () => {
    try {
      let query = supabase
        .from("clients")
        .select("*")
        .order("name", { ascending: true });
      if (effectiveTenantId) {
        query = query.eq("tenant_id", effectiveTenantId);
      }
      const { data, error } = await query;
      if (error) {
        const fallback = await supabase
          .from("clients")
          .select("*")
          .order("name", { ascending: true });
        if (Array.isArray(fallback.data)) {
          setClients(fallback.data as ClientOption[]);
        }
        return;
      }
      if (Array.isArray(data)) {
        setClients(data as ClientOption[]);
      }
    } catch {
      // silent
    }
  }, [effectiveTenantId]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Scroll lock & Escape
  useEffect(() => {
    if (!modalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [modalOpen]);

  // Load clients whenever modal opens
  useEffect(() => {
    if (!modalOpen) return;
    void fetchClientsList();
  }, [modalOpen, fetchClientsList]);

  // Reset / Load for Edit or Duplicate
  useEffect(() => {
    if (!modalOpen) return;
    setShowQuickClient(false);

    const loadId = budgetToEditId || duplicateFromBudgetId;
    if (!loadId) {
      setStep("pick");
      setBudgetType("agency");
      setSelectedClientId("");
      setItems([
        {
          id: String(Date.now()),
          description: "",
          quantity: 1,
          unitPrice: 0,
          total: 0,
          artIncluded: true,
          printCategory: "visual",
          widthCm: 100,
          heightCm: 100,
          areaM2: 1,
          pricePerM2: 0,
        },
      ]);
      setPaymentMethod("pix");
      setInstallments(1);
      setInterestType("none");
      setInterestRate(0);
      setPaymentLink("");
      setDiscount(0);
      setValidityDays(5);
      setDeliveryDays(5);
      setDeliveryLink("");
      setSaveDeliveryAsDefault(true);

      let cancelledNew = false;
      if (effectiveTenantId) {
        const localSettings = readSettingsLocal(effectiveTenantId);
        if (localSettings) {
          setUserBrandMeta({
            companyName: localSettings.company_name,
            brandPrimary: localSettings.brand_primary,
          });
        }
        void fetchSettingsSupabase(effectiveTenantId)
          .then((s) => {
            if (!cancelledNew && s) {
              setUserBrandMeta({
                companyName: s.company_name,
                brandPrimary: s.brand_primary,
              });
            }
          })
          .catch(() => {});
        void loadUserDeliveryDefaults(effectiveTenantId).then((defs) => {
          if (cancelledNew) return;
          setDeliveryCardUrl(defs.cardUrl || "");
          setDeliveryMessage(defs.customMessage || DEFAULT_DELIVERY_CUSTOM_MESSAGE);
        });
      } else {
        setDeliveryCardUrl("");
        setDeliveryMessage(DEFAULT_DELIVERY_CUSTOM_MESSAGE);
      }

      return () => {
        cancelledNew = true;
      };
    }

    let cancelled = false;
    const loadExisting = async () => {
      setLoading(true);
      try {
        const { data: budget, error } = await supabase
          .from("budgets")
          .select("*")
          .eq("id", loadId)
          .single();
        if (error) throw error;

        const { data: bItems } = await supabase
          .from("budget_items")
          .select("*")
          .eq("budget_id", loadId)
          .order("created_at", { ascending: true });

        if (cancelled) return;

        const rawType = String(
          budget?.budget_type || budget?.type || ""
        ).toLowerCase();
        const hasPrintItem =
          Array.isArray(bItems) &&
          bItems.some(
            (it: any) =>
              String(it.service_type || "").toUpperCase().includes("IMP") ||
              String(it.service_type || "").toUpperCase().includes("GRÁF") ||
              Number(it.width || it.width_cm || 0) > 0
          );
        const detectedType: BudgetType =
          rawType.includes("print") ||
          rawType.includes("graf") ||
          rawType.includes("impres") ||
          hasPrintItem
            ? "print"
            : "agency";

        setBudgetType(detectedType);
        setSelectedClientId(budgetToEditId ? budget?.client_id || "" : "");

        const rawPay = String(budget?.payment_method || "pix").toLowerCase();
        setPaymentMethod(
          rawPay.includes("card") || rawPay.includes("cred") || rawPay.includes("cart")
            ? "credit_card"
            : "pix"
        );
        setInstallments(Number(budget?.installments) || 1);
        setInterestType((budget?.interest_type as InterestType) || "none");
        setInterestRate(Number(budget?.interest_rate) || 0);
        setPaymentLink(budget?.payment_link || "");
        setDiscount(Number(budget?.discount) || 0);
        setValidityDays(Number(budget?.validity_days) || 5);
        setDeliveryDays(Number(budget?.delivery_days) || 5);

        // Carrega entrega de arquivos (Agência & Design) + personalizações individuais do usuário
        const localBudgetDelivery = readBudgetDeliveryLocal(loadId);
        const userDefs = effectiveTenantId
          ? await loadUserDeliveryDefaults(effectiveTenantId).catch(() => null)
          : null;
        if (effectiveTenantId) {
          const s =
            (await fetchSettingsSupabase(effectiveTenantId).catch(() => null)) ||
            readSettingsLocal(effectiveTenantId);
          if (!cancelled && s) {
            setUserBrandMeta({
              companyName: s.company_name,
              brandPrimary: s.brand_primary,
            });
          }
        }
        if (!cancelled) {
          setDeliveryLink(
            budgetToEditId
              ? String(budget?.delivery_link || localBudgetDelivery?.deliveryLink || "")
              : ""
          );
          setDeliveryCardUrl(
            String(
              budget?.delivery_card_url ||
                localBudgetDelivery?.deliveryCardUrl ||
                userDefs?.cardUrl ||
                ""
            )
          );
          setDeliveryMessage(
            String(
              budget?.delivery_message ??
                localBudgetDelivery?.deliveryMessage ??
                userDefs?.customMessage ??
                DEFAULT_DELIVERY_CUSTOM_MESSAGE
            )
          );
          setSaveDeliveryAsDefault(true);
        }

        if (Array.isArray(bItems) && bItems.length > 0) {
          setItems(
            bItems.map((it: any, idx: number) => {
              const widthCm = Number(it.width_cm ?? it.width) || 100;
              const heightCm = Number(it.height_cm ?? it.height) || 100;
              const areaM2 =
                Number(it.area_m2) ||
                Number(((widthCm * heightCm) / 10000).toFixed(4));
              const qty = Number(it.quantity) || 1;
              const unitPrice = Number(it.unit_price) || 0;
              const pricePerM2 =
                Number(it.price_per_m2) ||
                (areaM2 > 0 ? Number((unitPrice / areaM2).toFixed(2)) : unitPrice);
              const printCat: PrintCategory =
                it.print_category === "graphic" ||
                (detectedType === "print" &&
                  !it.width_cm &&
                  !it.width &&
                  !it.height_cm &&
                  !it.height &&
                  !it.price_per_m2)
                  ? "graphic"
                  : "visual";
              const total =
                Number(it.total_price ?? it.total) ||
                (detectedType === "print" && printCat === "visual"
                  ? Number((areaM2 * pricePerM2 * qty).toFixed(2))
                  : Number((qty * unitPrice).toFixed(2)));

              return {
                id: String(it.id || `${Date.now()}_${idx}`),
                description: it.description || it.name || "",
                quantity: qty,
                unitPrice,
                total,
                artIncluded:
                  it.art_included !== undefined ? Boolean(it.art_included) : true,
                printCategory: printCat,
                widthCm,
                heightCm,
                areaM2,
                pricePerM2,
              };
            })
          );
        }

        setStep("form");
      } catch (e: any) {
        pushToast({
          type: "error",
          title: "Erro ao carregar proposta",
          message: getBudgetErrorMessage(e),
        });
        onClose();
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadExisting();
    return () => {
      cancelled = true;
    };
  }, [modalOpen, budgetToEditId, duplicateFromBudgetId]);

  const recalcItem = (item: BudgetItem, mode: BudgetType): BudgetItem => {
    const qty = Math.max(0, Number(item.quantity) || 0);
    if (mode === "print" && (item.printCategory || "visual") === "visual") {
      const w = Math.max(0, Number(item.widthCm) || 0);
      const h = Math.max(0, Number(item.heightCm) || 0);
      const area = Number(((w * h) / 10000).toFixed(4));
      const pm2 = Math.max(0, Number(item.pricePerM2) || 0);
      const unitCalc = Number((area * pm2).toFixed(2));
      const total = Number((unitCalc * qty).toFixed(2));
      return {
        ...item,
        areaM2: area,
        unitPrice: unitCalc,
        total,
      };
    }
    const unit = Math.max(0, Number(item.unitPrice) || 0);
    return {
      ...item,
      total: Number((qty * unit).toFixed(2)),
    };
  };

  const handleSelectMode = (mode: BudgetType) => {
    setBudgetType(mode);
    setItems((prev) => prev.map((it) => recalcItem(it, mode)));
    setStep("form");
  };

  const handleAddItem = () => {
    const newItem: BudgetItem = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      description: "",
      quantity: 1,
      unitPrice: 0,
      total: 0,
      artIncluded: true,
      printCategory: "visual",
      widthCm: 100,
      heightCm: 100,
      areaM2: 1,
      pricePerM2: 0,
    };
    setItems((prev) => [...prev, newItem]);
  };

  const handleRemoveItem = (id: string) => {
    if (items.length <= 1) {
      pushToast({
        type: "info",
        title: "Item obrigatório",
        message: "A proposta precisa ter pelo menos 1 item.",
      });
      return;
    }
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const updateItem = (id: string, patch: Partial<BudgetItem>) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        return recalcItem({ ...it, ...patch }, budgetType);
      })
    );
  };

  const { subtotal, discountValue, discountPct, interestAmount, finalTotal, installmentValue } =
    useMemo(() => {
      const sub = items.reduce((acc, it) => acc + (Number(it.total) || 0), 0);
      const disc = Math.min(sub, Math.max(0, Number(discount) || 0));
      const pct = sub > 0 ? (disc / sub) * 100 : 0;
      const baseAfterDisc = Math.max(0, sub - disc);

      let interest = 0;
      if (paymentMethod === "credit_card" && interestType !== "none" && interestRate > 0) {
        const rate = interestRate / 100;
        const n = Math.max(1, installments);
        if (interestType === "simple") {
          interest = baseAfterDisc * rate * n;
        } else if (interestType === "compound") {
          interest = baseAfterDisc * (Math.pow(1 + rate, n) - 1);
        }
      }

      const finalVal = Number((baseAfterDisc + interest).toFixed(2));
      const instVal =
        paymentMethod === "credit_card" && installments > 1
          ? finalVal / installments
          : finalVal;

      return {
        subtotal: sub,
        discountValue: disc,
        discountPct: pct,
        interestAmount: interest,
        finalTotal: finalVal,
        installmentValue: instVal,
      };
    }, [items, discount, paymentMethod, interestType, interestRate, installments]);

  const selectedClientObj = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || null,
    [clients, selectedClientId]
  );

  const handleCreateQuickClient = async () => {
    if (!quickName.trim()) {
      pushToast({
        type: "error",
        title: "Nome obrigatório",
        message: "Informe o nome do cliente para cadastrar.",
      });
      return;
    }
    if (!effectiveTenantId) {
      pushToast({
        type: "error",
        title: "Sessão expirada",
        message: "Faça login novamente.",
      });
      return;
    }
    setSavingQuickClient(true);
    try {
      const created = await insertQuickClientWithAutoStrip({
        tenant_id: effectiveTenantId,
        user_id: user?.id || effectiveTenantId,
        name: quickName.trim(),
        phone: quickPhone.trim() || null,
        email: quickEmail.trim() || null,
        document: quickDoc.trim() || null,
      });
      await fetchClientsList();
      if (created?.id) {
        setSelectedClientId(created.id);
      }
      setQuickName("");
      setQuickPhone("");
      setQuickEmail("");
      setQuickDoc("");
      setShowQuickClient(false);
      pushToast({
        type: "success",
        title: "Cliente cadastrado",
        message: "Cliente selecionado automaticamente na proposta.",
      });
    } catch (e: any) {
      pushToast({
        type: "error",
        title: "Erro ao cadastrar cliente",
        message: getBudgetErrorMessage(e),
      });
    } finally {
      setSavingQuickClient(false);
    }
  };

  const handleSave = async () => {
    if (!effectiveTenantId) {
      pushToast({
        type: "error",
        title: "Sessão expirada",
        message: "Usuário não autenticado.",
      });
      return;
    }
    if (!selectedClientId) {
      pushToast({
        type: "error",
        title: "Cliente obrigatório",
        message: "Selecione ou cadastre um cliente antes de finalizar.",
      });
      return;
    }
    const validItems = items.filter((it) => it.description.trim().length > 0);
    if (validItems.length === 0) {
      pushToast({
        type: "error",
        title: "Itens vazios",
        message: "Adicione a descrição de pelo menos um item da proposta.",
      });
      return;
    }

    setSaving(true);
    try {
      const clientObj = clients.find((c) => c.id === selectedClientId);
      const clientName = clientObj?.name || "Cliente";

      const budgetPayload: Record<string, any> = {
        tenant_id: effectiveTenantId,
        user_id: user?.id || effectiveTenantId,
        client_id: selectedClientId,
        client_name: clientName,
        title: validItems[0]?.description?.trim().slice(0, 80) || "Orçamento",
        budget_type: budgetType,
        type: budgetType,
        subtotal,
        discount: discountValue,
        total_amount: finalTotal,
        total: finalTotal,
        payment_method: paymentMethod,
        installments: paymentMethod === "credit_card" ? installments : 1,
        interest_type: paymentMethod === "credit_card" ? interestType : "none",
        interest_rate: paymentMethod === "credit_card" ? interestRate : 0,
        payment_link: paymentMethod === "credit_card" ? paymentLink.trim() || null : null,
        validity_days: Math.max(1, Number(validityDays) || 5),
        delivery_days: Math.max(0, Number(deliveryDays) || 5),
        updated_at: new Date().toISOString(),
      };

      if (budgetType === "agency") {
        const cleanDeliveryLink = normalizeExternalDownloadUrl(deliveryLink);
        budgetPayload.delivery_link = cleanDeliveryLink || null;
        budgetPayload.delivery_card_url = deliveryCardUrl.trim() || null;
        budgetPayload.delivery_message = deliveryMessage.trim() || null;
        if (cleanDeliveryLink) {
          budgetPayload.delivery_updated_at = new Date().toISOString();
        }
      }

      if (!budgetToEditId) {
        budgetPayload.status = "AGUARDANDO";
      }

      const { id: savedBudgetId } = await upsertBudgetWithAutoStrip(
        budgetPayload,
        budgetToEditId
      );

      if (budgetToEditId) {
        await supabase.from("budget_items").delete().eq("budget_id", savedBudgetId);
      }

      const itemRows = validItems.map((it) => {
        const isVisual = budgetType === "print" && (it.printCategory || "visual") === "visual";
        const serviceType =
          budgetType === "print"
            ? isVisual
              ? "IMPRESSÃO"
              : "GRÁFICA"
            : "AGÊNCIA";

        return {
          budget_id: savedBudgetId,
          tenant_id: effectiveTenantId,
          user_id: user?.id || effectiveTenantId,
          description: it.description.trim(),
          quantity: Number(it.quantity) || 1,
          unit_price: Number(it.unitPrice) || 0,
          total_price: Number(it.total) || 0,
          total: Number(it.total) || 0,
          service_type: serviceType,
          art_included: Boolean(it.artIncluded),
          print_category: budgetType === "print" ? it.printCategory || "visual" : null,
          width: isVisual ? Number(it.widthCm) || 0 : null,
          height: isVisual ? Number(it.heightCm) || 0 : null,
          width_cm: isVisual ? Number(it.widthCm) || 0 : null,
          height_cm: isVisual ? Number(it.heightCm) || 0 : null,
          area_m2: isVisual ? Number(it.areaM2) || 0 : null,
          price_per_m2: isVisual ? Number(it.pricePerM2) || 0 : null,
        };
      });

      await insertItemsWithAutoStrip(itemRows);

      // Sincroniza compartilhamento público OpenGraph (WhatsApp/Telegram) + padrão individual do usuário (apenas Agência & Design)
      if (budgetType === "agency") {
        try {
          await syncPublicDeliveryShare({
            budgetId: savedBudgetId,
            tenantId: effectiveTenantId,
            clientName,
            projectTitle: validItems[0]?.description?.trim().slice(0, 80) || "Arquivos do Projeto",
            deliveryLink,
            deliveryCardUrl,
            deliveryMessage,
          });
        } catch {
          // non-blocking
        }

        if (saveDeliveryAsDefault && (deliveryCardUrl.trim() || deliveryMessage.trim())) {
          try {
            await saveUserDeliveryDefaults(effectiveTenantId, {
              cardUrl: deliveryCardUrl,
              customMessage: deliveryMessage,
            });
          } catch {
            // non-blocking
          }
        }
      }

      try {
        const { broadcastAppNotification } = await import("../../lib/syncHub");
        void broadcastAppNotification(effectiveTenantId, {
          title: budgetToEditId ? "Orçamento Atualizado" : "Novo Orçamento Criado",
          message: `${clientName} · ${formatMoney(finalTotal)}`,
          type: "system",
          url: "/budgets",
        });
      } catch {
        // non-blocking
      }

      pushToast({
        type: "success",
        title: budgetToEditId ? "Proposta atualizada!" : "Proposta criada!",
        message: `${clientName} · ${formatMoney(finalTotal)}`,
      });
      onSuccess?.();
      onSaved?.();
      onClose();
    } catch (e: any) {
      pushToast({
        type: "error",
        title: "Erro ao salvar proposta",
        message: getBudgetErrorMessage(e),
      });
    } finally {
      setSaving(false);
    }
  };

  if (!modalOpen || typeof document === "undefined") return null;

  // STEP 1 — MODEL PICKER (CRYSTAL GLASS MODAL · ZERO BLUE · ORANGE HOVER)
  if (step === "pick" && !budgetToEditId) {
    return createPortal(
      <div
        className="gm-nb-backdrop gm-raw-dialog fixed inset-0 z-[10050] flex items-center justify-center p-3 sm:p-6 animate-fade-in"
        onClick={onClose}
      >
        <div
          className="gm-nb-picker-shell gm-raw-dialog relative w-full max-w-[680px] max-h-[calc(100dvh-28px)] overflow-y-auto rounded-[22px] sm:rounded-[28px] p-5 sm:p-8"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-label="Novo Orçamento"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 sm:gap-4 mb-4 sm:mb-6">
            <div className="min-w-0">
              <h2 className="gm-nb-title text-[19px] sm:text-[26px] font-extrabold tracking-[-0.03em] leading-tight">
                Novo Orçamento
              </h2>
              <p className="gm-nb-muted text-[12.5px] sm:text-[13.5px] mt-1 sm:mt-1.5 leading-relaxed">
                Selecione o modelo de proposta ideal para este projeto.
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="gm-nb-icon-btn w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 transition-all cursor-pointer active:scale-95"
            >
              <X size={17} />
            </button>
          </div>

          {/* Choice Cards — Neutral Crystal Glass Idle · Vibrant Orange on Hover */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            {/* Agência & Design */}
            <button
              type="button"
              onClick={() => handleSelectMode("agency")}
              className="gm-nb-choice-card group text-left rounded-[18px] sm:rounded-[22px] p-4 sm:p-6 flex flex-col justify-between gap-3.5 sm:gap-5 cursor-pointer focus-visible:outline-none"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="gm-nb-choice-icon w-10 h-10 sm:w-12 sm:h-12 rounded-[13px] sm:rounded-[16px] flex items-center justify-center shrink-0 transition-all duration-200">
                  <Palette size={20} strokeWidth={2} className="sm:w-[22px] sm:h-[22px]" />
                </div>
                <span className="gm-nb-choice-arrow w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-all duration-200">
                  <ArrowRight size={15} className="transition-transform duration-200 group-hover:translate-x-0.5" />
                </span>
              </div>

              <div>
                <h3 className="gm-nb-title text-[15.5px] sm:text-[17px] font-extrabold tracking-[-0.02em] transition-colors duration-200">
                  Agência &amp; Design
                </h3>
                <p className="gm-nb-muted text-[12.5px] sm:text-[13px] mt-1 sm:mt-1.5 leading-relaxed">
                  Orçamentos baseados em serviços, artes digitais, social media e criação.
                </p>
              </div>

              <div className="gm-nb-choice-meta flex items-center flex-wrap gap-x-2 gap-y-1 text-[11px] sm:text-[11.5px] font-semibold pt-2 border-t border-white/[0.08] transition-colors duration-200">
                <span>Serviços</span>
                <span aria-hidden="true" className="opacity-45">·</span>
                <span>Criação</span>
                <span aria-hidden="true" className="opacity-45">·</span>
                <span>Valor Unitário</span>
              </div>
            </button>

            {/* Impressão & Gráfica */}
            <button
              type="button"
              onClick={() => handleSelectMode("print")}
              className="gm-nb-choice-card group text-left rounded-[18px] sm:rounded-[22px] p-4 sm:p-6 flex flex-col justify-between gap-3.5 sm:gap-5 cursor-pointer focus-visible:outline-none"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="gm-nb-choice-icon w-10 h-10 sm:w-12 sm:h-12 rounded-[13px] sm:rounded-[16px] flex items-center justify-center shrink-0 transition-all duration-200">
                  <Printer size={20} strokeWidth={2} className="sm:w-[22px] sm:h-[22px]" />
                </div>
                <span className="gm-nb-choice-arrow w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-all duration-200">
                  <ArrowRight size={15} className="transition-transform duration-200 group-hover:translate-x-0.5" />
                </span>
              </div>

              <div>
                <h3 className="gm-nb-title text-[15.5px] sm:text-[17px] font-extrabold tracking-[-0.02em] transition-colors duration-200">
                  Impressão &amp; Gráfica
                </h3>
                <p className="gm-nb-muted text-[12.5px] sm:text-[13px] mt-1 sm:mt-1.5 leading-relaxed">
                  Cálculo automático de lonas (m²), adesivos e materiais gráficos em geral.
                </p>
              </div>

              <div className="gm-nb-choice-meta flex items-center flex-wrap gap-x-2 gap-y-1 text-[11px] sm:text-[11.5px] font-semibold pt-2 border-t border-white/[0.08] transition-colors duration-200">
                <span>Cálculo m²</span>
                <span aria-hidden="true" className="opacity-45">·</span>
                <span>Comunicação Visual</span>
                <span aria-hidden="true" className="opacity-45">·</span>
                <span>Gráfica</span>
              </div>
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  // STEP 2 — ORGANIZED PROPOSAL EDITOR INSIDE CRYSTAL GLASS MODAL
  const isPrintMode = budgetType === "print";
  const headerTitle = budgetToEditId
    ? "Editar Proposta"
    : duplicateFromBudgetId
    ? "Novo a partir de Modelo"
    : "Criar Proposta";

  return createPortal(
    <div
      className="gm-nb-backdrop gm-raw-dialog fixed inset-0 z-[10050] flex items-center justify-center p-2.5 sm:p-5 lg:p-7 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="gm-nb-editor-modal gm-raw-dialog relative w-full max-w-[1040px] h-[calc(100dvh-20px)] sm:h-[min(90dvh,860px)] rounded-[22px] sm:rounded-[28px] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={headerTitle}
      >
        {/* 1. Integrated Glass Modal Header */}
        <header className="gm-nb-topbar shrink-0 px-3.5 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-2.5 sm:gap-3 z-20">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            {!budgetToEditId && (
              <button
                type="button"
                onClick={() => setStep("pick")}
                title="Voltar à escolha do modelo"
                className="gm-nb-icon-btn w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all cursor-pointer active:scale-95"
              >
                <ArrowLeft size={17} />
              </button>
            )}

            <div className="min-w-0 flex items-center gap-2 sm:gap-3 flex-wrap">
              <h2 className="gm-nb-title text-[16px] sm:text-[19px] font-extrabold tracking-[-0.025em] leading-none truncate">
                {headerTitle}
              </h2>

              {/* Clean Mode Switcher — Strictly Orange Active · Zero Blue */}
              <div className="gm-nb-segment-track p-0.5 rounded-full inline-flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  disabled={Boolean(budgetToEditId)}
                  onClick={() => !budgetToEditId && handleSelectMode("agency")}
                  className={`h-7 px-3 rounded-full text-[11.5px] font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                    !isPrintMode
                      ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-[0_4px_12px_-4px_rgba(254,84,11,0.65)]"
                      : "gm-nb-muted hover:text-white"
                  } ${budgetToEditId ? "cursor-default" : "cursor-pointer"}`}
                >
                  <Palette size={12} />
                  <span>Agência</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(budgetToEditId)}
                  onClick={() => !budgetToEditId && handleSelectMode("print")}
                  className={`h-7 px-3 rounded-full text-[11.5px] font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                    isPrintMode
                      ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-[0_4px_12px_-4px_rgba(254,84,11,0.65)]"
                      : "gm-nb-muted hover:text-white"
                  } ${budgetToEditId ? "cursor-default" : "cursor-pointer"}`}
                >
                  <Printer size={12} />
                  <span>Impressão</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden md:flex items-baseline gap-2 pr-1">
              <span className="gm-nb-muted text-[11.5px] font-semibold">Total</span>
              <span className="text-[16px] font-extrabold text-[var(--gm-primary,#FE540B)] tabular-nums">
                {formatMoney(finalTotal)}
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="gm-nb-icon-btn w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all cursor-pointer active:scale-95"
            >
              <X size={17} />
            </button>
          </div>
        </header>

        {/* 2. Clean Scrollable Body inside Glass Modal */}
        <div className="gm-nb-modal-body flex-1 overflow-y-auto overscroll-contain">
          {loading ? (
            <div className="h-full min-h-[320px] flex flex-col items-center justify-center gap-3">
              <Loader2 size={28} className="animate-spin text-[var(--gm-primary,#FE540B)]" />
              <p className="gm-nb-muted text-[13.5px] font-medium">Carregando proposta...</p>
            </div>
          ) : (
            <div className="w-full px-4 sm:px-6 lg:px-7 py-5 sm:py-6 space-y-5">
              {/* 01. CLIENTE */}
              <section className="gm-nb-card rounded-[20px] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3 flex-wrap mb-3.5">
                  <div>
                    <h3 className="gm-nb-title text-[14.5px] sm:text-[15.5px] font-extrabold tracking-[-0.018em]">
                      01. Cliente
                    </h3>
                    <p className="gm-nb-muted text-[12px] mt-0.5">
                      Escolha um cliente cadastrado ou adicione um novo rapidamente.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowQuickClient((v) => !v)}
                    className="h-9 px-4 rounded-full bg-[var(--gm-primary,#FE540B)] hover:brightness-110 active:scale-[0.97] text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 shadow-[0_8px_20px_-6px_rgba(254,84,11,0.52)] transition-all cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <UserPlus size={14} strokeWidth={2.4} />
                    <span>{showQuickClient ? "Fechar Cadastro" : "Cadastrar Cliente"}</span>
                  </button>
                </div>

                {/* Client Dropdown */}
                <div className="relative">
                  <select
                    value={selectedClientId}
                    onChange={(e) => setSelectedClientId(e.target.value)}
                    className="gm-nb-field w-full h-11 pl-4 pr-10 rounded-[13px] text-[13.5px] font-medium appearance-none cursor-pointer"
                  >
                    <option value="">Selecione o cliente...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.phone ? ` · ${c.phone}` : ""}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={16}
                    className="gm-nb-muted pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2"
                  />
                </div>

                {selectedClientObj && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]">
                    <span className="inline-flex items-center gap-1.5 text-emerald-400 font-semibold">
                      <CheckCircle2 size={13} />
                      {selectedClientObj.name}
                    </span>
                    {selectedClientObj.phone && (
                      <>
                        <span aria-hidden="true" className="gm-nb-muted opacity-45">·</span>
                        <span className="gm-nb-muted">{selectedClientObj.phone}</span>
                      </>
                    )}
                    {selectedClientObj.email && (
                      <>
                        <span aria-hidden="true" className="gm-nb-muted opacity-45">·</span>
                        <span className="gm-nb-muted">{selectedClientObj.email}</span>
                      </>
                    )}
                  </div>
                )}

                {/* Quick Client Form */}
                {showQuickClient && (
                  <div className="gm-nb-subcard mt-4 rounded-[16px] p-4 space-y-3.5">
                    <p className="gm-nb-title text-[13px] font-bold flex items-center gap-2">
                      <UserPlus size={14} className="text-[var(--gm-primary,#FE540B)]" />
                      Cadastro Rápido de Cliente
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="gm-nb-muted block text-[11.5px] font-semibold mb-1">
                          Nome ou Empresa *
                        </label>
                        <input
                          type="text"
                          value={quickName}
                          onChange={(e) => setQuickName(e.target.value)}
                          placeholder="Ex: Studio Alpha"
                          className="gm-nb-field w-full h-10 px-3.5 rounded-[11px] text-[13px]"
                        />
                      </div>
                      <div>
                        <label className="gm-nb-muted block text-[11.5px] font-semibold mb-1">
                          WhatsApp / Telefone
                        </label>
                        <input
                          type="text"
                          value={quickPhone}
                          onChange={(e) => setQuickPhone(e.target.value)}
                          placeholder="(00) 90000-0000"
                          className="gm-nb-field w-full h-10 px-3.5 rounded-[11px] text-[13px]"
                        />
                      </div>
                      <div>
                        <label className="gm-nb-muted block text-[11.5px] font-semibold mb-1">
                          E-mail
                        </label>
                        <input
                          type="email"
                          value={quickEmail}
                          onChange={(e) => setQuickEmail(e.target.value)}
                          placeholder="contato@empresa.com"
                          className="gm-nb-field w-full h-10 px-3.5 rounded-[11px] text-[13px]"
                        />
                      </div>
                      <div>
                        <label className="gm-nb-muted block text-[11.5px] font-semibold mb-1">
                          CPF / CNPJ
                        </label>
                        <input
                          type="text"
                          value={quickDoc}
                          onChange={(e) => setQuickDoc(e.target.value)}
                          placeholder="00.000.000/0001-00"
                          className="gm-nb-field w-full h-10 px-3.5 rounded-[11px] text-[13px]"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowQuickClient(false)}
                        className="gm-nb-icon-btn h-9 px-4 rounded-full text-[12.5px] font-semibold cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={savingQuickClient}
                        onClick={handleCreateQuickClient}
                        className="h-9 px-5 rounded-full bg-[var(--gm-primary,#FE540B)] hover:brightness-110 text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {savingQuickClient ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <CheckCircle2 size={14} />
                        )}
                        <span>Salvar e Selecionar</span>
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* 02. ITENS DA PROPOSTA */}
              <section className="gm-nb-card rounded-[20px] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <h3 className="gm-nb-title text-[14.5px] sm:text-[15.5px] font-extrabold tracking-[-0.018em]">
                      02. Itens da Proposta
                    </h3>
                    <span className="gm-nb-muted text-[12px] font-semibold tabular-nums">
                      · {items.length} {items.length === 1 ? "item" : "itens"}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="h-9 px-4 rounded-full bg-[var(--gm-primary,#FE540B)] hover:brightness-110 active:scale-[0.97] text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 shadow-[0_8px_20px_-6px_rgba(254,84,11,0.52)] transition-all cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus size={15} strokeWidth={2.7} />
                    <span>Adicionar Item</span>
                  </button>
                </div>

                <div className="space-y-3.5">
                  {items.map((item, idx) => {
                    const isVisualPrint =
                      isPrintMode && (item.printCategory || "visual") === "visual";

                    return (
                      <div
                        key={item.id}
                        className="gm-nb-item-card rounded-[16px] p-4 space-y-3.5"
                      >
                        {/* Item Header Row */}
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="text-[12px] font-extrabold text-[var(--gm-primary,#FE540B)] tracking-tight tabular-nums">
                              Item {String(idx + 1).padStart(2, "0")}
                            </span>
                            {isVisualPrint && (
                              <span className="gm-nb-muted inline-flex items-center gap-1 text-[11.5px] font-semibold tabular-nums">
                                <span aria-hidden="true" className="opacity-45">·</span>
                                <Ruler size={12} className="text-[var(--gm-primary,#FE540B)]" />
                                {(item.areaM2 || 0).toFixed(2)} m²
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.id)}
                            title="Remover item"
                            className="w-8 h-8 rounded-full flex items-center justify-center text-rose-400 hover:text-white hover:bg-rose-500/85 border border-rose-500/20 transition-all cursor-pointer shrink-0"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>

                        {/* Print Category Toggle — Orange Active · Zero Blue */}
                        {isPrintMode && (
                          <div className="gm-nb-segment-track p-1 rounded-full grid grid-cols-2 gap-1 max-w-[440px]">
                            <button
                              type="button"
                              onClick={() =>
                                updateItem(item.id, { printCategory: "visual" })
                              }
                              className={`h-8 rounded-full text-[12px] font-bold transition-all cursor-pointer px-3 truncate ${
                                isVisualPrint
                                  ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-sm"
                                  : "gm-nb-muted hover:text-current"
                              }`}
                            >
                              Comunicação Visual (m²)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateItem(item.id, { printCategory: "graphic" })
                              }
                              className={`h-8 rounded-full text-[12px] font-bold transition-all cursor-pointer px-3 truncate ${
                                !isVisualPrint
                                  ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-sm"
                                  : "gm-nb-muted hover:text-current"
                              }`}
                            >
                              Materiais Gráficos
                            </button>
                          </div>
                        )}

                        {/* Description */}
                        <div>
                          <label className="gm-nb-muted block text-[11.5px] font-semibold mb-1.5">
                            Descrição do Serviço / Produto
                          </label>
                          <textarea
                            rows={3}
                            data-autogrow="true"
                            data-autogrow-min="104"
                            data-autogrow-max="320"
                            value={item.description}
                            onChange={(e) =>
                              updateItem(item.id, { description: e.target.value })
                            }
                            placeholder={
                              isPrintMode
                                ? isVisualPrint
                                  ? "Ex: Lona 440g com acabamento em ilhós e bastão"
                                  : "Ex: 1.000 Cartões de Visita Couchê 300g Verniz Localizado"
                                : `Serviço ${String(idx + 1).padStart(2, "0")} — ex: Identidade Visual / Social Media / Motion`
                            }
                            className="gm-nb-field gm-autogrow-textarea w-full px-3.5 py-2.5 rounded-[12px] text-[13.5px] leading-relaxed resize-none min-h-[104px]"
                          />
                        </div>

                        {/* Compact Aligned Controls + Pricing Grid */}
                        {isVisualPrint ? (
                          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 items-end pt-0.5">
                            <div className="col-span-2 sm:col-span-1">
                              <label className="gm-nb-muted flex items-center gap-1 text-[11px] font-semibold mb-1.5">
                                <Brush size={11} className="text-[var(--gm-primary,#FE540B)]" />
                                Arte Inclusa?
                              </label>
                              <div className="gm-nb-segment-track p-0.5 rounded-full grid grid-cols-2 gap-0.5 h-10 items-center">
                                <button
                                  type="button"
                                  onClick={() => updateItem(item.id, { artIncluded: true })}
                                  className={`h-8 rounded-full text-[11.5px] font-bold transition-all cursor-pointer ${
                                    item.artIncluded
                                      ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-sm"
                                      : "gm-nb-muted"
                                  }`}
                                >
                                  Sim
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateItem(item.id, { artIncluded: false })}
                                  className={`h-8 rounded-full text-[11.5px] font-bold transition-all cursor-pointer ${
                                    !item.artIncluded
                                      ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-sm"
                                      : "gm-nb-muted"
                                  }`}
                                >
                                  Não
                                </button>
                              </div>
                            </div>
                            <div>
                              <label className="gm-nb-muted block text-[11px] font-semibold mb-1.5">
                                Largura (cm)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={item.widthCm ?? 0}
                                onChange={(e) =>
                                  updateItem(item.id, {
                                    widthCm: parseNumber(e.target.value),
                                  })
                                }
                                className="gm-nb-field w-full h-10 px-3 rounded-[11px] text-[13.5px] font-semibold tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="gm-nb-muted block text-[11px] font-semibold mb-1.5">
                                Altura (cm)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={item.heightCm ?? 0}
                                onChange={(e) =>
                                  updateItem(item.id, {
                                    heightCm: parseNumber(e.target.value),
                                  })
                                }
                                className="gm-nb-field w-full h-10 px-3 rounded-[11px] text-[13.5px] font-semibold tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="gm-nb-muted block text-[11px] font-semibold mb-1.5">
                                Valor m² (R$)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={item.pricePerM2 ?? 0}
                                onChange={(e) =>
                                  updateItem(item.id, {
                                    pricePerM2: parseNumber(e.target.value),
                                  })
                                }
                                className="gm-nb-field w-full h-10 px-3 rounded-[11px] text-[13.5px] font-semibold tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="gm-nb-muted block text-[11px] font-semibold mb-1.5">
                                Qtd
                              </label>
                              <input
                                type="number"
                                min={1}
                                value={item.quantity}
                                onChange={(e) =>
                                  updateItem(item.id, {
                                    quantity: Math.max(1, parseNumber(e.target.value)),
                                  })
                                }
                                className="gm-nb-field w-full h-10 px-3 rounded-[11px] text-[13.5px] font-semibold tabular-nums"
                              />
                            </div>
                            <div className="col-span-2 sm:col-span-1 sm:text-right">
                              <span className="gm-nb-muted block text-[11px] font-semibold">
                                Total do Item
                              </span>
                              <span className="gm-nb-title text-[18px] font-extrabold tabular-nums">
                                {formatMoney(item.total)}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end pt-0.5">
                            <div className="sm:col-span-3">
                              <label className="gm-nb-muted flex items-center gap-1.5 text-[11.5px] font-semibold mb-1.5">
                                <Brush size={12} className="text-[var(--gm-primary,#FE540B)]" />
                                Arte Inclusa?
                              </label>
                              <div className="gm-nb-segment-track p-0.5 rounded-full grid grid-cols-2 gap-0.5 h-10 items-center">
                                <button
                                  type="button"
                                  onClick={() => updateItem(item.id, { artIncluded: true })}
                                  className={`h-8 rounded-full text-[12px] font-bold transition-all cursor-pointer ${
                                    item.artIncluded
                                      ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-sm"
                                      : "gm-nb-muted"
                                  }`}
                                >
                                  Sim
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateItem(item.id, { artIncluded: false })}
                                  className={`h-8 rounded-full text-[12px] font-bold transition-all cursor-pointer ${
                                    !item.artIncluded
                                      ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-sm"
                                      : "gm-nb-muted"
                                  }`}
                                >
                                  Não
                                </button>
                              </div>
                            </div>

                            <div className="sm:col-span-2">
                              <label className="gm-nb-muted block text-[11.5px] font-semibold mb-1.5">
                                Quantidade
                              </label>
                              <input
                                type="number"
                                min={1}
                                value={item.quantity}
                                onChange={(e) =>
                                  updateItem(item.id, {
                                    quantity: Math.max(1, parseNumber(e.target.value)),
                                  })
                                }
                                className="gm-nb-field w-full h-10 px-3 rounded-[11px] text-[13.5px] font-semibold tabular-nums"
                              />
                            </div>

                            <div className="sm:col-span-4">
                              <label className="gm-nb-muted block text-[11.5px] font-semibold mb-1.5">
                                Valor Unitário (R$)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={item.unitPrice}
                                onChange={(e) =>
                                  updateItem(item.id, {
                                    unitPrice: parseNumber(e.target.value),
                                  })
                                }
                                className="gm-nb-field w-full h-10 px-3.5 rounded-[11px] text-[13.5px] font-semibold tabular-nums"
                              />
                            </div>

                            <div className="sm:col-span-3 sm:text-right">
                              <span className="gm-nb-muted block text-[11px] font-semibold">
                                Total do Item
                              </span>
                              <span className="gm-nb-title text-[19px] font-extrabold tabular-nums">
                                {formatMoney(item.total)}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={handleAddItem}
                  className="gm-nb-dashed-btn mt-3.5 w-full h-10 rounded-full text-[12.5px] font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <Plus size={15} strokeWidth={2.5} />
                  <span>Adicionar outro item</span>
                </button>
              </section>

              {/* 03. PAGAMENTO, CONDIÇÕES & RESUMO FINANCEIRO */}
              <section className="gm-nb-card rounded-[20px] p-4 sm:p-5">
                <div className="mb-4">
                  <h3 className="gm-nb-title text-[14.5px] sm:text-[15.5px] font-extrabold tracking-[-0.018em]">
                    03. Pagamento &amp; Resumo Financeiro
                  </h3>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                  {/* Left Column: Payment & Terms */}
                  <div className="lg:col-span-7 space-y-4">
                    <div>
                      <label className="gm-nb-muted block text-[11.5px] font-semibold mb-2">
                        Forma de Pagamento
                      </label>
                      <div className="grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() => setPaymentMethod("pix")}
                          className={`h-[64px] rounded-[15px] flex items-center justify-center gap-2.5 text-[13.5px] font-bold transition-all cursor-pointer ${
                            paymentMethod === "pix"
                              ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-[0_12px_26px_-8px_rgba(254,84,11,0.58)] border border-white/20"
                              : "gm-nb-pay-option"
                          }`}
                        >
                          <Wallet size={18} />
                          <span>PIX</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setPaymentMethod("credit_card")}
                          className={`h-[64px] rounded-[15px] flex items-center justify-center gap-2.5 text-[13.5px] font-bold transition-all cursor-pointer ${
                            paymentMethod === "credit_card"
                              ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-[0_12px_26px_-8px_rgba(254,84,11,0.58)] border border-white/20"
                              : "gm-nb-pay-option"
                          }`}
                        >
                          <CreditCard size={18} />
                          <span>Cartão de crédito</span>
                        </button>
                      </div>
                    </div>

                    {/* Credit Card Extra Options */}
                    {paymentMethod === "credit_card" && (
                      <div className="gm-nb-subcard rounded-[15px] p-4 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="gm-nb-muted block text-[11.5px] font-semibold mb-1">
                              Parcelas
                            </label>
                            <select
                              value={installments}
                              onChange={(e) => setInstallments(Number(e.target.value) || 1)}
                              className="gm-nb-field w-full h-10 px-3 rounded-[11px] text-[13px] font-semibold"
                            >
                              {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                                <option key={n} value={n}>
                                  {n}x
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="gm-nb-muted block text-[11.5px] font-semibold mb-1">
                              Juros
                            </label>
                            <select
                              value={interestType}
                              onChange={(e) =>
                                setInterestType(e.target.value as InterestType)
                              }
                              className="gm-nb-field w-full h-10 px-3 rounded-[11px] text-[13px] font-semibold"
                            >
                              <option value="none">Sem juros</option>
                              <option value="simple">Simples</option>
                              <option value="compound">Composto</option>
                            </select>
                          </div>

                          <div>
                            <label className="gm-nb-muted block text-[11.5px] font-semibold mb-1">
                              Taxa (% a.m.)
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              disabled={interestType === "none"}
                              value={interestRate}
                              onChange={(e) =>
                                setInterestRate(parseNumber(e.target.value))
                              }
                              className="gm-nb-field w-full h-10 px-3 rounded-[11px] text-[13px] font-semibold tabular-nums disabled:opacity-45"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="gm-nb-muted flex items-center gap-1.5 text-[11.5px] font-semibold mb-1">
                            <LinkIcon size={12} />
                            Link de Pagamento (Opcional)
                          </label>
                          <input
                            type="url"
                            value={paymentLink}
                            onChange={(e) => setPaymentLink(e.target.value)}
                            placeholder="https://link.mercadopago.com.br/..."
                            className="gm-nb-field w-full h-10 px-3.5 rounded-[11px] text-[13px]"
                          />
                        </div>
                      </div>
                    )}

                    {/* Discount / Validity / Delivery */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="gm-nb-muted flex items-center gap-1 text-[11.5px] font-semibold mb-1.5">
                          <Percent size={11} />
                          Desconto (R$)
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={discount}
                            onChange={(e) => setDiscount(parseNumber(e.target.value))}
                            className="gm-nb-field w-full h-10 pl-3 pr-12 rounded-[11px] text-[13.5px] font-semibold tabular-nums"
                          />
                          <span className="gm-nb-muted absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold tabular-nums">
                            {discountPct.toFixed(1)}%
                          </span>
                        </div>
                      </div>

                      <div>
                        <label className="gm-nb-muted flex items-center gap-1 text-[11.5px] font-semibold mb-1.5">
                          <Calendar size={11} />
                          Validade (dias)
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={validityDays}
                          onChange={(e) =>
                            setValidityDays(Math.max(1, parseNumber(e.target.value)))
                          }
                          className="gm-nb-field w-full h-10 px-3 rounded-[11px] text-[13.5px] font-semibold tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="gm-nb-muted flex items-center gap-1 text-[11.5px] font-semibold mb-1.5">
                          <Clock size={11} />
                          Entrega (dias)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={deliveryDays}
                          onChange={(e) =>
                            setDeliveryDays(Math.max(0, parseNumber(e.target.value)))
                          }
                          className="gm-nb-field w-full h-10 px-3 rounded-[11px] text-[13.5px] font-semibold tabular-nums"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Financial Summary Panel */}
                  <div className="lg:col-span-5 flex flex-col">
                    <div className="gm-nb-summary-box rounded-[18px] p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-3">
                        <p className="gm-nb-muted text-[11.5px] font-bold tracking-wide">
                          Resumo dos Valores
                        </p>

                        <div className="space-y-2 text-[13.5px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="gm-nb-muted font-medium">Subtotal</span>
                            <span className="gm-nb-title font-bold tabular-nums">
                              {formatMoney(subtotal)}
                            </span>
                          </div>

                          {discountValue > 0 && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-emerald-400 font-medium">
                                Desconto ({discountPct.toFixed(1)}%)
                              </span>
                              <span className="text-emerald-400 font-bold tabular-nums">
                                - {formatMoney(discountValue)}
                              </span>
                            </div>
                          )}

                          {interestAmount > 0 && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-amber-400 font-medium">
                                Juros ({interestRate}%)
                              </span>
                              <span className="text-amber-400 font-bold tabular-nums">
                                + {formatMoney(interestAmount)}
                              </span>
                            </div>
                          )}

                          {paymentMethod === "credit_card" && installments > 1 && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="gm-nb-muted font-medium">Parcelamento</span>
                              <span className="gm-nb-title font-bold tabular-nums">
                                {installments}x de {formatMoney(installmentValue)}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="border-t border-white/[0.10] pt-3.5 flex items-end justify-between gap-2">
                        <div>
                          <span className="gm-nb-muted block text-[11px] font-bold">
                            Total Final
                          </span>
                          <span className="gm-nb-muted text-[11.5px]">
                            {paymentMethod === "pix" ? "Pagamento via PIX" : "Cartão de Crédito"}
                          </span>
                        </div>
                        <span className="text-[26px] sm:text-[30px] font-black tracking-[-0.03em] text-[var(--gm-primary,#FE540B)] leading-none tabular-nums">
                          {formatMoney(finalTotal)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {/* 04. ENTREGA DE ARQUIVOS & CARD 1080x1080 — EXCLUSIVO AGÊNCIA & DESIGN */}
              {!isPrintMode && (
                <AgencyDeliverySection
                  tenantId={effectiveTenantId}
                  budgetId={budgetToEditId || null}
                  clientName={selectedClientObj?.name}
                  clientPhone={selectedClientObj?.phone}
                  projectTitle={items[0]?.description?.trim().slice(0, 80)}
                  companyName={userBrandMeta.companyName}
                  brandPrimary={userBrandMeta.brandPrimary}
                  deliveryLink={deliveryLink}
                  onDeliveryLinkChange={setDeliveryLink}
                  deliveryCardUrl={deliveryCardUrl}
                  onDeliveryCardUrlChange={setDeliveryCardUrl}
                  deliveryMessage={deliveryMessage}
                  onDeliveryMessageChange={setDeliveryMessage}
                  saveAsDefault={saveDeliveryAsDefault}
                  onSaveAsDefaultChange={setSaveDeliveryAsDefault}
                />
              )}
            </div>
          )}
        </div>

        {/* 3. Integrated Non-Overlapping Glass Modal Footer */}
        <footer className="gm-nb-modal-footer shrink-0 px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-3 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[var(--gm-primary,#FE540B)]/15 border border-[var(--gm-primary,#FE540B)]/32 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
              <CheckCircle2 size={18} />
            </div>
            <div className="min-w-0">
              <p className="gm-nb-title text-[13px] sm:text-[14px] font-extrabold leading-tight truncate">
                Pronto para finalizar?
              </p>
              <p className="gm-nb-muted text-[11.5px] leading-tight mt-0.5 truncate tabular-nums">
                Total:{" "}
                <strong className="text-[var(--gm-primary,#FE540B)] font-extrabold">
                  {formatMoney(finalTotal)}
                </strong>{" "}
                · Confira os valores antes de salvar
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="gm-nb-icon-btn hidden sm:inline-flex h-10 px-4 rounded-full text-[13px] font-semibold items-center justify-center transition-all cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving || loading}
              onClick={handleSave}
              className="h-10 sm:h-11 px-5 sm:px-6 rounded-full bg-[var(--gm-primary,#FE540B)] hover:brightness-110 active:scale-[0.97] text-white text-[13px] sm:text-[13.5px] font-extrabold inline-flex items-center gap-2 shadow-[0_12px_28px_-8px_rgba(254,84,11,0.62)] transition-all cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {saving ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <>
                  <ArrowRight size={15} strokeWidth={2.6} />
                  <span>{budgetToEditId ? "Salvar Alterações" : "Finalizar Proposta"}</span>
                </>
              )}
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body
  );
}

export default NewBudgetModal;