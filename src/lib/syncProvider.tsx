import NetInfo from '@react-native-community/netinfo';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useAuth } from './auth';
import { subscribe } from './events';
import { getSyncStatus, onSyncStatus, refreshPending, syncNow, SyncStatus } from './sync';

type Ctx = { status: SyncStatus; online: boolean; sync: () => Promise<void> };
const SyncCtx = createContext<Ctx>({ status: getSyncStatus(), online: false, sync: async () => {} });

const INTERVAL_MS = 3 * 60 * 1000;

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { mode } = useAuth();
  const [status, setStatus] = useState(getSyncStatus());
  const [online, setOnline] = useState(false);
  const onlineRef = useRef(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const sync = useCallback(() => syncNow({ online: onlineRef.current }), []);

  useEffect(() => onSyncStatus(setStatus), []);

  useEffect(() => {
    const unsubNet = NetInfo.addEventListener((s) => {
      const isOnline = Boolean(s.isConnected && s.isInternetReachable !== false);
      const cameOnline = isOnline && !onlineRef.current;
      onlineRef.current = isOnline;
      setOnline(isOnline);
      if (cameOnline) void sync();
      else void refreshPending();
    });
    const appSub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void sync();
    });
    const timer = setInterval(() => void sync(), INTERVAL_MS);
    // Push local changes shortly after they happen.
    const unsubData = subscribe(() => {
      void refreshPending();
      if (debounce.current) clearTimeout(debounce.current);
      debounce.current = setTimeout(() => void sync(), 1500);
    });
    return () => {
      unsubNet();
      appSub.remove();
      clearInterval(timer);
      unsubData();
    };
  }, [sync]);

  useEffect(() => {
    if (mode === 'signed-in' || mode === 'local') void sync();
  }, [mode, sync]);

  return <SyncCtx.Provider value={{ status, online, sync }}>{children}</SyncCtx.Provider>;
}

export function useSync(): Ctx {
  return useContext(SyncCtx);
}
