/**
 * The loop of a frame sequence (D28.4) with the video frames of the next
 * frame read ahead (D50.5): the source is asked one call at a time and in the
 * order of the frames, each frame is rendered with the frames of its own time
 * and delivered in order, and a call in flight ends before a failed loop
 * returns. Stand-ins of the source and the page record every step.
 */
import { describe, expect, it } from 'vitest';

import { framesInTurn } from '../src/render.js';
import type { NodeVideoFrame } from '../src/video.js';

/** A promise and the function that resolves it. */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const grid = [0, 1, 2, 3].map((index) => ({ index, timeUs: index * 33_333 }));

/** The one frame a stand-in source gives for `timeUs`. */
function framesOf(timeUs: number): NodeVideoFrame[] {
  return [{ nodeId: 'clip', mediaType: 'image/png', bytes: new Uint8Array([timeUs % 251]) }];
}

/** A source that logs its calls and answers each after a turn of the event loop. */
function source(log: string[], failAt?: number) {
  let inFlight = 0;
  return {
    maxInFlight: 0,
    async framesAt(timeUs: number): Promise<readonly NodeVideoFrame[]> {
      inFlight += 1;
      this.maxInFlight = Math.max(this.maxInFlight, inFlight);
      log.push(`read ${String(timeUs)}`);
      await new Promise((done) => setTimeout(done, 1));
      inFlight -= 1;
      log.push(`read ${String(timeUs)} done`);
      if (timeUs === failAt) throw new Error('undecodable');
      return framesOf(timeUs);
    },
  };
}

describe('the frame loop with the next video frame read ahead (D28.4, D50.5)', () => {
  it('asks the source in the order of the frames, one call at a time, while the page renders', async () => {
    const log: string[] = [];
    const videos = source(log);
    const rendered: [number, readonly NodeVideoFrame[]][] = [];
    const delivered: number[] = [];
    await framesInTurn(
      grid,
      videos,
      async (index, timeUs, videoFrames) => {
        log.push(`render ${String(index)}`);
        rendered.push([timeUs, videoFrames]);
        // The page takes longer than a read: the next read ends meanwhile.
        await new Promise((done) => setTimeout(done, 5));
        log.push(`render ${String(index)} done`);
        return new Uint8Array([index]);
      },
      async ({ index, png }) => {
        expect([...png]).toEqual([index]);
        delivered.push(index);
        await Promise.resolve();
      },
    );
    expect(log.filter((line) => line.startsWith('read') && !line.endsWith('done'))).toEqual(
      grid.map(({ timeUs }) => `read ${String(timeUs)}`),
    );
    expect(videos.maxInFlight).toBe(1);
    expect(rendered).toEqual(grid.map(({ timeUs }) => [timeUs, framesOf(timeUs)]));
    expect(delivered).toEqual([0, 1, 2, 3]);
    // The read of frame 1 starts before frame 0 is rendered, and none after the last frame.
    expect(log.indexOf(`read ${String(grid[1]?.timeUs)}`)).toBeLessThan(
      log.indexOf('render 0 done'),
    );
    expect(log.filter((line) => line.startsWith('read'))).toHaveLength(grid.length * 2);
  });

  it('fails with the failed read at its own frame, after the frames before it', async () => {
    const log: string[] = [];
    const delivered: number[] = [];
    await expect(
      framesInTurn(
        grid,
        source(log, grid[2]?.timeUs),
        (index) => Promise.resolve(new Uint8Array([index])),
        ({ index }) => {
          delivered.push(index);
          return Promise.resolve();
        },
      ),
    ).rejects.toThrow('undecodable');
    expect(delivered).toEqual([0, 1]);
    expect(log.some((line) => line.startsWith(`read ${String(grid[3]?.timeUs)}`))).toBe(false);
  });

  it('lets the read in flight end before a failed render returns', async () => {
    const log: string[] = [];
    const page = deferred();
    const loop = framesInTurn(
      grid,
      source(log),
      async (index) => {
        await page.promise;
        throw new Error(`page ${String(index)}`);
      },
      () => Promise.resolve(),
    );
    page.resolve();
    await expect(loop).rejects.toThrow('page 0');
    expect(log.at(-1)).toBe(`read ${String(grid[1]?.timeUs)} done`);
  });

  it('renders every frame with no video frames and asks nothing without a source', async () => {
    const seen: (readonly NodeVideoFrame[])[] = [];
    await framesInTurn(
      grid,
      null,
      (index, _timeUs, videoFrames) => {
        seen.push(videoFrames);
        return Promise.resolve(new Uint8Array([index]));
      },
      () => Promise.resolve(),
    );
    expect(seen).toEqual(grid.map(() => []));
  });
});
