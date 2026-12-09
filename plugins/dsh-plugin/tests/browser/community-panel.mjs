import { createMockTransport, initialState } from '../../src/client/mock/fixtures.ts';

export const API = '/api/dsh-commons/';
export const CLOCK = new Date('2026-11-18T10:30:00+08:00');

export async function interceptHost(
  page,
  origin,
  responseFor,
  state = initialState(() => CLOCK.valueOf()),
) {
  const requests = [];
  const transport = createMockTransport(state, {
    scenario: 'ready',
    contract: 'v1',
    clientId: 'pv-client-home',
    delayMs: 0,
  });
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith(API)) return route.continue();
    const path = url.pathname.slice(API.length);
    const method = request.method();
    const body = request.postData() ?? undefined;
    requests.push({ path, method, view: url.searchParams.get('view') });
    const override = await responseFor?.(url);
    if (override) return route.fulfill(override);
    const response = await transport(
      path + url.search,
      path === 'im/media' && method === 'PUT'
        ? { method, blob: new Blob([request.postDataBuffer()]) }
        : { method, body },
    );
    await route.fulfill({ status: response.status, json: await response.json() });
  });
  return requests;
}

export async function expandIndieCommunity(panel) {
  const community = panel
    .locator('.dshc-im-chatrow--community')
    .filter({ hasText: '独立开发者社区' });
  await community.getByRole('button', { name: 'Expand community', exact: true }).click();
}
