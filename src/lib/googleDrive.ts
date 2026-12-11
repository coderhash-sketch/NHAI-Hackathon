export const DEFAULT_DPR_DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/1zXd0nnfboLNdb2g6JhrJgfYNMSkzqnF?usp=drive_link';
export const DEFAULT_DPR_DRIVE_FOLDER_ID = '1zXd0nnfboLNdb2g6JhrJgfYNMSkzqnF';

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';

const GOOGLE_EXPORT_MAP: Record<string, { exportMime: string; ext: string }> = {
  'application/vnd.google-apps.spreadsheet': {
    exportMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ext: '.xlsx',
  },
  'application/vnd.google-apps.document': {
    exportMime: 'application/pdf',
    ext: '.pdf',
  },
  'application/vnd.google-apps.presentation': {
    exportMime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ext: '.pptx',
  },
};

export interface DriveDiscoveredFile {
  id: string;
  targetId: string;
  name: string;
  targetFilename: string;
  folderPath: string;
  mimeType: string;
  effectiveMimeType: string;
  exportMimeType: string | null;
  sizeBytes: number | null;
  modifiedTime: string | null;
  supported: boolean;
  oversize: boolean;
  skipReason: string | null;
}

export interface DriveFolderEntry {
  id: string;
  name: string;
  modifiedTime: string | null;
  ownerLabel: string | null;
  shared: boolean;
}

interface RawDriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  };
}

export function extractDriveFolderId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderMatch) return folderMatch[1];

  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idParamMatch) return idParamMatch[1];

  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

