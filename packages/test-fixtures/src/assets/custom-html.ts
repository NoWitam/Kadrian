/**
 * The data and script assets of the composition of Custom HTML assets (D94.3):
 * one JSON value and one classic script, both UTF-8 text written here, so the
 * bytes are the same on every platform.
 */

/** The data of the chart: four bars, a title with a letter outside ASCII. */
export const CHART_DATA = Object.freeze({
  title: 'Zürich',
  bars: Object.freeze([3, 7, 5, 9]),
});

/**
 * A library the element runs before its html: it draws bars into a box from
 * values and a progress, reading nothing but its arguments.
 */
export const CHART_LIBRARY = [
  '(function () {',
  '  "use strict";',
  '  window.kadrionChart = Object.freeze({',
  '    draw: function (box, values, progress, color) {',
  '      var max = Math.max.apply(null, values);',
  '      box.textContent = "";',
  '      values.forEach(function (value, index) {',
  '        var bar = document.createElement("div");',
  '        bar.style.position = "absolute";',
  '        bar.style.bottom = "0";',
  '        bar.style.left = String(index * 60) + "px";',
  '        bar.style.width = "40px";',
  '        bar.style.height = String(Math.round((value / max) * 160 * progress)) + "px";',
  '        bar.style.background = color;',
  '        box.appendChild(bar);',
  '      });',
  '    },',
  '  });',
  '})();',
  '',
].join('\n');

/** The UTF-8 bytes of a text, by integer arithmetic alone. */
function utf8(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const character of text) {
    const point = character.codePointAt(0) ?? 0;
    if (point < 0x80) bytes.push(point);
    else if (point < 0x800) bytes.push(0xc0 | (point >> 6), 0x80 | (point & 0x3f));
    else if (point < 0x10000) {
      bytes.push(0xe0 | (point >> 12), 0x80 | ((point >> 6) & 0x3f), 0x80 | (point & 0x3f));
    } else {
      bytes.push(
        0xf0 | (point >> 18),
        0x80 | ((point >> 12) & 0x3f),
        0x80 | ((point >> 6) & 0x3f),
        0x80 | (point & 0x3f),
      );
    }
  }
  return Uint8Array.from(bytes);
}

export function generateChartData(): Uint8Array {
  return utf8(JSON.stringify(CHART_DATA));
}

export function generateChartLibrary(): Uint8Array {
  return utf8(CHART_LIBRARY);
}

/**
 * The two series of the composition of placed Custom HTML (D104.4, D104.11):
 * a title of characters of the fixture font and four bars each, one data
 * asset per placement, which an asset parameter chooses (D104.5).
 */
export const PLACED_SERIES = Object.freeze({
  'asset-series-a': Object.freeze({ title: 'Kadrion', bars: Object.freeze([3, 7, 5, 9]) }),
  'asset-series-b': Object.freeze({ title: 'Domain', bars: Object.freeze([8, 4, 6, 2]) }),
});

export function generateSeries(id: keyof typeof PLACED_SERIES): Uint8Array {
  return utf8(JSON.stringify(PLACED_SERIES[id]));
}
