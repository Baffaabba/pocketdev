import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Btn, Card, colors, ErrorBox, Muted, Title } from '../components/ui';
import { api, Connection, parsePairText } from '../lib/api';
import { useConnection } from '../lib/connection';

export default function Connect() {
  const { save } = useConnection();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const handled = useRef(false);

  const tryConnect = async (c: Connection) => {
    setBusy(true);
    setError(null);
    try {
      const info = await api.info(c);
      await save({ ...c, name: info.pc_name || c.name });
      router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      handled.current = false;
    } finally {
      setBusy(false);
    }
  };

  const startScan = async () => {
    if (!permission?.granted) {
      const r = await requestPermission();
      if (!r.granted) {
        setError('Camera permission is needed to scan. You can type the address and token instead.');
        return;
      }
    }
    handled.current = false;
    setScanning(true);
  };

  if (scanning) {
    return (
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <CameraView
          style={{ flex: 1 }}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => {
            if (handled.current) return;
            const c = parsePairText(data);
            if (!c) return;
            handled.current = true;
            setScanning(false);
            tryConnect(c);
          }}
        />
        <View style={styles.scanBar}>
          <Text style={{ color: '#fff', marginBottom: 10 }}>Point the camera at the QR code in the PocketDev window on your PC.</Text>
          <Btn label="Cancel" onPress={() => setScanning(false)} />
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
      <ScrollView contentContainerStyle={{ padding: 14 }} keyboardShouldPersistTaps="handled">
        <Card>
          <Title>1. On your PC</Title>
          <Muted style={{ marginTop: 6 }}>
            Make sure Tailscale is on, then start PocketDev with: python -m pocketdev. It shows a QR code.
          </Muted>
          <Title style={{ marginTop: 14 }}>2. On this phone</Title>
          <Muted style={{ marginTop: 6 }}>Turn on Tailscale with the same account, then scan the code.</Muted>
          <View style={{ marginTop: 12 }}>
            <Btn label="Scan QR code" kind="primary" busy={busy} onPress={startScan} />
          </View>
        </Card>

        {error && <ErrorBox message={error} />}

        <Card>
          <Title>Or type it in</Title>
          <TextInput
            style={styles.input}
            placeholder="Address, like http://100.101.102.103:8765"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            value={url}
            onChangeText={setUrl}
          />
          <TextInput
            style={styles.input}
            placeholder="Token"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            value={token}
            onChangeText={setToken}
          />
          <View style={{ marginTop: 10 }}>
            <Btn
              label="Connect"
              busy={busy}
              disabled={!url || !token}
              onPress={() => tryConnect({ name: 'My PC', url: url.trim(), token: token.trim() })}
            />
          </View>
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  input: {
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 10,
    fontSize: 15,
  },
  scanBar: { position: 'absolute', bottom: 40, left: 20, right: 20 },
});
