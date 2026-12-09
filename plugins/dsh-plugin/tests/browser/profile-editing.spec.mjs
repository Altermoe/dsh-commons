import { expect, test } from '@playwright/test';
import { ASTRO_SITE, SECOND_STARGAZERS } from '../../src/client/mock/discovery-fixtures.ts';
import { createMockTransport, initialState } from '../../src/client/mock/fixtures.ts';
import { serveArtifact } from './artifact-host.mjs';

const API = '/api/dsh-commons/';
const ASTRO_HOST = new URL(ASTRO_SITE).host;
const { host: ORBIT_HOST, origin: ORBIT_SITE } = new URL(SECOND_STARGAZERS);

async function openEditor(page, origin, signedIn) {
  const transport = createMockTransport(initialState(), { contract: 'v1', delayMs: 0 });
  const commands = [];
  const setup = async (command) => {
    const response = await transport('im/command', {
      method: 'POST',
      body: JSON.stringify(command),
    });
    expect(response.ok, JSON.stringify(await response.json())).toBe(true);
  };
  for (const site of signedIn) {
    await setup({ action: 'im.discovery.browse-site', address: site });
    await setup({ action: 'im.discovery.sign-in', origin: site, mode: 'create' });
  }
  await setup({ action: 'im.discovery.import-sites', sites: ['https://signed-out.example.test'] });

  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith(API)) return route.continue();
    const body = request.postData() ?? undefined;
    if (url.pathname === API + 'im/command' && body) commands.push(JSON.parse(body));
    const response = await transport(url.pathname.slice(API.length) + url.search, {
      method: request.method(),
      body,
    });
    await route.fulfill({ status: response.status, json: await response.json() });
  });
  await page.goto(origin + '/?width=390&height=640');
  const panel = page.locator('.dshc-root');
  await panel.getByRole('button', { name: 'My profile', exact: true }).click();
  await panel.getByRole('button', { name: 'Edit profile', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Edit profile', exact: true })).toBeVisible();
  return { panel, commands };
}

function communityPicker(panel) {
  return {
    trigger: panel.getByRole('button', { name: /^Community site\b/u }),
    dialog: panel.getByRole('dialog', { name: 'Choose a community site' }),
  };
}

test('keeps edits scoped to the selected community profile and reads back the saved name', async ({
  page,
}) => {
  const server = await serveArtifact({ withHost: false });
  try {
    const { panel, commands } = await openEditor(page, server.origin, [ASTRO_SITE, ORBIT_SITE]);
    const main = panel.getByRole('tab', { name: 'Main profile' });
    const community = panel.getByRole('tab', { name: 'Community profiles' });
    const mainProfile = panel.getByRole('tabpanel', { name: 'Main profile' });
    const communityProfile = panel.getByRole('tabpanel', { name: 'Community profiles' });
    const name = communityProfile.getByRole('textbox', { name: 'Display name' });
    const save = panel.getByRole('button', { name: 'Save', exact: true });
    await expect(main).toHaveAttribute('aria-selected', 'true');
    await expect(name).toHaveCount(0);
    await panel.getByRole('button', { name: 'Edit community profile' }).click();
    await expect(community).toHaveAttribute('aria-selected', 'true');
    const { trigger, dialog } = communityPicker(panel);
    await expect(trigger).toHaveAccessibleName(`Community site ${ASTRO_HOST}`);
    const originalName = await name.inputValue();
    await expect(save).toBeDisabled();
    await name.fill('Astro draft');
    await trigger.click();
    await dialog.getByRole('option', { name: ORBIT_HOST, exact: true }).click();
    await expect(name).toHaveValue(originalName);
    await name.fill('  Orbit profile  ');
    await save.click();
    await expect(save).toBeDisabled();
    await expect(name).toHaveValue('Orbit profile');
    await expect(communityProfile.getByRole('heading', { name: 'Orbit profile' })).toBeVisible();
    expect(commands.filter(({ action }) => action === 'im.account.profile')).toEqual([
      {
        action: 'im.account.profile',
        origin: ORBIT_SITE,
        displayName: 'Orbit profile',
      },
    ]);
    await trigger.click();
    await dialog.getByRole('option', { name: ASTRO_HOST, exact: true }).click();
    await expect(name).toHaveValue('Astro draft');
    await main.click();
    await expect(mainProfile.getByRole('heading', { name: originalName })).toBeVisible();
    await expect(mainProfile.getByRole('heading', { name: 'Orbit profile' })).toHaveCount(0);

    await panel.getByRole('button', { name: 'Back', exact: true }).click();
    await panel.getByRole('button', { name: /^Account\b/u }).click();
    await expect(panel.getByRole('heading', { name: 'Community accounts' })).toBeVisible();
    await trigger.click();
    await panel
      .getByRole('dialog', { name: 'Community site' })
      .getByRole('option', { name: ORBIT_HOST, exact: true })
      .click();
    await panel.getByRole('button', { name: /^Edit profile\b/u }).click();
    await expect(community).toHaveAttribute('aria-selected', 'true');
    await expect(trigger).toHaveAccessibleName(`Community site ${ORBIT_HOST}`);
    await expect(name).toHaveValue('Orbit profile');
  } finally {
    await server.close();
  }
});

test('searches, scrolls, and selects community sites with the keyboard', async ({ page }) => {
  const server = await serveArtifact({ withHost: false });
  try {
    const { panel } = await openEditor(page, server.origin, [
      ASTRO_SITE,
      ORBIT_SITE,
      'https://sky.example.test',
      'https://lookalike.example.test',
    ]);
    await panel.getByRole('tab', { name: 'Community profiles' }).click();
    const { trigger, dialog } = communityPicker(panel);
    await trigger.press('Enter');
    const search = dialog.getByRole('combobox', { name: 'Search community sites' });
    const list = dialog.getByRole('listbox');
    await expect(search).toBeFocused();
    await expect(search).toBeEmpty();
    await expect(list.getByRole('option', { selected: true })).toHaveAccessibleName(ASTRO_HOST);
    await expect(list.getByRole('option', { name: 'signed-out.example.test' })).toHaveCount(0);
    await search.press('ArrowDown');
    const next = list.getByRole('option', { name: 'commons.example.test', exact: true });
    await expect(search).toHaveAttribute('aria-activedescendant', await next.getAttribute('id'));

    await page.locator('#fixture').evaluate((element) => {
      element.style.width = '220px';
      element.style.height = '270px';
    });
    await list.hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

    await search.fill('no matching site');
    await expect(list.getByRole('option')).toHaveCount(0);
    await expect(dialog.getByRole('status')).toHaveText(
      'No matching options. Try a different search.',
    );
    await search.fill('ORBIT');
    const orbit = list.getByRole('option', { name: ORBIT_HOST, exact: true });
    await expect(list.getByRole('option')).toHaveCount(1);
    await expect(orbit).toBeVisible();
    await search.press('ArrowDown');
    await search.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toHaveAccessibleName(`Community site ${ORBIT_HOST}`);
    await expect(trigger).toBeFocused();

    await trigger.press('Enter');
    await expect(search).toBeEmpty();
    await search.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAccessibleName(`Community site ${ORBIT_HOST}`);
  } finally {
    await server.close();
  }
});
