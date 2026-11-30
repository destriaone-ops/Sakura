export type UserRole = 'owner' | 'nurse';

export type NursePosition =
  | 'Owner / Kepala Unit'
  | 'Kepala Ruangan'
  | 'Kashift'
  | 'Perawat Pelaksana';

export interface UserProfile {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  position: NursePosition;
  active: boolean;
  createdAt: string;
  createdBy: string;
  lastLoginAt?: string;
}

export interface AuthStatusResponse {
  hasOwner: boolean;
  envOwnerPasscodeActive: boolean;
  activeAccountCount?: number;
}

export interface SecurityPolicy {
  autoLockMinutes: number; // 0 = nonaktif, 5, 10, 15, 30
  defaultPrivacyMask: boolean;
  allowNurseExport: boolean;
  allowNurseJsonBackup: boolean;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorUsername: string;
  actorName: string;
  actorRole: string;
  action: string;
  detail: string;
  status: 'success' | 'denied';
}
