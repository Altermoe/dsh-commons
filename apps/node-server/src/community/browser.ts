export const verifyPage = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Commons 设备验证</title>
<script src="/community/verify.js" defer></script></head>
<body><main><h1>验证 Commons 设备</h1>
<p>输入 DSH 显示的设备短码。请核对下方显示的设备名称与操作。</p>
<form id="device">
<p><label>设备短码 <input name="code" required maxlength="8" pattern="[A-Za-z0-9]{8}" autocomplete="off"></label></p>
<p><label>显示名（开户时填写） <input name="name" maxlength="120" autocomplete="nickname"></label></p>
<p><label>离线恢复码（恢复时填写） <input name="recovery" type="password" maxlength="43" autocomplete="off"></label></p>
<button>核对设备</button> <button type="button" id="deny">拒绝</button>
</form>
<p id="details"></p><button type="button" id="approve" hidden>使用通行密钥确认</button>
<p id="status" role="status"></p></main></body>
</html>`;

export const verifyScript = `
const form = document.querySelector('#device');
const details = document.querySelector('#details');
const approve = document.querySelector('#approve');
const status = document.querySelector('#status');
const deny = document.querySelector('#deny');
const modes = new Map([
  ['create', '创建站内账号'], ['existing', '登录此站'], ['operate', '启用运营权限'],
  ['add-passkey', '添加通行密钥'], ['recover', '恢复站内账号'],
]);
let pending;

async function post(path, body) {
  const res = await fetch('/v1/community/auth/' + path, {
    method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || '设备验证失败');
  return data;
}

form.addEventListener('input', () => {
  pending = undefined;
  details.textContent = '';
  approve.hidden = true;
});
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  approve.hidden = true;
  details.textContent = '';
  status.textContent = '';
  const fields = new FormData(form);
  const input = {code: fields.get('code'), displayName: fields.get('name') || undefined,
    recoveryCode: fields.get('recovery') || undefined};
  try {
    const result = await post('options', input);
    pending = {code: input.code, ...result};
    details.textContent = modes.get(result.mode) + ' · ' + result.label + ' · ' + input.code.toUpperCase();
    approve.hidden = false;
  } catch (error) {
    status.textContent = error.message;
  }
});
deny.addEventListener('click', async () => {
  if (!form.reportValidity()) return;
  try {
    await post('deny', {code: new FormData(form).get('code')});
    pending = undefined;
    approve.hidden = true;
    details.textContent = '';
    status.textContent = '已拒绝设备授权。';
  } catch (error) {
    status.textContent = error.message;
  }
});
approve.addEventListener('click', async () => {
  if (!pending) return;
  const request = pending;
  approve.disabled = true;
  try {
    const type = window.PublicKeyCredential;
    if (!type?.parseCreationOptionsFromJSON || !type?.parseRequestOptionsFromJSON) {
      throw new Error('请使用支持通行密钥的新版浏览器。');
    }
    const credential = request.ceremony === 'register'
      ? await navigator.credentials.create({publicKey: type.parseCreationOptionsFromJSON(request.options)})
      : await navigator.credentials.get({publicKey: type.parseRequestOptionsFromJSON(request.options)});
    await post('approve', {code: request.code, challenge: request.options.challenge, response: credential.toJSON()});
    pending = undefined;
    approve.hidden = true;
    form.reset();
    status.textContent = '已完成验证。请返回 DSH 查看设备状态。';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    approve.disabled = false;
  }
});
`;

function escapeHtml(text: string) {
  return text.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );
}

export function cardPage(title: string, description: string) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
  <body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p>
  <p>在 DSH 的社区发现页打开当前链接，登录后可确认加入。</p></main></body></html>`;
}
