import { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { CheckCircle2 } from 'lucide-react';
import {
  AdminAuditLogView,
  AdminDirectoryView,
  AdminNoticesView,
  AdminReportsView,
  AdminVisitsLogView,
} from './components/AdminCommunityViews';
import { AdminShell } from './components/AdminShell';
import {
  AdminFeesView,
  AdminHousesStatusView,
  AdminPaymentsView,
} from './components/AdminTreasuryViews';
import { AuthView } from './components/AuthView';
import { PrintCorbatinesView } from './components/PrintCorbatinesView';
import { PrivacyView } from './components/PrivacyView';
import { ResidentAccount } from './components/ResidentAccount';
import { ResidentHome } from './components/ResidentHome';
import {
  ResidentNotices,
  ResidentPayments,
  ResidentReports,
  ResidentVisits,
} from './components/ResidentPages';
import { ResidentQrScanModal } from './components/ResidentQrScanModal';
import { ResidentShell } from './components/ResidentShell';
import { SEED_DATABASE } from './data/seedData';
import { auth, FIREBASE_PROJECT_ID, googleProvider } from './firebase';
import {
  checkIsFirebaseAdminAccount,
  deleteNoticeFromFirestore,
  deleteResidentFromFirestore,
  fetchPublicQrPassFromFirestore,
  saveAuditLogToFirestore,
  saveFeeScheduleToFirestore,
  saveHouseToFirestore,
  saveNoticeToFirestore,
  savePaymentToFirestore,
  saveReportToFirestore,
  saveResidentToFirestore,
  saveVisitToFirestore,
  subscribeToPortalCollections,
  syncAllToFirestore,
  type FirebaseConnectionStatus,
} from './services/firebaseSync';
import type { AppRoute, PortalDatabase, PortalUser, ScannedResidentData } from './types/portal';
import {
  addHouse,
  cancelVisitPass,
  checkInVisitPass,
  commentAndUpdateReport,
  createReport,
  createVisitPass,
  DEFAULT_NOW_ISO,
  deleteNotice,
  deleteResident,
  importResidentsBatch,
  inviteUser,
  isAdminUser,
  isPrimaryAdminUser,
  normalizePortalDatabase,
  parseResidentQrScanParams,
  publishNotice,
  reviewPayment,
  submitPayment,
  updateFeeSchedule,
  updateHouse,
  updateUserAccess,
  verifyStaticAdminCredentials,
  type ExcelImportBatchResult,
  type ParsedExcelResidentRow,
} from './utils/portalLogic';

const DB_STORAGE_KEY = 'puerta_cantera_v2_db';

const ROUTE_TITLES: Record<AppRoute, string> = {
  '/login': 'Entrar · Puerta Cantera',
  '/privacidad': 'Aviso de privacidad · Puerta Cantera',
  '/': 'Inicio · Puerta Cantera',
  '/pagos': 'Pagos · Puerta Cantera',
  '/visitas': 'Visitas · Puerta Cantera',
  '/reportes': 'Reportes · Puerta Cantera',
  '/avisos': 'Avisos · Puerta Cantera',
  '/cuenta': 'Mi cuenta · Puerta Cantera',
  '/corbatines': 'Imprimir corbatín · Puerta Cantera',
  '/admin/tesoreria': 'Pagos por validar · Puerta Cantera',
  '/admin/tesoreria/casas': 'Estado por casa · Puerta Cantera',
  '/admin/tesoreria/cuotas': 'Cuotas · Puerta Cantera',
  '/admin/avisos': 'Avisos · Puerta Cantera',
  '/admin/reportes': 'Reportes · Puerta Cantera',
  '/admin/visitas': 'Bitácora de visitas · Puerta Cantera',
  '/admin/padron': 'Vecinos y casas · Puerta Cantera',
  '/admin/corbatines': 'Imprimir corbatín · Puerta Cantera',
  '/admin/bitacora': 'Bitácora de cambios · Puerta Cantera',
};

function loadInitialDb(): PortalDatabase {
  try {
    const raw = window.localStorage.getItem(DB_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PortalDatabase;
      if (
        Array.isArray(parsed.houses) &&
        Array.isArray(parsed.users) &&
        Array.isArray(parsed.feeHistory)
      ) {
        return normalizePortalDatabase(parsed);
      }
    }
  } catch {
    // Fallback to deterministic seed
  }
  return SEED_DATABASE;
}

function getInitialSession(db: PortalDatabase): { userId: string | null; route: AppRoute } {
  const params = new URLSearchParams(window.location.search);
  const autostart = params.get('autostart') === '1';
  const requestedRoute = params.get('route') as AppRoute | null;

  if (autostart) {
    const adminUser = db.users.find((u) => isPrimaryAdminUser(u)) ?? db.users[0] ?? null;
    const validRoute: AppRoute =
      requestedRoute && requestedRoute in ROUTE_TITLES ? requestedRoute : '/';
    return { userId: adminUser?.id ?? null, route: validRoute };
  }

  return { userId: null, route: '/login' };
}

export default function App() {
  const [db, setDb] = useState<PortalDatabase>(loadInitialDb);
  const dbRef = useRef<PortalDatabase>(db);
  const initialSession = useRef(getInitialSession(db));
  const [currentUserId, setCurrentUserId] = useState<string | null>(initialSession.current.userId);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [route, setRoute] = useState<AppRoute>(initialSession.current.route);
  const [prevRoute, setPrevRoute] = useState<AppRoute>('/login');
  const [scannedResident, setScannedResident] = useState<ScannedResidentData | null>(() =>
    parseResidentQrScanParams(window.location.search, db, window.location.origin),
  );
  const [toast, setToast] = useState<string | null>(null);
  const [firebaseStatus, setFirebaseStatus] = useState<FirebaseConnectionStatus>({
    configured: true,
    authenticated: false,
    connected: false,
    projectId: FIREBASE_PROJECT_ID,
  });
  const currentUserIdRef = useRef<string | null>(currentUserId);
  const scannedResidentRef = useRef<ScannedResidentData | null>(scannedResident);
  const toastTimer = useRef<number | null>(null);

  useEffect(() => {
    dbRef.current = db;
  }, [db]);

  useEffect(() => {
    currentUserIdRef.current = currentUserId;
  }, [currentUserId]);

  useEffect(() => {
    scannedResidentRef.current = scannedResident;
  }, [scannedResident]);

  const showToast = (message: string, durationMs = 4500) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), durationMs);
  };

  const handleCloseScannedResident = () => {
    setScannedResident(null);
    if (window.location.search.includes('scan=') || window.location.search.includes('qr=')) {
      const cleanUrl = `${window.location.pathname}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }
  };

  // Persist database changes in browser localStorage as offline cache
  useEffect(() => {
    try {
      window.localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
    } catch {
      // Ignore storage quota errors
    }
  }, [db]);

  useEffect(() => {
    if (!currentUserId && scannedResident) {
      document.title = `Pase QR · ${scannedResident.name} · Puerta Cantera`;
    } else {
      document.title = ROUTE_TITLES[route] ?? 'Puerta Cantera';
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [route, currentUserId, scannedResident]);

  // Refresh public QR verification card with live read-only Firestore /qrPasses/{code} status without login
  const scannedCodeForLookup = !currentUserId ? scannedResident?.code ?? null : null;
  useEffect(() => {
    if (!scannedCodeForLookup) return;
    let cancelled = false;
    void fetchPublicQrPassFromFirestore(scannedCodeForLookup).then((live) => {
      if (cancelled || !live) return;
      setScannedResident((prev) => {
        if (!prev || prev.code !== scannedCodeForLookup) return prev;
        return {
          ...prev,
          residentKey: live.residentKey || prev.residentKey,
          name: live.name || prev.name,
          houseLabel: live.houseLabel || prev.houseLabel,
          phone: live.phone ?? prev.phone,
          active: typeof live.active === 'boolean' ? live.active : prev.active,
          vehicleLabel: live.vehicleLabel || prev.vehicleLabel,
          plate: live.plate ?? prev.plate,
        };
      });
    });
    return () => {
      cancelled = true;
    };
  }, [scannedCodeForLookup]);

  const currentUser: PortalUser | null = currentUserId
    ? db.users.find((u) => u.id === currentUserId) ?? null
    : null;

  const commitDbChange = (nextDb: PortalDatabase) => {
    dbRef.current = nextDb;
    setDb(nextDb);
  };

  const persistLatestAudit = (nextDb: PortalDatabase) => {
    const latest = nextDb.auditLog[0];
    if (latest) {
      void saveAuditLogToFirestore(latest).catch(() => {});
    }
  };

  // Subscribe to Firebase Authentication + Firestore real-time portal sync
  useEffect(() => {
    let unsubscribeCollections: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, (fbUser) => {
      if (unsubscribeCollections) {
        unsubscribeCollections();
        unsubscribeCollections = null;
      }

      if (!fbUser) {
        setFirebaseStatus({
          configured: true,
          authenticated: false,
          connected: false,
          projectId: FIREBASE_PROJECT_ID,
          userEmail: null,
        });
        return;
      }

      void checkIsFirebaseAdminAccount().then((isAdminAccount) => {
        if (!isAdminAccount) {
          setFirebaseStatus({
            configured: true,
            authenticated: true,
            connected: false,
            projectId: FIREBASE_PROJECT_ID,
            userEmail: fbUser.email,
            error: 'Esta cuenta de Google no tiene permisos de administrador.',
          });
          return;
        }

        // Auto-enter admin session when signed into Firebase with authorized Google account
        if (!currentUserIdRef.current && !scannedResidentRef.current) {
          const adminUser =
            dbRef.current.users.find((u) => isPrimaryAdminUser(u)) ??
            dbRef.current.users.find((u) => u.role === 'admin');
          if (adminUser) {
            setCurrentUserId(adminUser.id);
            setRoute((prev) => (prev === '/login' ? '/' : prev));
          }
        }

        unsubscribeCollections = subscribeToPortalCollections(
          () => dbRef.current,
          commitDbChange,
          setFirebaseStatus,
        );
      });
    });

    return () => {
      if (unsubscribeCollections) unsubscribeCollections();
      unsubscribeAuth();
    };
  }, []);

  const handleOpenQrScan = (data: ScannedResidentData) => {
    setScannedResident(data);
  };

  const navigate = (nextRoute: AppRoute) => {
    if (nextRoute.startsWith('/admin') && !isAdminUser(currentUser)) {
      showToast('Solo el administrador puede acceder a esta sección.');
      setRoute('/');
      return;
    }
    setPrevRoute(route);
    setRoute(nextRoute);
  };

  const completeAdminSignIn = (token: string | null, welcomeMessage?: string): string | null => {
    const adminUser =
      dbRef.current.users.find((u) => isPrimaryAdminUser(u)) ??
      dbRef.current.users.find((u) => u.role === 'admin');
    if (!adminUser) {
      return 'No se encontró la cuenta del administrador.';
    }
    setAuthToken(token);
    setCurrentUserId(adminUser.id);
    setPrevRoute('/login');
    setRoute((prev) => (prev === '/login' ? '/' : prev));
    showToast(welcomeMessage || 'Bienvenido administrador (ADMON).');
    return null;
  };

  const handleGoogleLogin = async (): Promise<string | null> => {
    try {
      await signInWithPopup(auth, googleProvider);
      const isAdminAccount = await checkIsFirebaseAdminAccount();
      if (!isAdminAccount) {
        await signOut(auth).catch(() => {});
        return 'Esta cuenta de Google no tiene permisos de administración.';
      }
      return completeAdminSignIn(null, 'Conectado con Google y sincronizado con Firebase.');
    } catch (error) {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return 'Inicio de sesión con Google cancelado.';
      }
      if (code === 'auth/unauthorized-domain') {
        const host = window.location.hostname;
        return `El dominio "${host}" no está autorizado en Firebase. Agrégalo en Firebase Console → Authentication → Settings → Authorized domains.`;
      }
      return 'No se pudo iniciar sesión con Google. Intenta de nuevo.';
    }
  };

  const handleLogin = async (username: string, password: string): Promise<string | null> => {
    let backendUnavailable = false;
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });

      const contentType = response.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');

      if (response.status === 404 || response.status === 405 || !isJson) {
        backendUnavailable = true;
      } else {
        const data = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          isAdmin?: boolean;
          token?: string;
          error?: string;
        };

        if (!response.ok || !data.ok || !data.isAdmin || !data.token) {
          return data.error || 'Usuario o contraseña incorrectos.';
        }

        return completeAdminSignIn(data.token);
      }
    } catch {
      backendUnavailable = true;
    }

    if (backendUnavailable) {
      const validStatic = await verifyStaticAdminCredentials(username, password);
      if (!validStatic) {
        return 'Usuario o contraseña incorrectos.';
      }
      return completeAdminSignIn(null);
    }

    return 'Usuario o contraseña incorrectos.';
  };

  const handleLogout = () => {
    if (authToken) {
      void fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      }).catch(() => {});
    }
    if (auth.currentUser) {
      void signOut(auth).catch(() => {});
    }
    setAuthToken(null);
    setCurrentUserId(null);
    setPrevRoute(route);
    setRoute('/login');
    showToast('Sesión cerrada.');
  };

  const nowIso = () => {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${DEFAULT_NOW_ISO.slice(0, 10)}T${hh}:${mm}:00`;
  };

  if (route === '/privacidad') {
    return (
      <>
        <PrivacyView
          onBack={() =>
            navigate(currentUser ? (prevRoute === '/privacidad' ? '/' : prevRoute) : '/login')
          }
        />
        {scannedResident && (
          <ResidentQrScanModal data={scannedResident} onClose={handleCloseScannedResident} />
        )}
      </>
    );
  }

  // Public QR scan landing: show resident verification card directly with NO login or password prompt
  if (!currentUser && scannedResident) {
    return (
      <ResidentQrScanModal
        data={scannedResident}
        standalone
        onClose={handleCloseScannedResident}
      />
    );
  }

  if (!currentUser || route === '/login') {
    return (
      <>
        <AuthView
          onLogin={handleLogin}
          onGoogleLogin={handleGoogleLogin}
          onOpenPrivacy={() => navigate('/privacidad')}
        />
        {toast && <ToastBanner message={toast} />}
      </>
    );
  }

  const userIsAdmin = isAdminUser(currentUser);
  const isAdminRoute = route.startsWith('/admin') && userIsAdmin;
  const pendingPaymentsCount = db.payments.filter((p) => p.status === 'pending').length;

  const handleSyncFirebase = async () => {
    const res = await syncAllToFirestore(dbRef.current);
    if (!res.ok) {
      showToast(res.error || 'No se pudo sincronizar con Firebase.');
      return;
    }
    showToast(
      `Firebase sincronizado (${res.synced?.houses ?? 0} casas, ${res.synced?.residents ?? 0} residentes, ${res.synced?.qrPasses ?? 0} pases QR).`,
    );
  };

  const handleAdminAddResident = (input: Parameters<typeof inviteUser>[1]) => {
    if (!userIsAdmin) {
      return { error: 'Solo el administrador puede agregar residentes.' };
    }
    const res = inviteUser(dbRef.current, input, currentUser.name, nowIso());
    if (res.error) return { error: res.error };
    commitDbChange(res.db);
    persistLatestAudit(res.db);
    if (res.user) {
      void saveResidentToFirestore(res.db, res.user).then((syncRes) => {
        if (!syncRes.ok && firebaseStatus.authenticated && syncRes.error) {
          showToast(`No se guardó en Firebase: ${syncRes.error}`);
        }
      });
    }
    const cars = res.user?.carCount ?? 0;
    const keyTag = res.user?.residentKey ? ` (${res.user.residentKey})` : '';
    showToast(
      cars > 0
        ? `Residente${keyTag} registrado con ${cars} ${cars === 1 ? 'QR de auto' : 'QR de autos'}.`
        : `Residente${keyTag} registrado sin automóviles.`,
    );
    return { user: res.user, error: null };
  };

  const handleAdminUpdateResident = (
    userId: string,
    patch: Parameters<typeof updateUserAccess>[2],
  ): string | null => {
    if (!userIsAdmin) {
      return 'Solo el administrador puede modificar datos de residentes.';
    }
    const previousUser = dbRef.current.users.find((u) => u.id === userId) ?? null;
    const previousVehicleCodes = previousUser
      ? previousUser.vehicleQrCodes.map((v) => v.code)
      : [];
    const res = updateUserAccess(dbRef.current, userId, patch, currentUser.name, nowIso());
    if (res.error) return res.error;
    commitDbChange(res.db);
    persistLatestAudit(res.db);
    const updatedUser = res.db.users.find((u) => u.id === userId);
    if (updatedUser) {
      void saveResidentToFirestore(res.db, updatedUser, previousVehicleCodes).then((syncRes) => {
        if (!syncRes.ok && firebaseStatus.authenticated && syncRes.error) {
          showToast(`No se actualizó en Firebase: ${syncRes.error}`);
        }
      });
    }
    showToast('Datos del residente actualizados.');
    return null;
  };

  const handleAdminImportResidents = (
    rows: ParsedExcelResidentRow[],
  ): ExcelImportBatchResult => {
    if (!userIsAdmin) {
      showToast('Solo el administrador puede importar residentes.');
      return {
        db: dbRef.current,
        added: [],
        skipped: rows.map((r) => ({
          rowNumber: r.rowNumber,
          name: r.name || '(Sin nombre)',
          reason: 'Solo el administrador puede importar residentes.',
        })),
      };
    }
    const res = importResidentsBatch(dbRef.current, rows, currentUser.name, nowIso());
    if (res.added.length > 0) {
      commitDbChange(res.db);
      persistLatestAudit(res.db);
      void syncAllToFirestore(res.db).then((syncRes) => {
        if (!syncRes.ok && firebaseStatus.authenticated && syncRes.error) {
          showToast(`No se sincronizó con Firebase: ${syncRes.error}`);
        }
      });
      showToast(
        res.skipped.length > 0
          ? `${res.added.length} residentes importados (${res.skipped.length} omitidos).`
          : `${res.added.length} ${
              res.added.length === 1 ? 'residente importado' : 'residentes importados'
            } a la base.`,
      );
    } else if (res.skipped.length > 0) {
      showToast('Ninguna fila se importó. Revisa los motivos de validación.');
    }
    return res;
  };

  const handleAdminDeleteResident = (userId: string): string | null => {
    if (!userIsAdmin) {
      return 'Solo el administrador puede eliminar residentes.';
    }
    const targetUser = dbRef.current.users.find((u) => u.id === userId) ?? null;
    const res = deleteResident(dbRef.current, userId, currentUser.name, nowIso());
    if (res.error) return res.error;
    commitDbChange(res.db);
    persistLatestAudit(res.db);
    if (targetUser) {
      void deleteResidentFromFirestore(targetUser).then((delRes) => {
        if (!delRes.ok && firebaseStatus.authenticated && delRes.error) {
          showToast(`No se eliminó en Firebase: ${delRes.error}`);
        }
      });
    }
    showToast('Residente eliminado del padrón.');
    return null;
  };

  if (isAdminRoute) {
    return (
      <>
        <AdminShell
          currentRoute={route}
          pendingPaymentsCount={pendingPaymentsCount}
          onNavigate={navigate}
        >
          {route === '/admin/tesoreria' && (
            <AdminPaymentsView
              db={db}
              onReviewPayment={(paymentId, decision, amount, note) => {
                const res = reviewPayment(
                  dbRef.current,
                  paymentId,
                  decision,
                  amount,
                  note,
                  currentUser.name,
                  nowIso(),
                );
                if (res.error) return res.error;
                commitDbChange(res.db);
                persistLatestAudit(res.db);
                const payment = res.db.payments.find((p) => p.id === paymentId);
                if (payment) {
                  void savePaymentToFirestore(payment).catch(() => {});
                }
                showToast(
                  decision === 'approved'
                    ? 'Pago aprobado y acreditado.'
                    : decision === 'adjusted'
                      ? 'Pago ajustado y acreditado.'
                      : 'Pago rechazado.',
                );
                return null;
              }}
            />
          )}

          {route === '/admin/tesoreria/casas' && (
            <AdminHousesStatusView db={db} onExportToast={showToast} />
          )}

          {route === '/admin/tesoreria/cuotas' && (
            <AdminFeesView
              db={db}
              onUpdateFees={(input) => {
                const res = updateFeeSchedule(dbRef.current, input, currentUser.name, nowIso());
                if (res.error) return res.error;
                commitDbChange(res.db);
                persistLatestAudit(res.db);
                const latestFee = res.db.feeHistory[0];
                if (latestFee) {
                  void saveFeeScheduleToFirestore(latestFee).catch(() => {});
                }
                showToast('Cuotas actualizadas correctamente.');
                return null;
              }}
            />
          )}

          {route === '/admin/avisos' && (
            <AdminNoticesView
              db={db}
              onPublishNotice={(input) => {
                const res = publishNotice(dbRef.current, input, currentUser.name, nowIso());
                if (res.error) return res.error;
                commitDbChange(res.db);
                persistLatestAudit(res.db);
                const createdNotice = res.db.notices[0];
                if (createdNotice) {
                  void saveNoticeToFirestore(createdNotice).catch(() => {});
                }
                showToast('Aviso publicado.');
                return null;
              }}
              onDeleteNotice={(id) => {
                const nextDb = deleteNotice(dbRef.current, id, currentUser.name, nowIso());
                commitDbChange(nextDb);
                persistLatestAudit(nextDb);
                void deleteNoticeFromFirestore(id).catch(() => {});
                showToast('Aviso eliminado.');
              }}
            />
          )}

          {route === '/admin/reportes' && (
            <AdminReportsView
              db={db}
              onUpdateReport={(reportId, body, nextStatus) => {
                const res = commentAndUpdateReport(
                  dbRef.current,
                  reportId,
                  body,
                  nextStatus,
                  currentUser.name,
                  true,
                  nowIso(),
                );
                if (res.error) return res.error;
                commitDbChange(res.db);
                persistLatestAudit(res.db);
                const updatedReport = res.db.reports.find((r) => r.id === reportId);
                if (updatedReport) {
                  void saveReportToFirestore(updatedReport).catch(() => {});
                }
                showToast('Reporte actualizado.');
                return null;
              }}
            />
          )}

          {route === '/admin/visitas' && <AdminVisitsLogView db={db} />}

          {route === '/admin/padron' && (
            <AdminDirectoryView
              db={db}
              firebaseStatus={firebaseStatus}
              onSyncFirebase={handleSyncFirebase}
              onConnectGoogle={handleGoogleLogin}
              onAddHouse={(input) => {
                const res = addHouse(dbRef.current, input, currentUser.name, nowIso());
                if (res.error) return res.error;
                commitDbChange(res.db);
                persistLatestAudit(res.db);
                if (res.house) {
                  void saveHouseToFirestore(res.house);
                }
                showToast('Casa agregada al padrón.');
                return null;
              }}
              onUpdateHouse={(houseId, patch) => {
                const res = updateHouse(dbRef.current, houseId, patch, currentUser.name, nowIso());
                if (res.error) return res.error;
                commitDbChange(res.db);
                persistLatestAudit(res.db);
                const updatedHouse = res.db.houses.find((h) => h.id === houseId);
                if (updatedHouse) {
                  void saveHouseToFirestore(updatedHouse);
                }
                const linkedUsers = res.db.users.filter((u) => u.houseId === houseId);
                for (const lu of linkedUsers) {
                  void saveResidentToFirestore(res.db, lu);
                }
                showToast('Casa actualizada.');
                return null;
              }}
              onInviteUser={handleAdminAddResident}
              onImportResidents={handleAdminImportResidents}
              onUpdateUser={handleAdminUpdateResident}
              onDeleteUser={handleAdminDeleteResident}
              onScanQr={handleOpenQrScan}
              onNotify={showToast}
            />
          )}

          {route === '/admin/corbatines' && (
            <PrintCorbatinesView
              db={db}
              user={currentUser}
              isAdminLayout
              onScanQr={handleOpenQrScan}
              onNotify={showToast}
            />
          )}

          {route === '/admin/bitacora' && <AdminAuditLogView db={db} />}
        </AdminShell>
        {scannedResident && (
          <ResidentQrScanModal data={scannedResident} onClose={handleCloseScannedResident} />
        )}
        {toast && <ToastBanner message={toast} />}
      </>
    );
  }

  const effectiveResidentRoute: AppRoute = route.startsWith('/admin') ? '/' : route;

  return (
    <>
      <ResidentShell
        currentRoute={effectiveResidentRoute}
        user={currentUser}
        onNavigate={navigate}
        onLogout={handleLogout}
      >
        {effectiveResidentRoute === '/' && (
          <ResidentHome
            db={db}
            user={currentUser}
            onNavigate={navigate}
            onLogout={handleLogout}
            onAddResident={handleAdminAddResident}
            onImportResidents={handleAdminImportResidents}
            onUpdateResident={handleAdminUpdateResident}
            onDeleteResident={handleAdminDeleteResident}
            onScanQr={handleOpenQrScan}
            onNotify={showToast}
          />
        )}

        {effectiveResidentRoute === '/corbatines' && (
          <PrintCorbatinesView
            db={db}
            user={currentUser}
            onNavigate={navigate}
            onScanQr={handleOpenQrScan}
            onNotify={showToast}
          />
        )}

        {effectiveResidentRoute === '/avisos' && <ResidentNotices db={db} onNavigate={navigate} />}

        {effectiveResidentRoute === '/cuenta' && (
          <ResidentAccount
            db={db}
            user={currentUser}
            onNavigate={navigate}
            onTogglePush={() => {
              commitDbChange({ ...dbRef.current, pushEnabled: !dbRef.current.pushEnabled });
              showToast(
                dbRef.current.pushEnabled
                  ? 'Notificaciones activadas.'
                  : 'Notificaciones desactivadas.',
              );
            }}
            onInstallApp={() => {
              showToast(
                'En Safari o Chrome usa "Agregar a pantalla de inicio" para instalar la app.',
              );
            }}
            onScanQr={handleOpenQrScan}
            onNotify={showToast}
            onLogout={handleLogout}
          />
        )}

        {effectiveResidentRoute === '/pagos' && (
          <ResidentPayments
            db={db}
            user={currentUser}
            onNavigate={navigate}
            onSubmitPayment={(input) => {
              const res = submitPayment(dbRef.current, input, currentUser, nowIso());
              if (res.error) return res.error;
              commitDbChange(res.db);
              if (res.payment) {
                void savePaymentToFirestore(res.payment).catch(() => {});
              }
              showToast('Comprobante enviado a tesorería para validación.');
              return null;
            }}
          />
        )}

        {effectiveResidentRoute === '/visitas' && (
          <ResidentVisits
            db={db}
            user={currentUser}
            onNavigate={navigate}
            onCreatePass={(input) => {
              const res = createVisitPass(dbRef.current, input, currentUser, nowIso());
              if (res.error) return res.error;
              commitDbChange(res.db);
              if (res.pass) {
                void saveVisitToFirestore(res.pass).catch(() => {});
              }
              showToast(`Pase ${res.pass?.code} generado.`);
              return null;
            }}
            onCancelPass={(passId) => {
              const nextDb = cancelVisitPass(dbRef.current, passId, currentUser.name, nowIso());
              commitDbChange(nextDb);
              const updatedPass = nextDb.passes.find((p) => p.id === passId);
              if (updatedPass) {
                void saveVisitToFirestore(updatedPass).catch(() => {});
              }
              showToast('Pase cancelado.');
            }}
            onCheckInPass={(passId) => {
              const nextDb = checkInVisitPass(
                dbRef.current,
                passId,
                'Caseta principal',
                nowIso(),
              );
              commitDbChange(nextDb);
              const updatedPass = nextDb.passes.find((p) => p.id === passId);
              if (updatedPass) {
                void saveVisitToFirestore(updatedPass).catch(() => {});
              }
              showToast('Entrada registrada en la bitácora de visitas.');
            }}
            onCopyCode={(code) => {
              navigator.clipboard?.writeText(code).catch(() => {});
              showToast(`Código ${code} copiado.`);
            }}
          />
        )}

        {effectiveResidentRoute === '/reportes' && (
          <ResidentReports
            db={db}
            user={currentUser}
            onNavigate={navigate}
            onCreateReport={(input) => {
              const res = createReport(dbRef.current, input, currentUser, nowIso());
              if (res.error) return res.error;
              commitDbChange(res.db);
              if (res.report) {
                void saveReportToFirestore(res.report).catch(() => {});
              }
              showToast(`Reporte ${res.report?.folio} registrado.`);
              return null;
            }}
          />
        )}
      </ResidentShell>
      {scannedResident && (
        <ResidentQrScanModal data={scannedResident} onClose={handleCloseScannedResident} />
      )}
      {toast && <ToastBanner message={toast} />}
    </>
  );
}

function ToastBanner({ message }: { message: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 lg:inset-x-auto lg:right-6 lg:bottom-6"
    >
      <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-gold/35 bg-night px-4 py-2.5 text-sm font-medium text-white shadow-xl">
        <CheckCircle2 className="size-4 shrink-0 text-gold" />
        <span>{message}</span>
      </div>
    </div>
  );
}
