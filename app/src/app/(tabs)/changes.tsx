import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card, colors, ErrorBox, Muted, Row, Title } from '../../components/ui';
import { api, ApiError, GitStatus, Project } from '../../lib/api';
import { useConnection } from '../../lib/connection';

const statusColor = (s: string) =>
  s.includes('D') ? colors.red : s.includes('A') || s === '??' || s === '?' ? colors.accent : colors.amber;

export default function Changes() {
  const { conn } = useConnection();
  const [projects, setProjects] = useState<Project[]>([]);
  const [git, setGit] = useState<Record<number, GitStatus>>({});
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!conn) return;
    try {
      const ps = await api.projects(conn);
      setProjects(ps);
      const results = await Promise.all(ps.map((p) => api.git(conn, p.index)));
      const map: Record<number, GitStatus> = {};
      ps.forEach((p, i) => (map[p.index] = results[i]));
      setGit(map);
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
      <Muted style={{ marginBottom: 10 }}>See what changed in each project, for example after Claude edits your code.</Muted>
      {projects.map((p) => {
        const g = git[p.index];
        return (
          <Card key={p.index}>
            <Title>{p.name}</Title>
            {!g && <Muted>Loading...</Muted>}
            {g && !g.ok && <Muted style={{ marginTop: 4 }}>{g.message}</Muted>}
            {g && g.ok && (
              <View>
                <Muted style={{ marginTop: 2 }}>Branch: {g.branch || 'none'}</Muted>
                <Text style={styles.section}>
                  {g.files.length === 0 ? 'No changes' : `${g.files.length} changed file${g.files.length === 1 ? '' : 's'}`}
                </Text>
                {g.files.map((f) => (
                  <Pressable
                    key={f.path}
                    onPress={() =>
                      router.push({ pathname: '/diff', params: { project: String(p.index), file: f.path } })
                    }
                  >
                    <Row style={styles.file}>
                      <Text style={[styles.badge, { color: statusColor(f.status) }]}>{f.status}</Text>
                      <Text style={styles.path} numberOfLines={1}>
                        {f.path}
                      </Text>
                    </Row>
                  </Pressable>
                ))}
                {g.commits.length > 0 && <Text style={styles.section}>Recent commits</Text>}
                {g.commits.map((c) => (
                  <Muted key={c.hash} numberOfLines={1} style={{ marginTop: 3 }}>
                    {c.hash}  {c.subject}  ({c.when})
                  </Muted>
                ))}
              </View>
            )}
          </Card>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  section: { color: colors.text, fontWeight: '600', marginTop: 12, marginBottom: 4 },
  file: { paddingVertical: 6 },
  badge: { fontFamily: 'monospace', width: 28, fontWeight: '700' },
  path: { color: colors.blue, flex: 1, fontFamily: 'monospace', fontSize: 13 },
});
