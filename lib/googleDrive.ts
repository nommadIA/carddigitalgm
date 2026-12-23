import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type Auth,
  type User,
} from "firebase/auth";
import firebaseConfig from "../firebase-applet-config.json";

export const GOOGLE_DRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive.metadata.readonly",
] as const;

const DRIVE_APP_NAME = "google-drive-workspace";

let driveFirebaseApp: FirebaseApp | null = null;
let driveAuth: Auth | null = null;
let isSigningIn = false;

// In-memory cache ONLY (never persisted to localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let cachedUser: User | null = null;

function getDriveAuth(): Auth {
  if (driveAuth) return driveAuth;
  const existing = getApps().find((a) => a.name === DRIVE_APP_NAME);
  driveFirebaseApp = existing || initializeApp(firebaseConfig, DRIVE_APP_NAME);
  driveAuth = getAuth(driveFirebaseApp);
  return driveAuth;
}

function buildDriveProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: "select_account",
  });
  return provider;
}

export function initGoogleDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
): () => void {
  const auth = getDriveAuth();
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      cachedUser = user;
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedUser = null;
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function connectGoogleDrive(): Promise<{
  user: User;
  accessToken: string;
}> {
  const auth = getDriveAuth();
  const provider = buildDriveProvider();
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error("Não foi possível obter autorização do Google Drive.");
    }
    cachedAccessToken = credential.accessToken;
    cachedUser = result.user;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getGoogleDriveAccessToken(): string | null {
  return cachedAccessToken;
}

export function getGoogleDriveUser(): User | null {
  return cachedUser;
}

export function clearGoogleDriveToken(): void {
  cachedAccessToken = null;
}

export async function disconnectGoogleDrive(): Promise<void> {
  const auth = getDriveAuth();
  cachedAccessToken = null;
  cachedUser = null;
  await auth.signOut().catch(() => {});
}

export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  iconLink?: string;
  thumbnailLink?: string;
  modifiedTime?: string;
  size?: string;
  shared?: boolean;
  isFolder: boolean;
}

export class DriveAuthExpiredError extends Error {
  constructor(message = "Sessão do Google Drive expirada. Conecte novamente.") {
    super(message);
    this.name = "DriveAuthExpiredError";
  }
}

export async function listGoogleDriveItems(params: {
  accessToken: string;
  folderId?: string | null;
  searchQuery?: string;
  onlyFolders?: boolean;
  pageToken?: string;
}): Promise<{ files: DriveItem[]; nextPageToken?: string }> {
  const { accessToken, folderId, searchQuery, onlyFolders, pageToken } = params;

  const qParts: string[] = ["trashed = false"];
  const trimmedSearch = (searchQuery || "").trim();

  if (trimmedSearch) {
    const escaped = trimmedSearch.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  } else if (folderId) {
    qParts.push(`'${folderId.replace(/'/g, "")}' in parents`);
  }

  if (onlyFolders) {
    qParts.push("mimeType = 'application/vnd.google-apps.folder'");
  }

  const url = new URL("https://www.googleapis.com/drive/v3/files");
  url.searchParams.set("q", qParts.join(" and "));
  url.searchParams.set(
    "fields",
    "nextPageToken,files(id,name,mimeType,webViewLink,iconLink,thumbnailLink,modifiedTime,size,shared)"
  );
  url.searchParams.set("orderBy", "folder,modifiedTime desc");
  url.searchParams.set("pageSize", "40");
  url.searchParams.set("supportsAllDrives", "true");
  url.searchParams.set("includeItemsFromAllDrives", "true");
  if (pageToken) {
    url.searchParams.set("pageToken", pageToken);
  }

  const res = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (res.status === 401 || res.status === 403) {
    cachedAccessToken = null;
    throw new DriveAuthExpiredError(
      res.status === 401
        ? "Sua conexão com o Google Drive expirou. Clique para reconectar."
        : "Permissão negada pelo Google Drive. Reconecte e autorize a leitura."
    );
  }

  if (!res.ok) {
    const errJson = await res.json().catch(() => null);
    throw new Error(
      errJson?.error?.message || `Erro ao listar arquivos do Google Drive (${res.status}).`
    );
  }

  const data = await res.json();
  const rawFiles: any[] = Array.isArray(data?.files) ? data.files : [];

  const files: DriveItem[] = rawFiles.map((f) => {
    const isFolder = f.mimeType === "application/vnd.google-apps.folder";
    const fallbackLink = isFolder
      ? `https://drive.google.com/drive/folders/${f.id}`
      : `https://drive.google.com/file/d/${f.id}/view`;
    return {
      id: String(f.id),
      name: String(f.name || "Sem nome"),
      mimeType: String(f.mimeType || ""),
      webViewLink: String(f.webViewLink || fallbackLink),
      iconLink: f.iconLink ? String(f.iconLink) : undefined,
      thumbnailLink: f.thumbnailLink ? String(f.thumbnailLink) : undefined,
      modifiedTime: f.modifiedTime ? String(f.modifiedTime) : undefined,
      size: f.size ? String(f.size) : undefined,
      shared: Boolean(f.shared),
      isFolder,
    };
  });

  return {
    files,
    nextPageToken: data?.nextPageToken || undefined,
  };
}
