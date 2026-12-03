import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import {
  clearTokens,
  loadStoredTokens,
  onServerWakeStatus,
  onUnauthorizedSession,
  saveTokens,
} from '../services/apiClient.js';
import { lmsApi } from '../services/lmsApi.js';
import { getSecureItem, removeSecureItem, setSecureItem } from '../services/nativeBridge.js';
import {
  flushPendingOfflineSync,
  offlineDownloadService,
} from '../services/offlineDownloadService.js';

const AuthContext = createContext(null);
const CACHED_SESSION_KEY = 'offline_cached_student_profile';

export function AuthProvider({ children }) {
  const [status, setStatus] = useState('loading'); // loading | authenticated | unauthenticated
  const [user, setUser] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [device, setDevice] = useState(null);
  const [sessionAlert, setSessionAlert] = useState(null);
  const [bootstrapError, setBootstrapError] = useState(null);
  const [wakeMessage, setWakeMessage] = useState('');
  const userRef = useRef(null);
  userRef.current = user;

  const persistSessionSnapshot = useCallback(async (snapshot) => {
    try {
      await setSecureItem(CACHED_SESSION_KEY, snapshot);
    } catch {
      // Non-fatal
    }
  }, []);

  const bootstrap = useCallback(async () => {
    setStatus('loading');
    setBootstrapError(null);
    const tokens = await loadStoredTokens();
    if (!tokens?.accessToken) {
      setUser(null);
      setSubscription(null);
      setStatus('unauthenticated');
      return;
    }

    try {
      const data = await lmsApi.getMe();
      setUser(data.user);
      setSubscription(data.subscription);
      setDevice(data.device);
      await persistSessionSnapshot({
        user: data.user,
        subscription: data.subscription,
        device: data.device,
      });
      setStatus('authenticated');
      flushPendingOfflineSync().catch(() => {});
      if (data.subscription?.isActive && data.user?.id) {
        offlineDownloadService.refreshOfflineLease({ studentId: data.user.id }).catch(() => {});
      } else if (data.subscription && !data.subscription.isActive && data.user?.id) {
        offlineDownloadService.expireLocalOfflineLease?.({ studentId: data.user.id }).catch(() => {});
      }
    } catch (err) {
      const isNetworkFailure =
        err?.status === 0 ||
        err?.status === 502 ||
        err?.status === 503 ||
        err?.status === 504 ||
        err?.code === 'NETWORK_OFFLINE' ||
        err?.code === 'REQUEST_TIMEOUT' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false);

      if (isNetworkFailure) {
        const rawCached = await getSecureItem(CACHED_SESSION_KEY);
        if (rawCached) {
          try {
            const cached = JSON.parse(rawCached);
            if (cached?.user?.id) {
              setUser(cached.user);
              setSubscription(cached.subscription || null);
              setDevice(cached.device || null);
              setStatus('authenticated');
              return;
            }
          } catch {
            // Fall through
          }
        }
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          setBootstrapError(
            err?.message || 'Unable to reach demo server right now. Tap Retry to wake the server.'
          );
          return;
        }
      }

      await clearTokens();
      await removeSecureItem(CACHED_SESSION_KEY);
      setUser(null);
      setSubscription(null);
      setStatus('unauthenticated');
    }
  }, [persistSessionSnapshot]);

  useEffect(() => {
    bootstrap();
    const unsubWake = onServerWakeStatus((s) => {
      setWakeMessage(s.waking ? s.message : '');
    });
    const unsubUnauth = onUnauthorizedSession(async (reason) => {
      const currentUid = userRef.current?.id || '';
      await removeSecureItem(CACHED_SESSION_KEY);
      await offlineDownloadService.clearDownloadsOnLogout({ studentId: currentUid }).catch(() => {});
      setUser(null);
      setSubscription(null);
      setStatus('unauthenticated');
      setSessionAlert(
        reason === 'DEVICE_REVOKED'
          ? 'This device was revoked by admin or security policy. Please sign in again.'
          : reason === 'DEVICE_SESSION_MISMATCH' || reason === 'DEVICE_KEY_MISMATCH'
            ? 'Session invalidated: device verification mismatch detected.'
            : reason === 'TOKEN_SUPERSEDED'
              ? 'Signed out because a newer login session replaced this token.'
              : 'Your session ended. Please sign in again.'
      );
    });

    const handleOnline = () => {
      flushPendingOfflineSync().catch(() => {});
      if (userRef.current?.id) {
        offlineDownloadService.refreshOfflineLease({ studentId: userRef.current.id }).catch(() => {});
      }
    };
    window.addEventListener('online', handleOnline);

    return () => {
      unsubWake();
      unsubUnauth();
      window.removeEventListener('online', handleOnline);
    };
  }, [bootstrap]);

  const completePreAuthSession = useCallback(
    async (data) => {
      await saveTokens(data.tokens);
      setUser(data.user);
      setDevice(data.device);
      const me = await lmsApi.getMe();
      const resolvedSub = me.subscription || data.subscription || {
        status: 'unpaid',
        isActive: false,
        startsAt: null,
        expiresAt: null,
      };
      setSubscription(resolvedSub);
      await persistSessionSnapshot({
        user: data.user,
        subscription: resolvedSub,
        device: data.device,
      });
      setStatus('authenticated');
      flushPendingOfflineSync().catch(() => {});
      if (resolvedSub?.isActive && data.user?.id) {
        offlineDownloadService.refreshOfflineLease({ studentId: data.user.id }).catch(() => {});
      } else if (resolvedSub && !resolvedSub.isActive && data.user?.id) {
        offlineDownloadService.expireLocalOfflineLease?.({ studentId: data.user.id }).catch(() => {});
      }
      return { ...data, subscription: resolvedSub };
    },
    [persistSessionSnapshot]
  );

  const login = useCallback(
    async ({ email, password }) => {
      setSessionAlert(null);
      const data = await lmsApi.login({ email, password });
      if (data?.challengeRequired && !data?.tokens) {
        return data;
      }
      return completePreAuthSession(data);
    },
    [completePreAuthSession]
  );

  const register = useCallback(
    async (payload) => {
      setSessionAlert(null);
      const data = await lmsApi.register(payload);
      await saveTokens(data.tokens);
      const sub = data.subscription || {
        status: 'unpaid',
        isActive: false,
        startsAt: null,
        expiresAt: null,
      };
      setUser(data.user);
      setDevice(data.device);
      setSubscription(sub);
      await persistSessionSnapshot({
        user: data.user,
        subscription: sub,
        device: data.device,
      });
      setStatus('authenticated');
      return { ...data, subscription: sub };
    },
    [persistSessionSnapshot]
  );

  const refreshProfile = useCallback(async () => {
    const me = await lmsApi.getMe();
    setUser(me.user);
    setSubscription(me.subscription);
    setDevice(me.device);
    await persistSessionSnapshot({
      user: me.user,
      subscription: me.subscription,
      device: me.device,
    });
    return me;
  }, [persistSessionSnapshot]);

  const logout = useCallback(async ({ allDevices = false, retentionPolicy = 'wipe_on_logout' } = {}) => {
    const currentUid = userRef.current?.id || '';
    try {
      await lmsApi.logout({ allDevices });
    } catch {
      // Clear local credentials regardless of network errors
    }
    await offlineDownloadService
      .clearDownloadsOnLogout({ studentId: currentUid, retentionPolicy })
      .catch(() => {});
    await clearTokens();
    await removeSecureItem(CACHED_SESSION_KEY);
    setUser(null);
    setSubscription(null);
    setDevice(null);
    setStatus('unauthenticated');
  }, []);

  return (
    <AuthContext.Provider
      value={{
        status,
        user,
        subscription,
        device,
        sessionAlert,
        bootstrapError,
        wakeMessage,
        retryBootstrap: bootstrap,
        clearSessionAlert: () => setSessionAlert(null),
        login,
        completePreAuthSession,
        register,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
