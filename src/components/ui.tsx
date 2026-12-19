import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator, FlatList, Modal, Platform, Pressable, StyleProp, StyleSheet, Switch, Text, TextInput,
  TextInputProps, TextStyle, View, ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Palette, useTheme } from '../lib/theme';
import { formatWall, parseWall, wallString } from '../lib/time';

export function useStyles<T>(make: (c: Palette) => T): T {
  const { colors } = useTheme();
  return useMemo(() => make(colors), [colors, make]);
}

export function Screen({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return <View style={[{ flex: 1, backgroundColor: colors.bg }, style]}>{children}</View>;
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <View style={[{ backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 16, padding: 16 }, style]}>
      {children}
    </View>
  );
}

export function Title({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  const { colors } = useTheme();
  return <Text style={[{ color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: 8 }, style]}>{children}</Text>;
}

export function Label({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: '600', marginBottom: 6, marginTop: 10 }}>{children}</Text>;
}

export function Muted({ children, style, numberOfLines }: { children: React.ReactNode; style?: StyleProp<TextStyle>; numberOfLines?: number }) {
  const { colors } = useTheme();
  return <Text numberOfLines={numberOfLines} style={[{ color: colors.textMuted, fontSize: 13 }, style]}>{children}</Text>;
}

export function Body({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  const { colors } = useTheme();
  return <Text style={[{ color: colors.text, fontSize: 15 }, style]}>{children}</Text>;
}

type BtnProps = {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
  accessibilityLabel?: string;
  fontSize?: number;
};

export function Button({ title, onPress, kind = 'primary', disabled, busy, style, small, accessibilityLabel, fontSize }: BtnProps) {
  const { colors } = useTheme();
  const bg = kind === 'primary' ? colors.primary : kind === 'danger' ? 'transparent' : kind === 'ghost' ? 'transparent' : colors.input;
  const fg = kind === 'primary' ? colors.primaryText : kind === 'danger' ? colors.danger : kind === 'ghost' ? colors.link : colors.text;
  const border = kind === 'danger' ? colors.danger : kind === 'secondary' ? colors.inputBorder : 'transparent';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        {
          backgroundColor: bg, borderColor: border, borderWidth: 1, borderRadius: 12,
          paddingVertical: small ? 8 : 14, paddingHorizontal: small ? 12 : 16, alignItems: 'center', justifyContent: 'center',
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontWeight: '700', fontSize: fontSize ?? (small ? 14 : 16) }}>{title}</Text>}
    </Pressable>
  );
}

export function Field(props: TextInputProps & { big?: boolean }) {
  const { colors } = useTheme();
  const { big, style, ...rest } = props;
  return (
    <TextInput
      placeholderTextColor={colors.textMuted}
      {...rest}
      style={[
        {
          backgroundColor: colors.input, borderColor: colors.inputBorder, borderWidth: 1, borderRadius: 12,
          paddingHorizontal: 14, paddingVertical: big ? 12 : 10, color: colors.text, fontSize: big ? 26 : 16,
          fontWeight: big ? '700' : '400',
          minWidth: 0, // browsers give text inputs a default width that pushes neighbours out of the row
        },
        style,
      ]}
    />
  );
}

export type Option = { value: string; label: string; hint?: string };

export function Select({
  value, options, onChange, placeholder = 'Choose…', title, searchable, allowEmpty, style,
}: {
  value: string | null;
  options: Option[];
  onChange: (v: string | null) => void;
  placeholder?: string;
  title?: string;
  searchable?: boolean;
  allowEmpty?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const current = options.find((o) => o.value === value);
  const filtered = q ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(q.toLowerCase())) : options;
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={[
          {
            backgroundColor: colors.input, borderColor: colors.inputBorder, borderWidth: 1, borderRadius: 12,
            paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center',
          },
          style,
        ]}
      >
        <Text numberOfLines={1} style={{ flex: 1, color: current ? colors.text : colors.textMuted, fontSize: 16 }}>
          {current ? current.label : placeholder}
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 14 }}>▾</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={() => setOpen(false)} />
        <View style={{ backgroundColor: colors.card, maxHeight: '70%', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: insets.bottom + 8 }}>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 17, padding: 16 }}>{title ?? placeholder}</Text>
          {searchable && (
            <Field value={q} onChangeText={setQ} placeholder="Search…" autoFocus style={{ marginHorizontal: 16, marginBottom: 8 }} />
          )}
          <FlatList
            data={allowEmpty ? [{ value: '', label: '— None —' }, ...filtered] : filtered}
            keyExtractor={(o) => o.value || '__none'}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <Pressable
                onPress={() => {
                  onChange(item.value || null);
                  setOpen(false);
                  setQ('');
                }}
                style={{ paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: 1, borderTopColor: colors.border, flexDirection: 'row' }}
              >
                <Text style={{ flex: 1, color: item.value === value ? colors.link : colors.text, fontSize: 16, fontWeight: item.value === value ? '700' : '400' }}>
                  {item.label}
                </Text>
                {item.hint ? <Text style={{ color: colors.textMuted }}>{item.hint}</Text> : null}
              </Pressable>
            )}
          />
        </View>
      </Modal>
    </>
  );
}

