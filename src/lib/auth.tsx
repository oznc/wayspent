import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getMeta, setMeta } from './db';
import { notifyChanged } from './events';
import { CurrentUser, LOCAL_USER_ID, setCurrentUser } from './session';
import { supabase } from './supabase';
import { claimLocalData, resetPullCursors } from './sync';

type Mode = 'loading' | 'signed-out' | 'local' | 'signed-in';

type AuthCtx = {
  mode: Mode;
  user: CurrentUser;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name: string) => Promise<'signed-in' | 'confirm-email'>;
  continueOffline: (name: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const LOCAL: CurrentUser = { id: LOCAL_USER_ID, name: 'Me', email: null, online: false };
const Ctx = createContext<AuthCtx | null>(null);

function userFromSession(s: Session): CurrentUser {
  const meta = (s.user.user_metadata ?? {}) as { name?: string };
  const email = s.user.email ?? null;
  return { id: s.user.id, name: meta.name || (email ? email.split('@')[0] : 'Me'), email, online: true };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<Mode>('loading');
  const [user, setUser] = useState<CurrentUser>(LOCAL);

  const apply = useCallback(async (u: CurrentUser, m: Mode) => {
    if (m === 'signed-in') {
      const previous = await getMeta('last_user_id');
      if (previous && previous !== u.id && previous !== LOCAL_USER_ID) await resetPullCursors();
      await setMeta('last_user_id', u.id);
      await claimLocalData(u.id, u.name);
    }
    setCurrentUser(u);
    setUser(u);
    setMode(m);
    notifyChanged();
  }, []);

  useEffect(() => {
    let unsub: (() => void) | undefined;
    (async () => {
      if (supabase) {
        // getSession reads the stored session, so this works offline too.
        const { data } = await supabase.auth.getSession();
        if (data.session) {
          await apply(userFromSession(data.session), 'signed-in');
        } else {
          const local = await AsyncStorage.getItem('local_mode_name');
          if (local) await apply({ ...LOCAL, name: local }, 'local');
          else setMode('signed-out');
        }
        const sub = supabase.auth.onAuthStateChange((event, session) => {
          if (event === 'SIGNED_OUT') {
            setCurrentUser(LOCAL);
            setUser(LOCAL);
            setMode('signed-out');
          } else if (session && (event === 'SIGNED_IN' || event === 'USER_UPDATED')) {
            void apply(userFromSession(session), 'signed-in');
          }
        });
        unsub = () => sub.data.subscription.unsubscribe();
      } else {
        const local = await AsyncStorage.getItem('local_mode_name');
        if (local) await apply({ ...LOCAL, name: local }, 'local');
        else setMode('signed-out');
      }
    })();
    return () => unsub?.();
  }, [apply]);

  const value = useMemo<AuthCtx>(
    () => ({
      mode,
      user,
      signIn: async (email, password) => {
        if (!supabase) throw new Error('No server configured.');
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw new Error(error.message);
        await AsyncStorage.removeItem('local_mode_name');
      },
      signUp: async (email, password, name) => {
        if (!supabase) throw new Error('No server configured.');
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { name: name.trim() } } });
        if (error) throw new Error(error.message);
        await AsyncStorage.removeItem('local_mode_name');
        return data.session ? 'signed-in' : 'confirm-email';
      },
      continueOffline: async (name) => {
        const n = name.trim() || 'Me';
        await AsyncStorage.setItem('local_mode_name', n);
        await apply({ ...LOCAL, name: n }, 'local');
      },
      signOut: async () => {
        await AsyncStorage.removeItem('local_mode_name');
        if (supabase) await supabase.auth.signOut();
        setCurrentUser(LOCAL);
        setUser(LOCAL);
        setMode('signed-out');
      },
    }),
    [mode, user, apply],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}
