import ExpoModulesCore
import UIKit

// ファイル一覧のドラッグ＆ドロップと長押しメニュー。
// 行（FileDndRow）がつかむ側と長押しメニュー、一覧（FileDndArea）が落とす側を受け持つ。
// 色付け・可否の判定・自動スクロールは JS と往復せずにここで完結させ、結果だけを JS に渡す。
public class FileDndModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FileDnd")

    View(FileDndRow.self) {
      ViewName("FileDndRow")
      Events("onMenu", "onSpring")
      Prop("drag") { (view: FileDndRow, value: [DragRef]) in view.drag = value }
      Prop("target") { (view: FileDndRow, value: DropTarget?) in view.target = value }
      Prop("folder") { (view: FileDndRow, value: Bool) in view.isFolder = value }
      Prop("closed") { (view: FileDndRow, value: Bool) in view.isClosed = value }
      Prop("menu") { (view: FileDndRow, value: [MenuEntry]) in view.menu = value }
      Prop("tint") { (view: FileDndRow, value: UIColor) in view.tint = value }
      Prop("lift") { (view: FileDndRow, value: UIColor) in view.lift = value }
    }

    View(FileDndArea.self) {
      ViewName("FileDndArea")
      Events("onMove", "onReceiving", "onFiles")
      Prop("root") { (view: FileDndArea, value: DropTarget?) in view.root = value }
      // "top" は React Native がレイアウトの位置として読み、一覧ごと下へずれるので使えない
      Prop("topInset") { (view: FileDndArea, value: Double) in view.topInset = CGFloat(value) }
      Prop("tint") { (view: FileDndArea, value: UIColor) in view.tint = value }
    }
  }
}

struct DragRef: Record {
  @Field var key: String = ""
  @Field var parent: String = ""
}

struct DropTarget: Record {
  @Field var key: String = ""
  @Field var chain: [String] = []
}

struct MenuEntry: Record {
  @Field var key: String = ""
  @Field var label: String = ""
  @Field var danger: Bool = false
  @Field var sep: Bool = false
}

// UIDragItem.localObject に載せるもの
final class DragPayload {
  let key: String
  let parent: String
  init(_ ref: DragRef) {
    key = ref.key
    parent = ref.parent
  }
}
