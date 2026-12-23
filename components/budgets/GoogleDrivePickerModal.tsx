import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { User } from "firebase/auth";
import {
  X,
  Search,
  Folder,
  FileText,
  ExternalLink,
  Check,
  Loader2,
  ChevronRight,
  HardDrive,
  RefreshCw,
  LogOut,
  Globe,
  Lock,
  AlertCircle,
} from "lucide-react";
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  DriveAuthExpiredError,
  getGoogleDriveAccessToken,
  getGoogleDriveUser,
  initGoogleDriveAuth,
  listGoogleDriveItems,
  type DriveItem,
} from "../../lib/googleDrive";

interface GoogleDrivePickerModalProps {
  open: boolean;
  onClose: () => void;
  onSelectLink: (url: string, item: DriveItem) => void;
}

interface Crumb {
  id: string | null;
  name: string;
}

function formatFileSize(sizeStr?: string): string {
  const n = Number(sizeStr);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDateBr(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
}

export default function GoogleDrivePickerModal({
  open,
  onClose,
  onSelectLink,
}: GoogleDrivePickerModalProps) {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [driveUser, setDriveUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [items, setItems] = useState<DriveItem[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [filesError, setFilesError] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");
  const [onlyFolders, setOnlyFolders] = useState(false);
  const [crumbs, setCrumbs] = useState<Crumb[]>([{ id: null, name: "Meu Drive" }]);

  const currentFolderId = crumbs[crumbs.length - 1]?.id ?? null;

  useEffect(() => {
    if (!open) return;
    const existingToken = getGoogleDriveAccessToken();
    const existingUser = getGoogleDriveUser();
    if (existingToken && existingUser) {
      setToken(existingToken);
      setDriveUser(existingUser);
      setNeedsAuth(false);
      setIsCheckingAuth(false);
    }

    const unsubscribe = initGoogleDriveAuth(
      (signedInUser, accessToken) => {
        setDriveUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setDriveUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, [open]);

  const fetchItems = useCallback(
    async (activeToken: string, folderId: string | null, query: string, foldersOnly: boolean) => {
      setLoadingFiles(true);
      setFilesError(null);
      try {
        const res = await listGoogleDriveItems({
          accessToken: activeToken,
          folderId: query.trim() ? null : folderId,
          searchQuery: query,
          onlyFolders: foldersOnly,
        });
        setItems(res.files);
      } catch (err: any) {
        if (err instanceof DriveAuthExpiredError) {
          setToken(null);
          setNeedsAuth(true);
          setAuthNotice(err.message);
          return;
        }
        setFilesError(err?.message || "Erro ao carregar itens do Google Drive.");
      } finally {
        setLoadingFiles(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!open || needsAuth || !token) return;
    const timer = window.setTimeout(() => {
      void fetchItems(token, currentFolderId, searchText, onlyFolders);
    }, searchText.trim() ? 260 : 0);
    return () => window.clearTimeout(timer);
  }, [open, needsAuth, token, currentFolderId, searchText, onlyFolders, fetchItems]);

  const handleConnect = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const res = await connectGoogleDrive();
      setDriveUser(res.user);
      setToken(res.accessToken);
      setNeedsAuth(false);
    } catch (err: any) {
      const code = String(err?.code || "");
      if (code.includes("popup-closed") || code.includes("cancelled")) {
        setAuthNotice("Conexão cancelada. Clique novamente para autorizar o Google Drive.");
      } else if (code.includes("popup-blocked")) {
        setAuthNotice("O navegador bloqueou a janela do Google. Permita pop-ups e tente novamente.");
      } else {
        setAuthNotice(
          err?.message || "Não foi possível conectar ao Google Drive. Tente novamente."
        );
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectGoogleDrive();
    setDriveUser(null);
    setToken(null);
    setItems([]);
    setNeedsAuth(true);
    setCrumbs([{ id: null, name: "Meu Drive" }]);
  };

  const handleEnterFolder = (folder: DriveItem) => {
    setSearchText("");
    setCrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
  };

  const handleCrumbClick = (idx: number) => {
    setSearchText("");
    setCrumbs((prev) => prev.slice(0, idx + 1));
  };

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[10120] flex items-center justify-center bg-black/75 backdrop-blur-md p-3 sm:p-5 animate-fade-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Selecionar link do Google Drive"
        onClick={(e) => e.stopPropagation()}
        className="gm-nb-editor-modal gm-raw-dialog relative w-full max-w-[740px] max-h-[min(86dvh,720px)] rounded-[22px] sm:rounded-[26px] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <header className="gm-nb-topbar shrink-0 px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[13px] bg-[var(--gm-primary,#FE540B)]/15 border border-[var(--gm-primary,#FE540B)]/30 flex items-center justify-center shrink-0">
              <HardDrive size={19} className="text-[var(--gm-primary,#FE540B)]" />
            </div>
            <div className="min-w-0">
              <h3 className="gm-nb-title text-[15.5px] sm:text-[17px] font-extrabold tracking-tight truncate">
                Google Drive · Selecionar Arquivos
              </h3>
              <p className="gm-nb-muted text-[11.5px] truncate">
                {driveUser?.email
                  ? `Conectado como ${driveUser.email}`
                  : "Conecte sua conta para buscar pastas e arquivos concluídos"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!needsAuth && driveUser && (
              <button
                type="button"
                onClick={handleDisconnect}
                title="Desconectar Google Drive"
                className="gm-nb-icon-btn h-9 px-3 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut size={13} />
                <span className="hidden sm:inline">Trocar conta</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="gm-nb-icon-btn w-9 h-9 rounded-full flex items-center justify-center cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {isCheckingAuth ? (
            <div className="min-h-[260px] flex flex-col items-center justify-center gap-3">
              <Loader2 size={26} className="animate-spin text-[var(--gm-primary,#FE540B)]" />
              <p className="gm-nb-muted text-[13px] font-medium">
                Verificando conexão com o Google Drive...
              </p>
            </div>
          ) : needsAuth ? (
            /* Signed-out Connect Screen */
            <div className="min-h-[300px] flex flex-col items-center justify-center text-center max-w-[440px] mx-auto py-6 gap-5">
              <div className="w-16 h-16 rounded-[20px] bg-white/[0.06] border border-white/15 flex items-center justify-center shadow-lg">
                <svg viewBox="0 0 87.3 78" className="w-9 h-9" aria-hidden="true">
                  <path
                    d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z"
                    fill="#0066da"
                  />
                  <path
                    d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z"
                    fill="#00ac47"
                  />
                  <path
                    d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z"
                    fill="#ea4335"
                  />
                  <path
                    d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z"
                    fill="#00832d"
                  />
                  <path
                    d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z"
                    fill="#2684fc"
                  />
                  <path
                    d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z"
                    fill="#ffba00"
                  />
                </svg>
              </div>

              <div className="space-y-2">
                <h4 className="gm-nb-title text-[18px] font-extrabold tracking-tight">
                  Conectar ao Google Drive
                </h4>
                <p className="gm-nb-muted text-[13px] leading-relaxed">
                  Acesse suas pastas e arquivos do Google Drive em modo somente leitura para escolher rapidamente o link de entrega do cliente sem sair da proposta.
                </p>
              </div>

              {authNotice && (
                <div className="w-full rounded-[13px] bg-amber-500/10 border border-amber-500/30 px-3.5 py-2.5 text-[12px] text-amber-300 flex items-start gap-2 text-left">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{authNotice}</span>
                </div>
              )}

              {/* Official-style Sign in with Google button */}
              <button
                type="button"
                disabled={isLoggingIn}
                onClick={handleConnect}
                className="gsi-material-button inline-flex items-center justify-center gap-3 h-11 px-6 rounded-full bg-white hover:bg-[#f8f9fa] active:scale-[0.98] text-[#1f1f1f] font-semibold text-[14px] border border-[#747775]/40 shadow-md transition-all cursor-pointer disabled:opacity-65"
              >
                {isLoggingIn ? (
                  <Loader2 size={18} className="animate-spin text-[#4285F4]" />
                ) : (
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    className="w-[18px] h-[18px] block shrink-0"
                    aria-hidden="true"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                )}
                <span>{isLoggingIn ? "Conectando..." : "Entrar com o Google"}</span>
              </button>

              <p className="gm-nb-muted text-[11px] opacity-80">
                Apenas leitura de nomes e links do Drive · Nenhum arquivo é alterado ou apagado.
              </p>
            </div>
          ) : (
            /* Authenticated Live Google Drive Browser */
            <div className="space-y-3.5">
              {/* Search + Filter Bar */}
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search
                    size={15}
                    className="gm-nb-muted pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                  />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Pesquisar pasta ou arquivo no Google Drive..."
                    className="gm-nb-field w-full h-10 pl-9 pr-3.5 rounded-[12px] text-[13px]"
                  />
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="gm-nb-segment-track p-0.5 rounded-full inline-flex items-center gap-0.5 h-10">
                    <button
                      type="button"
                      onClick={() => setOnlyFolders(false)}
                      className={`h-8 px-3.5 rounded-full text-[11.5px] font-bold transition-all cursor-pointer ${
                        !onlyFolders
                          ? "bg-[var(--gm-primary,#FE540B)] text-white"
                          : "gm-nb-muted"
                      }`}
                    >
                      Todos
                    </button>
                    <button
                      type="button"
                      onClick={() => setOnlyFolders(true)}
                      className={`h-8 px-3.5 rounded-full text-[11.5px] font-bold transition-all cursor-pointer ${
                        onlyFolders
                          ? "bg-[var(--gm-primary,#FE540B)] text-white"
                          : "gm-nb-muted"
                      }`}
                    >
                      Pastas
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      token && void fetchItems(token, currentFolderId, searchText, onlyFolders)
                    }
                    title="Atualizar lista"
                    className="gm-nb-icon-btn w-10 h-10 rounded-full flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <RefreshCw size={14} className={loadingFiles ? "animate-spin" : ""} />
                  </button>
                </div>
              </div>

              {/* Breadcrumbs */}
              {!searchText.trim() && (
                <div className="flex items-center gap-1 flex-wrap text-[12px]">
                  {crumbs.map((c, idx) => (
                    <React.Fragment key={c.id || "root"}>
                      {idx > 0 && <ChevronRight size={13} className="gm-nb-muted opacity-50" />}
                      <button
                        type="button"
                        onClick={() => handleCrumbClick(idx)}
                        className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                          idx === crumbs.length - 1
                            ? "gm-nb-title font-bold bg-white/[0.06]"
                            : "gm-nb-muted hover:text-[var(--gm-primary,#FE540B)]"
                        }`}
                      >
                        {c.name}
                      </button>
                    </React.Fragment>
                  ))}
                </div>
              )}

              {/* Error State */}
              {filesError && (
                <div className="rounded-[14px] bg-rose-500/10 border border-rose-500/30 p-3.5 flex items-center justify-between gap-3 text-[12.5px] text-rose-300">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertCircle size={16} className="shrink-0" />
                    <span className="truncate">{filesError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      token && void fetchItems(token, currentFolderId, searchText, onlyFolders)
                    }
                    className="px-3 py-1 rounded-full bg-rose-500/20 hover:bg-rose-500/30 text-white text-[11.5px] font-bold cursor-pointer shrink-0"
                  >
                    Tentar novamente
                  </button>
                </div>
              )}

              {/* Loading Skeletons */}
              {loadingFiles ? (
                <div className="space-y-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div
                      key={i}
                      className="gm-nb-subcard h-14 rounded-[13px] px-3.5 flex items-center gap-3 animate-pulse"
                    >
                      <div className="w-8 h-8 rounded-lg bg-white/10 shrink-0" />
                      <div className="flex-1 space-y-1.5">
                        <div className="h-3 w-48 rounded bg-white/10" />
                        <div className="h-2.5 w-28 rounded bg-white/5" />
                      </div>
                      <div className="h-8 w-24 rounded-full bg-white/10" />
                    </div>
                  ))}
                </div>
              ) : items.length === 0 ? (
                <div className="gm-nb-subcard rounded-[16px] py-12 px-4 text-center space-y-2">
                  <Folder size={28} className="mx-auto gm-nb-muted opacity-50" />
                  <p className="gm-nb-title text-[13.5px] font-bold">
                    Nenhum item encontrado neste local
                  </p>
                  <p className="gm-nb-muted text-[12px]">
                    {searchText.trim()
                      ? "Tente buscar por outro termo ou limpe a pesquisa."
                      : "Esta pasta do Google Drive está vazia."}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="gm-nb-subcard rounded-[13px] px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors hover:border-[var(--gm-primary,#FE540B)]/45"
                    >
                      <div
                        className={`flex items-center gap-3 min-w-0 flex-1 ${
                          item.isFolder ? "cursor-pointer" : ""
                        }`}
                        onClick={() => item.isFolder && handleEnterFolder(item)}
                      >
                        <div
                          className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 ${
                            item.isFolder
                              ? "bg-[var(--gm-primary,#FE540B)]/15 text-[var(--gm-primary,#FE540B)]"
                              : "bg-white/[0.06] gm-nb-muted"
                          }`}
                        >
                          {item.isFolder ? <Folder size={17} /> : <FileText size={16} />}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="gm-nb-title text-[13px] font-bold truncate">
                            {item.name}
                          </p>
                          <div className="flex items-center gap-2 text-[11px] gm-nb-muted flex-wrap">
                            <span>{item.isFolder ? "Pasta" : formatFileSize(item.size) || "Arquivo"}</span>
                            {item.modifiedTime && (
                              <>
                                <span className="opacity-40">·</span>
                                <span>{formatDateBr(item.modifiedTime)}</span>
                              </>
                            )}
                            <span className="opacity-40">·</span>
                            {item.shared ? (
                              <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                                <Globe size={10} />
                                Compartilhado
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-amber-400/90 font-medium">
                                <Lock size={10} />
                                Restrito no Drive
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.isFolder && (
                          <button
                            type="button"
                            onClick={() => handleEnterFolder(item)}
                            className="gm-nb-icon-btn h-8 px-2.5 rounded-full text-[11.5px] font-semibold cursor-pointer hidden sm:inline-flex items-center gap-1"
                            title="Abrir pasta"
                          >
                            <span>Abrir</span>
                            <ChevronRight size={13} />
                          </button>
                        )}
                        {item.webViewLink && (
                          <a
                            href={item.webViewLink}
                            target="_blank"
                            rel="noreferrer"
                            title="Visualizar no Drive"
                            className="gm-nb-icon-btn w-8 h-8 rounded-full inline-flex items-center justify-center"
                          >
                            <ExternalLink size={13} />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (item.webViewLink) {
                              onSelectLink(item.webViewLink, item);
                              onClose();
                            }
                          }}
                          className="h-8 px-3.5 rounded-full bg-[var(--gm-primary,#FE540B)] hover:brightness-110 text-white text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer shadow-sm"
                        >
                          <Check size={13} strokeWidth={2.6} />
                          <span>Usar link</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <p className="gm-nb-muted text-[11px] leading-relaxed pt-1">
                Dica: certifique-se de que a pasta ou arquivo escolhido esteja com acesso liberado ("Qualquer pessoa com o link") no Google Drive para que seu cliente consiga baixar.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
