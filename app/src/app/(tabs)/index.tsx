import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Btn, Card, colors, Dot, ErrorBox, Muted, Row, stateColor, stateLabel, Title } from '../../components/ui';
import { ago, api, ApiError, Info, Job, Project } from '../../lib/api';
import { useConnection } from '../../lib/connection';

export default function Home() {
  const { conn } = useConnection();
  const [info, setInfo] = useState<Info | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    if (!conn) return;
    try {
      const [i, p] = await Promise.all([api.info(conn), api.projects(conn)]);
      setInfo(i);
      setProjects(p);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }, [conn]);

  useFocusEffect(
    useCallback(() => {
      load();
      timer.current = setInterval(load, 3000);
      return () => {
        if (timer.current) clearInterval(timer.current);
      };
    }, [load]),
  );

  const act = async (job: Job, action: 'start' | 'stop' | 'restart') => {
    if (!conn) return;
    setBusy(job.id + action);
    try {
      await api.job(conn, job.id, action);
      await load();
    } catch (e) {
      Alert.alert('Could not do that', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const openVscode = async (p: Project) => {
    if (!conn) return;
    try {
      await api.openVscode(conn, p.index);
      Alert.alert('Opened', `VS Code is opening ${p.name} on your PC.`);
    } catch (e) {
      Alert.alert('Could not open VS Code', e instanceof Error ? e.message : String(e));
    }
  };

  const toggleAwake = async (on: boolean) => {
    if (!conn) return;
    try {
      const r = await api.keepAwake(conn, on);
      setInfo((i) => (i ? { ...i, keep_awake: r.keep_awake } : i));
    } catch (e) {
      Alert.alert('Could not change it', e instanceof Error ? e.message : String(e));
    }
  };

  const claudeLinks = projects.flatMap((p) => p.jobs.flatMap((j) => j.urls)).filter((u) => u.includes('claude.ai'));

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

      {info && (
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Row>
              <Dot color={colors.accent} />
              <Title>{info.pc_name}</Title>
            </Row>
            <Muted>up {ago(info.uptime_s)}</Muted>
          </Row>
          <Muted style={{ marginTop: 6 }}>
            CPU {Math.round(info.cpu_percent)}%  ·  RAM {Math.round(info.ram_percent)}%
            {info.battery ? `  ·  Battery ${info.battery.percent}%${info.battery.plugged ? ' (charging)' : ''}` : ''}
          </Muted>
          {info.keep_awake_supported && (
            <Row style={{ justifyContent: 'space-between', marginTop: 10 }}>
              <Text style={styles.label}>Keep PC awake</Text>
              <Switch value={info.keep_awake} onValueChange={toggleAwake} />
            </Row>
          )}
        </Card>
      )}

      <Card>
        <Title>Code with Claude</Title>
        <Muted style={{ marginTop: 4 }}>
          Your Claude sessions from VS Code show up in the Claude app when Remote Control is on.
        </Muted>
        <Row style={{ marginTop: 10, flexWrap: 'wrap' }}>
          <Btn label="Open Claude app" kind="primary" onPress={() => Linking.openURL('https://claude.ai/code')} />
          {info?.vscode_tunnel_url && (
            <Btn label="VS Code in browser" onPress={() => Linking.openURL(info.vscode_tunnel_url as string)} />
          )}
        </Row>
        {claudeLinks.length > 0 && (
          <View style={{ marginTop: 10 }}>
            <Muted>Session links seen in your logs:</Muted>
            {claudeLinks.slice(-3).map((u) => (
              <Pressable key={u} onPress={() => Linking.openURL(u)}>
                <Text style={styles.link} numberOfLines={1}>
                  {u}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </Card>

      {projects.length === 0 && !error && (
        <Card>
          <Muted>No projects yet. Add them to pocketdev.yaml on your PC, then pull down here to refresh.</Muted>
        </Card>
      )}

      {projects.map((p) => (
        <Card key={p.index}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Title>{p.name}</Title>
              <Muted numberOfLines={1}>{p.path}</Muted>
            </View>
            {info?.has_code_cli && <Btn small label="Open in VS Code" onPress={() => openVscode(p)} />}
          </Row>
          {p.jobs.map((j) => (
            <Pressable key={j.id} onPress={() => router.push({ pathname: '/job/[id]', params: { id: j.id, name: j.name } })}>
              <View style={styles.job}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Row style={{ flex: 1 }}>
                    <Dot color={stateColor[j.state]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.label}>
                        {j.name}
                        {j.kind === 'task' ? '  (task)' : ''}
                      </Text>
                      <Muted numberOfLines={1}>
                        {stateLabel[j.state]}
                        {j.port ? ` · port ${j.port}` : ''}
                        {j.last_line ? ` · ${j.last_line}` : ''}
                      </Muted>
                    </View>
                  </Row>
                </Row>
                <Row style={{ marginTop: 8 }}>
                  {j.state === 'running' ? (
                    <>
                      <Btn small label="Stop" kind="danger" busy={busy === j.id + 'stop'} onPress={() => act(j, 'stop')} />
                      {j.kind === 'service' && (
                        <Btn small label="Restart" busy={busy === j.id + 'restart'} onPress={() => act(j, 'restart')} />
                      )}
                    </>
                  ) : (
                    <Btn
                      small
                      kind="primary"
                      label={j.kind === 'task' ? 'Run' : 'Start'}
                      busy={busy === j.id + 'start'}
                      onPress={() => act(j, 'start')}
                    />
                  )}
                  {j.port && j.state === 'running' && (
                    <Btn small label="Preview" onPress={() => router.push({ pathname: '/web', params: { port: String(j.port) } })} />
                  )}
                </Row>
              </View>
            </Pressable>
          ))}
        </Card>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  label: { color: colors.text, fontSize: 15, fontWeight: '500' },
  link: { color: colors.blue, marginTop: 4 },
  job: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, marginTop: 10 },
});
