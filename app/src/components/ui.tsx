import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';

import type { JobState } from '../lib/api';

export const colors = {
  bg: '#0d1117',
  card: '#161b22',
  border: '#30363d',
  text: '#e6edf3',
  muted: '#8b949e',
  accent: '#3fb950',
  blue: '#58a6ff',
  red: '#f85149',
  amber: '#d29922',
};

export const stateColor: Record<JobState, string> = {
  running: colors.accent,
  stopped: colors.muted,
  exited: colors.blue,
  failed: colors.red,
};

export const stateLabel: Record<JobState, string> = {
  running: 'Running',
  stopped: 'Stopped',
  exited: 'Finished',
  failed: 'Failed',
};

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Title({ children, style }: { children: React.ReactNode; style?: TextStyle }) {
  return <Text style={[s.title, style]}>{children}</Text>;
}

export function Muted({ children, style, numberOfLines }: { children: React.ReactNode; style?: TextStyle; numberOfLines?: number }) {
  return (
    <Text style={[s.muted, style]} numberOfLines={numberOfLines}>
      {children}
    </Text>
  );
}

export function Dot({ color }: { color: string }) {
  return <View style={[s.dot, { backgroundColor: color }]} />;
}

export function Btn({
  label,
  onPress,
  kind = 'default',
  busy,
  disabled,
  small,
}: {
  label: string;
  onPress: () => void;
  kind?: 'default' | 'primary' | 'danger';
  busy?: boolean;
  disabled?: boolean;
  small?: boolean;
}) {
  const bg = kind === 'primary' ? '#238636' : kind === 'danger' ? '#3d1214' : '#21262d';
  const fg = kind === 'danger' ? colors.red : colors.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        s.btn,
        small && s.btnSmall,
        { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 },
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={fg} /> : <Text style={[s.btnText, { color: fg }]}>{label}</Text>}
    </Pressable>
  );
}

export function Row({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[s.row, style]}>{children}</View>;
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <View style={s.error}>
      <Text style={{ color: colors.red }}>{message}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 13 },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: 8 },
  btn: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 64,
  },
  btnSmall: { paddingVertical: 6, paddingHorizontal: 10, minWidth: 0 },
  btnText: { fontSize: 14, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  error: {
    backgroundColor: '#3d1214',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
});
