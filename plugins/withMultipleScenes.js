// iPadOS の複数ウインドウを許可する。
// UIApplicationSceneManifest の UISceneConfigurations などは触らず、
// UIApplicationSupportsMultipleScenes だけを true にする。
const { withInfoPlist } = require('expo/config-plugins');

module.exports = (config) =>
  withInfoPlist(config, (cfg) => {
    const manifest = cfg.modResults.UIApplicationSceneManifest ?? {};
    cfg.modResults.UIApplicationSceneManifest = { ...manifest, UIApplicationSupportsMultipleScenes: true };
    return cfg;
  });
