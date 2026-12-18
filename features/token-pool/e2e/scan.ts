import { readFile } from 'node:fs/promises';
import jsqr from 'jsqr';
import type { Download, Page } from '@playwright/test';

/** The bytes of a file the page gave the browser to save. */
export const bytesOf = async (download: Download): Promise<Uint8Array> => new Uint8Array(await readFile(await download.path()));

/** What a scanner reads from a PNG, drawn by the browser as an image viewer would. */
export async function scannedPng(page: Page, png: Uint8Array): Promise<string | null> {
  const image = await page.evaluate(async (base64) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${base64}`;
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = picture.naturalWidth;
    canvas.height = picture.naturalHeight;
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('no 2d canvas');
    context.drawImage(picture, 0, 0);
    const bytes = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let binary = '';
    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return { width: canvas.width, height: canvas.height, pixels: btoa(binary) };
  }, Buffer.from(png).toString('base64'));
  // jsqr is CommonJS: its default import is module.exports, and the decoder is its `default`.
  return jsqr.default(new Uint8ClampedArray(Buffer.from(image.pixels, 'base64')), image.width, image.height)?.data ?? null;
}
