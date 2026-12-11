import ExpoModulesCore
import UIKit

// iPadOS 26 のウインドウ操作ボタン（信号機）が占める領域を測って JS へ渡す。
// ネイティブビュー（WindowControlsProbeView）を JS 側のルートに敷き、
// そのビューが属するウインドウごとに測る（複数ウインドウでも各ウインドウの値になる）。
public class WindowControlsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WindowControls")

    View(WindowControlsProbeView.self) {
      Events("onChange")
    }
  }
}

final class WindowControlsProbeView: ExpoView {
  let onChange = EventDispatcher()
  private var last: [String: Double]?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    backgroundColor = .clear
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    measure()
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    measure()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    measure()
  }

  func measure() {
    var left = 0.0
    var top = 0.0
    if #available(iOS 26.0, *), UIDevice.current.userInterfaceIdiom == .pad {
      let horizontal = layoutGuide(for: .safeArea(cornerAdaptation: .horizontal)).layoutFrame
      let vertical = layoutGuide(for: .safeArea(cornerAdaptation: .vertical)).layoutFrame
      left = max(0, Double(horizontal.minX - safeAreaInsets.left))
      // 信号機の領域の下端（ウインドウ上端からの距離）。縦中心合わせに使う。
      top = left > 0 ? max(0, Double(vertical.minY)) : 0
    }
    let insets = ["left": left.rounded(), "top": top.rounded()]
    guard insets != last else { return }
    last = insets
    onChange(insets)
  }
}
