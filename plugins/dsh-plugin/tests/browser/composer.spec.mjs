import { expect, test } from '@playwright/test';
import { serveArtifact } from './artifact-host.mjs';
import { API, expandIndieCommunity, interceptHost } from './community-panel.mjs';

async function openEditor(page) {
  const url = new URL('../../preview/index.html', import.meta.url);
  url.search = 'scene=ready&lang=en&frame=390';
  await page.goto(url.href);
  const community = page
    .locator('.dshc-im-chatrow--community')
    .filter({ hasText: '独立开发者社区' });
  await community.getByRole('button', { name: 'Expand community' }).click();
  await page.getByRole('button', { name: /^综合讨论/u }).click();
  return page.getByRole('textbox', { name: 'Write a message' });
}

for (const format of ['png', 'jpeg', 'webp']) {
  test(`copying a ${format} attachment puts a native image and the original file on the clipboard`, async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const editor = await openEditor(page);
    const mime = `image/${format}`;
    const bytes = await page.evaluate((type) => {
      const canvas = document.createElement('canvas');
      canvas.width = 2;
      canvas.height = 3;
      canvas.getContext('2d').fillRect(0, 0, 2, 3);
      return canvas.toDataURL(type).split(',')[1];
    }, mime);
    const file = { name: `stamp.${format}`, mimeType: mime, buffer: Buffer.from(bytes, 'base64') };
    await page.locator('input[type=file]').setInputFiles(file);
    const chip = editor.getByRole('button', { name: file.name });
    await expect.poll(() => chip.locator('img').evaluate((img) => img.naturalWidth)).toBe(2);
    await chip.click();
    await page.getByRole('button', { name: 'Copy', exact: true }).click();

    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(file.name);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const item = (await navigator.clipboard.read())[0];
          if (!item?.types.includes('image/png')) return null;
          const bitmap = await createImageBitmap(await item.getType('image/png'));
          const size = [bitmap.width, bitmap.height];
          bitmap.close();
          return { size, html: await (await item.getType('text/html')).text() };
        }),
      )
      .toEqual({ size: [2, 3], html: expect.stringContaining(`data:${mime};base64,${bytes}`) });

    await chip.click();
    await editor.press('Delete');
    await expect(chip).toHaveCount(0);
    await editor.press('Control+v');
    await expect(chip).toHaveCount(1);
    await expect.poll(() => chip.locator('img').evaluate((img) => img.naturalWidth)).toBe(2);
  });
}

test('a refused cut preserves the file, and Backspace removes only that attachment', async ({
  page,
  context,
}) => {
  // An empty grant makes the browser deny clipboard write permission.
  await context.grantPermissions([]);
  const editor = await openEditor(page);
  await editor.fill('AB');
  await editor.press('ArrowLeft');
  const file = { name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('original') };
  await page.locator('input[type=file]').setInputFiles(file);
  const chip = editor.getByRole('button', { name: file.name });
  await chip.click();
  await page.getByRole('button', { name: 'Cut', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Allow clipboard access');
  await expect(chip).toHaveCount(1);
  await editor.press('ArrowRight');
  await editor.press('Backspace');
  await expect(chip).toHaveCount(0);
  await expect(editor).toHaveText('AB');
});

test('native undo restores the attachment bytes and preview after deleting or typing over it', async ({
  page,
}) => {
  const editor = await openEditor(page);
  const source = '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="3"></svg>';
  const file = { name: 'tile.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(source) };
  await editor.fill('AB');
  await editor.press('ArrowLeft');
  await page.locator('input[type=file]').setInputFiles(file);
  const chip = editor.getByRole('button', { name: file.name });
  const image = chip.locator('img');
  const originalUrl = await image.getAttribute('src');
  await editor.press('Backspace');
  await expect(chip).toHaveCount(0);
  await editor.press('Control+z');
  await expect(image).not.toHaveAttribute('src', originalUrl);
  await expect.poll(() => image.evaluate((img) => img.naturalWidth)).toBe(2);

  await editor.press('Control+a');
  await page.keyboard.insertText('replacement');
  await expect(editor).toHaveText('replacement');
  await editor.press('Control+z');
  await expect.poll(() => image.evaluate((img) => img.naturalWidth)).toBe(2);
  expect(await image.evaluate(async (img) => (await fetch(img.src)).text())).toBe(source);
  await chip.click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(editor).toHaveText('AB');
});

test('mixed drafts keep file bytes and order through clipboard, room navigation and a failed upload', async ({
  page,
  context,
}) => {
  const server = await serveArtifact({ withHost: false });
  try {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: server.origin,
    });
    const bytes = 'local draft file';
    const sends = [];
    const uploads = [];
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/im/media')) uploads.push(request);
      if (path.endsWith('/im/command') && request.postDataJSON().action === 'im.messages.send')
        sends.push(request.postDataJSON());
    });
    let failNextUpload = true;
    await interceptHost(page, server.origin, (url) => {
      if (!failNextUpload || !url.pathname.endsWith('/im/media')) return;
      failNextUpload = false;
      return { status: 503, json: { error: { code: 'IM_BACKEND_UNAVAILABLE' } } };
    });
    await page.goto(server.origin);
    const panel = page.locator('.dshc-root');
    await expandIndieCommunity(panel);
    const general = panel.getByRole('button', { name: /^综合讨论/u });
    await general.click();
    const editor = panel.getByRole('textbox', { name: 'Write a message' });
    const send = panel.getByRole('button', { name: 'Send', exact: true });
    const chip = editor.locator('.dshc-im-composer__media');
    const order = () =>
      editor.evaluate((node) => {
        const content = node.cloneNode(true);
        for (const item of content.querySelectorAll('.dshc-im-composer__media'))
          item.replaceWith('[file]');
        return content.textContent;
      });
    await expect(send).toBeDisabled();
    await editor.fill('AB');
    await editor.press('Home');
    await editor.press('ArrowRight');
    await panel.getByRole('button', { name: 'Message tools' }).click();
    const chooserWait = page.waitForEvent('filechooser');
    await panel.getByRole('button', { name: 'File', exact: true }).click();
    await (
      await chooserWait
    ).setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from(bytes) });
    await expect.poll(order).toBe('A[file]B');
    await chip.click();
    await panel.getByRole('button', { name: 'Cut', exact: true }).click();
    await expect(chip).toHaveCount(0);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('notes.txt');
    await editor.press('End');
    await editor.press('Control+v');
    await expect.poll(order).toBe('AB[file]');
    await chip.click();
    await panel.getByRole('button', { name: 'Copy', exact: true }).click();
    await editor.press('Home');
    await editor.press('Control+v');
    await expect(chip).toHaveCount(2);
    await chip.last().click();
    await panel.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect.poll(order).toBe('[file]AB');
    await panel.getByRole('button', { name: 'Back', exact: true }).click();
    await general.click();
    await expect.poll(order).toBe('[file]AB');
    expect(uploads).toHaveLength(0);
    expect(sends).toHaveLength(0);
    await send.click();
    await expect(panel.getByRole('alert').filter({ hasText: 'Upload failed' })).toBeVisible();
    await expect.poll(order).toBe('[file]AB');
    expect(sends).toHaveLength(0);
    await send.click();
    await expect(
      panel
        .getByRole('log')
        .getByRole('link', { name: /notes\.txt/u })
        .last(),
    ).toHaveAttribute('download', 'notes.txt');
    await expect(send).toBeDisabled();
    await expect(editor).toBeEmpty();
    expect(sends).toMatchObject([
      { content: { type: 'text', text: 'AB' }, mediaIds: [expect.any(String)] },
    ]);
    const parts = uploads.filter((request) => request.method() === 'PUT');
    expect(parts.map((request) => request.postDataBuffer().toString())).toEqual([bytes]);
  } finally {
    await server.close();
  }
});

