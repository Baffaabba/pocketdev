import { Redirect, Tabs } from 'expo-router';
import React from 'react';
import { ActivityIndicator, ColorValue, Text, View } from 'react-native';

import { colors } from '../../components/ui';
import { useConnection } from '../../lib/connection';

function Icon({ glyph, color }: { glyph: string; color: ColorValue }) {
  return <Text style={{ color, fontSize: 18 }}>{glyph}</Text>;
}

export default function TabsLayout() {
  const { conn, ready } = useConnection();
  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center' }}>
        <ActivityIndicator color={colors.text} />
      </View>
    );
  }
  if (!conn) return <Redirect href="/connect" />;
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.card },
        headerTintColor: colors.text,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: conn.name, tabBarLabel: 'PC', tabBarIcon: ({ color }) => <Icon glyph="▶" color={color} /> }}
      />
      <Tabs.Screen
        name="preview"
        options={{ title: 'Preview', tabBarIcon: ({ color }) => <Icon glyph="◳" color={color} /> }}
      />
      <Tabs.Screen
        name="changes"
        options={{ title: 'Changes', tabBarIcon: ({ color }) => <Icon glyph="±" color={color} /> }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: 'Settings', tabBarIcon: ({ color }) => <Icon glyph="⚙" color={color} /> }}
      />
    </Tabs>
  );
}
