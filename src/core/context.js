// Shared application context: Cesium viewer/scene, helpers, config, and lightweight event bus.
import { fetchWithRetry, fetchJSON, fetchText, RELIABILITY, getSourceStatus, listSourceStatuses } from './net.js';

export function createEventBus() {
  const listeners = new Map();
  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => off(event, fn);
  }
  function off(event, fn) {
    listeners.get(event)?.delete(fn);
  }
  function once(event, fn) {
    const wrap = (payload) => { off(event, wrap); fn(payload); };
    return on(event, wrap);
  }
  function emit(event, payload) {
    const set = listeners.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(payload); } catch (e) { console.error(`[bus:${event}]`, e); }
    }
  }
  return { on, off, once, emit };
}

export function createContext(opts) {
  const bus = createEventBus();
  const {
    Cesium,
    viewer,
    scene = viewer.scene,
    realism = null,
    LOW_POWER = false,
    STATIC = false,
    BASE = '/',
    CORS_PROXY = '',
    $,
    fmt,
    timeStr,
    escapeHtml,
    toast,
    requestRender,
    feedStatus,
    cameraCenter,
    flyTo,
  } = opts;

  const state = {
    viewMode: '3d',
    selected: null,
    tracking: false,
  };

  function api(path) {
    if (STATIC) return null;
    if (!path) return null;
    return path.startsWith('/') ? path : `/api/${path}`;
  }

  function data(file) {
    return `${BASE}data/${file}`;
  }

  const ctx = {
    Cesium,
    viewer,
    scene,
    realism,
    LOW_POWER,
    STATIC,
    BASE,
    CORS_PROXY,
    $,
    fmt,
    timeStr,
    escapeHtml,
    toast,
    requestRender,
    feedStatus,
    cameraCenter,
    flyTo,
    api,
    data,
    state,
    bus,
    on: bus.on,
    off: bus.off,
    once: bus.once,
    emit: bus.emit,
    fetchWithRetry,
    fetchJSON,
    fetchText,
    RELIABILITY,
    getSourceStatus,
    listSourceStatuses,
    // Wired during bootstrap:
    registry: null,
    selection: null,
    viewmode: null,
    extras: null,
  };

  return ctx;
}
