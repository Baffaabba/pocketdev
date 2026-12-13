import { Stack } from 'expo-router/stack';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { colors } from '../components/ui';
import { ConnectionProvider } from '../lib/connection';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ConnectionProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.text,
            contentStyle: { backgroundColor: colors.bg },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="connect" options={{ title: 'Connect to your PC' }} />
          <Stack.Screen name="job/[id]" options={{ title: 'Logs' }} />
          <Stack.Screen name="web" options={{ title: 'Preview' }} />
          <Stack.Screen name="diff" options={{ title: 'Change' }} />
        </Stack>
      </ConnectionProvider>
    </SafeAreaProvider>
  );
}
