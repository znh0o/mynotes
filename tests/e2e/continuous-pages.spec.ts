import { test, expect } from './standalone-test';
import { PDFDocument, rgb } from 'pdf-lib';

test('continuous pages scroll vertically, accept ink, and remember the view', async ({ page, context }) => {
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
  await expect(page.locator('.continuous-slot')).toHaveCount(4);
  const first = (await page.locator('.paper-sizing').boundingBox())!;
  const second = (await page.locator('.spread-companion').boundingBox())!;
  expect(second.y - first.y - first.height).toBeGreaterThanOrEqual(7);
  expect(second.y - first.y - first.height).toBeLessThanOrEqual(10);
  const box = (await page.locator('.spread-live').boundingBox())!;
  await page.mouse.move(box.x + 50, box.y + 60); await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 75, { steps: 8 }); await page.mouse.up();
  const viewport = page.locator('.paper-viewport');
  const initialLayout = await viewport.evaluate(el => ({
    height: el.scrollHeight,
    slots: [...el.querySelectorAll('.continuous-slot')].map(slot => slot.getBoundingClientRect().top + el.scrollTop),
  }));
  await viewport.evaluate(el => {
    const slot = el.querySelectorAll('.continuous-slot')[1];
    el.scrollTop += slot.getBoundingClientRect().top - el.getBoundingClientRect().top - 18;
  });
  await expect(page.locator('.page-position')).toHaveText('2 / 4');
  await expect(page.locator('.spread-companion')).toHaveAttribute('aria-label', '3페이지');
  await viewport.evaluate(el => {
    const slot = el.querySelectorAll('.continuous-slot')[2];
    el.scrollTop += slot.getBoundingClientRect().top - el.getBoundingClientRect().top - 18;
  });
  await expect(page.locator('.page-position')).toHaveText('3 / 4');
  const laterLayout = await viewport.evaluate(el => ({
    height: el.scrollHeight,
    slots: [...el.querySelectorAll('.continuous-slot')].map(slot => slot.getBoundingClientRect().top + el.scrollTop),
  }));
  expect(laterLayout.height).toBe(initialLayout.height);
  laterLayout.slots.forEach((top, i) => expect(Math.abs(top - initialLayout.slots[i])).toBeLessThan(1));
  await viewport.evaluate(el => { el.scrollTop = 0; });
  await page.mouse.move((await viewport.boundingBox())!.x + 30, (await viewport.boundingBox())!.y + 30);
  await page.mouse.wheel(0, -120);
  await expect(page.locator('.page-position')).toHaveText('1 / 4');
  await viewport.evaluate(el => { el.scrollTop = 0; });
  const touchBox = (await viewport.boundingBox())!;
  const cdp = await context.newCDPSession(page);
  const finger = (offset: number) => ({ x: touchBox.x + touchBox.width / 2, y: touchBox.y + touchBox.height / 2 + offset, radiusX: 10, radiusY: 10 });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [finger(-60)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [finger(60)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.page-position')).toHaveText('1 / 4');
  await cdp.detach();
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

test('continuous view reopens a single-page note and a note last viewed on its final page', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: '새 노트', exact: true }).click();
  await page.locator('[name=title]').fill('마지막 페이지 복구');
  await page.getByRole('button', { name: '노트 만들기', exact: true }).click();
  await expect(page.locator('.page-loading')).toBeHidden();
  await page.getByRole('button', { name: '보기 옵션' }).click();
  await page.locator('[data-action=continuous-page]').click();
  await expect(page.locator('.continuous-slot')).toHaveCount(1);
  await expect(page.locator('.spread-companion')).toBeHidden();
  await page.getByRole('button', { name: '서재로 돌아가기' }).click();
  await page.getByRole('button', { name: '마지막 페이지 복구 열기' }).click();
  await expect(page.locator('.page-loading')).toBeHidden();
  await expect(page.locator('.page-position')).toHaveText('1 / 1');
  await page.getByRole('button', { name: '페이지 추가', exact: true }).last().click();
  await expect(page.locator('.page-loading')).toBeHidden();
  await expect(page.locator('.page-position')).toHaveText('2 / 2');
  await page.getByRole('button', { name: '서재로 돌아가기' }).click();
  await page.getByRole('button', { name: '마지막 페이지 복구 열기' }).click();
  await expect(page.locator('.page-loading')).toBeHidden();
  await expect(page.locator('.page-position')).toHaveText('2 / 2');
  await expect(page.locator('.continuous-slot')).toHaveCount(2);
  const viewport = page.locator('.paper-viewport');
  await viewport.dispatchEvent('wheel', { deltaY: 3000, ctrlKey: true });
  await expect(page.locator('#zoom-value')).toHaveText('20%');
  await viewport.dispatchEvent('wheel', { deltaY: -3000, ctrlKey: true });
  await expect(page.locator('#zoom-value')).toHaveText('400%');
  await expect.poll(() => page.locator('#paper-background').evaluate(el => {
    const canvas = el as HTMLCanvasElement;
    return canvas.width * canvas.height;
  })).toBeGreaterThan(0);
  expect(await page.locator('#paper-ink').evaluate(el => {
    const canvas = el as HTMLCanvasElement;
    return canvas.width * canvas.height;
  })).toBeLessThan(6100000);
  await page.getByRole('button', { name: '서재로 돌아가기' }).click();
  await page.getByRole('button', { name: '마지막 페이지 복구 열기' }).click();
  await expect(page.locator('.page-loading')).toBeHidden();
  await expect(page.locator('.page-position')).toHaveText('2 / 2');
  await page.getByRole('button', { name: '이전 페이지' }).click();
  await expect(page.locator('.page-loading')).toBeHidden();
  await expect(page.locator('.page-position')).toHaveText('1 / 2');
});

