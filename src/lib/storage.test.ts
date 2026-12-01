import { describe, expect, it } from 'vitest';
import { isDataImageUrl, parseImageDataUrl } from './storage';

describe('storage image parsing', () => {
  it('parses supported base64 data URLs', () => {
    const parsed = parseImageDataUrl('data:image/png;base64,aGVsbG8=');
    expect(parsed).toMatchObject({ mime: 'image/png', extension: 'png' });
    expect(parsed?.buffer.toString()).toBe('hello');
  });

  it('rejects non-images, unsupported mime types and empty payloads', () => {
    expect(isDataImageUrl('https://example.com/a.png')).toBe(false);
    expect(parseImageDataUrl('data:text/plain;base64,aGVsbG8=')).toBeNull();
    expect(parseImageDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
    expect(parseImageDataUrl('data:image/jpeg;base64,')).toBeNull();
    expect(parseImageDataUrl('data:image/jpeg,abc')).toBeNull();
  });
});
