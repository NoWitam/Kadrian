/**
 * Element instances with the host's media in the rendered tree (D104.1,
 * D104.2): each instance mounts its photo by the asset its value names, the
 * default where it gives none, and shows its cued title from the time its cue
 * gives; the tree is the same whatever was rendered before.
 */
import { evaluateComposition } from '@kadrion/runtime';
import { elementMediaComposition, elementMediaGoldenTimestamps } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import { mountComposition, renderState } from '../src/index.js';
import { createRoot, elementOf, TRUSTED, validated } from './support.js';

const composition = validated(elementMediaComposition);
const urls = {
  'asset-font': 'data:font/ttf,',
  'asset-image': 'blob:image-a',
  'asset-photo-b': 'blob:image-b',
  'asset-photo-c': 'blob:image-c',
  'asset-audio': 'blob:audio-a',
  'asset-tone-b': 'blob:audio-b',
  'asset-tone-c': 'blob:audio-c',
};

function rendered(...times: number[]): HTMLElement {
  const root = createRoot();
  mountComposition(root, composition, urls, TRUSTED);
  for (const timeUs of times) renderState(root, evaluateComposition(composition, timeUs));
  return root;
}

describe('the mount of an element instance with media (D104)', () => {
  it('shows the photo each instance names, and the default where it names none', () => {
    const root = rendered(700_000);
    const source = (id: string): string | null | undefined =>
      elementOf(root, id).querySelector('img')?.getAttribute('src') ??
      elementOf(root, id).getAttribute('src');
    expect(source('card-a/card-photo')).toBe('blob:image-a');
    expect(source('card-b/card-photo')).toBe('blob:image-b');
    expect(source('card-c/card-photo')).toBe('blob:image-c');
  });

  it('shows each cued title from the time its cue gives, hidden before it (D42.4)', () => {
    const visibility = (timeUs: number, id: string): string =>
      elementOf(rendered(timeUs), `${id}/card-title`).style.getPropertyValue('visibility');
    expect(visibility(700_000, 'card-a')).toBe('hidden');
    expect(visibility(700_000, 'card-b')).toBe('');
    expect(visibility(1_200_000, 'card-c')).toBe('hidden');
    expect(visibility(2_000_000, 'card-c')).toBe('');
  });

  it('renders the same tree for the same time, whatever was rendered before', () => {
    for (const { timeUs } of elementMediaGoldenTimestamps) {
      const fresh = rendered(timeUs).innerHTML;
      expect(rendered(2_999_999, 0, timeUs).innerHTML).toBe(fresh);
    }
  });
});
