import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';

export type Palette = {
  dark: boolean;
  bg: string;
  card: string;
  cardAlt: string;
  border: string;
  input: string;
  inputBorder: string;
  text: string;
  textMuted: string;
  primary: string;
  primaryText: string;
  primarySoft: string;
  link: string;
  accent: string;
  danger: string;
  success: string;
};

const light: Palette = {
  dark: false,
  bg: '#F7F8FC',
  card: '#FFFFFF',
  cardAlt: '#F1EDFF',
  border: '#E6E3F0',
  input: '#FFFFFF',
  inputBorder: '#D9D5E6',
  text: '#1F2330',
  textMuted: '#6E7182',
  primary: '#5EEAD4',
  primaryText: '#083D36',
  primarySoft: '#EDE8FF',
  link: '#0F766E',
  accent: '#6D4FD8',
  danger: '#D64545',
  success: '#3E9B6E',
};

const dark: Palette = {
  dark: true,
  bg: '#14151C',
  card: '#20212B',
  cardAlt: '#2C2840',
  border: '#353646',
  input: '#282A35',
  inputBorder: '#454758',
  text: '#EEF0F5',
  textMuted: '#A3A6B5',
  primary: '#5EEAD4',
  primaryText: '#083D36',
  primarySoft: '#2C2840',
  link: '#5EEAD4',
  accent: '#C4B5FD',
  danger: '#EF6B6B',
  success: '#6CC59A',
};

export type Settings = {
  theme: 'system' | 'light' | 'dark';
  showHome: boolean;
  useDailyRates: boolean;
  groupBy: 'day' | 'city' | 'category' | 'type';
  sort: 'newest' | 'oldest' | 'highest';
};

const DEFAULTS: Settings = { theme: 'system', showHome: true, useDailyRates: true, groupBy: 'day', sort: 'newest' };

type Ctx = { colors: Palette; settings: Settings; update: (p: Partial<Settings>) => void };
const ThemeCtx = createContext<Ctx>({ colors: light, settings: DEFAULTS, update: () => {} });

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  useEffect(() => {
    AsyncStorage.getItem('settings').then((s) => {
      if (s) setSettings({ ...DEFAULTS, ...(JSON.parse(s) as Partial<Settings>) });
    });
  }, []);
  const value = useMemo<Ctx>(() => {
    const isDark = settings.theme === 'dark' || (settings.theme === 'system' && system === 'dark');
    return {
      colors: isDark ? dark : light,
      settings,
      update: (p) =>
        setSettings((prev) => {
          const next = { ...prev, ...p };
          AsyncStorage.setItem('settings', JSON.stringify(next));
          return next;
        }),
    };
  }, [settings, system]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export function useTheme(): Ctx {
  return useContext(ThemeCtx);
}
