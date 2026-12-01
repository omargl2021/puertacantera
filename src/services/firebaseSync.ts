import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db as firestoreDb,
  FIREBASE_PROJECT_ID,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import type {
  AuditLogEntry,
  CommunityNotice,
  CommunityReport,
  FeeScheduleVersion,
  House,
  PaymentRecord,
  PortalDatabase,
  PortalUser,
  VehicleQrCode,
  VisitPass,
} from '../types/portal';
import { formatHouseLabel, isPrimaryAdminUser, normalizePortalDatabase } from '../utils/portalLogic';

export interface FirebaseConnectionStatus {
  configured: boolean;
  authenticated: boolean;
  connected: boolean;
  projectId: string;
  userEmail?: string | null;
  counts?: {
    houses: number;
    residents: number;
    payments: number;
    notices: number;
  };
  error?: string;
}

export interface PublicQrPassDoc {
  id: string;
  residentId: string;
  residentKey: string;
  name: string;
  houseLabel: string;
  phone?: string;
  active: boolean;
  vehicleLabel: string;
  plate?: string;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function clampStr(value: string | undefined | null, maxLen: number): string {
  return (value ?? '').trim().slice(0, maxLen);
}

function toSafeDocId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  if (cleaned && VALID_ID_REGEX.test(cleaned)) return cleaned;
  return `${fallbackPrefix}-${Date.now()}`;
}

function getCurrentOwnerUid(): string {
  return auth.currentUser?.uid || 'admin-local';
}

export function isVerifiedFirebaseAdmin(): boolean {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
}

