import ExpoModulesCore
import UIKit
import UniformTypeIdentifiers

final class FileDndArea: ExpoView, UIDropInteractionDelegate {
  let onMove = EventDispatcher()
  let onReceiving = EventDispatcher()
  let onFiles = EventDispatcher()

  var root: DropTarget?
  var topInset: CGFloat = 0
  var tint: UIColor = .clear

  private let springDelay: CFTimeInterval = 0.7
  private let edge: CGFloat = 56
  private let frameLayer = CALayer()

  private var point: CGPoint?
  private var payloads: [DragPayload]? // nil は外部からのドラッグ
  private var link: CADisplayLink?
  private var springRow: FileDndRow?
  private var springStart: CFTimeInterval = 0
  private weak var scroller: UIScrollView?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    frameLayer.borderWidth = 2
    frameLayer.zPosition = 1000
    frameLayer.isHidden = true
    layer.addSublayer(frameLayer)
    addInteraction(UIDropInteraction(delegate: self))
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil { finish() }
  }

  // MARK: 判定

  private func local(_ session: UIDropSession) -> [DragPayload]? {
    guard let items = session.localDragSession?.items else { return nil }
    let list = items.compactMap { $0.localObject as? DragPayload }
    return list.isEmpty ? nil : list
  }

  private func row(at p: CGPoint) -> FileDndRow? {
    var view = hitTest(p, with: nil)
    while let v = view, v !== self {
      if let row = v as? FileDndRow { return row }
      view = v.superview
    }
    return nil
  }

  // JS の canDrop（lib/drive/items.ts）と同じ規則。落としたあとに JS 側でもう一度ふるいにかける
  private func accepts(_ target: DropTarget) -> Bool {
    guard let payloads else { return true }
    if payloads.contains(where: { target.chain.contains($0.key) }) { return false }
    return payloads.contains { $0.parent != target.key }
  }

  private func target(at p: CGPoint) -> DropTarget? {
    guard let t = row(at: p)?.target ?? root, accepts(t) else { return nil }
    return t
  }

  // MARK: UIDropInteractionDelegate

  func dropInteraction(_ interaction: UIDropInteraction, canHandle session: UIDropSession) -> Bool {
    local(session) != nil || session.hasItemsConforming(toTypeIdentifiers: [UTType.item.identifier])
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidUpdate session: UIDropSession) -> UIDropProposal {
    let p = session.location(in: self)
    point = p
    payloads = local(session)
    startLink()
    let t = target(at: p)
    highlight(t)
    guard t != nil else { return UIDropProposal(operation: .forbidden) }
    return UIDropProposal(operation: payloads == nil ? .copy : .move)
  }

  func dropInteraction(_ interaction: UIDropInteraction, sessionDidExit session: UIDropSession) { finish() }
  func dropInteraction(_ interaction: UIDropInteraction, sessionDidEnd session: UIDropSession) { finish() }

  func dropInteraction(_ interaction: UIDropInteraction, performDrop session: UIDropSession) {
    payloads = local(session)
    let found = target(at: session.location(in: self))
    let moving = payloads
    finish()
    guard let found else { return }
    if let moving {
      // "target" は React Native が部品の番号で上書きするので使えない
      onMove(["keys": moving.map(\.key), "into": found.key])
    } else {
      receive(session, into: found.key)
    }
  }

  // MARK: 色付け・自動展開・自動スクロール

  private func eachRow(in view: UIView, _ body: (FileDndRow) -> Void) {
    for child in view.subviews {
      if let row = child as? FileDndRow { body(row) } else { eachRow(in: child, body) }
    }
  }

  private func highlight(_ target: DropTarget?) {
    eachRow(in: self) { $0.setGlow(target != nil && $0.isFolder && $0.target?.key == target?.key) }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    frameLayer.frame = CGRect(x: 0, y: topInset, width: bounds.width, height: max(0, bounds.height - topInset))
    frameLayer.borderColor = tint.cgColor
    frameLayer.isHidden = target == nil || target?.key != root?.key
    CATransaction.commit()
  }

  private func startLink() {
    guard link == nil else { return }
    let l = CADisplayLink(target: self, selector: #selector(tick))
    l.add(to: .main, forMode: .common)
    link = l
    scroller = findScroller(self)
  }

  private func finish() {
    link?.invalidate()
    link = nil
    point = nil
    payloads = nil
    springRow = nil
    highlight(nil)
  }

  private func findScroller(_ view: UIView) -> UIScrollView? {
    for child in view.subviews {
      if let s = child as? UIScrollView { return s }
      if let s = findScroller(child) { return s }
    }
    return nil
  }

  @objc private func tick() {
    guard let p = point else { return }
    let now = CACurrentMediaTime()

    let over = row(at: p)
    if over !== springRow {
      springRow = over
      springStart = now
    } else if let over, over.isFolder, over.isClosed, springStart > 0, now - springStart > springDelay,
      !(payloads ?? []).contains(where: { $0.key == over.target?.key }) {
      springStart = 0 // 同じ行の上では1回だけ
      UIImpactFeedbackGenerator(style: .light).impactOccurred()
      over.onSpring([:])
    }

    guard let scroller else { return }
    let up = topInset + edge - p.y
    let down = p.y - (bounds.height - safeAreaInsets.bottom - edge)
    let speed: CGFloat = up > 0 ? -min(12, 2 + up / 5) : down > 0 ? min(12, 2 + down / 5) : 0
    guard speed != 0 else { return }
    let inset = scroller.adjustedContentInset
    let low = -inset.top
    let high = max(low, scroller.contentSize.height - scroller.bounds.height + inset.bottom)
    let y = min(high, max(low, scroller.contentOffset.y + speed))
    if y != scroller.contentOffset.y {
      scroller.setContentOffset(CGPoint(x: scroller.contentOffset.x, y: y), animated: false)
      highlight(target(at: p))
    }
  }

  // MARK: 外部ファイル

  private func receive(_ session: UIDropSession, into target: String) {
    onReceiving([:])
    let providers = session.items.map(\.itemProvider)
    let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("file-dnd", isDirectory: true)
      .appendingPathComponent(UUID().uuidString, isDirectory: true)
    let result = Received()
    let group = DispatchGroup()

    for (index, provider) in providers.enumerated() {
      guard let type = Self.fileType(of: provider) else {
        result.fail("種類が分かりません")
        continue
      }
      group.enter()
      // 渡される URL は完了ハンドラを抜けると消えるので、その場でキャッシュへ写す
      provider.loadFileRepresentation(forTypeIdentifier: type) { url, error in
        defer { group.leave() }
        guard let url else { return result.fail(error?.localizedDescription ?? "中身を受け取れません") }
        do {
          // 同名のファイルが混ざっても衝突しないよう、1件ずつ別の場所に置く
          let dir = base.appendingPathComponent(String(index), isDirectory: true)
          try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
          let copy = dir.appendingPathComponent(url.lastPathComponent)
          try FileManager.default.copyItem(at: url, to: copy)
          try result.add(copy)
        } catch {
          result.fail(error.localizedDescription)
        }
      }
    }
    group.notify(queue: .main) { [weak self] in
      // 読み終わるまで提供元を持っておく
      withExtendedLifetime((session, providers)) {}
      guard let self else {
        try? FileManager.default.removeItem(at: base)
        return
      }
      self.onFiles([
        "files": result.files, "folders": result.folders, "failed": result.failed, "reason": result.reason,
        "dir": base.absoluteString, "into": target
      ])
    }
  }

  private static func fileType(of provider: NSItemProvider) -> String? {
    let ids = provider.registeredTypeIdentifiers
    if ids.contains(UTType.folder.identifier) { return UTType.folder.identifier }
    return ids.first { UTType($0)?.conforms(to: .item) == true } ?? ids.first
  }
}