function classifyDriveFile(
  raw: RawDriveFile,
  folderPath: string
): DriveDiscoveredFile {
  const isShortcut = raw.mimeType === SHORTCUT_MIME && raw.shortcutDetails?.targetId;
  const targetId = isShortcut ? raw.shortcutDetails!.targetId! : raw.id;
  const effectiveSourceMime = isShortcut
    ? raw.shortcutDetails?.targetMimeType || raw.mimeType
    : raw.mimeType;

  const sizeBytes = raw.size ? Number(raw.size) : null;
  const oversize = sizeBytes !== null && Number.isFinite(sizeBytes) && sizeBytes > MAX_UPLOAD_BYTES;

  const exportSpec = GOOGLE_EXPORT_MAP[effectiveSourceMime];
  if (exportSpec) {
    const baseName = raw.name.replace(/\.(pdf|xlsx|pptx)$/i, '');
    const targetFilename = raw.name.toLowerCase().endsWith(exportSpec.ext)
      ? raw.name
      : `${baseName}${exportSpec.ext}`;
    return {
      id: raw.id,
      targetId,
      name: raw.name,
      targetFilename,
      folderPath,
      mimeType: effectiveSourceMime,
      effectiveMimeType: exportSpec.exportMime,
      exportMimeType: exportSpec.exportMime,
      sizeBytes,
      modifiedTime: raw.modifiedTime || null,
      supported: !oversize,
      oversize,
      skipReason: oversize ? 'Exceeds 50 MB upload cap' : null,
    };
  }

  const lowerName = raw.name.toLowerCase();
  let effectiveMimeType = effectiveSourceMime;
  let matchedSupported = false;

  if (effectiveSourceMime === 'application/pdf' || lowerName.endsWith('.pdf')) {
    effectiveMimeType = 'application/pdf';
    matchedSupported = true;
  } else if (
    effectiveSourceMime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    lowerName.endsWith('.xlsx')
  ) {
    effectiveMimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    matchedSupported = true;
  } else if (
    effectiveSourceMime === 'application/vnd.ms-excel.sheet.macroenabled.12' ||
    lowerName.endsWith('.xlsm')
  ) {
    effectiveMimeType = 'application/vnd.ms-excel.sheet.macroEnabled.12';
    matchedSupported = true;
  } else if (effectiveSourceMime === 'application/vnd.ms-excel' || lowerName.endsWith('.xls')) {
    effectiveMimeType = 'application/vnd.ms-excel';
    matchedSupported = true;
  } else if (effectiveSourceMime === 'text/csv' || lowerName.endsWith('.csv')) {
    effectiveMimeType = 'text/csv';
    matchedSupported = true;
  } else if (effectiveSourceMime === 'text/tab-separated-values' || lowerName.endsWith('.tsv')) {
    effectiveMimeType = 'text/tab-separated-values';
    matchedSupported = true;
  } else if (
    effectiveSourceMime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    lowerName.endsWith('.pptx')
  ) {
    effectiveMimeType = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    matchedSupported = true;
  } else if (
    effectiveSourceMime === 'application/vnd.ms-powerpoint.presentation.macroenabled.12' ||
    lowerName.endsWith('.pptm')
  ) {
    effectiveMimeType = 'application/vnd.ms-powerpoint.presentation.macroEnabled.12';
    matchedSupported = true;
  } else if (effectiveSourceMime === 'application/vnd.ms-powerpoint' || lowerName.endsWith('.ppt')) {
    effectiveMimeType = 'application/vnd.ms-powerpoint';
    matchedSupported = true;
  } else if (
    effectiveSourceMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lowerName.endsWith('.docx')
  ) {
    effectiveMimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    matchedSupported = true;
  } else if (
    effectiveSourceMime === 'application/vnd.ms-word.document.macroenabled.12' ||
    lowerName.endsWith('.docm')
  ) {
    effectiveMimeType = 'application/vnd.ms-word.document.macroEnabled.12';
    matchedSupported = true;
  } else if (effectiveSourceMime === 'application/msword' || lowerName.endsWith('.doc')) {
    effectiveMimeType = 'application/msword';
    matchedSupported = true;
  } else if (effectiveSourceMime === 'application/rtf' || effectiveSourceMime === 'text/rtf' || lowerName.endsWith('.rtf')) {
    effectiveMimeType = 'application/rtf';
    matchedSupported = true;
  } else if (effectiveSourceMime === 'text/plain' || lowerName.endsWith('.txt')) {
    effectiveMimeType = 'text/plain';
    matchedSupported = true;
  } else if (effectiveSourceMime === 'text/markdown' || lowerName.endsWith('.md')) {
    effectiveMimeType = 'text/markdown';
    matchedSupported = true;
  }

  const supported = matchedSupported && !oversize;

  let skipReason: string | null = null;
  if (oversize) {
    skipReason = 'Exceeds 50 MB upload limit';
  } else if (!supported) {
    skipReason = `Unsupported format (${effectiveSourceMime || 'unknown'})`;
  }

  return {
    id: raw.id,
    targetId,
    name: raw.name,
    targetFilename: raw.name,
    folderPath,
    mimeType: effectiveSourceMime,
    effectiveMimeType,
    exportMimeType: null,
    sizeBytes,
    modifiedTime: raw.modifiedTime || null,
    supported,
    oversize,
    skipReason,
  };
}

async function parseDriveErrorMessage(res: Response, folderId?: string): Promise<string> {
  const status = res.status;
  try {
    const data = (await res.json()) as { error?: { message?: string } };
    const msg = data?.error?.message;
    if (status === 401) {
      return 'Google Drive authorization expired or was revoked. Please sign in with Google again.';
    }
    if (status === 403) {
      return `Access denied by Google Drive (${msg || 'insufficient permissions'}). Verify your Google account has access to the shared folder.`;
    }
    if (status === 404) {
      const lengthHint =
        folderId && folderId.length < 33
          ? ` Note: folder ID "${folderId}" is ${folderId.length} characters (standard Drive IDs are usually 33 characters, so trailing characters may be missing).`
          : '';
      return `Google Drive folder was not found or is not accessible to the signed-in account (404).${lengthHint} Use "Browse Shared Folders" below to pick the folder directly from your Drive, or switch Google accounts.`;
    }
    return msg || `Google Drive request failed (HTTP ${status}).`;
  } catch {
    return `Google Drive request failed (HTTP ${status}).`;
  }
}

