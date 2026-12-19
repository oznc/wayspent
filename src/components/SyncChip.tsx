import React from 'react';
import { Pressable, Text } from 'react-native';
import { useSync } from '../lib/syncProvider';
import { useTheme } from '../lib/theme';

function ago(iso: string | null): string {
  if (!iso) return 'never';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

export function SyncChip() {
  const { colors } = useTheme();
  const { status, sync } = useSync();
  let text: string;
  let color = colors.textMuted;
  switch (status.state) {
    case 'local':
      text = status.pending ? `On this phone · ${status.pending} not synced` : 'On this phone only';
      break;
    case 'offline':
      text = `Offline${status.pending ? ` · ${status.pending} to sync` : ''}`;
      color = colors.accent;
      break;
    case 'syncing':
      text = 'Syncing…';
      break;
    case 'error':
      text = `Sync failed${status.pending ? ` · ${status.pending} waiting` : ''}`;
      color = colors.danger;
      break;
    default:
      text = status.pending ? `${status.pending} to sync` : `Synced ${ago(status.lastSyncedAt)}`;
  }
  return (
    <Pressable onPress={() => void sync()} hitSlop={8}>
      <Text style={{ color, fontSize: 12, fontWeight: '600' }}>● {text}</Text>
    </Pressable>
  );
}