// 複数の読み込みが別スレッドで終わるので、鍵をかけて集める
private final class Received: @unchecked Sendable {
  private let lock = NSLock()
  private(set) var files: [[String: Any]] = []
  private(set) var folders: [[String]] = []
  private(set) var failed = 0
  private(set) var reason = ""
  private static let junk: Set<String> = [".DS_Store", "Thumbs.db", "desktop.ini"]

  func fail(_ why: String) {
    lock.lock()
    failed += 1
    if reason.isEmpty { reason = why }
    lock.unlock()
  }

  func add(_ url: URL) throws {
    var files: [[String: Any]] = []
    var folders: [[String]] = []
    try Self.walk(url, [], &files, &folders)
    lock.lock()
    self.files += files
    self.folders += folders
    lock.unlock()
  }

  private static func walk(
    _ url: URL, _ dirs: [String], _ files: inout [[String: Any]], _ folders: inout [[String]]
  ) throws {
    let name = url.lastPathComponent
    if junk.contains(name) { return }
    let values = try url.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey, .fileSizeKey])
    if values.isSymbolicLink == true { return }
    guard values.isDirectory == true else {
      files.append(["uri": url.absoluteString, "name": name, "size": values.fileSize ?? 0, "dirs": dirs])
      return
    }
    let here = dirs + [name]
    folders.append(here)
    let children = try FileManager.default.contentsOfDirectory(
      at: url, includingPropertiesForKeys: [.isDirectoryKey, .isSymbolicLinkKey, .fileSizeKey])
    for child in children { try walk(child, here, &files, &folders) }
  }
}
