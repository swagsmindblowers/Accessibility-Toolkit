// "Sight": the page as different people may see it. Renders the top of the page in several modes so the owner (and
// the human-testing session) can look at them, and so later checks can measure what is on screen.
//
// These are SIMULATIONS. The colour-blindness pictures use published colour matrices; they approximate, and are not
// anyone's actual experience. Forced colours is Chrome's emulation of Windows High Contrast.

export const MODES = [
  { mode: 'normal', label: 'Normal view', width: 1280, height: 800, describe: 'as it looks on a computer screen' },
  { mode: 'zoom200', label: 'Zoomed in to 200%', width: 640, height: 800, describe: 'zoomed in to 200 per cent, which is a 640 pixel wide layout' },
  { mode: 'reflow320', label: 'Small phone, or zoomed in to 400%', width: 320, height: 640, describe: 'at 320 pixels wide, like a small phone or 400 per cent zoom' },
  { mode: 'forced-colors', label: 'Windows High Contrast', width: 1280, height: 800, describe: 'in forced colours, like Windows High Contrast, where the system replaces the colours' },
  { mode: 'dark', label: 'Dark mode', width: 1280, height: 800, describe: 'in dark mode, for people whose device asks sites to use dark colours' },
  { mode: 'greyscale', label: 'Greyscale (no colour)', width: 1280, height: 800, describe: 'in shades of grey, with all colour removed' },
  { mode: 'red-green', label: 'Red-green colour blindness (simulated)', width: 1280, height: 800, describe: 'as a simulation of red-green colour blindness' },
  { mode: 'blue-yellow', label: 'Blue-yellow colour blindness (simulated)', width: 1280, height: 800, describe: 'as a simulation of blue-yellow colour blindness' },
];

// Colour blindness matrices (Machado, Oliveira and Fernandes 2009, severity 1.0), applied as an SVG filter.
export const MATRICES = {
  'red-green': [0.367322, 0.860646, -0.227968, 0, 0, 0.280085, 0.672501, 0.047413, 0, 0, -0.01182, 0.04294, 0.968881, 0, 0, 0, 0, 0, 1, 0],
  'blue-yellow': [1.255528, -0.076749, -0.178779, 0, 0, -0.078411, 0.930809, 0.147602, 0, 0, 0.004733, 0.691367, 0.3039, 0, 0, 0, 0, 0, 1, 0],
};

const FILTER_ID = 'a11y-sight-filter';

// Runs in the page: put a filter on the whole page, or take it off.
function setFilter({ css, matrix, id }) {
  document.getElementById(id + '-svg')?.remove();
  if (window.__a11ySightSheet) {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== window.__a11ySightSheet);
    window.__a11ySightSheet = null;
  }
  if (!css && !matrix) return;
  let filter = css;
  if (matrix) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('id', id + '-svg'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
    svg.style.position = 'absolute';
    svg.innerHTML = `<filter id="${id}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${matrix.join(' ')}"/></filter>`;
    document.documentElement.appendChild(svg);
    filter = `url(#${id})`;
  }
  const sheet = new CSSStyleSheet(); // adopted sheets are not blocked by a site's content security policy
  sheet.replaceSync(`html { filter: ${filter} !important; }`);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  window.__a11ySightSheet = sheet;
}

// Takes every render for one page. Returns [{ mode, label, describe, width, height, bytes: Buffer }].
// The page is put back as it was (size, media settings, filters) even if a screenshot fails.
export async function renderModes(page, { quality = 55 } = {}) {
  const start = page.viewportSize() || { width: 1280, height: 800 };
  const out = [];
  const shoot = async (m) => {
    const bytes = await page.screenshot({ type: 'jpeg', quality, animations: 'disabled', caret: 'hide' });
    out.push({ mode: m.mode, label: m.label, describe: m.describe, width: m.width, height: m.height, bytes });
  };
  try {
    for (const m of MODES) {
      try {
        await page.setViewportSize({ width: m.width, height: m.height });
        await page.emulateMedia({ forcedColors: m.mode === 'forced-colors' ? 'active' : 'none', colorScheme: m.mode === 'dark' ? 'dark' : 'light' });
        const filter = m.mode === 'greyscale' ? { css: 'grayscale(1)', id: FILTER_ID }
          : MATRICES[m.mode] ? { matrix: MATRICES[m.mode], id: FILTER_ID } : { id: FILTER_ID };
        await page.evaluate(setFilter, filter);
        await page.waitForTimeout(120);   // let the layout settle after the change
        await shoot(m);
      } catch { /* one mode failing must not lose the rest */ }
    }
  } finally {
    await page.evaluate(setFilter, { id: FILTER_ID }).catch(() => {});
    await page.emulateMedia({ forcedColors: null, colorScheme: null }).catch(() => {});
    await page.setViewportSize(start).catch(() => {});
  }
  return out;
}
