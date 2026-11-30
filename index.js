/**
 * Host half of the Handoff Card sidebar plugin.
 *
 * Route:
 *   POST /api/__handoff/generate   { sessionId? }  -> regenerate HANDOFF.md, return summary
 *   GET  /api/__handoff/status                     -> does HANDOFF.md exist + stats
 *
 * The generator decodes DSH's zstd session logs (native zstd in the Host),
 * extracts project progress, and writes <workspace>/HANDOFF.md. The Client
 * panel offers one click plus the "new session first message" to copy.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';

const SESSIONS_ROOT = path.join(os.homedir(), '.dsh', 'sessions');
const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const json = (payload, status = 200) => new Response(JSON.stringify(payload), { status, headers: jsonHeaders });

// ---------- locate session logs ----------
function workspaceDirName(ws) {
  return '--' + String(ws).replace(/[\\/:]/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '') + '--';
}
function findSessionFiles(root, ws) {
  const files = [];
  const walk = (d, depth) => {
    if (depth > 5) return;
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
    for (const e of ents) {
      if (e.isDirectory()) walk(path.join(d, e.name), depth + 1);
      else if (e.name === 'session.v4.jsonl.zstd') files.push(path.join(d, e.name));
    }
  };
  walk(root, 0);
  if (ws) {
    const want = workspaceDirName(ws);
    const scoped = files.filter(f => f.includes(want));
    if (scoped.length) return scoped;
  }
  return files;
}
function newest(files) {
  return files.slice().sort((a, b) => {
    try { return fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs; } catch (_) { return 0; }
  })[0];
}

// Read just enough of a session log to get its id + title (cheap, bounded).
function readMeta(file) {
  const buf = fs.readFileSync(file);
  let text = '';
  for (let i = 0; i <= buf.length - 4 && text.length < 300000; i++) {
    if (buf[i] === MAGIC[0] && buf[i + 1] === MAGIC[1] && buf[i + 2] === MAGIC[2] && buf[i + 3] === MAGIC[3]) {
      try { text += zlib.zstdDecompressSync(buf.subarray(i)).toString('utf8'); } catch (_) {}
    }
  }
  let id = '', title = '', createdAt = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch (_) { continue; }
    if (e.type === 'session' && e.id) { id = e.id; createdAt = e.createdAt; }
    if (e.type === 'session/title' && e.data && e.data.title) title = e.data.title;
  }
  const st = (() => { try { return fs.statSync(file); } catch (_) { return null; } })();
  return {
    id: id || path.basename(path.dirname(file)),
    title: title || (id ? id.replace(/^session-/, '') : '会话'),
    createdAt,
    mtime: st ? st.mtime.toISOString() : null,
    bytes: st ? st.size : 0,
  };
}
function listSessions(ws) {
  return findSessionFiles(SESSIONS_ROOT, ws)
    .map(f => readMeta(f))
    .sort((a, b) => String(b.mtime || '').localeCompare(String(a.mtime || '')))
    .slice(0, 80);
}

// ---------- decode multi-frame zstd ----------
function decodeZstd(file) {
  const buf = fs.readFileSync(file);
  let out = '';
  for (let i = 0; i <= buf.length - 4; i++) {
    if (buf[i] === MAGIC[0] && buf[i + 1] === MAGIC[1] && buf[i + 2] === MAGIC[2] && buf[i + 3] === MAGIC[3]) {
      try { out += zlib.zstdDecompressSync(buf.subarray(i)).toString('utf8'); } catch (_) {}
    }
  }
  return out;
}

// ---------- extraction helpers ----------
function textOf(content) {
  if (Array.isArray(content)) {
    const t = content.find(c => c && c.type === 'text');
    return t ? t.text : '';
  }
  if (typeof content === 'string') return content;
  if (content && typeof content === 'object') return content.text || '';
  return '';
}
const IGNORE_PREFIX = [
  '<system-reminder>', 'Time sampled while preparing', '[model changed:',
  'Background subagent', 'The user changed the approval policy',
  'Agent agent-', 'Assistant sent a message',
];
const isRealUser = t => t && !IGNORE_PREFIX.some(p => t.startsWith(p));
const ts = t => t ? new Date(t).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '';
const parseArgs = s => { try { return JSON.parse(s); } catch (_) { return {}; } };
const shortPath = (p, ws) => {
  const norm = s => String(s).replace(/\//g, '\\');
  return norm(p).replace(norm(ws), '.').replace(/\\/g, '/');
};

function extract(events, ws) {
  const head = events.find(e => e.type === 'session');
  const usersAll = events.filter(e => e.type === 'user/message');
  const users = usersAll
    .map(e => ({ seq: e.seq, time: e.time, text: textOf(e.data && e.data.content) }))
    .filter(u => isRealUser(u.text));

  let todos = [];
  for (const e of events) if (e.type === 'todo/write' && e.data && Array.isArray(e.data.todos)) todos = e.data.todos;

  const files = new Map();
  for (const e of events) {
    if (e.type === 'tool/call' && e.data && ['write', 'edit'].includes(e.data.name)) {
      const a = parseArgs(e.data.arguments);
      if (a.file_path) files.set(a.file_path, { op: e.data.name, seq: e.seq });
    }
  }

  const lastCtx = [...events].reverse().find(e => e.type === 'request/context' && e.data && e.data.model);
  const currentModel = lastCtx ? `${lastCtx.data.provider || '?'}/${lastCtx.data.model}` : '未知';

  let switches = 0, prev = '';
  let inT = 0, outT = 0, crT = 0, steps = 0;
  for (const e of events) {
    if (e.type === 'model/selection' && e.data && e.data.model) {
      const k = `${e.data.provider || '?'}/${e.data.model}`;
      if (k !== prev) { switches++; prev = k; }
    }
    if (e.type === 'assistant/message' && e.data && e.data.usage) {
      const u = e.data.usage;
      inT += u.inputTokens || 0; outT += u.outputTokens || 0; crT += u.cacheReadTokens || 0; steps++;
    }
  }
  const titleEv = events.find(e => e.type === 'session/title');
  const lastTime = events.length ? events[events.length - 1].time : null;

  return {
    id: head && head.id,
    title: titleEv && titleEv.data && titleEv.data.title,
    currentModel, users, todos, files, lastTime,
    stats: { userMsgs: users.length, steps, inT, outT, crT, switches },
  };
}

function render(info, ws) {
  const done = info.todos.filter(t => t.status === 'completed');
  const pending = info.todos.filter(t => t.status !== 'completed');
  const recent = info.users.slice(-8);
  const files = [...info.files.entries()].sort((a, b) => b[1].seq - a[1].seq).slice(0, 30);
  const L = [];
  L.push('# 项目交接卡（自动生成）', '');
  L.push(`> 来源会话：\`${info.id}\` ｜ 生成：${ts(Date.now())}`);
  L.push(`> 当前模型：\`${info.currentModel}\` ｜ 会话最后活动：${ts(info.lastTime)}`, '');
  L.push('## 项目 / 当前任务');
  L.push(info.title || '（会话标题缺失，见下方最近诉求）', '');
  L.push('## 待办（新会话从这里继续）');
  if (pending.length) pending.forEach(t => L.push(`- [ ] ${t.content}`));
  else L.push('- （无未完成 todo，按下方「最近诉求」继续）');
  L.push('');
  if (done.length) {
    L.push('## 已完成');
    done.forEach(t => L.push(`- [x] ${t.content}`));
    L.push('');
  }
  L.push('## 最近的用户诉求（按时间）');
  recent.forEach(u => L.push(`- **${ts(u.time)}**：${String(u.text).replace(/\n/g, ' ').slice(0, 240)}`));
  L.push('');
  L.push('## 主要改动文件（最近）');
  files.forEach(([p, m]) => L.push(`- \`${shortPath(p, ws)}\`（${m.op}）`));
  L.push('');
  L.push('## 会话成本概况');
  L.push(`- 真实用户消息 ${info.stats.userMsgs} 条，模型步骤 ${info.stats.steps} 个，模型切换 ${info.stats.switches} 次`);
  L.push(`- 累计输入 ${info.stats.inT.toLocaleString()} token，输出 ${info.stats.outT.toLocaleString()}，缓存读取 ${info.stats.crT.toLocaleString()}`);
  L.push('');
  L.push('## 新会话使用说明');
  L.push('1. 开新会话后第一条消息写：`read HANDOFF.md，然后从「待办/最近诉求」继续，不要重述历史。`');
  L.push('2. 把本文件作为唯一背景源；需要细节再用工具读具体文件。');
  L.push('3. 新会话内锁定一个模型，不要中途切换；切模型请再开新会话。');
  L.push('4. 阶段结束时回到侧边栏点一次「生成交接卡」刷新本文件。');
  return L.join('\n');
}

function generate(ws, sessionId) {
  const files = findSessionFiles(SESSIONS_ROOT, ws);
  if (!files.length) throw new Error('未找到会话日志目录：' + SESSIONS_ROOT);
  let file;
  if (sessionId) {
    file = files.find(f => f.includes(sessionId));
    if (!file) throw new Error('找不到指定会话：' + sessionId);
  } else {
    file = newest(files);
    if (!file) throw new Error('没有可用的会话日志');
  }
  const text = decodeZstd(file);
  if (!text.trim()) throw new Error('会话日志解码为空（Host 缺少 zstd 支持）');
  const events = text.split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
  const info = extract(events, ws);
  const outFile = path.join(ws, 'HANDOFF.md');
  fs.writeFileSync(outFile, render(info, ws), 'utf8');
  return {
    ok: true,
    file: outFile,
    sessionId: info.id,
    title: info.title || '',
    userMsgs: info.stats.userMsgs,
    pending: info.todos.filter(t => t.status !== 'completed').length,
    changedFiles: info.files.size,
    currentModel: info.currentModel,
    bytes: fs.statSync(outFile).size,
  };
}

// ---------- apply ----------
export function apply(ctx, config) {
  const ws = config && config.workspace ? config.workspace : process.cwd();

  ctx.inject(['connection'], scope => {
    scope.effect(() => {
      const off = scope.connection.fetch.register({
        path: '/api/__handoff/generate', methods: ['POST'], requestBody: 'buffered',
        async fetch(request) {
          try {
            let body = {};
            try { body = await request.json(); } catch (_) {}
            const result = generate(ws, body && body.sessionId ? String(body.sessionId) : '');
            return json(result);
          } catch (e) {
            return json({ ok: false, error: e && e.message ? e.message : String(e) }, 500);
          }
        },
      });
      const off2 = scope.connection.fetch.register({
        path: '/api/__handoff/status', methods: ['GET'], requestBody: 'buffered',
        async fetch() {
          const f = path.join(ws, 'HANDOFF.md');
          try {
            const st = fs.statSync(f);
            return json({ exists: true, file: f, bytes: st.size, mtime: st.mtime.toISOString() });
          } catch (_) {
            return json({ exists: false, file: f });
          }
        },
      });
      const off3 = scope.connection.fetch.register({
        path: '/api/__handoff/sessions', methods: ['GET'], requestBody: 'buffered',
        async fetch() {
          try { return json({ ok: true, sessions: listSessions(ws) }); }
          catch (e) { return json({ ok: false, error: e && e.message ? e.message : String(e) }, 500); }
        },
      });
      return () => {
        for (const off of [off, off2, off3]) { try { off && off(); } catch (_) {} }
      };
    });
  });
}
