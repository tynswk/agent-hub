import ExpoModulesCore
import UIKit

// iPadOS 26 のウインドウ操作ボタン（信号機）が占める領域を測って JS へ渡す。
// ウインドウ全体に透明なプローブビューを敷き、レイアウトが変わるたびに測り直す。
public class WindowControlsModule: Module {
  private var probe: WindowControlsProbe?
  private var last: [String: Double] = ["left": 0, "top": 0]
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("WindowControls")

    Events("onChange")

    Function("getInsets") { () -> [String: Double] in
      return self.last
    }

    OnCreate {
      DispatchQueue.main.async { self.install() }
      self.observer = NotificationCenter.default.addObserver(
        forName: UIScene.didActivateNotification, object: nil, queue: .main
      ) { [weak self] _ in self?.install() }
    }

    OnDestroy {
      if let observer = self.observer {
        NotificationCenter.default.removeObserver(observer)
      }
      self.probe?.removeFromSuperview()
      self.probe = nil
    }
  }

  private func install() {
    guard probe == nil || probe?.superview == nil else { return }
    let window = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap { $0.windows }
      .first { $0.isKeyWindow }
    guard let window else { return }
    let view = WindowControlsProbe(frame: window.bounds)
    view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.isUserInteractionEnabled = false
    view.backgroundColor = .clear
    view.onMeasure = { [weak self] insets in self?.update(insets) }
    window.addSubview(view)
    probe = view
    view.measure()
  }

  private func update(_ insets: [String: Double]) {
    guard insets != last else { return }
    last = insets
    sendEvent("onChange", insets)
  }
}

final class WindowControlsProbe: UIView {
  var onMeasure: (([String: Double]) -> Void)?

  override func layoutSubviews() {
    super.layoutSubviews()
    measure()
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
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
    onMeasure?(["left": left.rounded(), "top": top.rounded()])
  }
}