test('new paper is white and native finger scrolling keeps its fling and pinch', async ({ page, context }) => {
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
  await page.locator('#paper-live').evaluate(canvas => {
    (window as any).nativeScrollCancels = 0;
    canvas.addEventListener('pointercancel', event => {
      if ((event as PointerEvent).pointerType === 'touch') (window as any).nativeScrollCancels++;
    });
  });
  expect(await viewport.evaluate(el => getComputedStyle(el).touchAction)).toBe('pan-x pan-y');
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
  expect(await page.evaluate(() => (window as any).nativeScrollCancels)).toBeGreaterThan(0);
  const oldScale = await page.locator('#zoom-value').textContent();
  const points = (distance: number) => [
    { id: 1, x: x - distance / 2, y }, { id: 2, x: x + distance / 2, y },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(100) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(180) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => page.locator('#zoom-value').textContent()).not.toBe(oldScale);
  await page.getByRole('button', { name: '필기 옵션' }).click();
  await page.locator('label.finger-switch').filter({ has: page.locator('#finger-drawing') }).click();
  expect(await viewport.evaluate(el => getComputedStyle(el).touchAction)).toBe('none');
  await page.getByRole('button', { name: '필기 옵션 닫기' }).click();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 60, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.getByRole('button', { name: '실행 취소 (Ctrl+Z)' })).toBeEnabled();
  await cdp.detach();
});

test('imported PDF pages remain visible during a fast finger flick', async ({ page, context }) => {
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
  await page.evaluate(() => {
    (window as any).blankPageFrames = 0;
    (window as any).sampledPageFrames = 0;
    (window as any).samplePageFrames = true;
    const sample = () => {
      if (!(window as any).samplePageFrames) return;
      const canvas = document.querySelector<HTMLCanvasElement>('#paper-background')!;
      if (canvas.width && canvas.height) {
        const pixel = canvas.getContext('2d')!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
        (window as any).sampledPageFrames++;
        if (pixel[0] > 245 && pixel[1] > 245 && pixel[2] > 245) (window as any).blankPageFrames++;
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  const viewport = page.locator('.paper-viewport');
  await viewport.evaluate(el => { el.scrollTop = 900; });
  const rect = (await viewport.boundingBox())!;
  const cdp = await context.newCDPSession(page);
  const touch = (offset: number) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 + offset, radiusX: 10, radiusY: 10 });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touch(170)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [touch(-180)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.page-position')).toHaveText('2 / 3');
  await expect(page.locator('.spread-companion')).toHaveAttribute('aria-label', '3페이지');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const frames = await page.evaluate(() => {
    (window as any).samplePageFrames = false;
    return [(window as any).sampledPageFrames, (window as any).blankPageFrames];
  });
  expect(frames[0]).toBeGreaterThan(0);
  expect(frames[1]).toBe(0);
  await cdp.detach();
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
      const tx = database.transaction(['notes', 'pages'], 'readwrite');
      const store = tx.objectStore('pages');
      const request = tx.objectStore('notes').getAll();
      request.onsuccess = () => {
        const note = request.result.find(item => item.title === '기존 속지');
        const pageRequest = store.get(note.pageIds[0]);
        pageRequest.onsuccess = () => {
          const sheet = pageRequest.result;
          sheet.paperColor = '#fffefb'; sheet.items = [{ id: crypto.randomUUID(), kind: 'shape', shape: 'line', x: 10, y: 10, w: 20, h: 0, color: '#123456', width: 2 }];
          store.put(sheet);
        };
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