export function ToggleRow({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ paddingVertical: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={{ flex: 1, color: colors.text, fontSize: 16, fontWeight: '600' }}>{label}</Text>
        <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.primary, false: colors.inputBorder }} thumbColor="#fff" />
      </View>
      {hint ? <Muted style={{ marginTop: 2 }}>{hint}</Muted> : null}
    </View>
  );
}

/**
 * Picks a wall-clock date/time ('YYYY-MM-DDTHH:mm'). The picker only sees the
 * wall-clock components, so the device's own time zone never shifts it.
 */
export function DateTimeField({ value, onChange, mode = 'datetime' }: { value: string; onChange: (wall: string) => void; mode?: 'date' | 'datetime' }) {
  const { colors } = useTheme();
  const [iosOpen, setIosOpen] = useState(false);
  const p = parseWall(value);
  const asDeviceDate = new Date(p.y, p.m - 1, p.d, p.h, p.mi);
  const fromDevice = (d: Date, keepTime: boolean) =>
    wallString({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), h: keepTime ? p.h : d.getHours(), mi: keepTime ? p.mi : d.getMinutes(), s: 0 });

  if (Platform.OS === 'web') {
    // Browser: the native <input type="date|datetime-local"> picker, styled like the other fields.
    const inputValue = mode === 'date' ? value.slice(0, 10) : value.slice(0, 16);
    return React.createElement('input', {
      type: mode === 'date' ? 'date' : 'datetime-local',
      value: inputValue,
      onChange: (e: { target: { value: string } }) => {
        const v = e.target.value;
        if (!v) return;
        const [y, m, d] = v.slice(0, 10).split('-').map(Number);
        const [h, mi] = mode === 'date' ? [p.h, p.mi] : v.slice(11, 16).split(':').map(Number);
        onChange(wallString({ y, m, d, h, mi, s: 0 }));
      },
      style: {
        backgroundColor: colors.input, borderColor: colors.inputBorder, borderWidth: 1, borderStyle: 'solid', borderRadius: 12,
        padding: '12px 14px', color: colors.text, fontSize: 16, fontFamily: 'inherit', colorScheme: colors.dark ? 'dark' : 'light',
        width: '100%', boxSizing: 'border-box',
      },
    });
  }

  const open = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: asDeviceDate,
        mode: 'date',
        onChange: (e, d) => {
          if (e.type !== 'set' || !d) return;
          const dateOnly = fromDevice(d, true);
          if (mode === 'date') return onChange(dateOnly);
          const dp = parseWall(dateOnly);
          DateTimePickerAndroid.open({
            value: new Date(dp.y, dp.m - 1, dp.d, dp.h, dp.mi),
            mode: 'time',
            is24Hour: true,
            onChange: (e2, t) => {
              if (e2.type !== 'set' || !t) return onChange(dateOnly);
              onChange(wallString({ ...dp, h: t.getHours(), mi: t.getMinutes(), s: 0 }));
            },
          });
        },
      });
    } else {
      setIosOpen(true);
    }
  };

  return (
    <View>
      <Pressable
        onPress={open}
        style={{ backgroundColor: colors.input, borderColor: colors.inputBorder, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 }}
      >
        <Text style={{ color: colors.text, fontSize: 16 }}>{formatWall(value, mode === 'datetime')}</Text>
      </Pressable>
      {iosOpen && Platform.OS !== 'android' && (
        <DateTimePicker
          value={asDeviceDate}
          mode={mode}
          display="inline"
          onChange={(_, d) => {
            if (d) onChange(fromDevice(d, mode === 'date'));
          }}
        />
      )}
    </View>
  );
}

export function Pill({ text, color, bg }: { text: string; color?: string; bg?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ backgroundColor: bg ?? colors.primarySoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
      <Text style={{ color: color ?? colors.accent, fontWeight: '700', fontSize: 13 }}>{text}</Text>
    </View>
  );
}

export function Toast({ message }: { message: string | null }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  if (!message) return null;
  return (
    <View pointerEvents="none" style={[styles.toast, { bottom: insets.bottom + 24, backgroundColor: colors.dark ? '#F2EEF0' : '#2A2230' }]}>
      <Text style={{ color: colors.dark ? '#17151C' : '#fff', fontWeight: '600' }}>{message}</Text>
    </View>
  );
}

export function useToast(): [string | null, (m: string) => void] {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = (m: string) => {
    setMsg(m);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), 2600);
  };
  return [msg, show];
}

const styles = StyleSheet.create({
  toast: { position: 'absolute', left: 24, right: 24, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center' },
});
