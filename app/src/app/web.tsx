import { useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, View } from 'react-native';
import { WebView as RNWebView, WebViewNavigation, WebViewProps } from 'react-native-webview';

type Handle = { goBack(): void; reload(): void };
// The library's class types collapse to "never" with this TypeScript version, so use a plain type.
const WebView = RNWebView as unknown as React.ComponentType<WebViewProps & { ref?: React.Ref<Handle> }>;

import { Btn, colors, ErrorBox, Muted, Row } from '../components/ui';
import { api } from '../lib/api';
import { useConnection } from '../lib/connection';

export default function Web() {
  const { port } = useLocalSearchParams<{ port: string }>();
  const { conn } = useConnection();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState('');
  const view = useRef<Handle>(null);

  useEffect(() => {
    if (!conn || !port) return;
    api
      .openPreview(conn, parseInt(port, 10))
      .then((r) => {
        if (r.url) {
          setUrl(r.url);
          setCurrent(r.url);
        } else setError(r.message || 'Could not open this port.');
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [conn, port]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ title: `Port ${port}` }} />
      <View style={styles.bar}>
        <Muted numberOfLines={1} style={{ flex: 1 }}>
          {current || 'Opening...'}
        </Muted>
        <Row>
          <Btn small label="Back" onPress={() => view.current?.goBack()} />
          <Btn small label="Reload" onPress={() => view.current?.reload()} />
          <Btn small label="Browser" disabled={!current} onPress={() => Linking.openURL(current)} />
        </Row>
      </View>
      {error && (
        <View style={{ padding: 14 }}>
          <ErrorBox message={error} />
        </View>
      )}
      {url ? (
        <WebView
          ref={view}
          source={{ uri: url }}
          style={{ flex: 1, backgroundColor: '#fff' }}
          onNavigationStateChange={(s: WebViewNavigation) => setCurrent(s.url)}
          javaScriptEnabled
          domStorageEnabled
          startInLoadingState
          renderLoading={() => <ActivityIndicator style={StyleSheet.absoluteFill} color={colors.text} />}
          renderError={(_: string | undefined, code: number, desc: string) => (
            <View style={{ padding: 20 }}>
              <Text style={{ color: colors.red }}>
                Could not load the page ({code}). Is the server running on port {port}? {desc}
              </Text>
            </View>
          )}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    padding: 8,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.card,
  },
});
