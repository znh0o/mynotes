import { test, expect } from './standalone-test';
import { PDFDocument, rgb } from 'pdf-lib';

test('continuous pages scroll vertically, accept ink, and remember the view', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: '새 노트', exact: true }).click();
  await page.locator('[name=title]').fill('연속 페이지 확인');
  await page.getByRole('button', { name: '노트 만들기', exact: true }).click();
  await expect(page.locator('.page-loading')).toBeHidden();
  await page.getByRole('button', { name: '페이지 목록', exact: true }).click();
  for (let index = 0; index < 3; index++) {
    await page.getByRole('button', { name: '페이지 추가', exact: true }).last().click();
    await expect(page.locator('.page-loading')).toBeHidden();
  }
  await page.getByRole('button', { name: '1페이지', exact: true }).click();
  await page.getByRole('button', { name: '보기 옵션' }).click();
  await page.locator('[data-action=continuous-page]').click();
  await page.getByRole('button', { name: '보기 옵션' }).click();
  await expect(page.locator('.paper-stage')).toHaveClass(/continuous/);
  const first = (await page.locator('.paper-sizing').boundingBox())!;
  const second = (await page.locator('.spread-companion').boundingBox())!;
  expect(second.y - first.y - first.height).toBeGreaterThanOrEqual(7);
  expect(second.y - first.y - first.height).toBeLessThanOrEqual(10);
  const box = (await page.locator('.spread-live').boundingBox())!;
  await page.mouse.move(box.x + 50, box.y + 60); await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 75, { steps: 8 }); await page.mouse.up();
  const viewport = page.locator('.paper-viewport');
  await viewport.evaluate(el => { el.scrollTop = 1700; });
  await expect(page.locator('.page-position')).toHaveText('2 / 4');
  await expect(page.locator('.spread-companion')).toHaveAttribute('aria-label', '3페이지');
  await viewport.evaluate(el => { el.scrollTop = 1700; });
  await expect(page.locator('.page-position')).toHaveText('3 / 4');
  await viewport.evaluate(el => { el.scrollTop = 0; });
  await page.mouse.move((await viewport.boundingBox())!.x + 30, (await viewport.boundingBox())!.y + 30);
  await page.mouse.wheel(0, -120);
  await expect(page.locator('.page-position')).toHaveText('2 / 4');
  await page.getByRole('button', { name: '서재로 돌아가기' }).click();
  await page.getByRole('button', { name: '연속 페이지 확인 열기' }).click();
  await expect(page.locator('.paper-stage')).toHaveClass(/continuous/);
  const savedInk = await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('mynotes-v1'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    const pages = await new Promise<any[]>((resolve, reject) => {
      const request = database.transaction('pages').objectStore('pages').getAll();
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    database.close(); return pages.filter(sheet => sheet.items.some((item: any) => item.kind === 'stroke')).length;
  });
  expect(savedInk).toBe(1);
  await page.getByRole('button', { name: '보기 옵션' }).click();
  await page.locator('[data-action=continuous-page]').click();
  await expect(page.locator('.paper-stage')).not.toHaveClass(/continuous/);
});

test('new paper is white and finger panning coasts after release', async ({ page, context }) => {
  await page.goto('./');
  await page.getByRole('button', { name: '새 노트', exact: true }).click();
  await page.locator('[name=title]').fill('흰 종이');
  await page.getByRole('button', { name: '노트 만들기', exact: true }).click();
  await expect(page.locator('.page-loading')).toBeHidden();
  await expect.poll(() => page.locator('#paper-background').evaluate(canvas => {
    const sheet = canvas as HTMLCanvasElement;
    return [...sheet.getContext('2d')!.getImageData(2, 2, 1, 1).data].slice(0, 3);
  })).toEqual([255, 255, 255]);
  await page.getByRole('button', { name: '보기 옵션' }).click();
  for (let index = 0; index < 3; index++) await page.locator('#view-options-panel [data-action=zoom-in]').click();
  await page.getByRole('button', { name: '보기 옵션' }).click();
  const viewport = page.locator('.paper-viewport');
  const rect = (await viewport.boundingBox())!;
  const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
  await viewport.evaluate(el => { el.scrollTop = 140; });
  const cdp = await context.newCDPSession(page);
  const touch = (offset: number) => ({ x, y: y + offset, radiusX: 12, radiusY: 12, force: .5 });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touch(70)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [touch(-60)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const released = await viewport.evaluate(el => el.scrollTop);
  await expect.poll(() => viewport.evaluate(el => el.scrollTop)).toBeGreaterThan(released + 4);
  await cdp.detach();
});

test('imported PDF pages remain visible while continuous scrolling advances', async ({ page }) => {
  await page.goto('./');
  const pdf = await PDFDocument.create();
  for (const color of [rgb(.9, .94, 1), rgb(1, .9, .8), rgb(.85, 1, .9)]) {
    pdf.addPage([600, 800]).drawRectangle({ x: 80, y: 200, width: 440, height: 400, color });
  }
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'PDF 가져오기', exact: true }).click();
  await (await chooser).setFiles({ name: '연속 PDF.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await expect(page.locator('.page-loading')).toBeHidden();
  await page.getByRole('button', { name: '보기 옵션' }).click();
  await page.locator('[data-action=continuous-page]').click();
  await page.getByRole('button', { name: '보기 옵션' }).click();
  await expect.poll(() => page.locator('.spread-background').evaluate(canvas => {
    const sheet = canvas as HTMLCanvasElement;
    const data = sheet.getContext('2d')!.getImageData(sheet.width / 2, sheet.height / 2, 1, 1).data;
    return data[0] > 245 && data[2] < 230;
  })).toBe(true);
  await page.locator('.paper-viewport').evaluate(el => { el.scrollTop = 1700; });
  await expect(page.locator('.page-position')).toHaveText('2 / 3');
  await expect(page.locator('.spread-companion')).toHaveAttribute('aria-label', '3페이지');
});

test('previous default ivory paper becomes white without changing written items', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: '새 노트', exact: true }).click();
  await page.locator('[name=title]').fill('기존 속지');
  await page.getByRole('button', { name: '노트 만들기', exact: true }).click();
  await expect(page.locator('.page-loading')).toBeHidden();
  await page.getByRole('button', { name: '서재로 돌아가기' }).click();
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('mynotes-v1'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction('pages', 'readwrite');
      const store = tx.objectStore('pages');
      const request = store.getAll();
      request.onsuccess = () => {
        const sheet = request.result.find(item => item.paperColor === '#ffffff' && !item.pdfAssetId);
        sheet.paperColor = '#fffefb'; sheet.items = [{ id: crypto.randomUUID(), kind: 'shape', shape: 'line', x: 10, y: 10, w: 20, h: 0, color: '#123456', width: 2 }];
        store.put(sheet);
      };
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    });
    database.close();
  });
  await page.reload();
  await page.getByRole('button', { name: '기존 속지 열기' }).click();
  await expect.poll(() => page.locator('#paper-background').evaluate(canvas => {
    const sheet = canvas as HTMLCanvasElement;
    return [...sheet.getContext('2d')!.getImageData(2, 2, 1, 1).data].slice(0, 3);
  })).toEqual([255, 255, 255]);
  const savedColor = async () => page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('mynotes-v1'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    const pages = await new Promise<any[]>((resolve, reject) => {
      const request = database.transaction('pages').objectStore('pages').getAll();
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    database.close(); return pages.find(item => item.items.some((entry: any) => entry.color === '#123456'))?.paperColor;
  });
  await expect.poll(savedColor).toBe('#ffffff');
});
