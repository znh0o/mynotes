import { db } from '../data/store';
import type { Page } from '../data/model';
import { background, loadImages } from '../data/pdf';
import { drawItems } from '../engine/render';

// Keep every page's layout box in the document. Only nearby boxes hold pixel
// buffers; editor canvases can move between boxes without changing scrollTop.
export class ContinuousTrack {
  readonly slots: HTMLElement[] = [];
  private pages: (Page | undefined)[] = [];
  private observer?: IntersectionObserver;
  private rendering = new Set<number>();
  private generations: number[] = [];
  private ratios: number[] = [];
  private disposed = false;

  constructor(private stage: HTMLElement, private viewport: HTMLElement,
    private ids: string[], private scale: () => number) {}

  private pixelRatio(page: Page) {
    const budget = document.documentElement.dataset.deviceUi === 'phone' ? 600000 : 1200000;
    return Math.min(Math.max(1, this.scale() * devicePixelRatio), Math.sqrt(budget / (page.width * page.height)));
  }

  async start(active: HTMLElement, companion: HTMLElement, addButton: HTMLElement, index: number) {
    this.pages = await db.pages.bulkGet(this.ids);
    if (this.disposed) return;
    const fragment = document.createDocumentFragment();
    this.pages.forEach((page, i) => {
      const slot = document.createElement('div');
      slot.className = 'continuous-slot'; slot.dataset.pageIndex = String(i);
      slot.dataset.pageId = this.ids[i];
      const bg = document.createElement('canvas'), ink = document.createElement('canvas');
      bg.className = 'continuous-background'; ink.className = 'continuous-ink';
      slot.append(bg, ink);
      if (page?.thumbnail) {
        const thumb = document.createElement('img');
        thumb.className = 'continuous-thumb'; thumb.src = page.thumbnail; thumb.alt = '';
        slot.prepend(thumb);
      }
      this.slots.push(slot); this.generations.push(0); this.ratios.push(0); fragment.append(slot);
    });
    this.stage.replaceChildren(fragment, addButton);
    this.resize(this.scale());
    this.place(active, companion, index);
    this.observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const i = Number((entry.target as HTMLElement).dataset.pageIndex);
        if (entry.isIntersecting) void this.render(i);
        else if (Math.abs(i - this.visibleIndex()) > 3) this.clear(i);
      }
    }, { root: this.viewport, rootMargin: '140% 0px' });
    this.slots.forEach(slot => this.observer!.observe(slot));
    for (const i of [index + 2, index - 1]) void this.render(i);
  }

  matches(ids: string[]) {
    return this.ids.length === ids.length && this.ids.every((id, i) => id === ids[i]);
  }

  resize(scale: number) {
    this.slots.forEach((slot, i) => {
      const page = this.pages[i];
      slot.style.width = `${(page?.width || 794) * scale}px`;
      slot.style.height = `${(page?.height || 1123) * scale}px`;
    });
  }

  place(active: HTMLElement, companion: HTMLElement, index: number) {
    this.slots[index]?.append(active);
    // The last sheet has no following slot. Keep the hidden companion inside
    // the editor DOM so page setup and cleanup can still find its canvases.
    (this.slots[index + 1] || this.stage).append(companion);
    this.slots.forEach((slot, i) => slot.classList.toggle('editing', i === index || i === index + 1));
  }

  visibleIndex() {
    const marker = this.viewport.getBoundingClientRect().top + this.viewport.clientHeight * .52;
    const found = this.slots.findIndex(slot => slot.getBoundingClientRect().bottom > marker);
    return found < 0 ? Math.max(0, this.slots.length - 1) : found;
  }

  scrollTo(index: number) {
    const slot = this.slots[index];
    if (slot) this.viewport.scrollTop += slot.getBoundingClientRect().top - this.viewport.getBoundingClientRect().top - 18;
  }

  preview(index: number) {
    const canvas = this.slots[index]?.querySelector<HTMLCanvasElement>('.continuous-background');
    if (!canvas?.width || !canvas.height) return undefined;
    const copy = document.createElement('canvas');
    copy.width = canvas.width; copy.height = canvas.height;
    copy.getContext('2d')!.drawImage(canvas, 0, 0);
    return copy;
  }

  capture(index: number, sourceBg: HTMLCanvasElement, sourceInk: HTMLCanvasElement, page?: Page) {
    const slot = this.slots[index];
    if (!slot || !sourceBg.width || !sourceBg.height) return;
    this.generations[index]++;
    if (page) this.pages[index] = page;
    const width = this.pages[index]?.width || 794;
    const height = this.pages[index]?.height || 1123;
    const ratio = Math.min(sourceBg.width / width, this.pages[index] ? this.pixelRatio(this.pages[index]!) : 1);
    const pixelWidth = Math.max(1, Math.ceil(width * ratio));
    const pixelHeight = Math.max(1, Math.ceil(height * ratio));
    for (const [source, selector] of [[sourceBg, '.continuous-background'], [sourceInk, '.continuous-ink']] as const) {
      if (!source.width || !source.height) continue;
      const target = slot.querySelector<HTMLCanvasElement>(selector)!;
      target.width = pixelWidth; target.height = pixelHeight;
      target.getContext('2d')!.drawImage(source, 0, 0, pixelWidth, pixelHeight);
    }
    this.ratios[index] = pixelWidth / width;
    slot.classList.add('rendered');
  }

  async render(index: number) {
    const slot = this.slots[index];
    if (!slot || slot.classList.contains('editing') || this.rendering.has(index) || this.disposed) return;
    const known = this.pages[index];
    if (known && slot.classList.contains('rendered')) {
      const required = this.pixelRatio(known);
      if (this.ratios[index] >= required * .95) return;
    }
    const version = this.generations[index];
    this.rendering.add(index);
    const paper = document.createElement('canvas');
    try {
      const page = await db.pages.get(this.ids[index]);
      if (!page) return;
      this.pages[index] = page;
      await loadImages(page);
      const ratio = this.pixelRatio(page);
      await background(paper, page, ratio);
      if (this.disposed || version !== this.generations[index] || slot.classList.contains('editing')) return;
      const bg = slot.querySelector<HTMLCanvasElement>('.continuous-background')!;
      const ink = slot.querySelector<HTMLCanvasElement>('.continuous-ink')!;
      bg.width = paper.width; bg.height = paper.height;
      bg.getContext('2d')!.drawImage(paper, 0, 0);
      ink.width = paper.width; ink.height = paper.height;
      const ctx = ink.getContext('2d')!;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawItems(ctx, page.items);
      this.ratios[index] = ratio;
      slot.classList.add('rendered');
    } catch (error) {
      console.warn('Continuous page preview unavailable.', error);
    } finally {
      paper.width = paper.height = 0;
      this.rendering.delete(index);
    }
  }

  refreshNearby() {
    this.slots.forEach((slot, i) => {
      if (slot.classList.contains('editing')) return;
      const r = slot.getBoundingClientRect(), v = this.viewport.getBoundingClientRect();
      if (r.bottom > v.top - v.height * 2 && r.top < v.bottom + v.height * 2) void this.render(i);
    });
  }

  private clear(index: number) {
    const slot = this.slots[index];
    if (!slot || slot.classList.contains('editing')) return;
    this.generations[index]++;
    slot.querySelectorAll<HTMLCanvasElement>('canvas').forEach(canvas => { canvas.width = canvas.height = 0; });
    this.ratios[index] = 0;
    slot.classList.remove('rendered');
  }

  destroy(active: HTMLElement, companion: HTMLElement, addButton: HTMLElement) {
    this.disposed = true; this.observer?.disconnect();
    this.stage.replaceChildren(active, companion, addButton);
    this.slots.length = 0;
    this.pages.length = 0;
  }
}