test('the editor sends on Enter, keeps Shift+Enter and IME confirmation in the draft', async ({
  page,
}) => {
  const server = await serveArtifact({ withHost: false });
  try {
    await interceptHost(page, server.origin);
    await page.goto(server.origin);
    const panel = page.locator('.dshc-root');
    await expandIndieCommunity(panel);
    await panel.getByRole('button', { name: /^综合讨论/u }).click();
    const editor = panel.getByRole('textbox', { name: 'Write a message' });
    await editor.fill('第一行');
    await editor.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    await expect(editor).toHaveText('第一行');
    await editor.press('End');
    await editor.press('Shift+Enter');
    await page.keyboard.insertText('第二行');
    await editor.press('Enter');
    await expect(panel.getByRole('log').getByText('第一行\n第二行', { exact: true })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  } finally {
    await server.close();
  }
});

test('a recorded voice clip stays in the draft until the user sends the WAV attachment', async ({
  playwright,
  channel,
}) => {
  const browser = await playwright.chromium.launch({
    channel,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  const server = await serveArtifact({ withHost: false });
  try {
    const page = await browser.newPage({ permissions: ['microphone'] });
    const requests = await interceptHost(page, server.origin);
    const chunks = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === API + 'im/media' && request.method() === 'PUT')
        chunks.push(request.postDataBuffer());
    });
    await page.goto(server.origin);
    const panel = page.locator('.dshc-root');
    await expandIndieCommunity(panel);
    await panel.getByRole('button', { name: /^综合讨论/u }).click();
    await panel.getByRole('button', { name: 'Message tools' }).click();
    await panel.getByRole('button', { name: 'Record voice message' }).click();
    const addRecording = panel.getByRole('button', { name: 'Add recording to draft' });
    await expect(addRecording).toBeEnabled();
    await expect(panel.locator('.dshc-im-composer__timer')).not.toHaveText('0:00');
    await addRecording.click();
    const editor = panel.getByRole('textbox', { name: 'Write a message' });
    await expect(editor.getByRole('button', { name: 'voice-message.wav' })).toBeVisible();
    expect(requests.filter(({ path }) => path === 'im/media')).toEqual([]);
    const send = panel.getByRole('button', { name: 'Send', exact: true });
    await send.click();
    const messages = panel.getByRole('log', { name: 'Messages' });
    await expect(messages.locator('audio[aria-label="voice-message.wav"]')).toBeVisible();
    await expect(send).toBeDisabled();
    await expect(editor).toBeEmpty();
    const audio = Buffer.concat(chunks);
    expect(audio.toString('ascii', 0, 4)).toBe('RIFF');
    expect(audio.toString('ascii', 8, 12)).toBe('WAVE');
    expect(audio.length).toBeGreaterThan(44);
  } finally {
    await browser.close();
    await server.close();
  }
});
