/* Handoff Card sidebar panel: one-click HANDOFF.md generator. */
window.__ModuleLoader__.load({
  id: '@interrice/handoff-card',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = '@interrice/handoff-card';
    let translate = key => ({
      panel: '交接卡',
      title: '项目交接卡',
      subtitle: '一键生成 HANDOFF.md，新会话读它即可继续，无需重述历史',
      chooseSession: '选择会话（可打开昨天的会话后在此选它）',
      latest: '最近修改的会话',
      generate: '生成交接卡',
      generating: '生成中…',
      copyPath: '复制文件路径',
      pathCopied: '路径已复制',
      firstMsg: '新会话第一句话',
      copy: '复制',
      copied: '已复制',
      tip: '阶段结束时点一次生成；换模型请先开新会话。缓存冷时一步可吃掉几百积分。',
      noFile: '还没有 HANDOFF.md，点上面按钮生成一次。',
      exists: '已生成',
      status: '状态',
    }[key] || key);

    const FIRST_MSG = 'read HANDOFF.md，然后从「待办/最近诉求」继续，不要重述历史。';

    const CSS = `
.hc-wrap{--hc-bg:var(--dsw-alias-bg-body,#fff);--hc-panel:var(--dsw-alias-bg-elevated,#fff);--hc-text:var(--dsw-alias-fg-default,#1f2937);--hc-muted:var(--dsw-alias-fg-muted,#6b7280);--hc-border:var(--dsw-alias-border-default,#e3e8f0);--hc-accent:var(--dsw-alias-accent-primary,#2563eb);--hc-soft:var(--dsw-alias-bg-subtle,#f6f8fb);
box-sizing:border-box;height:100%;overflow:auto;padding:24px 26px;background:var(--hc-bg);color:var(--hc-text);font-family:var(--dsw-alias-font-body,system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif);font-size:14px;line-height:1.6}
.hc-wrap *{box-sizing:border-box}
.hc-card{max-width:720px;margin:0 auto}
.hc-h1{font-size:20px;font-weight:700;margin:0 0 6px}
.hc-sub{color:var(--hc-muted);font-size:13px;margin:0 0 20px}
.hc-btn{border:1px solid var(--hc-accent);background:var(--hc-accent);color:#fff;border-radius:8px;padding:9px 16px;font-size:14px;font-weight:600;cursor:pointer}
.hc-btn:disabled{opacity:.6;cursor:default}
.hc-btn.ghost{background:transparent;color:var(--hc-accent)}
.hc-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:18px}
.hc-box{background:var(--hc-panel);border:1px solid var(--hc-border);border-radius:10px;padding:16px 18px;margin-bottom:16px}
.hc-k{font-size:12px;color:var(--hc-muted);margin-bottom:6px}
.hc-code{font-family:var(--dsw-alias-font-mono,ui-monospace,Consolas,monospace);font-size:12.5px;background:var(--hc-soft);border:1px solid var(--hc-border);border-radius:8px;padding:12px;white-space:pre-wrap;word-break:break-all;margin:0 0 10px}
.hc-tip{color:var(--hc-muted);font-size:12.5px}
.hc-status{font-size:12px;color:var(--hc-muted)}
.hc-status b{color:var(--hc-text)}
.hc-msg{font-size:13px;padding:10px 12px;border-radius:8px;margin-bottom:14px}
.hc-msg.ok{background:var(--hc-soft);color:var(--hc-accent)}
.hc-msg.err{background:rgba(220,38,38,.08);color:#dc2626}
`;

    function Panel() {
      const [busy, setBusy] = React.useState(false);
      const [msg, setMsg] = React.useState(null);
      const [result, setResult] = React.useState(null);
      const [status, setStatus] = React.useState(null);
      const [copied, setCopied] = React.useState(false);
      const [pathCopied, setPathCopied] = React.useState(false);
      const [sessions, setSessions] = React.useState([]);
      const [selected, setSelected] = React.useState('');

      const loadStatus = React.useCallback(async () => {
        try {
          const r = await fetch('/api/__handoff/status', { cache: 'no-store' });
          setStatus(await r.json());
        } catch (_) {}
      }, []);
      const loadSessions = React.useCallback(async () => {
        try {
          const r = await fetch('/api/__handoff/sessions', { cache: 'no-store' });
          const j = await r.json();
          if (j && j.ok && Array.isArray(j.sessions)) {
            setSessions(j.sessions);
            setSelected(cur => cur || (j.sessions[0] && j.sessions[0].id) || '');
          }
        } catch (_) {}
      }, []);
      React.useEffect(() => { loadStatus(); loadSessions(); }, [loadStatus, loadSessions]);

      const generate = async () => {
        setBusy(true); setMsg(null); setResult(null);
        try {
          const r = await fetch('/api/__handoff/generate', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: selected }),
          });
          const j = await r.json();
          if (!r.ok || !j.ok) throw new Error(j.error || ('HTTP ' + r.status));
          setResult(j);
          setMsg({ kind: 'ok', text: `${translate('exists')}：${j.title || j.sessionId}（${j.userMsgs} 条消息，${j.pending} 项待办，${j.changedFiles} 个改动文件）` });
          loadStatus();
        } catch (e) {
          setMsg({ kind: 'err', text: (e && e.message ? e.message : String(e)) });
        } finally {
          setBusy(false);
        }
      };

      const writeClipboard = async text => {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
          else {
            const ta = document.createElement('textarea');
            ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
          }
          return true;
        } catch (_) { return false; }
      };
      const copy = async () => {
        if (await writeClipboard(FIRST_MSG)) { setCopied(true); setTimeout(() => setCopied(false), 1800); }
      };
      const copyPath = async () => {
        if (status && status.file && await writeClipboard(status.file)) {
          setPathCopied(true); setTimeout(() => setPathCopied(false), 1800);
        }
      };

      return h('div', { className: 'hc-wrap' },
        h('style', {}, CSS),
        h('div', { className: 'hc-card' },
          h('h1', { className: 'hc-h1' }, translate('title')),
          h('p', { className: 'hc-sub' }, translate('subtitle')),
          msg ? h('div', { className: 'hc-msg ' + (msg.kind === 'ok' ? 'ok' : 'err') }, msg.text) : null,
          h('div', { className: 'hc-box', style: { marginBottom: '14px' } },
            h('div', { className: 'hc-k' }, translate('chooseSession')),
            h('select', {
              value: selected,
              onChange: e => setSelected(e.target.value),
              style: { width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--hc-border)', background: 'var(--hc-panel)', color: 'var(--hc-text)' },
            },
              h('option', { value: '' }, translate('latest')),
              ...sessions.map(s => h('option', { key: s.id, value: s.id },
                `${s.title} · ${s.mtime ? new Date(s.mtime).toLocaleString() : ''}`))
            )
          ),
          h('div', { className: 'hc-row' },
            h('button', { className: 'hc-btn', disabled: busy, onClick: generate }, busy ? translate('generating') : translate('generate')),
            status && status.exists ? h('button', { className: 'hc-btn ghost', onClick: copyPath }, pathCopied ? translate('pathCopied') : translate('copyPath')) : null
          ),
          h('div', { className: 'hc-status' }, status && status.exists
            ? `${translate('exists')} · ${status.bytes} bytes · ${new Date(status.mtime).toLocaleString()}`
            : translate('noFile')),
          h('div', { className: 'hc-box', style: { marginTop: '18px' } },
            h('div', { className: 'hc-k' }, translate('firstMsg')),
            h('pre', { className: 'hc-code' }, FIRST_MSG),
            h('button', { className: 'hc-btn ghost', onClick: copy }, copied ? translate('copied') : translate('copy'))
          ),
          h('p', { className: 'hc-tip' }, translate('tip'))
        )
      );
    }

    function PanelIcon(props) {
      const size = props && props.size || 18;
      return h('span', { style: { fontSize: size - 3, lineHeight: 1 }, 'aria-hidden': true }, '🔖');
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, {
          zh: { panel: '交接卡', title: '项目交接卡', subtitle: '一键生成 HANDOFF.md，新会话读它即可继续，无需重述历史', chooseSession: '选择会话（可打开昨天的会话后在此选它）', latest: '最近修改的会话', generate: '生成交接卡', generating: '生成中…', copyPath: '复制文件路径', pathCopied: '路径已复制', firstMsg: '新会话第一句话', copy: '复制', copied: '已复制', tip: '阶段结束时点一次生成；换模型请先开新会话。缓存冷时一步可吃掉几百积分。', noFile: '还没有 HANDOFF.md，点上面按钮生成一次。', exists: '已生成', status: '状态' },
          en: { panel: 'Handoff card', title: 'Project handoff card', subtitle: 'One click to generate HANDOFF.md; a new session reads it and continues without retelling history', chooseSession: 'Choose a session (open yesterday’s session, then pick it here)', latest: 'Most recently modified session', generate: 'Generate card', generating: 'Generating…', copyPath: 'Copy file path', pathCopied: 'Path copied', firstMsg: 'New session first message', copy: 'Copy', copied: 'Copied', tip: 'Click generate at the end of a stage; open a new session before switching models. A cold cache can cost hundreds of credits in one step.', noFile: 'No HANDOFF.md yet — click generate above.', exists: 'Generated', status: 'Status' },
        }), 'handoff: locale');
        try { if (typeof ctx.locale.t === 'function') { const f = ctx.locale.t(NS); if (typeof f === 'function') translate = f; } } catch (_) {}
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'handoff-card', locale: NS }, Panel));
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'handoff-card', order: 6, label: () => translate('panel'), locale: NS }, PanelIcon));
      },
    };
  },
});
