import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createBlankWard33,
  createEmptyBed,
  createInitialShiftSession,
  getRoomAndTeamForBed,
} from '../utils/wardStructure';
import { SecurityPolicy, UserProfile } from '../types/auth';
import {
  BedRecord,
  ConsultantEntry,
  DoctorRoleType,
  HandoverArchiveEntry,
  PatientData,
  PatientMovementEntry,
  ShiftSession,
  ShiftType,
} from '../types/handover';
import { calculateHospitalDays, computeDailyCensus } from '../utils/ews';

const LEGACY_KEYS = [
  'sakura_ward_handover_v3',
  'sakura_ward_handover_v2',
  'sakura_ward_handover_v1',
];

const DEFAULT_POLICY: SecurityPolicy = {
  autoLockMinutes: 15,
  defaultPrivacyMask: false,
  allowNurseExport: true,
  allowNurseJsonBackup: false,
};

interface WardState {
  beds: BedRecord[];
  session: ShiftSession;
  history: HandoverArchiveEntry[];
  movements: PatientMovementEntry[];
  securityPolicy: SecurityPolicy;
}

function getNextShift(current: ShiftType): { nextShift: ShiftType; nextDateOffset: number } {
  if (current === 'Pagi') return { nextShift: 'Sore', nextDateOffset: 0 };
  if (current === 'Sore') return { nextShift: 'Malam', nextDateOffset: 0 };
  return { nextShift: 'Pagi', nextDateOffset: 1 };
}

function normalizeConsultants(raw: unknown): ConsultantEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item): ConsultantEntry | null => {
      if (typeof item === 'string') {
        const clean = item.trim();
        return clean ? { name: clean, type: 'Konsulan', visited: false } : null;
      }
      if (item && typeof item === 'object' && 'name' in item) {
        const obj = item as Partial<ConsultantEntry>;
        const clean = String(obj.name || '').trim();
        if (!clean) return null;
        return {
          name: clean,
          type: obj.type === 'Rawat Bersama' ? 'Rawat Bersama' : 'Konsulan',
          visited: Boolean(obj.visited),
          visitedAt: obj.visitedAt,
        };
      }
      return null;
    })
    .filter((x): x is ConsultantEntry => x !== null);
}

function normalizeBeds(rawBeds: BedRecord[]): BedRecord[] {
  return rawBeds.map((bed) => {
    const meta = getRoomAndTeamForBed(bed.bedNumber);
    return {
      ...bed,
      bedCode: meta.bedCode,
      roomLabel: meta.roomLabel,
      roomType: meta.roomType,
      roomBedSlot: meta.roomBedSlot,
      team: meta.team,
      patient: bed.patient
        ? {
            ...bed.patient,
            admittedDate:
              bed.patient.admittedDate || new Date().toLocaleDateString('en-CA'),
            dpjpVisited: Boolean(bed.patient.dpjpVisited),
            consultants: normalizeConsultants(bed.patient.consultants),
            sbar: {
              ...bed.patient.sbar,
              therapy: typeof bed.patient.sbar?.therapy === 'string' ? bed.patient.sbar.therapy : '',
              pendingTasks: Array.isArray(bed.patient.sbar?.pendingTasks)
                ? bed.patient.sbar.pendingTasks
                : [],
              completedTasks: Array.isArray(bed.patient.sbar?.completedTasks)
                ? bed.patient.sbar.completedTasks
                : [],
            },
          }
        : null,
    };
  });
}

function normalizeSession(raw: unknown): ShiftSession {
  const defaults = createInitialShiftSession();
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<ShiftSession> & {
    outgoingNurse?: string;
    incomingNurse?: string;
    teamLeader?: string;
  };
  return {
    date: obj.date || defaults.date,
    shift:
      obj.shift === 'Pagi' || obj.shift === 'Sore' || obj.shift === 'Malam'
        ? obj.shift
        : defaults.shift,
    kashift: obj.kashift ?? obj.teamLeader ?? '',
    perawatPelaksana1: obj.perawatPelaksana1 ?? obj.outgoingNurse ?? '',
    perawatPelaksana2: obj.perawatPelaksana2 ?? obj.incomingNurse ?? '',
    nextKashift: obj.nextKashift ?? '',
    nextPerawatPelaksana1: obj.nextPerawatPelaksana1 ?? '',
    nextPerawatPelaksana2: obj.nextPerawatPelaksana2 ?? '',
    startedAt: obj.startedAt || defaults.startedAt,
    generalWardNote: obj.generalWardNote || '',
  };
}

