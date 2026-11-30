import { invalidateGoogleDriveToken } from './googleDriveAuth';

export const SAKURA_FOLDER_NAME = 'Handover Ruangan Sakura';
export const SAKURA_CLOUD_FILENAME = 'Handover-Ruangan-Sakura-Cloud.json';

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  appProperties?: Record<string, string>;
}

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Sesi Google Drive berakhir. Silakan hubungkan ulang akun Google Anda.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export function isSafeHttpsUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function driveFetch(
  accessToken: string,
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    invalidateGoogleDriveToken();
    throw new DriveAuthExpiredError();
  }
  return res;
}

export async function ensureSakuraDriveFolder(accessToken: string): Promise<string | null> {
  const query = encodeURIComponent(
    `name = '${SAKURA_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const res = await driveFetch(
    accessToken,
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&spaces=drive&pageSize=5`
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { files?: Array<{ id: string; name: string }> };
  if (data.files && data.files.length > 0) {
    return data.files[0].id;
  }

  const createRes = await driveFetch(accessToken, 'https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: SAKURA_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
      appProperties: { app: 'sakura-handover' },
    }),
  });
  if (!createRes.ok) return null;
  const created = (await createRes.json()) as { id?: string };
  return created.id || null;
}

export async function listAppDriveFiles(accessToken: string): Promise<DriveFileItem[]> {
  const query = encodeURIComponent(
    `trashed = false and mimeType != 'application/vnd.google-apps.folder'`
  );
  const fields = encodeURIComponent(
    'files(id,name,mimeType,modifiedTime,size,webViewLink,appProperties)'
  );
  const res = await driveFetch(
    accessToken,
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=${fields}&orderBy=modifiedTime desc&pageSize=50&spaces=drive`
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gagal membaca daftar file Google Drive (${res.status}). ${errText}`);
  }
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return Array.isArray(data.files) ? data.files : [];
}

export async function downloadDriveJsonFile<T>(
  accessToken: string,
  fileId: string
): Promise<T> {
  const res = await driveFetch(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`
  );
  if (!res.ok) {
    throw new Error(`Gagal mengunduh file dari Google Drive (${res.status}).`);
  }
  return (await res.json()) as T;
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  content: Blob | string,
  contentType: string
): { body: FormData } {
  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json; charset=UTF-8' })
  );
  const fileBlob =
    content instanceof Blob ? content : new Blob([content], { type: contentType });
  form.append('file', fileBlob);
  return { body: form };
}

export async function createDriveJsonFile(
  accessToken: string,
  fileName: string,
  data: unknown,
  folderId?: string | null
): Promise<DriveFileItem> {
  const metadata: Record<string, unknown> = {
    name: fileName,
    mimeType: 'application/json',
    appProperties: { app: 'sakura-handover', type: 'cloud-bundle' },
  };
  if (folderId) {
    metadata.parents = [folderId];
  }
  const serialized = JSON.stringify(data, null, 2);
  const { body } = buildMultipartBody(metadata, serialized, 'application/json; charset=UTF-8');

  const fields = encodeURIComponent('id,name,mimeType,modifiedTime,size,webViewLink,appProperties');
  const res = await driveFetch(
    accessToken,
    `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=${fields}`,
    {
      method: 'POST',
      body,
    }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gagal menyimpan file baru ke Google Drive (${res.status}). ${errText}`);
  }
  return (await res.json()) as DriveFileItem;
}

export async function updateDriveJsonFile(
  accessToken: string,
  fileId: string,
  data: unknown,
  fileName?: string
): Promise<DriveFileItem> {
  const metadata: Record<string, unknown> = {
    mimeType: 'application/json',
    appProperties: { app: 'sakura-handover', type: 'cloud-bundle' },
  };
  if (fileName) {
    metadata.name = fileName;
  }
  const serialized = JSON.stringify(data, null, 2);
  const { body } = buildMultipartBody(metadata, serialized, 'application/json; charset=UTF-8');

  const fields = encodeURIComponent('id,name,mimeType,modifiedTime,size,webViewLink,appProperties');
  const res = await driveFetch(
    accessToken,
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=${fields}`,
    {
      method: 'PATCH',
      body,
    }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gagal memperbarui file di Google Drive (${res.status}). ${errText}`);
  }
  return (await res.json()) as DriveFileItem;
}

export async function uploadDriveBinaryFile(
  accessToken: string,
  fileName: string,
  mimeType: string,
  blob: Blob,
  folderId?: string | null
): Promise<DriveFileItem> {
  const metadata: Record<string, unknown> = {
    name: fileName,
    mimeType,
    appProperties: { app: 'sakura-handover', type: 'report' },
  };
  if (folderId) {
    metadata.parents = [folderId];
  }
  const { body } = buildMultipartBody(metadata, blob, mimeType);
  const fields = encodeURIComponent('id,name,mimeType,modifiedTime,size,webViewLink,appProperties');
  const res = await driveFetch(
    accessToken,
    `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=${fields}`,
    {
      method: 'POST',
      body,
    }
  );
  if (!res.ok) {
    throw new Error(`Gagal mengunggah laporan ke Google Drive (${res.status}).`);
  }
  return (await res.json()) as DriveFileItem;
}

export async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  const res = await driveFetch(
    accessToken,
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    { method: 'DELETE' }
  );
  if (!res.ok && res.status !== 204) {
    throw new Error(`Gagal menghapus file di Google Drive (${res.status}).`);
  }
}
