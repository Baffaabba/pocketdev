import { router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Btn, colors, Dot, Muted, Row, stateColor, stateLabel } from '../../components/ui';
import { api, Job, LogLine, streamUrl } from '../../lib/api';
import { useConnection } from '../../lib/connection';

const MAX = 3000;

export default function JobLogs() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const { conn } = useConnection();
  const [job, setJob] = useState<Job | null>(null);
  const [lines, setLines] = useState<LogLine[]>([]);
  const [live, setLive] = useState(false);
  const [follow, setFollow] = useState(true);
  const lastSeq = useRef(0);
  const list = useRef<FlatList<LogLine>>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const closed = useRef(false);

  const connect = useCallback(() => {
    if (!conn || !id) return;
    const ws = new WebSocket(streamUrl(conn, id, lastSeq.current));
    wsRef.current = ws;
    ws.onopen = () => setLive(true);
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.job) setJob(msg.job);
        if (msg.type === 'lines' && msg.lines.length) {
          const fresh: LogLine[] = msg.lines.filter((l: LogLine) => l.seq > lastSeq.current);
          if (fresh.length) {
            lastSeq.current = fresh[fresh.length - 1].seq;
            setLines((old) => old.concat(fresh).slice(-MAX));
          }
        }
      } catch {}
    };
    ws.onclose = () => {
      setLive(false);
      if (!closed.current) setTimeout(connect, 2000);
    };
    ws.onerror = () => ws.close();
  }, [conn, id]);

  useEffect(() => {
    closed.current = false;
    connect();
    return () => {
      closed.current = true;
      wsRef.current?.close();
    };
  }, [connect]);

  useEffect(() => {
    if (follow && lines.length) setTimeout(() => list.current?.scrollToEnd({ animated: false }), 50);
  }, [lines, follow]);

  const act = async (action: 'start' | 'stop' | 'restart' | 'clear') => {
    if (!conn || !id) return;
    try {
      const j = await api.job(conn, id, action);
      setJob(j);
      if (action === 'clear') setLines([]);
    } catch (e) {
      Alert.alert('Could not do that', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ title: name || job?.name || 'Logs' }} />
      <View style={styles.bar}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Row>
            <Dot color={job ? stateColor[job.state] : colors.muted} />
            <Text style={{ color: colors.text }}>{job ? stateLabel[job.state] : '...'}</Text>
            {job?.exit_code != null && <Muted>(code {job.exit_code})</Muted>}
          </Row>
          <Muted>{live ? 'Live' : 'Reconnecting...'}</Muted>
        </Row>
        {job && <Muted numberOfLines={1} style={{ marginTop: 4 }}>$ {job.cmd}</Muted>}
        <Row style={{ marginTop: 8, flexWrap: 'wrap' }}>
          {job?.state === 'running' ? (
            <>
              <Btn small kind="danger" label="Stop" onPress={() => act('stop')} />
              {job.kind === 'service' && <Btn small label="Restart" onPress={() => act('restart')} />}
            </>
          ) : (
            <Btn small kind="primary" label={job?.kind === 'task' ? 'Run' : 'Start'} onPress={() => act('start')} />
          )}
          <Btn small label="Clear" onPress={() => act('clear')} />
          <Btn small label={follow ? 'Pause scroll' : 'Follow'} onPress={() => setFollow((f) => !f)} />
          {job?.port && job.state === 'running' && (
            <Btn small label="Preview" onPress={() => router.push({ pathname: '/web', params: { port: String(job.port) } })} />
          )}
        </Row>
        {job && job.urls.length > 0 && (
          <View style={{ marginTop: 6 }}>
            {job.urls.slice(-3).map((u) => (
              <Pressable key={u} onPress={() => Linking.openURL(u)}>
                <Text style={styles.link} numberOfLines={1}>
                  {u}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
      <FlatList
        ref={list}
        data={lines}
        keyExtractor={(l) => String(l.seq)}
        contentContainerStyle={{ padding: 10 }}
        onScrollBeginDrag={() => setFollow(false)}
        renderItem={({ item }) => (
          <Text selectable style={[styles.line, item.stream === 'sys' && { color: colors.amber }]}>
            {item.text}
          </Text>
        )}
        ListEmptyComponent={<Muted>No output yet.</Muted>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { padding: 12, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card },
  line: { color: colors.text, fontFamily: 'monospace', fontSize: 12, lineHeight: 17 },
  link: { color: colors.blue, marginTop: 2 },
});
