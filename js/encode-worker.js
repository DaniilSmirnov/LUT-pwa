// Pure-JS JPEG encoding for photos larger than the browser lets a canvas be
// (iOS Safari: 16.7 MP). vendor/jpeg-encoder.js is jpeg-js 0.4.4 (BSD-3).
/* global encode */
importScripts('../vendor/jpeg-encoder.js');

self.onmessage = ({ data }) => {
  try {
    const { rgba, width, height, quality } = data;
    const r = encode({ data: new Uint8Array(rgba), width, height }, quality);
    self.postMessage({ ok: true, jpeg: r.data.buffer }, [r.data.buffer]);
  } catch (e) {
    self.postMessage({ ok: false, error: String(e && e.message || e) });
  }
};