export async function listAccessibleDriveFolders(
  accessToken: string,
  options?: { mode?: 'shared' | 'all'; search?: string }
): Promise<DriveFolderEntry[]> {
  const mode = options?.mode ?? 'shared';
  const search = (options?.search || '').trim();
  const clauses = [`mimeType = '${FOLDER_MIME}'`, 'trashed = false'];
  if (mode === 'shared' && !search) {
    clauses.push('sharedWithMe = true');
  }
  if (search) {
    const escaped = search.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    clauses.push(`name contains '${escaped}'`);
  }

  const params = new URLSearchParams({
    q: clauses.join(' and '),
    fields: 'files(id, name, modifiedTime, shared, owners(displayName, emailAddress))',
    pageSize: '40',
    orderBy: 'modifiedTime desc',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    const message = await parseDriveErrorMessage(res);
    if (res.status === 401) {
      throw new DriveAuthExpiredError(message);
    }
    throw new Error(message);
  }

  const payload = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      modifiedTime?: string;
      shared?: boolean;
      owners?: Array<{ displayName?: string; emailAddress?: string }>;
    }>;
  };

  return (payload.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    modifiedTime: f.modifiedTime || null,
    ownerLabel: f.owners?.[0]?.emailAddress || f.owners?.[0]?.displayName || null,
    shared: Boolean(f.shared),
  }));
}

export class DriveAuthExpiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export async function listDriveFolderRecursive(
  accessToken: string,
  rootFolderId: string,
  options?: { maxDepth?: number; maxFiles?: number }
): Promise<{
  files: DriveDiscoveredFile[];
  foldersScanned: number;
  truncated: boolean;
}> {
  const maxDepth = options?.maxDepth ?? 4;
  const maxFiles = options?.maxFiles ?? 250;
  const discovered: DriveDiscoveredFile[] = [];
  const visitedFolders = new Set<string>();
  const queue: Array<{ id: string; path: string; depth: number }> = [
    { id: rootFolderId, path: '/', depth: 0 },
  ];
  let foldersScanned = 0;
  let truncated = false;

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visitedFolders.has(current.id)) continue;
    visitedFolders.add(current.id);
    foldersScanned++;

    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        q: `'${current.id}' in parents and trashed = false`,
        fields: 'nextPageToken, files(id, name, mimeType, size, modifiedTime, shortcutDetails(targetId, targetMimeType))',
        pageSize: '100',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
        orderBy: 'folder,name',
      });
      if (pageToken) {
        params.set('pageToken', pageToken);
      }

      const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      if (!res.ok) {
        const message = await parseDriveErrorMessage(res, current.id);
        if (res.status === 401) {
          throw new DriveAuthExpiredError(message);
        }
        throw new Error(message);
      }

      const payload = (await res.json()) as {
        nextPageToken?: string;
        files?: RawDriveFile[];
      };

      for (const item of payload.files || []) {
        const isFolder =
          item.mimeType === FOLDER_MIME ||
          (item.mimeType === SHORTCUT_MIME && item.shortcutDetails?.targetMimeType === FOLDER_MIME);

        if (isFolder) {
          if (current.depth < maxDepth) {
            const subId =
              item.mimeType === SHORTCUT_MIME && item.shortcutDetails?.targetId
                ? item.shortcutDetails.targetId
                : item.id;
            const subPath = current.path === '/' ? `/${item.name}` : `${current.path}/${item.name}`;
            queue.push({ id: subId, path: subPath, depth: current.depth + 1 });
          }
          continue;
        }

        discovered.push(classifyDriveFile(item, current.path));
        if (discovered.length >= maxFiles) {
          truncated = true;
          return { files: discovered, foldersScanned, truncated };
        }
      }

      pageToken = payload.nextPageToken;
    } while (pageToken);
  }

  return { files: discovered, foldersScanned, truncated };
}

export async function downloadDriveFileAsBrowserFile(
  accessToken: string,
  item: DriveDiscoveredFile
): Promise<File> {
  const url = item.exportMimeType
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.targetId)}/export?mimeType=${encodeURIComponent(item.exportMimeType)}`
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.targetId)}?alt=media&supportsAllDrives=true`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    const message = await parseDriveErrorMessage(res);
    if (res.status === 401) {
      throw new DriveAuthExpiredError(message);
    }
    throw new Error(`Failed to download ${item.name}: ${message}`);
  }

  const blob = await res.blob();
  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error(`${item.name} exceeds the 50 MB upload cap (${(blob.size / (1024 * 1024)).toFixed(1)} MB).`);
  }

  return new File([blob], item.targetFilename, {
    type: item.effectiveMimeType,
  });
}
