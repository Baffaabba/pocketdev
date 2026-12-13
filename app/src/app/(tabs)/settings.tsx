import { router } from 'expo-router';
import React from 'react';
import { Alert, Linking, ScrollView } from 'react-native';

import { Btn, Card, Muted, Row, Title } from '../../components/ui';
import { api } from '../../lib/api';
import { useConnection } from '../../lib/connection';

export default function Settings() {
  const { conn, forget } = useConnection();

  const reload = async () => {
    if (!conn) return;
    try {
      const r = await api.reload(conn);
      Alert.alert('Done', `Read pocketdev.yaml again. ${r.projects} project(s) found.`);
    } catch (e) {
      Alert.alert('Could not reload', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 14 }}>
      <Card>
        <Title>Your PC</Title>
        <Muted style={{ marginTop: 4 }}>{conn?.name}</Muted>
        <Muted>{conn?.url}</Muted>
        <Row style={{ marginTop: 10, flexWrap: 'wrap' }}>
          <Btn label="Reload pocketdev.yaml" onPress={reload} />
          <Btn label="Pair again" onPress={() => router.push('/connect')} />
          <Btn
            label="Forget this PC"
            kind="danger"
            onPress={() =>
              Alert.alert('Forget this PC?', 'You will need to scan the QR code again.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Forget', style: 'destructive', onPress: () => forget() },
              ])
            }
          />
        </Row>
      </Card>
      <Card>
        <Title>Tips</Title>
        <Muted style={{ marginTop: 6 }}>
          Ask Claude from your phone to add a new project or command to pocketdev.yaml, then tap Reload pocketdev.yaml here.
        </Muted>
        <Muted style={{ marginTop: 6 }}>
          If the app cannot reach your PC, open the Tailscale app on your phone and check that it is connected.
        </Muted>
        <Row style={{ marginTop: 10 }}>
          <Btn label="Tailscale devices" onPress={() => Linking.openURL('https://login.tailscale.com/admin/machines')} />
        </Row>
      </Card>
    </ScrollView>
  );
}
