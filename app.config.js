// OTA (expo-updates) の配信先 URL を環境変数から注入する。
// public リポジトリに Tailscale ホスト名を書かないための薄いラッパー。
const base = require('./app.json').expo;

const apiBase = (process.env.EXPO_PUBLIC_API_BASE || '').trim().replace(/\/+$/, '');
const isHttps = apiBase.startsWith('https://');

// Web 版は agent-hub-host の /app/ に置く（publish_web.py が AGENT_HUB_WEB=1 を付けて書き出す）。
// ネイティブ（OTA・IPA）の書き出しには効かせない。
const web = process.env.AGENT_HUB_WEB === '1';

module.exports = {
  ...base,
  experiments: web ? { ...base.experiments, baseUrl: '/app' } : base.experiments,
  runtimeVersion: '3',
  updates: isHttps
    ? {
        url: `${apiBase}/api/ota/manifest`,
        enabled: true,
        checkAutomatically: 'ON_LOAD',
        fallbackToCacheTimeout: 2500,
      }
    : {
        enabled: false,
      },
};
