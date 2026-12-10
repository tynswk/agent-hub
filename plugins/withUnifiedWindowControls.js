// iPadOS 26 のウインドウ操作ボタンを Unified スタイルにする。
// prebuild が生成する SceneDelegate.swift（ExpoAppSceneDelegate の継承クラス）に差し込む。
const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MARK = 'preferredWindowingControlStyle';
const SNIPPET = `  @available(iOS 26.0, *)
  func preferredWindowingControlStyle(for windowScene: UIWindowScene) -> UIWindowScene.WindowingControlStyle {
    return .unified
  }
`;

module.exports = (config) =>
  withDangerousMod(config, [
    'ios',
    (cfg) => {
      const iosDir = path.join(cfg.modRequest.projectRoot, 'ios');
      const dir = fs
        .readdirSync(iosDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && fs.existsSync(path.join(iosDir, d.name, 'SceneDelegate.swift')))
        .map((d) => path.join(iosDir, d.name, 'SceneDelegate.swift'))[0];
      if (!dir) throw new Error('withUnifiedWindowControls: SceneDelegate.swift が見つからない');
      let src = fs.readFileSync(dir, 'utf8');
      if (src.includes(MARK)) return cfg;
      if (!src.includes('ExpoAppSceneDelegate')) throw new Error('withUnifiedWindowControls: SceneDelegate の形が想定と違う');
      const i = src.lastIndexOf('}');
      src = `${src.slice(0, i)}${SNIPPET}${src.slice(i)}`;
      // UIWindowScene を使うため UIKit を import
      if (!/import UIKit/.test(src)) src = `import UIKit\n${src}`;
      fs.writeFileSync(dir, src);
      return cfg;
    },
  ]);