function readAndPurgeLegacyLocalData(): {
  beds: BedRecord[];
  session: ShiftSession;
  history: HandoverArchiveEntry[];
  movements: PatientMovementEntry[];
  migratedFromLocal: boolean;
} {
  let result: {
    beds: BedRecord[];
    session: ShiftSession;
    history: HandoverArchiveEntry[];
    movements: PatientMovementEntry[];
    migratedFromLocal: boolean;
  } | null = null;

  try {
    for (const key of LEGACY_KEYS) {
      const raw = localStorage.getItem(key);
      if (!result && raw) {
        const parsed = JSON.parse(raw) as Partial<WardState>;
        if (Array.isArray(parsed.beds) && parsed.beds.length === 33 && parsed.session) {
          result = {
            beds: normalizeBeds(parsed.beds),
            session: normalizeSession(parsed.session),
            history: Array.isArray(parsed.history) ? parsed.history : [],
            movements: Array.isArray(parsed.movements) ? parsed.movements : [],
            migratedFromLocal: true,
          };
        }
      }
      // Bersihkan data pasien lama dari browser demi kerahasiaan pasien
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }

  return (
    result || {
      beds: createBlankWard33(),
      session: createInitialShiftSession(),
      history: [],
      movements: [],
      migratedFromLocal: false,
    }
  );
}

interface UseWardStoreParams {
  token: string | null;
  user: UserProfile | null;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
}

export function useWardStore({ token, user, authFetch }: UseWardStoreParams) {
  const [state, setState] = useState<WardState>(() => ({
    beds: createBlankWard33(),
    session: createInitialShiftSession(),
    history: [],
    movements: [],
    securityPolicy: DEFAULT_POLICY,
  }));
  const [loadingWard, setLoadingWard] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [dataRevision, setDataRevision] = useState(0);
  const stateRef = useRef<WardState>(state);
  stateRef.current = state;
  const loadedFromServerRef = useRef(false);
  const writeChainRef = useRef<Promise<void>>(Promise.resolve());
  const pendingCountRef = useRef(0);

  const loadFromServer = useCallback(async () => {
    if (!token) return;
    setLoadingWard(true);
    setSyncError(null);
    try {
      const res = await authFetch('/api/ward');
      if (!res.ok) {
        setSyncError('Gagal memuat data ruangan terproteksi.');
        return;
      }
      const data = (await res.json()) as {
        initialized: boolean;
        beds?: BedRecord[];
        session?: ShiftSession;
        history?: HandoverArchiveEntry[];
        movements?: PatientMovementEntry[];
        securityPolicy?: SecurityPolicy;
      };

      if (!data.initialized) {
        const initialPayload = readAndPurgeLegacyLocalData();
        const bootRes = await authFetch('/api/ward/bootstrap', {
          method: 'POST',
          body: JSON.stringify(initialPayload),
        });
        if (bootRes.ok) {
          const bootData = (await bootRes.json()) as {
            beds: BedRecord[];
            session: ShiftSession;
            history: HandoverArchiveEntry[];
            movements: PatientMovementEntry[];
            securityPolicy: SecurityPolicy;
          };
          loadedFromServerRef.current = true;
          setState({
            beds: normalizeBeds(bootData.beds),
            session: normalizeSession(bootData.session),
            history: Array.isArray(bootData.history) ? bootData.history : [],
            movements: Array.isArray(bootData.movements) ? bootData.movements : [],
            securityPolicy: bootData.securityPolicy || DEFAULT_POLICY,
          });
        }
      } else if (Array.isArray(data.beds)) {
        // Pastikan tidak ada sisa data pasien di localStorage browser
        for (const key of LEGACY_KEYS) {
          try {
            localStorage.removeItem(key);
          } catch {
            // ignore
          }
        }
        loadedFromServerRef.current = true;
        setState({
          beds: normalizeBeds(data.beds),
          session: normalizeSession(data.session),
          history: Array.isArray(data.history) ? data.history : [],
          movements: Array.isArray(data.movements) ? data.movements : [],
          securityPolicy: data.securityPolicy || DEFAULT_POLICY,
        });
      }
    } catch {
      setSyncError('Koneksi ke server terputus.');
    } finally {
      setLoadingWard(false);
    }
  }, [token, authFetch]);

  useEffect(() => {
    if (!token) {
      // Kosongkan tampilan sementara di memori browser saat logout (data tetap tersimpan di server)
      loadedFromServerRef.current = false;
      setSyncError(null);
      setIsSaving(false);
      setLastSavedAt(null);
      setState({
        beds: createBlankWard33(),
        session: createInitialShiftSession(),
        history: [],
        movements: [],
        securityPolicy: DEFAULT_POLICY,
      });
      return;
    }

    loadedFromServerRef.current = false;
    void loadFromServer();
  }, [token, loadFromServer]);

  const persistState = useCallback(
    (
      next: WardState,
      auditAction?: string,
      auditDetail?: string,
      confirmResetBlank = false
    ): Promise<void> => {
      if (!loadedFromServerRef.current) {
        return Promise.resolve();
      }
      pendingCountRef.current += 1;
      setIsSaving(true);

      const runWrite = async () => {
        try {
          const payload = JSON.stringify({
            beds: next.beds,
            session: next.session,
            history: next.history,
            movements: next.movements,
            auditAction,
            auditDetail,
            confirmResetBlank,
          });

          let res = await authFetch('/api/ward/state', {
            method: 'PUT',
            body: payload,
          });

          if (!res.ok && res.status >= 500) {
            await new Promise((r) => setTimeout(r, 250));
            res = await authFetch('/api/ward/state', {
              method: 'PUT',
              body: payload,
            });
          }

          if (!res.ok) {
            const errData = (await res.json().catch(() => ({}))) as { error?: string };
            setSyncError(errData.error || 'Gagal menyimpan perubahan ke server.');
          } else {
            const okData = (await res.json().catch(() => ({}))) as { updatedAt?: string };
            setSyncError(null);
            setLastSavedAt(okData.updatedAt || new Date().toISOString());
          }
        } catch {
          setSyncError('Koneksi gagal saat menyimpan perubahan.');
        } finally {
          pendingCountRef.current = Math.max(0, pendingCountRef.current - 1);
          if (pendingCountRef.current === 0) {
            setIsSaving(false);
          }
        }
      };

      const queued = writeChainRef.current.then(runWrite, runWrite);
      writeChainRef.current = queued;
      return queued;
    },
    [authFetch]
  );

  const flushPendingSaves = useCallback(async () => {
    try {
      await writeChainRef.current;
    } catch {
      // Ignore errors; surfaced via syncError
    }
  }, []);

  const commitChange = useCallback(
    (
      updater: (prev: WardState) => WardState,
      auditAction?: string,
      auditDetail?: string,
      confirmResetBlank = false
    ) => {
      const next = updater(stateRef.current);
      stateRef.current = next;
      setState(next);
      setDataRevision((v) => v + 1);
      void persistState(next, auditAction, auditDetail, confirmResetBlank);
    },
    [persistState]
  );

  const actorName = user?.fullName || state.session.perawatPelaksana1 || state.session.kashift || 'Perawat Jaga';

  const updateSession = useCallback(
    (patch: Partial<ShiftSession>) => {
      commitChange(
        (prev) => ({
          ...prev,
          session: { ...prev.session, ...patch },
        }),
        'UPDATE_SHIFT_SESSION',
        `Memperbarui info sif ${patch.shift || stateRef.current.session.shift}`
      );
    },
    [commitChange]
  );

  const updateBedPatient = useCallback(
    (
      bedNumber: number,
      updatedPatient: PatientData,
      modifiedBy?: string,
      receiverNote?: string
    ) => {
      commitChange(
        (prev) => {
          const prevBed = prev.beds.find((b) => b.bedNumber === bedNumber);
          const prevPatient = prevBed?.patient;
          let syncedFirstMrs = false;

          const updatedMovements = prevBed
            ? prev.movements.map((m) => {
                if (
                  !syncedFirstMrs &&
                  m.type === 'MRS' &&
                  m.roomLabel === prevBed.roomLabel &&
                  m.bedCode === prevBed.bedCode &&
                  (m.patientName === (prevPatient?.name || '') || !m.patientName.trim())
                ) {
                  syncedFirstMrs = true;
                  return {
                    ...m,
                    date: updatedPatient.admittedDate || m.date,
                    patientName: updatedPatient.name,
                    mrn: updatedPatient.mrn,
                    diagnosis: updatedPatient.diagnosis,
                    dpjp: updatedPatient.dpjp,
                  };
                }
                return m;
              })
            : prev.movements;

          return {
            ...prev,
            beds: prev.beds.map((bed) =>
              bed.bedNumber === bedNumber
                ? {
                    ...bed,
                    occupied: true,
                    patient: updatedPatient,
                    handover:
                      receiverNote !== undefined
                        ? { ...bed.handover, receiverNote }
                        : bed.handover,
                    lastModifiedAt: new Date().toISOString(),
                    lastModifiedBy: modifiedBy || actorName,
                  }
                : bed
            ),
            movements: updatedMovements,
          };
        },
        'UPDATE_PATIENT',
        `Memperbarui SBAR/TTV Bed #${bedNumber} (${updatedPatient.name || 'Pasien Baru'})`
      );
    },
    [commitChange, actorName]
  );

  const admitPatientToBed = useCallback(
    (bedNumber: number, patient: PatientData, receiverNote = '') => {
      const targetBed = stateRef.current.beds.find((b) => b.bedNumber === bedNumber);
      commitChange(
        (prev) => {
          const bedInfo = prev.beds.find((b) => b.bedNumber === bedNumber);
          const now = new Date().toISOString();
          const mrsEntry: PatientMovementEntry | null = bedInfo
            ? {
                id: `mov-mrs-${Date.now()}-${bedNumber}`,
                date: patient.admittedDate || prev.session.date,
                type: 'MRS',
                bedCode: bedInfo.bedCode,
                roomLabel: bedInfo.roomLabel,
                patientName: patient.name,
                mrn: patient.mrn,
                diagnosis: patient.diagnosis,
                dpjp: patient.dpjp,
                note: 'Pasien Baru Masuk (MRS)',
                shift: prev.session.shift,
                recordedAt: now,
              }
            : null;

          return {
            ...prev,
            beds: prev.beds.map((bed) =>
              bed.bedNumber === bedNumber
                ? {
                    ...bed,
                    occupied: true,
                    patient,
                    handover: {
                      verified: false,
                      verifiedBy: '',
                      verifiedAt: '',
                      shiftVerified: prev.session.shift,
                      receiverNote,
                    },
                    lastModifiedAt: now,
                    lastModifiedBy: actorName,
                  }
                : bed
            ),
            movements: mrsEntry ? [mrsEntry, ...prev.movements] : prev.movements,
          };
        },
        'ADMIT_PATIENT_MRS',
        `MRS ${targetBed ? `${targetBed.roomLabel} · ${targetBed.bedCode}` : `Bed #${bedNumber}`}: ${patient.name || 'Pasien Baru'}`
      );
    },
    [commitChange, actorName]
  );

  const dischargeBed = useCallback(
    (bedNumber: number, reason: string = 'Pulang Medis / Sembuh') => {
      const targetBed = stateRef.current.beds.find((b) => b.bedNumber === bedNumber);
      const patientLabel = targetBed?.patient?.name || `Bed #${bedNumber}`;
      commitChange(
        (prev) => {
          const bedInfo = prev.beds.find((b) => b.bedNumber === bedNumber);
          const now = new Date().toISOString();
          const krsEntry: PatientMovementEntry | null =
            bedInfo && bedInfo.occupied && bedInfo.patient
              ? {
                  id: `mov-krs-${Date.now()}-${bedNumber}`,
                  date: prev.session.date,
                  type: 'KRS',
                  bedCode: bedInfo.bedCode,
                  roomLabel: bedInfo.roomLabel,
                  patientName: bedInfo.patient.name,
                  mrn: bedInfo.patient.mrn,
                  diagnosis: bedInfo.patient.diagnosis,
                  dpjp: bedInfo.patient.dpjp,
                  note: reason.trim() || 'Pulang Medis / Sembuh',
                  shift: prev.session.shift,
                  recordedAt: now,
                }
              : null;

          return {
            ...prev,
            beds: prev.beds.map((bed) =>
              bed.bedNumber === bedNumber ? createEmptyBed(bedNumber) : bed
            ),
            movements: krsEntry ? [krsEntry, ...prev.movements] : prev.movements,
          };
        },
        'DISCHARGE_PATIENT_KRS',
        `KRS ${targetBed ? `${targetBed.roomLabel} · ${targetBed.bedCode}` : `Bed #${bedNumber}`}: ${patientLabel} (${reason})`
      );
    },
    [commitChange]
  );

  const addManualMovement = useCallback(
    (entry: Omit<PatientMovementEntry, 'id' | 'recordedAt'>) => {
      const now = new Date().toISOString();
      const newEntry: PatientMovementEntry = {
        ...entry,
        id: `mov-${entry.type.toLowerCase()}-${Date.now()}`,
        recordedAt: now,
      };
      commitChange(
        (prev) => ({
          ...prev,
          movements: [newEntry, ...prev.movements],
        }),
        `MANUAL_${entry.type}`,
        `${entry.type} manual ${entry.roomLabel} · ${entry.bedCode}: ${entry.patientName}`
      );
    },
    [commitChange]
  );

  const removeMovement = useCallback(
    (id: string) => {
      commitChange(
        (prev) => ({
          ...prev,
          movements: prev.movements.filter((m) => m.id !== id),
        }),
        'REMOVE_MOVEMENT_LOG',
        `Menghapus entri log mutasi (${id})`
      );
    },
    [commitChange]
  );

  const transferBed = useCallback(
    (fromBedNumber: number, toBedNumber: number) => {
      if (fromBedNumber === toBedNumber) return;
      commitChange(
        (prev) => {
          const source = prev.beds.find((b) => b.bedNumber === fromBedNumber);
          const target = prev.beds.find((b) => b.bedNumber === toBedNumber);
          if (!source || !target || !source.occupied || !source.patient || target.occupied) {
            return prev;
          }
          const now = new Date().toISOString();
          return {
            ...prev,
            beds: prev.beds.map((bed) => {
              if (bed.bedNumber === fromBedNumber) {
                return createEmptyBed(fromBedNumber);
              }
              if (bed.bedNumber === toBedNumber) {
                return {
                  ...bed,
                  occupied: true,
                  patient: source.patient,
                  handover: source.handover,
                  lastModifiedAt: now,
                  lastModifiedBy: actorName,
                };
              }
              return bed;
            }),
          };
        },
        'TRANSFER_BED',
        `Pindah bed #${fromBedNumber} ke #${toBedNumber}`
      );
    },
    [commitChange, actorName]
  );

  const toggleBedVerification = useCallback(
    (bedNumber: number, verified: boolean, receiverNote?: string) => {
      commitChange(
        (prev) => ({
          ...prev,
          beds: prev.beds.map((bed) =>
            bed.bedNumber === bedNumber
              ? {
                  ...bed,
                  handover: {
                    verified,
                    verifiedBy: verified ? actorName : '',
                    verifiedAt: verified ? new Date().toISOString() : '',
                    shiftVerified: prev.session.shift,
                    receiverNote:
                      receiverNote !== undefined ? receiverNote : bed.handover.receiverNote,
                  },
                }
              : bed
          ),
        }),
        verified ? 'VERIFY_HANDOVER' : 'UNVERIFY_HANDOVER',
        `${verified ? 'Verifikasi' : 'Batalkan verifikasi'} operan Bed #${bedNumber}`
      );
    },
    [commitChange, actorName]
  );

  const updateReceiverNote = useCallback(
    (bedNumber: number, receiverNote: string) => {
      commitChange((prev) => ({
        ...prev,
        beds: prev.beds.map((bed) =>
          bed.bedNumber === bedNumber
            ? {
                ...bed,
                handover: { ...bed.handover, receiverNote },
              }
            : bed
        ),
      }));
    },
    [commitChange]
  );

  const togglePatientTask = useCallback(
    (bedNumber: number, taskText: string, markDone: boolean) => {
      commitChange(
        (prev) => ({
          ...prev,
          beds: prev.beds.map((bed) => {
            if (bed.bedNumber !== bedNumber || !bed.patient) return bed;
            const pending = bed.patient.sbar.pendingTasks;
            const completed = bed.patient.sbar.completedTasks;
            return {
              ...bed,
              lastModifiedAt: new Date().toISOString(),
              lastModifiedBy: actorName,
              patient: {
                ...bed.patient,
                sbar: {
                  ...bed.patient.sbar,
                  pendingTasks: markDone
                    ? pending.filter((t) => t !== taskText)
                    : [taskText, ...pending],
                  completedTasks: markDone
                    ? [taskText, ...completed]
                    : completed.filter((t) => t !== taskText),
                },
              },
            };
          }),
        }),
        'TOGGLE_TASK',
        `${markDone ? 'Menyelesaikan' : 'Membuka kembali'} tindakan Bed #${bedNumber}: ${taskText}`
      );
    },
    [commitChange, actorName]
  );

  const addPendingTask = useCallback(
    (bedNumber: number, taskText: string) => {
      const clean = taskText.trim();
      if (!clean) return;
      commitChange(
        (prev) => ({
          ...prev,
          beds: prev.beds.map((bed) => {
            if (bed.bedNumber !== bedNumber || !bed.patient) return bed;
            return {
              ...bed,
              lastModifiedAt: new Date().toISOString(),
              lastModifiedBy: actorName,
              patient: {
                ...bed.patient,
                sbar: {
                  ...bed.patient.sbar,
                  pendingTasks: [...bed.patient.sbar.pendingTasks, clean],
                },
              },
            };
          }),
        }),
        'ADD_TASK',
        `Menambah tindakan Bed #${bedNumber}: ${clean}`
      );
    },
    [commitChange, actorName]
  );

  const toggleDpjpVisit = useCallback(
    (bedNumber: number, visited: boolean) => {
      const now = new Date().toISOString();
      commitChange(
        (prev) => ({
          ...prev,
          beds: prev.beds.map((bed) => {
            if (bed.bedNumber !== bedNumber || !bed.patient) return bed;
            return {
              ...bed,
              lastModifiedAt: now,
              lastModifiedBy: actorName,
              patient: {
                ...bed.patient,
                dpjpVisited: visited,
                dpjpVisitedAt: visited ? now : undefined,
              },
            };
          }),
        }),
        'TOGGLE_DPJP_VISIT',
        `Visite DPJP Bed #${bedNumber}: ${visited ? 'Sudah Visite' : 'Belum Visite'}`
      );
    },
    [commitChange, actorName]
  );

  const toggleConsultantVisit = useCallback(
    (bedNumber: number, doctorName: string, role: DoctorRoleType, visited: boolean) => {
      const now = new Date().toISOString();
      commitChange(
        (prev) => ({
          ...prev,
          beds: prev.beds.map((bed) => {
            if (bed.bedNumber !== bedNumber || !bed.patient) return bed;
            return {
              ...bed,
              lastModifiedAt: now,
              lastModifiedBy: actorName,
              patient: {
                ...bed.patient,
                consultants: (bed.patient.consultants || []).map((c) =>
                  c.name === doctorName && c.type === role
                    ? { ...c, visited, visitedAt: visited ? now : undefined }
                    : c
                ),
              },
            };
          }),
        }),
        'TOGGLE_CONSULTANT_VISIT',
        `Visite ${role} (${doctorName}) Bed #${bedNumber}: ${visited ? 'Sudah' : 'Belum'}`
      );
    },
    [commitChange, actorName]
  );

  const completeShiftAndRotate = useCallback(() => {
    commitChange(
      (prev) => {
        const occupied = prev.beds.filter((b) => b.occupied && b.patient);
        const pendingTaskCount = occupied.reduce(
          (sum, b) => sum + (b.patient?.sbar.pendingTasks.length || 0),
          0
        );
        const census = computeDailyCensus(prev.beds, prev.movements, prev.session.date);
        const archiveEntry: HandoverArchiveEntry = {
          id: `shift-${Date.now()}`,
          date: prev.session.date,
          shift: prev.session.shift,
          kashift: prev.session.kashift || '-',
          perawatPelaksana1: prev.session.perawatPelaksana1 || '-',
          perawatPelaksana2: prev.session.perawatPelaksana2 || '-',
          nextKashift: prev.session.nextKashift || '-',
          nextPerawatPelaksana1: prev.session.nextPerawatPelaksana1 || '-',
          nextPerawatPelaksana2: prev.session.nextPerawatPelaksana2 || '-',
          completedAt: new Date().toISOString(),
          totalOccupied: occupied.length,
          totalVerified: occupied.filter((b) => b.handover.verified).length,
          criticalCount: occupied.filter((b) => b.patient?.acuity === 'Kritis').length,
          observationCount: occupied.filter((b) => b.patient?.acuity === 'Observasi').length,
          pendingTaskCount,
          mrsCount: census.mrsCount,
          krsCount: census.krsCount,
          generalWardNote: prev.session.generalWardNote,
          bedSnapshots: occupied.map((b) => ({
            bedCode: b.bedCode,
            roomLabel: b.roomLabel,
            patientName: b.patient!.name,
            mrn: b.patient!.mrn,
            admittedDate: b.patient!.admittedDate,
            hospitalDays: calculateHospitalDays(b.patient!.admittedDate, prev.session.date),
            dpjp: b.patient!.dpjp,
            dpjpVisited: b.patient!.dpjpVisited,
            consultants: [...(b.patient!.consultants || [])],
            acuity: b.patient!.acuity,
            diagnosis: b.patient!.diagnosis,
            recommendation: b.patient!.sbar.recommendation,
            pendingTasks: [...b.patient!.sbar.pendingTasks],
            verified: b.handover.verified,
          })),
        };

        const { nextShift, nextDateOffset } = getNextShift(prev.session.shift);
        let nextDate = prev.session.date;
        const isNewDay = nextDateOffset > 0;
        if (isNewDay) {
          const parts = prev.session.date.split('-').map(Number);
          if (parts.length === 3 && !parts.some(isNaN)) {
            const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + nextDateOffset));
            nextDate = d.toISOString().slice(0, 10);
          }
        }

        const resetBeds = prev.beds.map((bed) => ({
          ...bed,
          patient:
            bed.patient && isNewDay
              ? {
                  ...bed.patient,
                  dpjpVisited: false,
                  dpjpVisitedAt: undefined,
                  consultants: (bed.patient.consultants || []).map((c) => ({
                    ...c,
                    visited: false,
                    visitedAt: undefined,
                  })),
                }
              : bed.patient,
          handover: {
            verified: false,
            verifiedBy: '',
            verifiedAt: '',
            shiftVerified: nextShift,
            receiverNote: '',
          },
        }));

        return {
          ...prev,
          beds: resetBeds,
          session: {
            date: nextDate,
            shift: nextShift,
            kashift: prev.session.nextKashift || '',
            perawatPelaksana1: prev.session.nextPerawatPelaksana1 || '',
            perawatPelaksana2: prev.session.nextPerawatPelaksana2 || '',
            nextKashift: '',
            nextPerawatPelaksana1: '',
            nextPerawatPelaksana2: '',
            startedAt: new Date().toISOString(),
            generalWardNote: '',
          },
          history: [archiveEntry, ...prev.history].slice(0, 30),
        };
      },
      'COMPLETE_SHIFT',
      `Menutup sif ${stateRef.current.session.shift} & mengarsipkan operan`
    );
  }, [commitChange]);

  const resetToBlankWard = useCallback(() => {
    commitChange(
      (prev) => ({
        ...prev,
        beds: createBlankWard33(),
        movements: [],
      }),
      'RESET_BLANK_WARD',
      'Mengosongkan seluruh 33 bed Ruangan Sakura',
      true
    );
  }, [commitChange]);

  const importWardData = useCallback(
    async (jsonString: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const parsed = JSON.parse(jsonString) as Partial<WardState>;
        if (!Array.isArray(parsed.beds) || parsed.beds.length !== 33 || !parsed.session) {
          return {
            ok: false,
            error: 'Format file tidak sesuai (harus berisi 33 bed Ruangan Sakura).',
          };
        }
        const payload = {
          beds: normalizeBeds(parsed.beds),
          session: normalizeSession(parsed.session),
          history: Array.isArray(parsed.history) ? parsed.history : [],
          movements: Array.isArray(parsed.movements) ? parsed.movements : [],
        };
        const res = await authFetch('/api/ward/import', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          beds?: BedRecord[];
          session?: ShiftSession;
          history?: HandoverArchiveEntry[];
          movements?: PatientMovementEntry[];
          securityPolicy?: SecurityPolicy;
        };
        if (!res.ok || !data.ok || !data.beds) {
          return { ok: false, error: data.error || 'Impor data ditolak oleh server.' };
        }
        setState({
          beds: normalizeBeds(data.beds),
          session: normalizeSession(data.session),
          history: Array.isArray(data.history) ? data.history : [],
          movements: Array.isArray(data.movements) ? data.movements : [],
          securityPolicy: data.securityPolicy || stateRef.current.securityPolicy,
        });
        return { ok: true };
      } catch {
        return { ok: false, error: 'File JSON tidak valid atau rusak.' };
      }
    },
    [authFetch]
  );

  const exportWardDataJson = useCallback((): string => {
    const { beds, session, history, movements } = stateRef.current;
    return JSON.stringify({ beds, session, history, movements }, null, 2);
  }, []);

  const updateSecurityPolicy = useCallback(
    async (nextPolicy: SecurityPolicy): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await authFetch('/api/security/policy', {
          method: 'PUT',
          body: JSON.stringify(nextPolicy),
        });
        const data = (await res.json()) as {
          securityPolicy?: SecurityPolicy;
          error?: string;
        };
        if (!res.ok || !data.securityPolicy) {
          return { ok: false, error: data.error || 'Gagal menyimpan kebijakan keamanan.' };
        }
        setState((prev) => ({
          ...prev,
          securityPolicy: data.securityPolicy!,
        }));
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal terhubung ke server.' };
      }
    },
    [authFetch]
  );

  const logAndAuthorizeExport = useCallback(
    async (format: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await authFetch('/api/audit-logs/export', {
          method: 'POST',
          body: JSON.stringify({ format }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'Ekspor dibatasi oleh kebijakan keamanan.' };
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Gagal memverifikasi izin ekspor ke server.' };
      }
    },
    [authFetch]
  );

  const fetchCloudBundle = useCallback(async (): Promise<{
    ok: boolean;
    bundle?: Record<string, unknown>;
    error?: string;
  }> => {
    try {
      await flushPendingSaves();
      const res = await authFetch('/api/cloud/bundle');
      const data = (await res.json()) as Record<string, unknown> & { error?: string };
      if (!res.ok) {
        return { ok: false, error: data.error || 'Gagal menyiapkan data cadangan cloud.' };
      }
      return { ok: true, bundle: data };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server saat menyiapkan data cloud.' };
    }
  }, [authFetch, flushPendingSaves]);

  const restoreCloudBundle = useCallback(
    async (
      bundle: unknown
    ): Promise<{ ok: boolean; restoredAccountCount?: number; error?: string }> => {
      try {
        const res = await authFetch('/api/cloud/restore', {
          method: 'POST',
          body: JSON.stringify(bundle),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          restoredAccountCount?: number;
          beds?: BedRecord[];
          session?: ShiftSession;
          history?: HandoverArchiveEntry[];
          movements?: PatientMovementEntry[];
          securityPolicy?: SecurityPolicy;
        };
        if (!res.ok || !data.ok || !data.beds) {
          return { ok: false, error: data.error || 'Gagal memulihkan data dari Google Drive.' };
        }
        setState({
          beds: normalizeBeds(data.beds),
          session: normalizeSession(data.session),
          history: Array.isArray(data.history) ? data.history : [],
          movements: Array.isArray(data.movements) ? data.movements : [],
          securityPolicy: data.securityPolicy || stateRef.current.securityPolicy,
        });
        return { ok: true, restoredAccountCount: data.restoredAccountCount };
      } catch {
        return { ok: false, error: 'Gagal memulihkan data ke server.' };
      }
    },
    [authFetch]
  );

  return {
    beds: state.beds,
    session: state.session,
    history: state.history,
    movements: state.movements,
    securityPolicy: state.securityPolicy,
    loadingWard,
    syncError,
    isSaving,
    lastSavedAt,
    dataRevision,
    flushPendingSaves,
    reloadFromServer: loadFromServer,
    updateSession,
    updateBedPatient,
    admitPatientToBed,
    dischargeBed,
    addManualMovement,
    removeMovement,
    transferBed,
    toggleBedVerification,
    updateReceiverNote,
    togglePatientTask,
    addPendingTask,
    toggleDpjpVisit,
    toggleConsultantVisit,
    completeShiftAndRotate,
    resetToBlankWard,
    importWardData,
    exportWardDataJson,
    fetchCloudBundle,
    restoreCloudBundle,
    updateSecurityPolicy,
    logAndAuthorizeExport,
  };
}
