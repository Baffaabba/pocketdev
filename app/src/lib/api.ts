// Talks to the PocketDev companion running on the PC.

export type Connection = { name: string; url: string; token: string };

export type JobState = 'stopped' | 'running' | 'exited' | 'failed';

export type Job = {
  id: string;
  name: string;
  kind: 'service' | 'task';
  cmd: string;
  port: number | null;
  state: JobState;
  pid: number | null;
  started_at: number | null;
  ended_at: number | null;
  exit_code: number | null;
  urls: string[];
  last_line: string;
};

export type Project = { index: number; name: string; path: string; jobs: Job[] };

export type Info = {
  pc_name: string;
  hostname: string;
  os: string;
  uptime_s: number;
  cpu_percent: number;
  ram_percent: number;
  battery: { percent: number; plugged: boolean } | null;
  version: string;
  tailscale_ip: string | null;
  keep_awake: boolean;
  keep_awake_supported: boolean;
  vscode_tunnel_url: string | null;
  has_code_cli: boolean;
};

export type LogLine = { seq: number; t: number; text: string; stream: 'out' | 'sys' };

export type PortInfo = { port: number; addresses: string[]; pid: number | null; program: string | null };

export type GitStatus =
  | { ok: false; message: string }
  | {
      ok: true;
      branch: string;
      files: { status: string; path: string }[];
      commits: { hash: string; subject: string; when: string }[];
      diff_stat: string;
    };

export type PreviewResult = { url: string | null; mode: 'forward' | 'direct' | 'none'; message?: string };

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function base(url: string): string {
  return url.replace(/\/+$/, '');
}

export async function call<T>(
  conn: Connection,
  path: string,
  method: 'GET' | 'POST' | 'DELETE' = 'GET',
  body?: unknown,
  timeoutMs = 10000,
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(base(conn.url) + path, {
      method,
      headers: {
        Authorization: `Bearer ${conn.token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch {
    throw new ApiError(
      "Can't reach your PC. Check that PocketDev is running there and Tailscale is on in both places.",
      0,
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let detail = `Error ${res.status}`;
    try {
      const j = await res.json();
      if (j && typeof j.detail === 'string') detail = j.detail;
    } catch {}
    if (res.status === 401) detail = 'The token is wrong. Pair the phone again.';
    throw new ApiError(detail, res.status);
  }
  return (await res.json()) as T;
}

export const api = {
  info: (c: Connection) => call<Info>(c, '/api/info'),
  projects: (c: Connection) => call<Project[]>(c, '/api/projects'),
  job: (c: Connection, id: string, action: 'start' | 'stop' | 'restart' | 'clear') =>
    call<Job>(c, `/api/jobs/${encodeURIComponent(id)}/${action}`, 'POST', undefined, 20000),
  logs: (c: Connection, id: string, after = 0) =>
    call<{ job: Job; lines: LogLine[] }>(c, `/api/jobs/${encodeURIComponent(id)}/logs?after=${after}`),
  keepAwake: (c: Connection, on: boolean) =>
    call<{ keep_awake: boolean; supported: boolean }>(c, '/api/keep-awake', 'POST', { on }),
  ports: (c: Connection) =>
    call<{ ports: PortInfo[]; previews: { port: number; url: string }[] }>(c, '/api/ports'),
  openPreview: (c: Connection, port: number) => call<PreviewResult>(c, `/api/preview/${port}`, 'POST'),
  closePreview: (c: Connection, port: number) => call<{ closed: boolean }>(c, `/api/preview/${port}`, 'DELETE'),
  git: (c: Connection, project: number) => call<GitStatus>(c, `/api/projects/${project}/git`),
  diff: (c: Connection, project: number, file: string) =>
    call<{ file: string; diff: string }>(c, `/api/projects/${project}/diff?file=${encodeURIComponent(file)}`),
  openVscode: (c: Connection, project: number) =>
    call<{ opened: string }>(c, `/api/projects/${project}/open-vscode`, 'POST'),
  reload: (c: Connection) => call<{ projects: number }>(c, '/api/reload', 'POST'),
};

export function streamUrl(conn: Connection, jobId: string, after: number): string {
  const ws = base(conn.url).replace(/^http/, 'ws');
  return `${ws}/api/jobs/${encodeURIComponent(jobId)}/stream?token=${encodeURIComponent(conn.token)}&after=${after}`;
}

// Reads the text inside the QR code that "python -m pocketdev" prints.
export function parsePairText(text: string): Connection | null {
  const t = text.trim();
  if (!t.startsWith('pocketdev://pair')) return null;
  const q = t.split('?')[1] ?? '';
  const params: Record<string, string> = {};
  for (const part of q.split('&')) {
    const [k, v = ''] = part.split('=');
    if (k) params[k] = decodeURIComponent(v.replace(/\+/g, ' '));
  }
  if (!params.url || !params.token) return null;
  return { name: params.name || 'My PC', url: params.url, token: params.token };
}

export function ago(seconds: number): string {
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  return `${Math.floor(seconds / 86400)}d ${Math.floor((seconds % 86400) / 3600)}h`;
}