export async function checkIsFirebaseAdminAccount(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  if (user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  try {
    const adminSnap = await getDoc(doc(firestoreDb, 'admins', user.uid));
    return adminSnap.exists() && adminSnap.data()?.active === true;
  } catch {
    return false;
  }
}

async function upsertTimestampedDoc(
  collectionPath: string,
  docId: string,
  payload: Record<string, unknown>,
  extraUpdateFields?: Record<string, unknown>,
): Promise<void> {
  const ref = doc(firestoreDb, collectionPath, docId);
  const fullPath = `${collectionPath}/${docId}`;
  let existsAlready = false;
  try {
    const snap = await getDoc(ref);
    existsAlready = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, fullPath);
  }

  try {
    if (existsAlready) {
      await updateDoc(ref, {
        ...payload,
        ...(extraUpdateFields ?? {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      existsAlready ? OperationType.UPDATE : OperationType.CREATE,
      fullPath,
    );
  }
}

function buildHousePayload(house: House): Record<string, unknown> {
  const id = toSafeDocId(house.id, 'house');
  const data: Record<string, unknown> = {
    id,
    street: clampStr(house.street, 100) || 'Sin calle',
    number: clampStr(house.number, 32) || 'S/N',
    familyName: clampStr(house.familyName, 120),
    active: Boolean(house.active),
    ownerUid: getCurrentOwnerUid(),
  };
  if (house.interiorNumber !== undefined) {
    data.interiorNumber = house.interiorNumber ? clampStr(house.interiorNumber, 32) : null;
  }
  return data;
}

function buildResidentPayload(user: PortalUser): Record<string, unknown> {
  const id = toSafeDocId(user.id, 'usr');
  const safeVehicles = user.vehicleQrCodes.slice(0, 10).map((v) => {
    const entry: Record<string, unknown> = {
      index: v.index,
      label: clampStr(v.label, 40) || `Auto ${v.index}`,
      code: clampStr(v.code, 64),
    };
    const plate = clampStr(v.plate, 32).toUpperCase();
    if (plate) entry.plate = plate;
    return entry;
  });

  const safeKey = /^RES[0-9]+$/i.test(user.residentKey)
    ? user.residentKey.toUpperCase().slice(0, 20)
    : 'RES001';

  const data: Record<string, unknown> = {
    id,
    residentKey: safeKey,
    username: clampStr(user.username || safeKey, 64).padEnd(2, '0'),
    name: clampStr(user.name, 120).length >= 2 ? clampStr(user.name, 120) : 'Residente',
    role: user.role,
    houseId: user.houseId ? toSafeDocId(user.houseId, 'house') : null,
    active: Boolean(user.active),
    qrCode: clampStr(user.qrCode || safeVehicles[0]?.code?.toString() || '', 64),
    carCount: Math.max(0, Math.min(10, safeVehicles.length)),
    vehicleQrCodes: safeVehicles,
    ownerUid: getCurrentOwnerUid(),
  };

  const phone = clampStr(user.phone, 32);
  if (phone) data.phone = phone;
  return data;
}

function buildQrPassPayload(
  user: PortalUser,
  vehicle: VehicleQrCode,
  house: House | null,
): Record<string, unknown> {
  const passId = toSafeDocId(vehicle.code, 'PC-QR');
  const safeKey = /^RES[0-9]+$/i.test(user.residentKey)
    ? user.residentKey.toUpperCase().slice(0, 20)
    : 'RES001';

  const data: Record<string, unknown> = {
    id: passId,
    residentId: toSafeDocId(user.id, 'usr'),
    residentKey: safeKey,
    name: clampStr(user.name, 120).length >= 2 ? clampStr(user.name, 120) : 'Residente',
    houseLabel: clampStr(house ? formatHouseLabel(house) : 'Sin casa asignada', 160),
    active: Boolean(user.active),
    vehicleLabel: clampStr(vehicle.label, 40) || `Auto ${vehicle.index}`,
    updatedAt: serverTimestamp(),
  };
  const phone = clampStr(user.phone, 32);
  if (phone) data.phone = phone;
  const plate = clampStr(vehicle.plate, 32).toUpperCase();
  if (plate) data.plate = plate;
  return data;
}

function buildPaymentPayload(payment: PaymentRecord): Record<string, unknown> {
  const id = toSafeDocId(payment.id, 'pay');
  const data: Record<string, unknown> = {
    id,
    folio: clampStr(payment.folio, 32) || '#P-0001',
    houseId: toSafeDocId(payment.houseId, 'house'),
    userId: toSafeDocId(payment.userId, 'usr'),
    ownerUid: getCurrentOwnerUid(),
    userName: clampStr(payment.userName, 120) || 'Residente',
    periodLabel: clampStr(payment.periodLabel, 80) || 'Mensualidad',
    monthsCovered: Math.max(1, Math.min(24, Math.floor(payment.monthsCovered || 1))),
    amountMxn: Math.max(1, Math.min(500000, Number(payment.amountMxn || 1))),
    method: payment.method,
    reference: clampStr(payment.reference, 160),
    status: payment.status,
    createdDate: clampStr(payment.createdAt, 20) || '2026-11-09',
  };
  if (typeof payment.approvedAmountMxn === 'number') {
    data.approvedAmountMxn = Math.max(0, Math.min(500000, payment.approvedAmountMxn));
  }
  const receiptFileName = clampStr(payment.receiptFileName, 160);
  if (receiptFileName) data.receiptFileName = receiptFileName;
  if (typeof payment.receiptFileSizeBytes === 'number') {
    data.receiptFileSizeBytes = Math.max(0, Math.min(5242880, payment.receiptFileSizeBytes));
  }
  const notes = clampStr(payment.notes, 500);
  if (notes) data.notes = notes;
  const reviewNote = clampStr(payment.reviewNote, 500);
  if (reviewNote) data.reviewNote = reviewNote;
  const reviewedAt = clampStr(payment.reviewedAt, 20);
  if (reviewedAt) data.reviewedAt = reviewedAt;
  return data;
}

function buildNoticePayload(notice: CommunityNotice): Record<string, unknown> {
  const id = toSafeDocId(notice.id, 'not');
  return {
    id,
    title: clampStr(notice.title, 160).padEnd(3, '.'),
    body: clampStr(notice.body, 3000).padEnd(5, '.'),
    category: notice.category,
    urgent: Boolean(notice.urgent),
    pinned: Boolean(notice.pinned),
    sendPush: Boolean(notice.sendPush),
    createdDate: clampStr(notice.createdAt, 20) || '2026-11-09',
    authorName: clampStr(notice.authorName, 120) || 'Administración',
    visibility: 'community',
  };
}

function buildReportPayload(report: CommunityReport): Record<string, unknown> {
  const id = toSafeDocId(report.id, 'rep');
  const data: Record<string, unknown> = {
    id,
    folio: clampStr(report.folio, 32) || '#R-0001',
    title: clampStr(report.title, 160).padEnd(4, '.'),
    category: report.category,
    description: clampStr(report.description, 2000).padEnd(6, '.'),
    houseId: toSafeDocId(report.houseId, 'house'),
    ownerUid: getCurrentOwnerUid(),
    authorName: clampStr(report.authorName, 120) || 'Residente',
    status: report.status,
    createdDate: clampStr(report.createdAt, 20) || '2026-11-09',
    comments: report.comments.slice(0, 50),
  };
  const location = clampStr(report.location, 160);
  if (location) data.location = location;
  return data;
}

function buildVisitPayload(visit: VisitPass): Record<string, unknown> {
  const id = toSafeDocId(visit.id, 'vis');
  const data: Record<string, unknown> = {
    id,
    code: clampStr(visit.code, 32) || 'PC-VIS1',
    houseId: toSafeDocId(visit.houseId, 'house'),
    ownerUid: getCurrentOwnerUid(),
    createdByName: clampStr(visit.createdByName, 120) || 'Residente',
    visitorName: clampStr(visit.visitorName, 120).padEnd(2, '.'),
    companions: Math.max(0, Math.min(20, Math.floor(visit.companions || 0))),
    accessType: visit.accessType,
    validFrom: clampStr(visit.validFrom, 20) || '2026-11-09',
    validUntil: clampStr(visit.validUntil, 20) || '2026-11-09',
    status: visit.status,
    createdDate: clampStr(visit.createdAt, 20) || '2026-11-09',
    entries: visit.entries.slice(0, 50),
  };
  const phone = clampStr(visit.phone, 32);
  if (phone) data.phone = phone;
  const plate = clampStr(visit.plate, 32).toUpperCase();
  if (plate) data.plate = plate;
  return data;
}

function buildFeePayload(fee: FeeScheduleVersion): Record<string, unknown> {
  const id = toSafeDocId(fee.id, 'fee');
  return {
    id,
    monthlyMxn: Math.max(1, Math.min(100000, Number(fee.monthlyMxn || 400))),
    semiannualMxn: Math.max(1, Math.min(500000, Number(fee.semiannualMxn || 2200))),
    annualMxn: Math.max(1, Math.min(1000000, Number(fee.annualMxn || 4200))),
    dueDay: Math.max(1, Math.min(28, Math.floor(fee.dueDay || 10))),
    billingStartMonth: clampStr(fee.billingStartMonth, 10) || '2026-11',
    effectiveFrom: clampStr(fee.effectiveFrom, 20) || '2026-11-09',
    createdDate: clampStr(fee.createdAt, 20) || '2026-11-09',
    createdBy: clampStr(fee.createdBy, 120) || 'Administración',
    visibility: 'community',
  };
}

function buildAuditPayload(entry: AuditLogEntry): Record<string, unknown> {
  const id = toSafeDocId(entry.id, 'aud');
  const data: Record<string, unknown> = {
    id,
    actorName: clampStr(entry.actorName, 120) || 'ADMON',
    action: clampStr(entry.action, 160).padEnd(2, '.'),
    timestampLabel: clampStr(entry.timestampLabel, 64).padEnd(2, '.'),
    createdAt: serverTimestamp(),
  };
  const beforeSummary = clampStr(entry.beforeSummary, 600);
  if (beforeSummary) data.beforeSummary = beforeSummary;
  const afterSummary = clampStr(entry.afterSummary, 600);
  if (afterSummary) data.afterSummary = afterSummary;
  return data;
}

export async function saveHouseToFirestore(house: House): Promise<{ ok: boolean; error?: string }> {
  if (!auth.currentUser) return { ok: false, error: 'Inicia sesión con Google para guardar en Firebase.' };
  try {
    const id = toSafeDocId(house.id, 'house');
    await upsertTimestampedDoc('houses', id, buildHousePayload(house));
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Error al guardar casa.' };
  }
}

export async function saveResidentToFirestore(
  portalDb: PortalDatabase,
  user: PortalUser,
  previousVehicleCodes: string[] = [],
): Promise<{ ok: boolean; error?: string }> {
  if (!auth.currentUser) {
    return { ok: false, error: 'Inicia sesión con Google para guardar en Firebase.' };
  }
  try {
    const house = user.houseId ? portalDb.houses.find((h) => h.id === user.houseId) ?? null : null;
    if (house) {
      await upsertTimestampedDoc('houses', toSafeDocId(house.id, 'house'), buildHousePayload(house));
    }

    const residentId = toSafeDocId(user.id, 'usr');
    await upsertTimestampedDoc('residents', residentId, buildResidentPayload(user), {
      email: deleteField(),
    });

    // Upsert split public QR verification cards for every vehicle
    const activeCodes = new Set<string>();
    for (const vehicle of user.vehicleQrCodes) {
      const passId = toSafeDocId(vehicle.code, 'PC-QR');
      activeCodes.add(passId);
      const passRef = doc(firestoreDb, 'qrPasses', passId);
      try {
        await setDoc(passRef, buildQrPassPayload(user, vehicle, house));
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `qrPasses/${passId}`);
      }
    }

    // Remove stale QR pass docs if vehicles were reduced
    for (const oldCode of previousVehicleCodes) {
      const oldPassId = toSafeDocId(oldCode, 'PC-QR');
      if (!activeCodes.has(oldPassId)) {
        try {
          await deleteDoc(doc(firestoreDb, 'qrPasses', oldPassId));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, `qrPasses/${oldPassId}`);
        }
      }
    }

    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Error al guardar residente.' };
  }
}

export async function deleteResidentFromFirestore(
  user: PortalUser,
): Promise<{ ok: boolean; error?: string }> {
  if (!auth.currentUser) {
    return { ok: false, error: 'Inicia sesión con Google para eliminar en Firebase.' };
  }
  try {
    const residentId = toSafeDocId(user.id, 'usr');
    try {
      await deleteDoc(doc(firestoreDb, 'residents', residentId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `residents/${residentId}`);
    }

    for (const vehicle of user.vehicleQrCodes) {
      const passId = toSafeDocId(vehicle.code, 'PC-QR');
      try {
        await deleteDoc(doc(firestoreDb, 'qrPasses', passId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `qrPasses/${passId}`);
      }
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Error al eliminar en Firebase.' };
  }
}

export async function savePaymentToFirestore(payment: PaymentRecord): Promise<void> {
  if (!auth.currentUser) return;
  await upsertTimestampedDoc('payments', toSafeDocId(payment.id, 'pay'), buildPaymentPayload(payment));
}

export async function saveNoticeToFirestore(notice: CommunityNotice): Promise<void> {
  if (!auth.currentUser) return;
  await upsertTimestampedDoc('notices', toSafeDocId(notice.id, 'not'), buildNoticePayload(notice));
}

export async function deleteNoticeFromFirestore(noticeId: string): Promise<void> {
  if (!auth.currentUser) return;
  const id = toSafeDocId(noticeId, 'not');
  try {
    await deleteDoc(doc(firestoreDb, 'notices', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `notices/${id}`);
  }
}

export async function saveReportToFirestore(report: CommunityReport): Promise<void> {
  if (!auth.currentUser) return;
  await upsertTimestampedDoc('reports', toSafeDocId(report.id, 'rep'), buildReportPayload(report));
}

export async function saveVisitToFirestore(visit: VisitPass): Promise<void> {
  if (!auth.currentUser) return;
  await upsertTimestampedDoc('visits', toSafeDocId(visit.id, 'vis'), buildVisitPayload(visit));
}

export async function saveFeeScheduleToFirestore(fee: FeeScheduleVersion): Promise<void> {
  if (!auth.currentUser) return;
  await upsertTimestampedDoc('feeHistory', toSafeDocId(fee.id, 'fee'), buildFeePayload(fee));
}

export async function saveAuditLogToFirestore(entry: AuditLogEntry): Promise<void> {
  if (!auth.currentUser) return;
  const id = toSafeDocId(entry.id, 'aud');
  const ref = doc(firestoreDb, 'auditLogs', id);
  const fullPath = `auditLogs/${id}`;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) return; // Immutable append-only
    await setDoc(ref, buildAuditPayload(entry));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, fullPath);
  }
}

export async function syncAllToFirestore(
  portalDb: PortalDatabase,
): Promise<{
  ok: boolean;
  synced?: { houses: number; residents: number; qrPasses: number };
  error?: string;
}> {
  if (!auth.currentUser) {
    return {
      ok: false,
      error: 'Inicia sesión con Google para sincronizar con Firebase Firestore.',
    };
  }

  try {
    let qrPassCount = 0;

    for (const house of portalDb.houses) {
      await upsertTimestampedDoc('houses', toSafeDocId(house.id, 'house'), buildHousePayload(house));
    }

    for (const user of portalDb.users) {
      const residentId = toSafeDocId(user.id, 'usr');
      await upsertTimestampedDoc('residents', residentId, buildResidentPayload(user), {
        email: deleteField(),
      });
      const house = user.houseId ? portalDb.houses.find((h) => h.id === user.houseId) ?? null : null;
      for (const vehicle of user.vehicleQrCodes) {
        const passId = toSafeDocId(vehicle.code, 'PC-QR');
        try {
          await setDoc(doc(firestoreDb, 'qrPasses', passId), buildQrPassPayload(user, vehicle, house));
          qrPassCount += 1;
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, `qrPasses/${passId}`);
        }
      }
    }

    for (const payment of portalDb.payments) {
      await savePaymentToFirestore(payment);
    }
    for (const notice of portalDb.notices) {
      await saveNoticeToFirestore(notice);
    }
    for (const report of portalDb.reports) {
      await saveReportToFirestore(report);
    }
    for (const visit of portalDb.passes) {
      await saveVisitToFirestore(visit);
    }
    for (const fee of portalDb.feeHistory) {
      await saveFeeScheduleToFirestore(fee);
    }
    for (const log of portalDb.auditLog.slice(0, 40)) {
      await saveAuditLogToFirestore(log);
    }

    return {
      ok: true,
      synced: {
        houses: portalDb.houses.length,
        residents: portalDb.users.length,
        qrPasses: qrPassCount,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'No se pudo sincronizar con Firebase.',
    };
  }
}

/**
 * Passwordless read-only single-document QR verification directly from Firestore /qrPasses/{code}.
 */
export async function fetchPublicQrPassFromFirestore(
  vehicleCode: string,
): Promise<PublicQrPassDoc | null> {
  const passId = vehicleCode.trim();
  if (!passId || !VALID_ID_REGEX.test(passId)) return null;
  try {
    const snap = await getDoc(doc(firestoreDb, 'qrPasses', passId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      id: String(d.id ?? passId),
      residentId: String(d.residentId ?? ''),
      residentKey: String(d.residentKey ?? 'RES001'),
      name: String(d.name ?? ''),
      houseLabel: String(d.houseLabel ?? 'Sin casa asignada'),
      phone: typeof d.phone === 'string' && d.phone ? d.phone : undefined,
      active: Boolean(d.active),
      vehicleLabel: String(d.vehicleLabel ?? 'Auto 1'),
      plate: typeof d.plate === 'string' && d.plate ? d.plate : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Subscribes to live Firestore collections for an authenticated admin user.
 * Automatically merges cloud snapshots into the portal database in real time across devices.
 */
export function subscribeToPortalCollections(
  getCurrentDb: () => PortalDatabase,
  onMergedDb: (nextDb: PortalDatabase) => void,
  onStatusChange: (status: FirebaseConnectionStatus) => void,
): Unsubscribe {
  const state: {
    houses: House[] | null;
    residents: PortalUser[] | null;
    payments: PaymentRecord[] | null;
    notices: CommunityNotice[] | null;
    reports: CommunityReport[] | null;
    visits: VisitPass[] | null;
    feeHistory: FeeScheduleVersion[] | null;
    auditLogs: AuditLogEntry[] | null;
  } = {
    houses: null,
    residents: null,
    payments: null,
    notices: null,
    reports: null,
    visits: null,
    feeHistory: null,
    auditLogs: null,
  };

  let seededOnce = false;

  const emit = () => {
    const current = getCurrentDb();

    // If cloud is completely empty on first connect, seed initial local records up to Firestore
    if (
      !seededOnce &&
      state.houses !== null &&
      state.residents !== null &&
      state.houses.length === 0 &&
      state.residents.length === 0 &&
      current.users.length > 0
    ) {
      seededOnce = true;
      void syncAllToFirestore(current);
      onStatusChange({
        configured: true,
        authenticated: true,
        connected: true,
        projectId: FIREBASE_PROJECT_ID,
        userEmail: auth.currentUser?.email,
        counts: {
          houses: current.houses.length,
          residents: current.users.length,
          payments: current.payments.length,
          notices: current.notices.length,
        },
      });
      return;
    }

    // Always ensure primary ADMON record remains available in local user list
    const existingAdmin =
      current.users.find((u) => isPrimaryAdminUser(u)) ??
      state.residents?.find((u) => isPrimaryAdminUser(u));

    let nextUsers = state.residents && state.residents.length > 0 ? [...state.residents] : current.users;
    if (existingAdmin && !nextUsers.some((u) => isPrimaryAdminUser(u))) {
      nextUsers = [existingAdmin, ...nextUsers];
    }

    const merged = normalizePortalDatabase({
      ...current,
      houses: state.houses && state.houses.length > 0 ? state.houses : current.houses,
      users: nextUsers,
      payments: state.payments !== null ? state.payments : current.payments,
      notices: state.notices !== null ? state.notices : current.notices,
      reports: state.reports !== null ? state.reports : current.reports,
      passes: state.visits !== null ? state.visits : current.passes,
      feeHistory:
        state.feeHistory && state.feeHistory.length > 0 ? state.feeHistory : current.feeHistory,
      auditLog: state.auditLogs && state.auditLogs.length > 0 ? state.auditLogs : current.auditLog,
    });

    onMergedDb(merged);
    onStatusChange({
      configured: true,
      authenticated: true,
      connected: true,
      projectId: FIREBASE_PROJECT_ID,
      userEmail: auth.currentUser?.email,
      counts: {
        houses: merged.houses.length,
        residents: merged.users.length,
        payments: merged.payments.length,
        notices: merged.notices.length,
      },
    });
  };

  const handleListenerError = (path: string) => (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    onStatusChange({
      configured: true,
      authenticated: Boolean(auth.currentUser),
      connected: false,
      projectId: FIREBASE_PROJECT_ID,
      userEmail: auth.currentUser?.email,
      error: message,
    });
    handleFirestoreError(error, OperationType.LIST, path);
  };

  const unsubs: Unsubscribe[] = [
    onSnapshot(
      collection(firestoreDb, 'houses'),
      (snap) => {
        state.houses = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            street: String(data.street ?? ''),
            number: String(data.number ?? ''),
            interiorNumber: data.interiorNumber ? String(data.interiorNumber) : null,
            familyName: String(data.familyName ?? ''),
            active: data.active !== false,
          };
        });
        emit();
      },
      handleListenerError('houses'),
    ),
    onSnapshot(
      collection(firestoreDb, 'residents'),
      (snap) => {
        state.residents = snap.docs.map((d) => {
          const data = d.data();
          const rawVehicles = Array.isArray(data.vehicleQrCodes) ? data.vehicleQrCodes : [];
          const vehicleQrCodes: VehicleQrCode[] = rawVehicles.map((v, idx) => {
            const rawPlate = (v as Record<string, unknown>).plate;
            const entry: VehicleQrCode = {
              index: Number((v as Record<string, unknown>).index ?? idx + 1),
              label: String((v as Record<string, unknown>).label ?? `Auto ${idx + 1}`),
              code: String((v as Record<string, unknown>).code ?? ''),
            };
            if (typeof rawPlate === 'string' && rawPlate.trim()) {
              entry.plate = rawPlate.trim().toUpperCase();
            }
            return entry;
          });
          return {
            id: String(data.id ?? d.id),
            residentKey: String(data.residentKey ?? 'RES001'),
            username: String(data.username ?? ''),
            name: String(data.name ?? ''),
            phone: typeof data.phone === 'string' && data.phone ? data.phone : undefined,
            role: (data.role as PortalUser['role']) ?? 'resident',
            houseId: data.houseId ? String(data.houseId) : null,
            active: data.active !== false,
            qrCode: String(data.qrCode ?? vehicleQrCodes[0]?.code ?? ''),
            carCount: Number(data.carCount ?? vehicleQrCodes.length),
            vehicleQrCodes,
          };
        });
        emit();
      },
      handleListenerError('residents'),
    ),
    onSnapshot(
      collection(firestoreDb, 'payments'),
      (snap) => {
        state.payments = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            folio: String(data.folio ?? ''),
            houseId: String(data.houseId ?? ''),
            userId: String(data.userId ?? ''),
            userName: String(data.userName ?? ''),
            periodLabel: String(data.periodLabel ?? ''),
            monthsCovered: Number(data.monthsCovered ?? 1),
            amountMxn: Number(data.amountMxn ?? 0),
            approvedAmountMxn:
              typeof data.approvedAmountMxn === 'number' ? data.approvedAmountMxn : undefined,
            method: data.method as PaymentRecord['method'],
            reference: String(data.reference ?? ''),
            receiptFileName:
              typeof data.receiptFileName === 'string' ? data.receiptFileName : undefined,
            receiptFileSizeBytes:
              typeof data.receiptFileSizeBytes === 'number' ? data.receiptFileSizeBytes : undefined,
            notes: typeof data.notes === 'string' ? data.notes : undefined,
            reviewNote: typeof data.reviewNote === 'string' ? data.reviewNote : undefined,
            status: (data.status as PaymentRecord['status']) ?? 'pending',
            createdAt: String(data.createdDate ?? '2026-11-09'),
            reviewedAt: typeof data.reviewedAt === 'string' ? data.reviewedAt : undefined,
          };
        });
        emit();
      },
      handleListenerError('payments'),
    ),
    onSnapshot(
      collection(firestoreDb, 'notices'),
      (snap) => {
        state.notices = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            title: String(data.title ?? ''),
            body: String(data.body ?? ''),
            category: (data.category as CommunityNotice['category']) ?? 'administracion',
            urgent: Boolean(data.urgent),
            pinned: Boolean(data.pinned),
            sendPush: Boolean(data.sendPush),
            createdAt: String(data.createdDate ?? '2026-11-09'),
            authorName: String(data.authorName ?? 'Administración'),
          };
        });
        emit();
      },
      handleListenerError('notices'),
    ),
    onSnapshot(
      collection(firestoreDb, 'reports'),
      (snap) => {
        state.reports = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            folio: String(data.folio ?? ''),
            title: String(data.title ?? ''),
            category: (data.category as CommunityReport['category']) ?? 'Otro',
            description: String(data.description ?? ''),
            location: typeof data.location === 'string' ? data.location : undefined,
            houseId: String(data.houseId ?? ''),
            authorName: String(data.authorName ?? ''),
            status: (data.status as CommunityReport['status']) ?? 'open',
            createdAt: String(data.createdDate ?? '2026-11-09'),
            comments: Array.isArray(data.comments) ? data.comments : [],
          };
        });
        emit();
      },
      handleListenerError('reports'),
    ),
    onSnapshot(
      collection(firestoreDb, 'visits'),
      (snap) => {
        state.visits = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            code: String(data.code ?? ''),
            houseId: String(data.houseId ?? ''),
            createdByName: String(data.createdByName ?? ''),
            visitorName: String(data.visitorName ?? ''),
            phone: typeof data.phone === 'string' ? data.phone : undefined,
            plate: typeof data.plate === 'string' && data.plate ? data.plate : undefined,
            companions: Number(data.companions ?? 0),
            accessType: (data.accessType as VisitPass['accessType']) ?? 'single',
            validFrom: String(data.validFrom ?? '2026-11-09'),
            validUntil: String(data.validUntil ?? '2026-11-09'),
            status: (data.status as VisitPass['status']) ?? 'active',
            createdAt: String(data.createdDate ?? '2026-11-09'),
            entries: Array.isArray(data.entries) ? data.entries : [],
          };
        });
        emit();
      },
      handleListenerError('visits'),
    ),
    onSnapshot(
      collection(firestoreDb, 'feeHistory'),
      (snap) => {
        state.feeHistory = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            monthlyMxn: Number(data.monthlyMxn ?? 400),
            semiannualMxn: Number(data.semiannualMxn ?? 2200),
            annualMxn: Number(data.annualMxn ?? 4200),
            dueDay: Number(data.dueDay ?? 10),
            billingStartMonth: String(data.billingStartMonth ?? '2026-11'),
            effectiveFrom: String(data.effectiveFrom ?? '2026-11-09'),
            createdAt: String(data.createdDate ?? '2026-11-09'),
            createdBy: String(data.createdBy ?? 'Administración'),
          };
        });
        emit();
      },
      handleListenerError('feeHistory'),
    ),
    onSnapshot(
      collection(firestoreDb, 'auditLogs'),
      (snap) => {
        state.auditLogs = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            actorName: String(data.actorName ?? 'ADMON'),
            action: String(data.action ?? ''),
            timestampLabel: String(data.timestampLabel ?? ''),
            beforeSummary: typeof data.beforeSummary === 'string' ? data.beforeSummary : undefined,
            afterSummary: typeof data.afterSummary === 'string' ? data.afterSummary : undefined,
          };
        });
        emit();
      },
      handleListenerError('auditLogs'),
    ),
  ];

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}
