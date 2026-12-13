import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Btn, Card, colors, ErrorBox, Muted, Row, Title } from '../../components/ui';
import { api, ApiError, PortInfo } from '../../lib/api';
import { useConnection } from '../../lib/connection';

// Ports that are usually system or database services, not web pages.
const HIDE = new Set([135, 139, 445, 3306, 5432, 6379, 27017, 5040, 7680]);

export default function Preview() {
  const { conn } = useConnection();
  const [ports, setPorts] = useState<PortInfo[]>([]);
  const [previews, setPreviews] = useState<{ port: number; url: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [manual, setManual] = useState('');
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    if (!conn) return;
    try {
      const r = await api.ports(conn);
      setPorts(r.ports);
      setPreviews(r.previews);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }, [conn]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const open = (port: number) => router.push({ pathname: '/web', params: { port: String(port) } });

  const close = async (port: number) => {
    if (!conn) return;
    try {
      await api.closePreview(conn, port);
      load();
    } catch (e) {
      Alert.alert('Could not close it', e instanceof Error ? e.message : String(e));
    }
  };

  const likelyWeb = ports.filter((p) => p.port >= 1024 && !HIDE.has(p.port) && p.port < 49152);
  const shown = showAll ? ports : likelyWeb;

  return (
    <ScrollView
      contentContainerStyle={{ padding: 14 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.text}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
    >
      {error && <ErrorBox message={error} />}
      <Card>
        <Title>Open a port</Title>
        <Muted style={{ marginTop: 4 }}>Type the port your app runs on, like 3000, 5173 or 8000.</Muted>
        <Row style={{ marginTop: 10 }}>
          <TextInput
            style={styles.input}
            keyboardType="number-pad"
            placeholder="5173"
            placeholderTextColor={colors.muted}
            value={manual}
            onChangeText={setManual}
          />
          <Btn
            label="Open"
            kind="primary"
            onPress={() => {
              const n = parseInt(manual, 10);
              if (n > 0 && n < 65536) open(n);
            }}
          />
        </Row>
      </Card>

      {previews.length > 0 && (
        <Card>
          <Title>Open previews</Title>
          {previews.map((p) => (
            <Row key={p.port} style={{ justifyContent: 'space-between', marginTop: 8 }}>
              <Pressable onPress={() => open(p.port)} style={{ flex: 1 }}>
                <Text style={styles.link}>{p.url}</Text>
              </Pressable>
              <Btn small label="Close" onPress={() => close(p.port)} />
            </Row>
          ))}
          <Muted style={{ marginTop: 8 }}>Close a preview when you are done so the port is not left open on Tailscale.</Muted>
        </Card>
      )}

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Title>Running on your PC</Title>
          <Btn small label={showAll ? 'Likely apps' : 'Show all'} onPress={() => setShowAll((s) => !s)} />
        </Row>
        {shown.length === 0 && <Muted style={{ marginTop: 8 }}>Nothing found. Start a server first.</Muted>}
        {shown.map((p) => (
          <Pressable key={p.port} onPress={() => open(p.port)}>
            <View style={styles.port}>
              <Text style={styles.portNum}>{p.port}</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text }}>{p.program || 'unknown program'}</Text>
                <Muted>{p.addresses.join(', ')}</Muted>
              </View>
              <Text style={styles.link}>Open</Text>
            </View>
          </Pressable>
        ))}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  input: {
    flex: 1,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 16,
  },
  link: { color: colors.blue },
  port: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: 10,
    marginTop: 8,
  },
  portNum: { color: colors.text, fontSize: 18, fontWeight: '700', width: 64 },
});
