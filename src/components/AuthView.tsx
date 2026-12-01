import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, UserRound } from 'lucide-react';
import { validateLoginInput } from '../utils/portalLogic';
import { BrandMark } from './BrandMark';

interface AuthViewProps {
  onLogin: (username: string, password: string) => Promise<string | null>;
  onGoogleLogin?: () => Promise<string | null>;
  onOpenPrivacy?: () => void;
}

export function AuthView({ onLogin, onGoogleLogin }: AuthViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleClick = async () => {
    if (!onGoogleLogin) return;
    setError(null);
    setGoogleSubmitting(true);
    try {
      const googleError = await onGoogleLogin();
      if (googleError) {
        setError(googleError);
      }
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const validationError = validateLoginInput(username, password);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const loginError = await onLogin(username.trim(), password);
      if (loginError) {
        setError(loginError);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-dvh w-full grid-cols-1 bg-gradient-to-b from-[#1C1813] via-night to-[#14110E] lg:grid-cols-12">
      {/* Brand hero panel — top banner on smartphone/tablet, full-height left column on desktop */}
      <aside className="flex flex-col items-center justify-center gap-4 px-6 pt-[max(env(safe-area-inset-top),2.75rem)] pb-14 lg:col-span-6 lg:border-r lg:border-gold/20 lg:px-12 lg:py-12 xl:col-span-7">
        <BrandMark variant="light" width={190} />
      </aside>

      {/* Sign-in panel — edge-to-edge full height on every device */}
      <main className="-mt-8 flex flex-1 flex-col justify-center rounded-t-[28px] border-t border-gold/30 bg-sand px-6 pt-9 pb-[max(env(safe-area-inset-bottom),2rem)] md:px-12 lg:col-span-6 lg:mt-0 lg:rounded-none lg:border-t-0 lg:px-14 xl:col-span-5">
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-between gap-8 lg:flex-none">
          <div className="flex flex-col gap-5">
            {onGoogleLogin && (
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={googleSubmitting || submitting}
                  onClick={() => void handleGoogleClick()}
                  className="inline-flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-gold/40 bg-night px-4 text-base font-semibold text-white shadow-[0_6px_16px_rgba(24,20,16,0.18)] transition-all hover:bg-[#2a231c] active:translate-y-px disabled:opacity-60"
                >
                  <svg className="size-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M12 5.04c1.9 0 3.51.72 4.78 1.91l3.54-3.54C18.14 1.37 15.32 0 12 0 7.31 0 3.25 2.69 1.27 6.61l4.17 3.24C6.43 6.86 9 5.04 12 5.04z"
                    />
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.7 2.87c2.16-2 3.72-4.94 3.72-8.69z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.44 14.15c-.24-.71-.38-1.47-.38-2.25s.14-1.54.38-2.25L1.27 6.41C.46 8.03 0 9.96 0 11.9c0 1.94.46 3.87 1.27 5.49l4.17-3.24z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.7-2.87c-1.08.72-2.45 1.16-4.23 1.16-3 0-5.57-1.82-6.56-4.46l-4.17 3.24C3.25 21.31 7.31 24 12 24z"
                    />
                  </svg>
                  {googleSubmitting ? 'Conectando con Google...' : 'Continuar con Google'}
                </button>
                <p className="text-center text-xs text-stone">
                  Sincroniza automáticamente los cambios en la nube con Firebase.
                </p>

                <div className="relative my-1 flex items-center justify-center">
                  <span className="h-px flex-1 bg-line" />
                  <span className="px-3 text-xs font-medium text-stone">o acceso local</span>
                  <span className="h-px flex-1 bg-line" />
                </div>
              </div>
            )}

            <form className="flex flex-col gap-4" noValidate onSubmit={handleLoginSubmit}>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="login-username" className="text-sm font-semibold text-ink">
                  Usuario
                </label>
                <div className="relative">
                  <UserRound className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-stone" />
                  <input
                    id="login-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Ingresa tu usuario"
                    className="h-12 w-full min-w-0 rounded-xl border border-input bg-white pr-3.5 pl-10 text-base font-medium text-ink transition-colors outline-none placeholder:text-stone/60 focus-visible:border-cantera focus-visible:ring-3 focus-visible:ring-gold/25"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="login-password" className="text-sm font-semibold text-ink">
                  Contraseña
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-stone" />
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Tu contraseña"
                    className="h-12 w-full min-w-0 rounded-xl border border-input bg-white pr-11 pl-10 text-base font-medium text-ink transition-colors outline-none placeholder:text-stone/60 focus-visible:border-cantera focus-visible:ring-3 focus-visible:ring-gold/25"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute top-1/2 right-2 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-stone transition-colors hover:bg-sand-2 hover:text-ink"
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-xl bg-bad-bg px-3.5 py-2.5 text-sm font-medium text-bad"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="mt-1 inline-flex h-12 w-full items-center justify-center rounded-xl bg-cantera px-4 text-base font-semibold text-white shadow-[0_6px_16px_rgba(138,100,27,0.22)] transition-all hover:bg-cantera-dark active:translate-y-px disabled:opacity-60"
              >
                {submitting ? 'Verificando...' : 'Entrar'}
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
