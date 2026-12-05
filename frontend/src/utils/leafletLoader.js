const LEAFLET_CSS_ID = 'rideshare-leaflet-css';
const LEAFLET_JS_ID = 'rideshare-leaflet-js';
const LEAFLET_CSS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_CSS_INTEGRITY = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
const LEAFLET_JS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
const LEAFLET_JS_INTEGRITY = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';

let leafletLoaderPromise = null;

function ensureLeafletCss() {
  if (document.getElementById(LEAFLET_CSS_ID)) return;
  const link = document.createElement('link');
  link.id = LEAFLET_CSS_ID;
  link.rel = 'stylesheet';
  link.href = LEAFLET_CSS_URL;
  link.integrity = LEAFLET_CSS_INTEGRITY;
  link.crossOrigin = '';
  document.head.appendChild(link);
}

/**
 * Dynamically loads Leaflet 1.9.4 CSS + JS once and returns window.L.
 */
export function loadLeafletSdk() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Map can only load in a browser.'));
  }

  ensureLeafletCss();

  if (window.L?.map) {
    return Promise.resolve(window.L);
  }

  if (leafletLoaderPromise) {
    return leafletLoaderPromise;
  }

  leafletLoaderPromise = new Promise((resolve, reject) => {
    const existingScript = document.getElementById(LEAFLET_JS_ID);

    const timeoutId = window.setTimeout(() => {
      leafletLoaderPromise = null;
      reject(new Error('Timed out while loading OpenStreetMap viewer.'));
    }, 10000);

    const handleReady = () => {
      window.clearTimeout(timeoutId);
      if (window.L?.map) {
        resolve(window.L);
      } else {
        leafletLoaderPromise = null;
        reject(new Error('Leaflet loaded without map support.'));
      }
    };

    if (existingScript) {
      existingScript.addEventListener('load', handleReady, { once: true });
      existingScript.addEventListener(
        'error',
        () => {
          window.clearTimeout(timeoutId);
          leafletLoaderPromise = null;
          reject(new Error('Could not load OpenStreetMap viewer.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.id = LEAFLET_JS_ID;
    script.src = LEAFLET_JS_URL;
    script.integrity = LEAFLET_JS_INTEGRITY;
    script.crossOrigin = '';
    script.async = true;

    script.onload = handleReady;
    script.onerror = () => {
      window.clearTimeout(timeoutId);
      leafletLoaderPromise = null;
      script.remove();
      reject(new Error('Could not load OpenStreetMap viewer. Check your internet connection.'));
    };

    document.head.appendChild(script);
  });

  return leafletLoaderPromise;
}

