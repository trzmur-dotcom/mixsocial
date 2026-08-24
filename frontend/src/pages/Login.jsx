import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLang } from '../context/LangContext';
import api from '../api';

const GOOGLE_SCRIPT_ID = 'google-identity-services';
let googleScriptPromise;

function loadGoogleIdentityServices() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  if (googleScriptPromise) return googleScriptPromise;

  googleScriptPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById(GOOGLE_SCRIPT_ID);
    const script = existing || document.createElement('script');
    const onLoad = () => window.google?.accounts?.id
      ? resolve(window.google)
      : reject(new Error('Google Sign-In did not load'));
    const onError = () => reject(new Error('Google Sign-In could not be loaded'));

    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });
    if (!existing) {
      script.id = GOOGLE_SCRIPT_ID;
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  });
  return googleScriptPromise;
}

export default function Login() {
  const { loginWithGoogle } = useAuth();
  const { t, toggle, lang } = useLang();
  const buttonRef = useRef(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function setupGoogleButton() {
      setLoading(true);
      setError('');
      try {
        const [{ data }, google] = await Promise.all([
          api.get('/auth/google/config'),
          loadGoogleIdentityServices(),
        ]);
        if (!data.enabled || !data.clientId) throw new Error('GOOGLE_NOT_CONFIGURED');
        if (!active || !buttonRef.current) return;

        google.accounts.id.initialize({
          client_id: data.clientId,
          callback: async (response) => {
            if (!response.credential) return;
            setLoading(true);
            setError('');
            try {
              await loginWithGoogle(response.credential);
            } catch (err) {
              setError(err.response?.data?.error || (lang === 'he'
                ? 'ההתחברות עם Google נכשלה. נסה שוב.'
                : 'Google sign-in failed. Please try again.'));
              setLoading(false);
            }
          },
        });

        buttonRef.current.innerHTML = '';
        google.accounts.id.renderButton(buttonRef.current, {
          type: 'standard',
          theme: 'filled_black',
          size: 'large',
          text: 'continue_with',
          shape: 'pill',
          logo_alignment: 'left',
          width: 340,
          locale: lang === 'he' ? 'he' : 'en',
        });
        setLoading(false);
      } catch (err) {
        if (!active) return;
        setError(err.message === 'GOOGLE_NOT_CONFIGURED'
          ? (lang === 'he'
            ? 'התחברות Google עדיין לא הוגדרה בשרת.'
            : 'Google sign-in has not been configured on the server yet.')
          : (lang === 'he'
            ? 'לא ניתן לטעון את ההתחברות עם Google. נסה לרענן את הדף.'
            : 'Google sign-in could not be loaded. Please refresh the page.'));
        setLoading(false);
      }
    }

    setupGoogleButton();
    return () => { active = false; };
  }, [lang, loginWithGoogle]);

  return (
    <div className="min-h-screen bg-[#080810] flex flex-col items-center justify-center px-6">
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-96 h-96 bg-purple-600/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-96 h-64 bg-pink-600/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-[380px] relative fade-in">
        <div className="flex justify-end mb-4">
          <button onClick={toggle}
            className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold"
            style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.6)' }}>
            🌐
          </button>
        </div>

        <div className="text-center mb-10">
          <div className="text-6xl mb-3">🍹</div>
          <h1 className="text-3xl font-bold bg-gradient-to-r from-purple-400 via-pink-400 to-amber-400 bg-clip-text text-transparent">
            MixSocial
          </h1>
          <p className="text-white/40 text-sm mt-1">{t('tagline')}</p>
        </div>

        <div className="glass rounded-3xl px-5 py-7 text-center">
          <h2 className="text-xl font-bold text-white mb-2">{t('continueWithGoogle')}</h2>
          <p className="text-white/40 text-sm mb-6">{t('googleLoginHint')}</p>

          <div className="min-h-[44px] flex items-center justify-center">
            <div ref={buttonRef} className={loading ? 'opacity-40 pointer-events-none' : ''} />
          </div>

          {loading && <p className="text-white/30 text-xs mt-3">{t('loadingGoogle')}</p>}
          {error && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 text-red-400 text-sm mt-4">
              {error}
            </div>
          )}
        </div>

        <div className="flex justify-center gap-4 text-white/20 text-[10px] text-center mt-6">
          <span>✓ {t('verifiedByGoogle')}</span>
          <span>🔒 {t('noAppPassword')}</span>
          <span>🚫 {t('noSpam')}</span>
        </div>
        <div className="flex justify-center gap-4 text-white/30 text-[11px] mt-5">
          <Link to="/privacy" className="hover:text-white/60">{lang === 'he' ? 'מדיניות פרטיות' : 'Privacy Policy'}</Link>
          <Link to="/terms" className="hover:text-white/60">{lang === 'he' ? 'תנאי שימוש' : 'Terms of Service'}</Link>
        </div>
      </div>
    </div>
  );
}
