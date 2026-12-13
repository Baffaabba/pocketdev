import { useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router/stack';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text } from 'react-native';

import { colors, ErrorBox } from '../components/ui';
import { api } from '../lib/api';
import { useConnection } from '../lib/connection';

function lineColor(line: string): string {
  if (line.startsWith('+') && !line.startsWith('+++')) return colors.accent;
  if (line.startsWith('-') && !line.startsWith('---')) return colors.red;
  if (line.startsWith('@@')) return colors.blue;
  return colors.text;
}

export default function Diff() {
  const { project, file } = useLocalSearchParams<{ project: string; file: string }>();
  const { conn } = useConnection();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!conn || project == null || !file) return;
    api
      .diff(conn, parseInt(project, 10), file)
      .then((r) => setText(r.diff || 'No differences.'))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [conn, project, file]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 10 }}>
      <Stack.Screen options={{ title: file?.split('/').pop() || 'Change' }} />
      {error && <ErrorBox message={error} />}
      {text == null && !error && <ActivityIndicator color={colors.text} />}
      <ScrollView horizontal>
        <Text selectable>
          {(text ?? '').split('\n').map((line, i) => (
            <Text key={i} style={{ color: lineColor(line), fontFamily: 'monospace', fontSize: 12 }}>
              {line + '\n'}
            </Text>
          ))}
        </Text>
      </ScrollView>
    </ScrollView>
  );
}
