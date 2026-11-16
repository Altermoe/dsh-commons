/**
 * DSH Commons browser half.
 *
 * Registered with the Web page through `window.__ModuleLoader__.load`: the
 * factory gets React from the browser module table and returns an ordinary
 * Cordis plugin (`inject` + `apply`). This is the hand-written bundle artifact,
 * so it stays plain JavaScript: no imports, no JSX, no TypeScript syntax.
 *
 * The panel reaches the Host half only through relative `api/dsh-commons/*`
 * routes on the page's own origin. It never contacts a Commons node directly,
 * never receives the node private key, and never reads back the admin token
 * value: the token form posts a value once and afterwards reads only the
 * configured/writable state.
 *
 * Remote catalog and invocation text renders as plain text. React escapes every
 * string; the only raw-HTML insertion is the static panel stylesheet below.
 */
window.__ModuleLoader__.load({
  id: '@dsh-commons/dsh-plugin',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useMemo, useRef, useState } = React;

    /** Copy namespace registered with the Host locale service. */
    const NS = 'commons';
    /** Tab-type implementation id, and the key its body registers under. */
    const TAB_ID = '@dsh-commons/dsh-plugin';
    /** Tab kind used by the header action and the guide entry. */
    const TAB_KIND = 'commons';
    /** Session-header action id. */
    const ACTION_ID = 'commons';
    /** Base of the Host route surface; every call is relative to the page origin. */
    const API = 'api/dsh-commons/';
    /**
     * Chinese dictionary. English source text doubles as the translation key, so
     * the English dictionary is empty and `t('some English text')` is already
     * correct before any dictionary loads. Technical identifiers stay English.
     */
    const ZH = {
      Commons: 'Commons',
      'Discover, enable and invoke Commons capabilities for this session.':
        '发现、启用并调用本会话的 Commons 能力。',
      'Open the Commons panel': '打开 Commons 面板',
      Refresh: '刷新',
      'identity: {value}': '身份：{value}',
      'subject: {value}': '主体：{value}',
      'peers: {count}': '节点：{count}',
      'admin: on': '管理：开',
      'admin: off': '管理：关',
      'not configured': '未配置',
      none: '无',
      local: '本机',
      peer: '节点',
      online: '在线',
      offline: '离线',
      Targets: '目标',
      'No nodes configured.': '未配置节点。',
      'Commons is not configured yet': 'Commons 尚未配置',
      'Add a config block to your profile cordis.patch.yml and reload DSH:':
        '请在 profile 的 cordis.patch.yml 中添加配置块并重新加载 DSH：',
      'The panel stays empty until the configuration is valid.': '配置有效前，面板保持为空。',
      'This panel needs a conversation session for session-scoped actions.':
        '会话级操作需要从对话中打开此面板。',
      Catalog: '目录',
      'Search capabilities by title, id, provider or tag': '按标题、id、提供方或标签搜索能力',
      'Loading…': '加载中…',
      'No capabilities match this search.': '没有匹配该搜索的能力。',
      'This node published no capabilities.': '该节点没有发布能力。',
      Provider: '提供方',
      Scopes: '范围',
      'Input schema': '输入 schema',
      'No input schema published.': '未发布输入 schema。',
      'Enable for this session': '在本会话启用',
      'Disable for this session': '在本会话停用',
      'Enabled for this session': '已在本会话启用',
      'Local capabilities cannot be invoked by this node; browse only.':
        '本机能力不能被自身调用，仅供浏览。',
      'Enable needs a live session.': '启用需要活跃会话。',
      Back: '返回',
      Version: '版本',
      Published: '发布时间',
      '{count} entries dropped by verification': '{count} 个条目未通过校验被丢弃',
      'Dropped entries have invalid signatures or manifests and are hidden.':
        '被丢弃条目的签名或 manifest 无效，已隐藏。',
      'Invoke a peer capability': '调用 peer 能力',
      Peer: 'peer',
      Capability: '能力',
      'Input (JSON)': '输入（JSON）',
      'Idempotency key (optional)': '幂等键（可选）',
      'An idempotency key lets the SDK retry safely; empty disables retries.':
        '幂等键允许 SDK 安全重试；留空则不重试。',
      Invoke: '调用',
      'No peer configured.': '未配置 peer。',
      'The input is not valid JSON.': '输入不是合法 JSON。',
      'requestId: {requestId}': 'requestId：{requestId}',
      '{duration} ms': '{duration} 毫秒',
      'attempts: {count}': '尝试次数：{count}',
      'retryable: {value}': '可重试：{value}',
      'status: {status}': '状态：{status}',
      'Enabled tools in this session': '本会话已启用的工具',
      'Enable a peer capability from the catalog to add a tool.':
        '从目录启用 peer 能力以添加工具。',
      Disable: '停用',
      Administration: '管理',
      'Write the admin token below.': '请在下方写入管理 token。',
      Grants: '授权',
      Peers: '节点',
      Audit: '审计',
      Publishing: '发布',
      'No grants returned.': '没有授权记录。',
      'No peers returned.': '没有节点记录。',
      'No audit records returned.': '没有审计记录。',
      'Create grant': '创建授权',
      Subject: '主体',
      'Capability id': '能力 id',
      'Scopes (comma separated)': '范围（逗号分隔）',
      'Expires at (ISO 8601, optional)': '过期时间（ISO 8601，可选）',
      Revoke: '撤销',
      'Upsert peer': '写入节点',
      'Node id': '节点 id',
      Name: '名称',
      Endpoint: '端点',
      'Public key JWK (JSON)': '公钥 JWK（JSON）',
      'Trust level': '信任级别',
      'Publish manifest (JSON)': '发布 manifest（JSON）',
      'Retire capability': '下架能力',
      'IM publish': 'IM 发布',
      'Channel id': '频道 id',
      'Peer node id': 'peer 节点 id',
      'Other admin action': '其他管理操作',
      Action: '操作',
      'JSON body': 'JSON 请求体',
      Run: '执行',
      'Request completed.': '请求完成。',
      'Peer saved: {nodeId}': '已保存节点：{nodeId}',
      'Grant saved: {grantId}': '已保存授权：{grantId}',
      'Capability {id}@{version}: {status}': '能力 {id}@{version}：{status}',
      'Admin token': '管理 token',
      'Token configured': 'Token 已配置',
      'Token missing': 'Token 未配置',
      'source: {source}': '来源：{source}',
      'The token value is never read back or displayed.': 'Token 值永远不会被读回或显示。',
      'Credentials are writable in this profile.': '当前 profile 的凭证可写。',
      'Credentials are read-only in this profile.': '当前 profile 的凭证只读。',
      'Token value': 'Token 值',
      Save: '保存',
      'Clear token': '清除 token',
      'Token saved.': 'Token 已保存。',
      'Token cleared.': 'Token 已清除。',
      Retry: '重试',
      'Request failed: {message}': '请求失败：{message}',
    };

    /**
     * Panel stylesheet. One static `style` element rendered with the panel root.
     * Every rule uses host theme tokens so light and dark mode stay owned by the
     * theme package. Compact one-rule-per-line formatting keeps the artifact small.
     */
    const PANEL_CSS = `
.dshc-root{display:flex;flex-direction:column;box-sizing:border-box;height:100%;min-height:0;color:var(--dsw-alias-label-primary);font:var(--dsw-font-s-14);background:var(--dsw-alias-bg-base)}
.dshc-status{display:flex;flex:none;flex-direction:column;gap:4px;padding:10px 12px;background:var(--dsw-alias-bg-layer-1);border-bottom:0.5px solid var(--dsw-alias-border-l3)}
.dshc-line{display:flex;align-items:center;gap:6px;min-width:0}
.dshc-spacer{margin-left:auto}
.dshc-scroll{display:flex;flex:1 1 auto;flex-direction:column;gap:14px;box-sizing:border-box;min-height:0;padding:12px;overflow-y:auto}
.dshc-section{display:flex;flex-direction:column;gap:8px;min-width:0}
.dshc-head{display:flex;align-items:center;gap:8px}
.dshc-title{margin:0;font:var(--dsw-font-xs-strong-13)}
.dshc-subtitle{margin:0;font:var(--dsw-font-s-strong-14)}
.dshc-muted{color:var(--dsw-alias-label-tertiary);font:var(--dsw-font-xxs-12)}
.dshc-warn{color:var(--dsw-alias-state-warn-label);font:var(--dsw-font-xxs-12)}
.dshc-code{font-size:var(--dsw-font-xxs-12-font-size);overflow-wrap:anywhere}
.dshc-json{box-sizing:border-box;max-height:220px;margin:0;padding:8px;overflow:auto;color:var(--dsw-alias-label-secondary);font-family:var(--dsw-font-family);font-size:var(--dsw-font-xxs-12-font-size);white-space:pre-wrap;overflow-wrap:anywhere;background:var(--dsw-alias-markdown-code-block);border-radius:var(--dsw-radius-sm)}
.dshc-banner{display:flex;flex-direction:column;gap:6px;padding:10px;background:var(--dsw-alias-bg-layer-1);border:0.5px solid var(--dsw-alias-state-warn-primary);border-radius:var(--dsw-radius-md)}
.dshc-error{display:flex;flex-direction:column;gap:6px;padding:8px 10px;background:var(--dsw-alias-state-error-secondary);border-radius:var(--dsw-radius-sm)}
.dshc-error-code{color:var(--dsw-alias-state-error-primary);font:var(--dsw-font-xxs-strong-12)}
.dshc-state{margin:0;padding:8px 0;color:var(--dsw-alias-label-tertiary);font:var(--dsw-font-xxs-12)}
.dshc-rows,.dshc-list{display:flex;flex-direction:column;gap:4px;margin:0;padding:0;list-style:none}
.dshc-row,.dshc-list-item{display:flex;flex-direction:column;gap:3px;box-sizing:border-box;width:100%;padding:7px 8px;text-align:left;color:var(--dsw-alias-label-primary);font:inherit;background:transparent;border:0.5px solid transparent;border-radius:var(--dsw-radius-sm)}
.dshc-row{cursor:pointer}
.dshc-list-item{background:var(--dsw-alias-bg-layer-1)}
@media (hover:hover){.dshc-row:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.dshc-row-active{background:var(--dsw-alias-interactive-bg-active);border-color:var(--dsw-alias-border-selected)}
.dshc-row-title{font:var(--dsw-font-xs-13);overflow-wrap:anywhere}
.dshc-node-name{font:var(--dsw-font-xs-strong-13)}
.dshc-badge{flex:none;padding:0 5px;color:var(--dsw-alias-label-secondary);font:var(--dsw-font-xxxs-11);background:var(--dsw-alias-bg-layer-2);border-radius:var(--dsw-radius-xs)}
.dshc-dot{flex:none;width:7px;height:7px;border-radius:50%;corner-shape:round}
.dshc-dot-on{background:var(--dsw-alias-state-success-primary)}
.dshc-dot-off{background:var(--dsw-alias-state-error-primary)}
.dshc-dot-unknown{background:var(--dsw-alias-state-idle-primary)}
.dshc-btn{flex:none;padding:3px 9px;color:var(--dsw-alias-label-primary);font:var(--dsw-font-xxs-12);background:var(--dsw-alias-button-ghost-active-fill);border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);cursor:pointer}
@media (hover:hover){.dshc-btn:hover{background:var(--dsw-alias-button-ghost-active-hover)}}
.dshc-btn:disabled{opacity:0.55;cursor:default}
.dshc-btn-primary{color:var(--dsw-alias-label-primary-foreground);background:var(--dsw-alias-button-primary-fill);border-color:transparent}
.dshc-btn-small{padding:2px 7px}
.dshc-input,.dshc-select,.dshc-textarea{box-sizing:border-box;width:100%;padding:5px 7px;color:var(--dsw-alias-label-primary);font:var(--dsw-font-xxs-12);background:var(--dsw-alias-bg-layer-1);border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm)}
.dshc-textarea{min-height:64px;resize:vertical;font-family:var(--dsw-font-family)}
.dshc-input:focus-visible,.dshc-select:focus-visible,.dshc-textarea:focus-visible{outline:none;border-color:var(--dsw-alias-border-selected)}
.dshc-field{display:flex;flex-direction:column;gap:3px;min-width:0}
.dshc-field-label{color:var(--dsw-alias-label-tertiary);font:var(--dsw-font-xxs-12)}
.dshc-form{display:flex;flex-direction:column;gap:8px;padding:8px;background:var(--dsw-alias-bg-layer-1);border-radius:var(--dsw-radius-md)}
.dshc-kv{display:flex;gap:8px;min-width:0}
.dshc-kv-label{flex:none;width:74px;color:var(--dsw-alias-label-tertiary);font:var(--dsw-font-xxs-12)}
.dshc-kv-value{min-width:0;overflow-wrap:anywhere;font:var(--dsw-font-xxs-12)}
.dshc-detail{display:flex;flex-direction:column;gap:8px}
.dshc-detail-title{margin:0;font:var(--dsw-font-s-strong-14);overflow-wrap:anywhere}
.dshc-detail-description{margin:0;color:var(--dsw-alias-label-secondary);font:var(--dsw-font-xxs-12);white-space:pre-wrap;overflow-wrap:anywhere}
.dshc-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center;min-width:0}
.dshc-tabs{display:flex;gap:4px;flex-wrap:wrap}
`;

    /** Config block shown by the unconfigured banner. */
    const CONFIG_EXAMPLE = `- id: dsh-commons
  name: '@dsh-commons/dsh-plugin'
  config:
    identity: { keyFile: /srv/dsh-commons/.data/node-key.json }
    node: { alias: local, endpoint: 'http://127.0.0.1:8080' }
    peers:
      - alias: b
        endpoint: 'http://127.0.0.1:18082'
        nodeId: 'dsh:...'
        publicKeyJwk: { kty: OKP, crv: Ed25519, x: '...' }
    admin: { enabled: false, tokenKey: DSH_COMMONS_ADMIN_TOKEN }`;

    // Header button styling; the panel stylesheet only exists while the tab is open.
    // oxfmt-ignore
    const HEADER_BUTTON_STYLE = { display: 'inline-flex', alignItems: 'center', gap: '5px', height: '24px', padding: '0 8px', color: 'var(--dsw-alias-label-secondary)', font: 'var(--dsw-font-xxs-12)', background: 'transparent', border: '0.5px solid var(--dsw-alias-border-l3)', borderRadius: 'var(--dsw-radius-sm)', cursor: 'pointer' };

    // ------------------------------------------------------------------ data

    /** Normalize any thrown or received failure into the Host error envelope shape. */
    function failureOf(error) {
      if (error !== null && typeof error === 'object') {
        const code = typeof error.code === 'string' ? error.code : 'REQUEST_FAILED';
        const message = typeof error.message === 'string' ? error.message : String(error);
        return {
          code,
          message,
          details: error.details,
          status: typeof error.status === 'number' ? error.status : undefined,
        };
      }
      return {
        code: 'REQUEST_FAILED',
        message: String(error),
        details: undefined,
        status: undefined,
      };
    }

    /** Build the local invalid-JSON failure used by the input forms. */
    // oxfmt-ignore
    const invalidJson = (t) => ({ code: 'INVALID_JSON', message: t('The input is not valid JSON.'), details: undefined, status: undefined });

    /** Shorten one line of remote text; the full value stays in the element's title. */
    function cut(value, max) {
      const text = typeof value === 'string' ? value : String(value ?? '');
      return text.length > max ? `${text.slice(0, max - 1)}…` : text;
    }

    /** Pretty-print JSON, falling back to String for values JSON cannot represent. */
    function jsonText(value) {
      if (value === undefined || value === null) return '';
      try {
        return JSON.stringify(value, null, 2);
      } catch {
        return String(value);
      }
    }

    /** One Host route call; a JSON error envelope becomes an Error carrying its code. */
    async function request(path, init) {
      const options = init === undefined ? {} : init;
      const body = options.body;
      const headers = {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      };
      const response = await fetch(API + path, {
        method: options.method ?? 'GET',
        headers,
        ...(body === undefined ? {} : { body }),
      });
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      const envelope =
        payload !== null && typeof payload === 'object' && payload.error ? payload.error : null;
      if (!response.ok || envelope !== null) {
        const failure = new Error(envelope?.message ?? response.statusText ?? 'request failed');
        failure.code = envelope?.code ?? `HTTP_${response.status}`;
        failure.details = envelope?.details;
        failure.status = response.status;
        throw failure;
      }
      return payload;
    }

    const getJson = (path) => request(path);
    const postJson = (path, body) => request(path, { method: 'POST', body: JSON.stringify(body) });

    /** Load one Host route and expose its loading/ready/error phase. */
    function useRequest() {
      const [state, setState] = useState({ phase: 'idle', data: null, error: null });
      const alive = useRef(true);
      useEffect(() => {
        alive.current = true;
        return () => {
          alive.current = false;
        };
      }, []);
      const run = useCallback(async (task) => {
        setState({ phase: 'loading', data: null, error: null });
        try {
          const data = await task();
          if (alive.current) setState({ phase: 'ready', data, error: null });
          return data;
        } catch (error) {
          if (alive.current) setState({ phase: 'error', data: null, error: failureOf(error) });
          return null;
        }
      }, []);
      return [state, run];
    }

    // ------------------------------------------------------------------ views

    const d = (cls, ...kids) => h('div', { className: cls }, ...kids);
    const s = (cls, ...kids) => h('span', { className: cls }, ...kids);
    const p = (cls, ...kids) => h('p', { className: cls }, ...kids);
    const pre = (cls, text) => h('pre', { className: cls }, text);
    const loading = (t) => d('dshc-state', t('Loading…'));
    const empty = (text) => p('dshc-state', text);
    const kv = (label, value) => d('dshc-kv', s('dshc-kv-label', label), s('dshc-kv-value', value));
    const option = (value, label) => h('option', { key: value, value }, label);
    // oxfmt-ignore
    const field = (label, control) => h('label', { className: 'dshc-field' }, s('dshc-field-label', label), control);
    // oxfmt-ignore
    const form = (onSubmit, ...kids) => h('form', { className: 'dshc-form', onSubmit }, ...kids);
    // oxfmt-ignore
    const section = (title, ...kids) => d('dshc-section', h('h3', { className: 'dshc-title' }, title), ...kids);
    // oxfmt-ignore
    const head = (title, ...extra) => d('dshc-head', h('h3', { className: 'dshc-title' }, title), s('dshc-spacer'), ...extra);
    // oxfmt-ignore
    const textInput = (value, onChange, placeholder) => h('input', { type: 'text', className: 'dshc-input', value, placeholder, spellCheck: false, onChange: (event) => onChange(event.target.value) });
    // oxfmt-ignore
    const textArea = (value, onChange, placeholder) => h('textarea', { className: 'dshc-textarea', value, placeholder, spellCheck: false, onChange: (event) => onChange(event.target.value) });
    // oxfmt-ignore
    const searchInput = (value, onChange, placeholder) => h('input', { type: 'search', className: 'dshc-input', value, placeholder, 'aria-label': placeholder, onChange: (event) => onChange(event.target.value) });

    /** One clickable button; `options.primary` selects the filled style. */
    function button(label, onClick, options) {
      const o = options === undefined ? {} : options;
      const classes = ['dshc-btn'];
      if (o.primary === true) classes.push('dshc-btn-primary');
      if (o.small === true) classes.push('dshc-btn-small');
      // oxfmt-ignore
      return h('button', { type: 'button', className: classes.join(' '), onClick, disabled: o.disabled === true, title: o.title }, label);
    }

    // oxfmt-ignore
    const smallBtn = (label, onClick, disabled) => button(label, onClick, { small: true, disabled });
    // oxfmt-ignore
    const primaryBtn = (label, onClick, disabled) => button(label, onClick, { primary: true, disabled });

    /** Stable error panel: code, message, optional details, optional retry. */
    function ErrorBlock(props) {
      const t = props.t;
      const f = props.failure;
      // oxfmt-ignore
      return d('dshc-error', s('dshc-error-code', f.code), p('dshc-muted', f.message), f.details === undefined ? null : pre('dshc-json', jsonText(f.details)), props.onRetry === undefined ? null : smallBtn(t('Retry'), props.onRetry));
    }

    /** Online/offline dot plus the node alias; the title carries endpoint and error. */
    function health(t, node) {
      if (node === null || node === undefined) return s('dshc-muted', t('none'));
      const online = node.online === true;
      const dot =
        node.online === undefined ? 'dshc-dot-unknown' : online ? 'dshc-dot-on' : 'dshc-dot-off';
      const state = online ? t('online') : node.online === false ? t('offline') : t('none');
      const title = node.error === undefined ? node.endpoint : `${node.endpoint} · ${node.error}`;
      // oxfmt-ignore
      return h('span', { className: 'dshc-line', title }, s(`dshc-dot ${dot}`), s('dshc-node-name', node.alias), s('dshc-muted', state));
    }

    // ----------------------------------------------------------------- header

    /** Header status: identity, subject, local node health, admin badge, refresh. */
    function StatusBar(props) {
      const t = props.t;
      const data = props.status.data;
      const on = data?.configured === true;
      const admin = data?.admin ?? null;
      const identity = t('identity: {value}', {
        value: cut(data?.identity?.nodeId ?? t('none'), 26),
      });
      const subject = data?.subject
        ? t('subject: {value}', { value: cut(data.subject, 26) })
        : null;
      const peers = t('peers: {count}', { count: data?.peers?.length ?? 0 });
      const adminText = t(admin?.enabled === true ? 'admin: on' : 'admin: off');
      // oxfmt-ignore
      const line1 = d('dshc-line', s('dshc-muted', identity), subject === null ? null : s('dshc-muted', subject), s('dshc-spacer'), data?.version ? s('dshc-muted', `v${data.version}`) : null, smallBtn(t('Refresh'), props.onRefresh, props.status.phase === 'loading'));
      // oxfmt-ignore
      const line2 = d('dshc-line', s('dshc-muted', on ? t('local') : t('not configured')), on ? health(t, data.node ?? null) : null, on ? s('dshc-badge', data.tools?.catalog ?? 'commons_catalog') : null, s('dshc-spacer'), on ? s('dshc-muted', peers) : null, on ? s('dshc-muted', adminText) : null);
      return d('dshc-status', line1, line2);
    }

    /** Unconfigured startup: the Host explains what is missing, the rest stays usable. */
    function SetupBanner(props) {
      const t = props.t;
      const failure = props.failure;
      const issues = Array.isArray(failure.details?.issues) ? failure.details.issues : [];
      const issueNodes = issues.map((issue, index) =>
        h('div', { key: `issue-${index}`, className: 'dshc-code' }, String(issue)),
      );
      // oxfmt-ignore
      return d('dshc-banner', s('dshc-subtitle', t('Commons is not configured yet')), s('dshc-error-code', failure.code), p('dshc-muted', failure.message), ...issueNodes, p('dshc-muted', t('Add a config block to your profile cordis.patch.yml and reload DSH:')), pre('dshc-json', CONFIG_EXAMPLE), p('dshc-muted', t('The panel stays empty until the configuration is valid.')), smallBtn(t('Retry'), props.onRetry));
    }

    /** Node selector: the configured local node and every pinned peer. */
    function TargetPicker(props) {
      const t = props.t;
      if (props.nodes.length === 0) return section(t('Targets'), empty(t('No nodes configured.')));
      const rows = props.nodes.map((node) => {
        const dot =
          node.online === true
            ? 'dshc-dot-on'
            : node.online === false
              ? 'dshc-dot-off'
              : 'dshc-dot-unknown';
        const state =
          node.online === true ? t('online') : node.online === false ? t('offline') : t('none');
        const classes = node.alias === props.selected ? 'dshc-row dshc-row-active' : 'dshc-row';
        const name = node.name === undefined ? null : s('dshc-muted', ` · ${node.name}`);
        // oxfmt-ignore
        return h('button', { type: 'button', key: node.alias, className: classes, onClick: () => props.onSelect(node.alias), title: node.endpoint }, h('span', { className: 'dshc-row-title' }, node.alias), name, d('dshc-actions', s('dshc-badge', t(node.local === true ? 'local' : 'peer')), s(`dshc-dot ${dot}`), s('dshc-muted', state), s('dshc-muted', node.endpoint)));
      });
      return section(t('Targets'), d('dshc-rows', ...rows));
    }

    // ----------------------------------------------------------------- catalog

    /** Selectable manifest detail plus the session enable/disable control. */
    function ManifestDetail(props) {
      const t = props.t;
      const manifest = props.detail.data?.manifest ?? props.entry?.manifest ?? null;
      if (manifest === null) return null;
      const scopes = Array.isArray(manifest.requiredScopes) ? manifest.requiredScopes : [];
      const schema = manifest.input?.schema === undefined ? '' : jsonText(manifest.input.schema);
      const toolName =
        typeof props.detail.data?.toolName === 'string' ? props.detail.data.toolName : null;
      const enabled =
        props.enabledTools.find(
          (tool) =>
            tool.node === props.entry?.nodeAlias &&
            tool.capabilityId === manifest.id &&
            tool.version === manifest.version,
        ) ?? null;
      const enableButton =
        enabled === null
          ? primaryBtn(
              t('Enable for this session'),
              () => props.enable(manifest),
              props.busy !== '' || props.sessionId === undefined,
            )
          : smallBtn(
              t('Disable for this session'),
              () => props.disable(enabled.toolName),
              props.busy !== '',
            );
      const actions = props.nodeIsLocal
        ? p('dshc-muted', t('Local capabilities cannot be invoked by this node; browse only.'))
        : d(
            'dshc-actions',
            enableButton,
            enabled === null ? null : s('dshc-muted', t('Enabled for this session')),
          );
      const liveHint =
        props.sessionId === undefined && !props.nodeIsLocal
          ? p('dshc-muted', t('Enable needs a live session.'))
          : null;
      const schemaNode =
        schema === '' ? p('dshc-muted', t('No input schema published.')) : pre('dshc-json', schema);
      return d(
        'dshc-detail',
        d(
          'dshc-head',
          smallBtn(t('Back'), props.back),
          s('dshc-spacer'),
          toolName === null ? null : s('dshc-muted dshc-code', toolName),
        ),
        h('h4', { className: 'dshc-detail-title' }, String(manifest.title ?? manifest.id)),
        d('dshc-muted dshc-code', `${manifest.id}@${manifest.version}`),
        manifest.description ? p('dshc-detail-description', manifest.description) : null,
        kv(t('Provider'), `${manifest.provider?.id ?? '?'} · ${manifest.provider?.kind ?? '?'}`),
        kv(t('Version'), String(manifest.version ?? '?')),
        kv(t('Scopes'), scopes.length === 0 ? t('none') : scopes.join(', ')),
        kv(t('Published'), String(manifest.publishedAt ?? '?')),
        d('dshc-field', s('dshc-field-label', t('Input schema')), schemaNode),
        actions,
        liveHint,
      );
    }

    /** Catalog search, verified list, dropped notice, and the selected manifest detail. */
    function CatalogSection(props) {
      const t = props.t;
      const title = head(
        t('Catalog'),
        smallBtn(t('Refresh'), props.refresh, props.catalog.phase === 'loading'),
      );
      if (props.selected !== null) {
        // oxfmt-ignore
        return d('dshc-section', title, h(ManifestDetail, { t, nodeIsLocal: props.nodeIsLocal, entry: props.selected, detail: props.detail, back: props.back, enable: props.enable, disable: props.disable, busy: props.busy, enabledTools: props.enabledTools, sessionId: props.sessionId }));
      }
      const query = props.search.trim().toLowerCase();
      const visible =
        query === ''
          ? props.entries
          : props.entries.filter((entry) => manifestHaystack(entry.manifest).includes(query));
      const rows = visible.map((entry, index) => {
        const manifest = entry.manifest ?? {};
        const scopes = Array.isArray(manifest.requiredScopes) ? manifest.requiredScopes.length : 0;
        const key = `${manifest.id ?? '?'}@${manifest.version ?? '?'}-${index}`;
        const idText = `${manifest.id ?? '?'}@${manifest.version ?? '?'}`;
        const description = manifest.description
          ? s('dshc-muted', cut(manifest.description, 140))
          : null;
        // oxfmt-ignore
        return h('button', { type: 'button', key, className: 'dshc-row', onClick: () => props.view(entry) }, h('span', { className: 'dshc-row-title' }, String(manifest.title ?? manifest.id ?? '?')), d('dshc-line', s('dshc-muted dshc-code', idText), s('dshc-spacer'), s('dshc-badge', `${scopes} ${t('Scopes')}`)), description);
      });
      let body;
      if (props.catalog.phase === 'loading') body = loading(t);
      else if (props.catalog.phase === 'error')
        body = h(ErrorBlock, { t, failure: props.catalog.error, onRetry: props.refresh });
      else if (visible.length === 0)
        body = empty(
          query === ''
            ? t('This node published no capabilities.')
            : t('No capabilities match this search.'),
        );
      else body = d('dshc-rows', ...rows);
      const search = searchInput(
        props.search,
        props.setSearch,
        t('Search capabilities by title, id, provider or tag'),
      );
      const dropped = props.dropped.length === 0 ? null : droppedNotice(t, props.dropped);
      return d('dshc-section', title, search, body, dropped);
    }

    /** Space-joined searchable text of one manifest. */
    function manifestHaystack(manifest) {
      const m = manifest ?? {};
      const parts = [
        m.title,
        m.id,
        m.description,
        m.provider?.id,
        ...(Array.isArray(m.tags) ? m.tags : []),
      ];
      return parts
        .filter((part) => typeof part === 'string')
        .join(' ')
        .toLowerCase();
    }

    /** Verification failures are reported, never rendered as capabilities. */
    function droppedNotice(t, dropped) {
      const rows = dropped
        .slice(0, 5)
        .map((item, index) =>
          h(
            'div',
            { key: `dropped-${index}`, className: 'dshc-muted dshc-code' },
            `${item.id ?? '?'}@${item.version ?? '?'} · ${item.signer ?? '?'} · ${item.reason ?? '?'}`,
          ),
        );
      // oxfmt-ignore
      return d('dshc-banner', s('dshc-warn', t('{count} entries dropped by verification', { count: dropped.length })), s('dshc-muted', t('Dropped entries have invalid signatures or manifests and are hidden.')), ...rows);
    }

    // ------------------------------------------------------------------- tools

    /** Tool list of the current session: the catalog tool plus enabled capability tools. */
    function ToolsSection(props) {
      const t = props.t;
      const list = Array.isArray(props.tools.data?.tools) ? props.tools.data.tools : [];
      const badge = props.tools.data?.catalogTool
        ? s('dshc-badge', props.tools.data.catalogTool)
        : null;
      const title = head(t('Enabled tools in this session'), badge);
      if (!props.sessionActive)
        return section(
          t('Enabled tools in this session'),
          p('dshc-muted', t('Enable needs a live session.')),
        );
      let body;
      if (props.tools.phase === 'loading') body = loading(t);
      else if (props.tools.phase === 'error')
        body = h(ErrorBlock, { t, failure: props.tools.error });
      else if (list.length === 0)
        body = empty(t('Enable a peer capability from the catalog to add a tool.'));
      else {
        const rows = list.map((tool) => {
          const detail = `${tool.node ?? '?'} · ${tool.capabilityId ?? '?'}@${tool.version ?? '?'}${tool.title ? ` · ${tool.title}` : ''}`;
          // oxfmt-ignore
          return d('dshc-list-item', d('dshc-line', s('dshc-code', String(tool.toolName ?? '?')), s('dshc-spacer'), smallBtn(t('Disable'), () => props.disable(tool.toolName))), s('dshc-muted dshc-code', detail));
        });
        body = d('dshc-list', ...rows);
      }
      return d('dshc-section', title, body);
    }

    // ------------------------------------------------------------------ invoke

    /** Invoke one peer capability with an explicit JSON body and optional idempotency key. */
    function InvokeSection(props) {
      const t = props.t;
      const peers = props.peers;
      const [peerAlias, setPeerAlias] = useState(peers[0]?.alias ?? '');
      const [capability, setCapability] = useState('');
      const [payload, setPayload] = useState('{}');
      const [idempotencyKey, setIdempotencyKey] = useState('');
      const [catalog, runCatalog] = useRequest();
      const [outcome, setOutcome] = useState({ phase: 'idle', result: null, error: null });
      const loadCatalog = useCallback(() => {
        if (peerAlias !== '')
          void runCatalog(() => postJson('catalog', { action: 'peer', node: peerAlias }));
      }, [peerAlias, runCatalog]);
      useEffect(() => {
        loadCatalog();
      }, [loadCatalog]);
      const entries = Array.isArray(catalog.data?.entries) ? catalog.data.entries : [];
      const chosen =
        entries.find(
          (entry) => `${entry.manifest?.id}@${entry.manifest?.version}` === capability,
        ) ?? null;
      const submit = async (event) => {
        event.preventDefault();
        if (chosen === null) return;
        let input;
        try {
          input = payload.trim() === '' ? {} : JSON.parse(payload);
        } catch {
          setOutcome({ phase: 'error', result: null, error: invalidJson(t) });
          return;
        }
        const body = {
          node: peerAlias,
          capabilityId: chosen.manifest.id,
          version: chosen.manifest.version,
          input,
        };
        if (idempotencyKey.trim() !== '') body.idempotencyKey = idempotencyKey.trim();
        setOutcome({ phase: 'loading', result: null, error: null });
        try {
          const data = await postJson('invoke', body);
          setOutcome({ phase: 'ready', result: data?.result ?? null, error: null });
        } catch (error) {
          setOutcome({ phase: 'error', result: null, error: failureOf(error) });
        }
      };
      const peerRow =
        peers.length === 0
          ? p('dshc-muted', t('No peer configured.'))
          : field(
              t('Peer'),
              d(
                'dshc-actions',
                ...peers.map((peer) =>
                  button(peer.alias, () => setPeerAlias(peer.alias), {
                    small: true,
                    primary: peer.alias === peerAlias,
                  }),
                ),
              ),
            );
      let capabilityRow;
      if (entries.length === 0) {
        capabilityRow =
          catalog.phase === 'error'
            ? h(ErrorBlock, { t, failure: catalog.error, onRetry: loadCatalog })
            : catalog.phase === 'loading'
              ? loading(t)
              : empty(t('This node published no capabilities.'));
      } else {
        const options = entries.map((entry) =>
          option(
            `${entry.manifest?.id}@${entry.manifest?.version}`,
            `${entry.manifest?.title ?? entry.manifest?.id} (${entry.manifest?.id}@${entry.manifest?.version})`,
          ),
        );
        capabilityRow = field(
          t('Capability'),
          h(
            'select',
            {
              className: 'dshc-select',
              value: capability,
              onChange: (event) => setCapability(event.target.value),
            },
            option('', '—'),
            ...options,
          ),
        );
      }
      const hint = s(
        'dshc-muted',
        t('An idempotency key lets the SDK retry safely; empty disables retries.'),
      );
      const submitButton = primaryBtn(
        t('Invoke'),
        undefined,
        outcome.phase === 'loading' || chosen === null,
      );
      return section(
        t('Invoke a peer capability'),
        form(
          submit,
          peerRow,
          capabilityRow,
          field(t('Input (JSON)'), textArea(payload, setPayload, '{}')),
          field(t('Idempotency key (optional)'), textInput(idempotencyKey, setIdempotencyKey, '')),
          hint,
          submitButton,
        ),
        invokeResult(t, outcome),
      );
    }

    /** Render one invoke response: success envelope, failure envelope, or raw fallback. */
    function invokeResult(t, outcome) {
      if (outcome.phase === 'loading') return loading(t);
      if (outcome.phase === 'error') return h(ErrorBlock, { t, failure: outcome.error });
      const result = outcome.result;
      if (result === null) return null;
      if (result.ok === true && result.response) {
        const response = result.response;
        // oxfmt-ignore
        return d('dshc-form', kv(t('status: {status}', { status: response.status }), t('requestId: {requestId}', { requestId: response.requestId })), kv(t('attempts: {count}', { count: result.attempts ?? 0 }), t('{duration} ms', { duration: response.durationMs ?? 0 })), pre('dshc-json', jsonText(response.output)));
      }
      if (result.ok === false && result.error) {
        const retryable = t('retryable: {value}', {
          value: result.retryable === true ? 'yes' : 'no',
        });
        // oxfmt-ignore
        return d('dshc-error', s('dshc-error-code', String(result.error.code ?? 'INVOKE_FAILED')), p('dshc-muted', String(result.error.message ?? '')), kv(t('status: {status}', { status: result.status }), t('attempts: {count}', { count: result.attempts ?? 0 })), s('dshc-muted', retryable), result.error.details === undefined ? null : pre('dshc-json', jsonText(result.error.details)));
      }
      return pre('dshc-json', jsonText(result));
    }

    // ------------------------------------------------------------ admin token

    /** Admin token status and one-way value write; the value itself never returns. */
    function SecretsSection(props) {
      const t = props.t;
      const [state, run] = useRequest();
      const [value, setValue] = useState('');
      const [busy, setBusy] = useState(false);
      const [notice, setNotice] = useState(null);
      const load = useCallback(() => run(() => getJson('secrets')), [run]);
      useEffect(() => {
        void load();
      }, [load]);
      const save = async (event) => {
        event.preventDefault();
        const clearing = value === '';
        setBusy(true);
        setNotice(null);
        try {
          await postJson('secrets', clearing ? { clear: true } : { value });
          setValue('');
          await load();
          setNotice(t(clearing ? 'Token cleared.' : 'Token saved.'));
        } catch (error) {
          setNotice(t('Request failed: {message}', { message: failureOf(error).message }));
        } finally {
          setBusy(false);
        }
      };
      const data = state.data;
      let statusLine = loading(t);
      if (state.phase === 'error')
        statusLine = h(ErrorBlock, { t, failure: state.error, onRetry: load });
      else if (data !== null && data !== undefined) {
        const source =
          data.source === undefined
            ? null
            : s('dshc-muted', t('source: {source}', { source: String(data.source) }));
        const writable = s(
          'dshc-muted',
          data.writable === true
            ? t('Credentials are writable in this profile.')
            : t('Credentials are read-only in this profile.'),
        );
        // oxfmt-ignore
        statusLine = d('dshc-actions', s('dshc-badge', data.configured === true ? t('Token configured') : t('Token missing')), typeof data.key === 'string' ? s('dshc-muted dshc-code', data.key) : null, source, writable);
      }
      const password = h('input', {
        type: 'password',
        className: 'dshc-input',
        value,
        autoComplete: 'off',
        spellCheck: false,
        onChange: (event) => setValue(event.target.value),
      });
      const clear = () => void save({ preventDefault() {} });
      return d(
        'dshc-section',
        h('h3', { className: 'dshc-title' }, t('Admin token')),
        statusLine,
        p('dshc-muted', t('The token value is never read back or displayed.')),
        form(
          save,
          field(t('Token value'), password),
          d(
            'dshc-actions',
            primaryBtn(t('Save'), undefined, busy),
            smallBtn(t('Clear token'), clear, busy),
          ),
        ),
        notice === null ? null : p('dshc-muted', notice),
      );
    }

    // ------------------------------------------------------------------ admin

    /** Action forms; `build` turns the shared form object into the admin request body. */
    // oxfmt-ignore
    const ADMIN_FORMS = {
      'grants.create': { title: 'Create grant', fields: [['subject', 'Subject'], ['capabilityId', 'Capability id'], ['scopes', 'Scopes (comma separated)'], ['expiresAt', 'Expires at (ISO 8601, optional)']], build: (f) => ({ subject: f.subject ?? '', capabilityId: f.capabilityId ?? '', scopes: String(f.scopes ?? '').split(',').map((part) => part.trim()).filter((part) => part !== ''), ...(f.expiresAt ? { expiresAt: f.expiresAt } : {}) }) },
      'peers.upsert': { title: 'Upsert peer', fields: [['nodeId', 'Node id'], ['name', 'Name'], ['endpoint', 'Endpoint'], ['publicKeyJwk', 'Public key JWK (JSON)', true], ['trustLevel', 'Trust level']], build: (f) => ({ nodeId: f.nodeId ?? '', name: f.name ?? '', endpoint: f.endpoint ?? '', publicKeyJwk: JSON.parse(String(f.publicKeyJwk ?? '')), trustLevel: f.trustLevel === 'catalog' ? 'catalog' : 'invoke' }) },
    };

    /** Other admin actions run from one labelled JSON request form. */
    // oxfmt-ignore
    const ADMIN_ACTIONS = ['catalog.publish', 'catalog.retire', 'im.publish', 'grants.revoke', 'peers.revoke', 'grants.list', 'peers.list', 'audit.list'];

    /** Which list a successful mutation refreshes. */
    // oxfmt-ignore
    const ADMIN_RELOAD = { 'grants.create': 'grants', 'grants.revoke': 'grants', 'peers.upsert': 'peers', 'peers.revoke': 'peers' };

    /** One data-driven admin form for the guided write actions. */
    function AdminForm(props) {
      const t = props.t;
      const spec = ADMIN_FORMS[props.action];
      const [formState, setFormState] = useState({});
      const bind = (name) => (value) => setFormState((current) => ({ ...current, [name]: value }));
      // oxfmt-ignore
      const fieldNodes = spec.fields.map(([name, label, multi]) => field(t(label), multi === true ? textArea(formState[name] ?? '', bind(name)) : textInput(formState[name] ?? '', bind(name))));
      const submit = (event) => {
        event.preventDefault();
        let body;
        try {
          body = spec.build(formState);
        } catch {
          props.submit('invalid', invalidJson(t));
          return;
        }
        props.submit(props.action, body);
      };
      return form(
        submit,
        h('h4', { className: 'dshc-subtitle' }, t(spec.title)),
        ...fieldNodes,
        primaryBtn(t(spec.title), undefined, props.busy),
      );
    }

    /** Free-form admin request: action select plus JSON body. */
    function AdminConsole(props) {
      const t = props.t;
      const [action, setAction] = useState(ADMIN_ACTIONS[0]);
      const [body, setBody] = useState('{}');
      const submit = (event) => {
        event.preventDefault();
        let parsed;
        try {
          parsed = body.trim() === '' ? {} : JSON.parse(body);
        } catch {
          props.submit('invalid', invalidJson(t));
          return;
        }
        props.submit(action, parsed);
      };
      const actions = ADMIN_ACTIONS.map((id) => option(id, id));
      return form(
        submit,
        h('h4', { className: 'dshc-subtitle' }, t('Other admin action')),
        // oxfmt-ignore
        field(t('Action'), h('select', { className: 'dshc-select', value: action, onChange: (event) => setAction(event.target.value) }, ...actions)),
        field(t('JSON body'), textArea(body, setBody, '{}')),
        primaryBtn(t('Run'), undefined, props.busy),
      );
    }

    /** One loaded admin list; rows come from the caller so each shape stays explicit. */
    function AdminList(props) {
      const t = props.t;
      if (props.state.phase === 'loading') return loading(t);
      if (props.state.phase === 'error')
        return h(ErrorBlock, { t, failure: props.state.error, onRetry: props.reload });
      return props.rows.length === 0 ? empty(props.emptyText) : d('dshc-list', ...props.rows);
    }

    /**
     * Administration: grants, peers, audit, and publishing. Every request goes
     * through the Host's admin route, which owns the token and the node link.
     */
    function AdminSection(props) {
      const t = props.t;
      const admin = props.admin;
      const [tab, setTab] = useState('grants');
      const [busy, setBusy] = useState(false);
      const [failure, setFailure] = useState(null);
      const [response, setResponse] = useState(null);
      const [grants, runGrants] = useRequest();
      const [peers, runPeers] = useRequest();
      const [audit, runAudit] = useRequest();
      const reloadGrants = useCallback(
        () => runGrants(() => postJson('admin', { action: 'grants.list' })),
        [runGrants],
      );
      const reloadPeers = useCallback(
        () => runPeers(() => postJson('admin', { action: 'peers.list' })),
        [runPeers],
      );
      const reloadAudit = useCallback(
        () => runAudit(() => postJson('admin', { action: 'audit.list' })),
        [runAudit],
      );
      useEffect(() => {
        if (tab === 'grants') void reloadGrants();
        else if (tab === 'peers') void reloadPeers();
        else if (tab === 'audit') void reloadAudit();
      }, [tab, reloadGrants, reloadPeers, reloadAudit]);
      const submit = async (action, body) => {
        if (action === 'invalid') {
          setFailure(body);
          return;
        }
        setBusy(true);
        setFailure(null);
        setResponse(null);
        try {
          const data = await postJson('admin', { action, ...body });
          setResponse({ action, data });
          const reload = ADMIN_RELOAD[action];
          if (reload === 'grants') await reloadGrants();
          else if (reload === 'peers') await reloadPeers();
          else if (reload === 'audit') await reloadAudit();
        } catch (error) {
          setFailure(failureOf(error));
        } finally {
          setBusy(false);
        }
      };
      const labels = { grants: 'Grants', peers: 'Peers', audit: 'Audit', publishing: 'Publishing' };
      const tabBar = d(
        'dshc-tabs',
        ...Object.entries(labels).map(([id, label]) =>
          button(t(label), () => setTab(id), { small: true, primary: tab === id }),
        ),
      );
      let body = null;
      if (tab === 'grants') {
        const rows = (grants.data?.grants ?? []).map((grant, index) => {
          const scopeText = Array.isArray(grant.scopes) ? grant.scopes.join(', ') : '?';
          // oxfmt-ignore
          return d('dshc-list-item', d('dshc-line', s('dshc-code', String(grant.grantId ?? `grant-${index}`)), s('dshc-spacer'), smallBtn(t('Revoke'), () => void submit('grants.revoke', { grantId: grant.grantId }))), s('dshc-muted', `${grant.subject ?? '?'} · ${grant.capabilityId ?? '?'} · ${scopeText}`), s('dshc-muted', `issued ${grant.issuedAt ?? '?'} · expires ${grant.expiresAt ?? 'never'}${grant.revokedAt ? ` · revoked ${grant.revokedAt}` : ''}`));
        });
        body = d(
          'dshc-section',
          h(AdminList, {
            t,
            state: grants,
            emptyText: t('No grants returned.'),
            rows,
            reload: reloadGrants,
          }),
          h(AdminForm, { t, action: 'grants.create', busy, submit }),
        );
      } else if (tab === 'peers') {
        const rows = (peers.data?.peers ?? []).map((peer, index) => {
          // oxfmt-ignore
          return d('dshc-list-item', d('dshc-line', s('dshc-code', String(peer.nodeId ?? `peer-${index}`)), s('dshc-spacer'), smallBtn(t('Revoke'), () => void submit('peers.revoke', { nodeId: peer.nodeId }))), s('dshc-muted', `${peer.name ?? '?'} · ${peer.endpoint ?? '?'} · ${peer.trustLevel ?? '?'}`), s('dshc-muted', `${peer.createdAt ?? '?'}${peer.revokedAt ? ` · revoked ${peer.revokedAt}` : ''}`));
        });
        body = d(
          'dshc-section',
          h(AdminList, {
            t,
            state: peers,
            emptyText: t('No peers returned.'),
            rows,
            reload: reloadPeers,
          }),
          h(AdminForm, { t, action: 'peers.upsert', busy, submit }),
        );
      } else if (tab === 'audit') {
        const rows = (audit.data?.invocations ?? []).map((record) => {
          const detail = `${record.outcome ?? '?'} · ${record.decision ?? '?'} · ${record.durationMs ?? '?'} ms · ${record.createdAt ?? '?'}`;
          // oxfmt-ignore
          return d('dshc-list-item', s('dshc-code', `${record.requestId ?? '?'} · ${record.capabilityId ?? '?'}@${record.capabilityVersion ?? '?'}`), s('dshc-muted', detail));
        });
        body = h(AdminList, {
          t,
          state: audit,
          emptyText: t('No audit records returned.'),
          rows,
          reload: reloadAudit,
        });
      } else {
        body = h(AdminConsole, { t, busy, submit });
      }
      const data = response?.data ?? {};
      let responseLine = null;
      if (response !== null) {
        if (data.peer)
          responseLine = p(
            'dshc-muted',
            t('Peer saved: {nodeId}', { nodeId: String(data.peer.nodeId ?? '?') }),
          );
        else if (data.grant)
          responseLine = p(
            'dshc-muted',
            t('Grant saved: {grantId}', { grantId: String(data.grant.grantId ?? '?') }),
          );
        else if (data.capability) {
          const id = String(data.capability.id ?? '?');
          const version = String(data.capability.version ?? '?');
          const status = String(data.capability.status ?? '?');
          responseLine = p(
            'dshc-muted',
            t('Capability {id}@{version}: {status}', { id, version, status }),
          );
        } else responseLine = p('dshc-muted', t('Request completed.'));
      }
      const warning =
        admin.tokenConfigured !== true ? p('dshc-warn', t('Write the admin token below.')) : null;
      const errorBlock = failure === null ? null : h(ErrorBlock, { t, failure });
      return d(
        'dshc-section',
        h('h3', { className: 'dshc-title' }, t('Administration')),
        warning,
        tabBar,
        busy ? loading(t) : null,
        errorBlock,
        body,
        responseLine,
      );
    }

    // ------------------------------------------------------------- components

    /** Session-header button that opens the Commons tab. */
    function CommonsHeaderAction(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key;
      const title = t('Open the Commons panel');
      const icon = h(
        'svg',
        { viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': true, focusable: false },
        h('circle', { cx: 8, cy: 8, r: 6, fill: 'none', stroke: 'currentColor', strokeWidth: 1.4 }),
        h('circle', { cx: 8, cy: 8, r: 1.8, fill: 'currentColor' }),
        h('circle', { cx: 13, cy: 4, r: 1.5, fill: 'currentColor' }),
        h('circle', { cx: 3, cy: 12, r: 1.5, fill: 'currentColor' }),
        h('path', {
          d: 'M9.2 6.8 11.7 5M6.8 9.2 4.3 11',
          stroke: 'currentColor',
          strokeWidth: 1.2,
          fill: 'none',
          strokeLinecap: 'round',
        }),
      );
      return h(
        'button',
        {
          type: 'button',
          style: HEADER_BUTTON_STYLE,
          title,
          'aria-label': title,
          onClick: props.openCommons,
        },
        icon,
        h('span', null, t('Commons')),
      );
    }

    /** The right-sidebar panel: status, targets, catalog, invoke, tools, admin, token. */
    function CommonsPanel(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key;
      const sessionId =
        typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : undefined;
      const [status, runStatus] = useRequest();
      const [catalog, runCatalog] = useRequest();
      const [detail, runDetail] = useRequest();
      const [tools, runTools] = useRequest();
      const [selectedNode, setSelectedNode] = useState('');
      const [search, setSearch] = useState('');
      const [selected, setSelected] = useState(null);
      const [busy, setBusy] = useState('');
      const [actionError, setActionError] = useState(null);
      const refreshStatus = useCallback(() => void runStatus(() => getJson('status')), [runStatus]);
      useEffect(() => {
        refreshStatus();
      }, [refreshStatus]);
      const statusData = status.data;
      const configured = statusData?.configured === true;
      const admin = statusData?.admin ?? null;
      const nodes = useMemo(() => {
        if (!configured) return [];
        const local = statusData.node ? [{ ...statusData.node, local: true }] : [];
        const peers = Array.isArray(statusData.peers)
          ? statusData.peers.map((peer) => ({ ...peer, local: false }))
          : [];
        return [...local, ...peers];
      }, [configured, statusData]);
      const peers = nodes.filter((node) => node.local === false);
      const selectedInfo = nodes.find((node) => node.alias === selectedNode) ?? null;
      useEffect(() => {
        if (!configured || nodes.length === 0) return;
        setSelectedNode((current) =>
          nodes.some((node) => node.alias === current) ? current : nodes[0].alias,
        );
      }, [configured, nodes]);
      const loadCatalog = useCallback(() => {
        if (selectedInfo === null) return;
        setSelected(null);
        const body =
          selectedInfo.local === true
            ? { action: 'local' }
            : { action: 'peer', node: selectedInfo.alias };
        void runCatalog(() => postJson('catalog', body));
      }, [selectedInfo, runCatalog]);
      useEffect(() => {
        loadCatalog();
      }, [loadCatalog]);
      const loadTools = useCallback(() => {
        if (!configured || sessionId === undefined) return;
        void runTools(() => postJson('tools', { action: 'list', sessionId }));
      }, [configured, sessionId, runTools]);
      useEffect(() => {
        loadTools();
      }, [loadTools]);
      const entries = Array.isArray(catalog.data?.entries) ? catalog.data.entries : [];
      const dropped = Array.isArray(catalog.data?.dropped) ? catalog.data.dropped : [];
      const enabledTools = Array.isArray(tools.data?.tools) ? tools.data.tools : [];
      const view = useCallback(
        (entry) => {
          setSelected(entry);
          if (selectedInfo !== null)
            void runDetail(() =>
              postJson('catalog', {
                action: 'manifest',
                node: selectedInfo.alias,
                capabilityId: entry.manifest.id,
                version: entry.manifest.version,
              }),
            );
        },
        [runDetail, selectedInfo],
      );
      const enable = async (manifest) => {
        if (sessionId === undefined || selectedInfo === null) return;
        setBusy('enable');
        setActionError(null);
        try {
          await postJson('tools', {
            action: 'enable',
            sessionId,
            node: selectedInfo.alias,
            capabilityId: manifest.id,
            version: manifest.version,
          });
          loadTools();
        } catch (error) {
          setActionError(failureOf(error));
        } finally {
          setBusy('');
        }
      };
      const disable = async (toolName) => {
        if (sessionId === undefined) return;
        setBusy('disable');
        setActionError(null);
        try {
          await postJson('tools', { action: 'disable', sessionId, toolName });
          loadTools();
        } catch (error) {
          setActionError(failureOf(error));
        } finally {
          setBusy('');
        }
      };
      const body = d(
        'dshc-scroll',
        actionError === null ? null : h(ErrorBlock, { t, failure: actionError }),
        configured === false && statusData !== null && statusData !== undefined
          ? h(SetupBanner, { t, failure: failureOf(statusData.error), onRetry: refreshStatus })
          : null,
        status.phase === 'error'
          ? h(ErrorBlock, { t, failure: status.error, onRetry: refreshStatus })
          : null,
        sessionId === undefined
          ? p(
              'dshc-muted',
              t('This panel needs a conversation session for session-scoped actions.'),
            )
          : null,
        status.phase === 'loading' ? loading(t) : null,
        statusData === null || statusData === undefined
          ? null
          : h(TargetPicker, { t, nodes, selected: selectedNode, onSelect: setSelectedNode }),
        configured
          ? h(CatalogSection, {
              t,
              catalog,
              entries,
              dropped,
              search,
              setSearch,
              refresh: loadCatalog,
              selected,
              detail,
              view,
              back: () => setSelected(null),
              enable,
              disable,
              busy,
              enabledTools,
              sessionId,
              nodeIsLocal: selectedInfo?.local === true,
            })
          : null,
        configured
          ? h(ToolsSection, { t, tools, disable, sessionActive: sessionId !== undefined })
          : null,
        configured && peers.length > 0 ? h(InvokeSection, { t, peers }) : null,
        configured ? h(SecretsSection, { t }) : null,
        configured && admin?.enabled === true ? h(AdminSection, { t, admin }) : null,
      );
      return d(
        'dshc-root',
        h('style', { dangerouslySetInnerHTML: { __html: PANEL_CSS } }),
        h(StatusBar, { t, status, onRefresh: refreshStatus }),
        body,
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        // Wait for the panel services and copy before touching any registry.
        ctx.inject(['sidebarRightTabs', 'sidebarRight', 'locale'], (scoped) => {
          const t = scoped.locale.bind(NS);
          // English source keys need no entries; the Chinese dictionary carries translations.
          scoped.effect(
            () => scoped.locale.register(NS, 'en', {}),
            'dsh-commons: english dictionary',
          );
          scoped.effect(
            () => scoped.locale.register(NS, 'zh', ZH),
            'dsh-commons: chinese dictionary',
          );
          // Stage one: the tab type. Pages open by kind and are offered on the guide page.
          scoped.effect(
            () =>
              scoped.sidebarRightTabs.register({
                id: TAB_ID,
                kind: TAB_KIND,
                priority: 'extension',
                title: () => t('Commons'),
                guide: [
                  {
                    id: 'commons',
                    order: 30,
                    title: () => t('Commons'),
                    description: () =>
                      t('Discover, enable and invoke Commons capabilities for this session.'),
                  },
                ],
              }),
            'dsh-commons: tab type',
          );
          // Stage two: the tab body, dispatched by the definition's id.
          scoped.effect(
            () =>
              scoped.slots.inject('sidebar.right.pane.tab', () =>
                scoped.slots.register(
                  { name: 'sidebar.right.pane.tab', key: TAB_ID, locale: NS },
                  CommonsPanel,
                ),
              ),
            'dsh-commons: panel body',
          );
          // Session-header shortcut. openTab acts on the on-screen session and
          // throws when the column has nothing to act on, so a click fails in the
          // console instead of breaking the header.
          const actionOptions = {
            name: 'conversation.session.header.actions',
            id: ACTION_ID,
            order: 50,
            label: () => t('Commons'),
            locale: NS,
          };
          const openCommons = () => {
            try {
              scoped.sidebarRight.openTab(TAB_KIND);
            } catch (error) {
              console.warn('dsh-commons: could not open the Commons tab', error);
            }
          };
          actionOptions.inject = () => ({ openCommons });
          scoped.effect(
            () =>
              scoped.slots.inject('conversation.session.header.actions', () =>
                scoped.slots.register(actionOptions, CommonsHeaderAction),
              ),
            'dsh-commons: header action',
          );
        });
      },
    };
  },
});
