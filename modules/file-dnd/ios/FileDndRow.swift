import ExpoModulesCore
import UIKit

final class FileDndRow: ExpoView, UIDragInteractionDelegate, UIContextMenuInteractionDelegate {
  let onMenu = EventDispatcher()
  let onSpring = EventDispatcher()

  var drag: [DragRef] = []
  var target: DropTarget?
  var isFolder = false
  var isClosed = false
  var menu: [MenuEntry] = []
  var tint: UIColor = .clear
  var lift: UIColor = .clear

  // React の子ビューの並びを崩さないよう、色はレイヤーで重ねる
  private let glow = CALayer()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    glow.zPosition = -1
    glow.isHidden = true
    layer.addSublayer(glow)

    let dragging = UIDragInteraction(delegate: self)
    dragging.isEnabled = true // iPhone では既定で無効
    addInteraction(dragging)
    addInteraction(UIContextMenuInteraction(delegate: self))
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    withoutAnimation { glow.frame = bounds }
  }

  func setGlow(_ on: Bool) {
    guard glow.isHidden == on else { return }
    withoutAnimation {
      glow.backgroundColor = tint.cgColor
      glow.isHidden = !on
    }
  }

  private func withoutAnimation(_ body: () -> Void) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    body()
    CATransaction.commit()
  }

  // MARK: つかむ

  private func dragItems(excluding session: UIDragSession?) -> [UIDragItem] {
    let taken = Set((session?.items ?? []).compactMap { ($0.localObject as? DragPayload)?.key })
    return drag.filter { !taken.contains($0.key) }.map { ref in
      // 中身を持たないので、ほかのアプリへは落とせない
      let item = UIDragItem(itemProvider: NSItemProvider())
      item.localObject = DragPayload(ref)
      return item
    }
  }

  func dragInteraction(_ interaction: UIDragInteraction, itemsForBeginning session: UIDragSession) -> [UIDragItem] {
    dragItems(excluding: nil)
  }

  // ドラッグ中に別の行をタップして足す
  func dragInteraction(
    _ interaction: UIDragInteraction, itemsForAddingTo session: UIDragSession, withTouchAt point: CGPoint
  ) -> [UIDragItem] {
    // 外から来たドラッグには足さない
    guard session.items.contains(where: { $0.localObject is DragPayload }) else { return [] }
    return dragItems(excluding: session)
  }

  func dragInteraction(
    _ interaction: UIDragInteraction, previewForLifting item: UIDragItem, session: UIDragSession
  ) -> UITargetedDragPreview? {
    let parameters = UIDragPreviewParameters()
    parameters.backgroundColor = lift
    return UITargetedDragPreview(view: self, parameters: parameters)
  }

  // MARK: 長押しメニュー

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction, configurationForMenuAtLocation location: CGPoint
  ) -> UIContextMenuConfiguration? {
    guard !menu.isEmpty else { return nil }
    let entries = menu
    return UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
      var groups: [[UIMenuElement]] = [[]]
      for entry in entries {
        if entry.sep, !groups[groups.count - 1].isEmpty { groups.append([]) }
        let action = UIAction(title: entry.label, attributes: entry.danger ? .destructive : []) { _ in
          self?.onMenu(["key": entry.key])
        }
        groups[groups.count - 1].append(action)
      }
      return UIMenu(children: groups.map { UIMenu(options: .displayInline, children: $0) })
    }
  }

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction, configuration: UIContextMenuConfiguration,
    highlightPreviewForItemWithIdentifier identifier: any NSCopying
  ) -> UITargetedPreview? {
    guard window != nil else { return nil }
    let parameters = UIPreviewParameters()
    parameters.backgroundColor = lift
    return UITargetedPreview(view: self, parameters: parameters)
  }
}
