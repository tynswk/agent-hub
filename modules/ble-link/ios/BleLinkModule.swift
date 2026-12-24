import CoreBluetooth
import ExpoModulesCore
import UIKit

// 手順（何を送るか・どう確かめるか）は JS 側に置く。ここは OTA で直せないので、基本操作だけにする。
public class BleLinkModule: Module {
  private lazy var link = BleLink { [weak self] name, body in
    self?.sendEvent(name, body)
  }

  public func definition() -> ModuleDefinition {
    Name("BleLink")
    Events("onNotify", "onDisconnect")

    AsyncFunction("find") { (names: [String], services: [String], timeoutMs: Int, settleMs: Int, promise: Promise) in
      self.link.find(names: names, services: services, timeoutMs: timeoutMs, settleMs: settleMs, promise: promise)
    }.runOnQueue(.main)

    AsyncFunction("connect") { (id: String, timeoutMs: Int, promise: Promise) in
      self.link.connect(id, timeoutMs: timeoutMs, promise: promise)
    }.runOnQueue(.main)

    AsyncFunction("subscribe") { (id: String, char: String, promise: Promise) in
      self.link.subscribe(id, char: char, promise: promise)
    }.runOnQueue(.main)

    AsyncFunction("write") { (id: String, char: String, base64: String, promise: Promise) in
      self.link.write(id, char: char, base64: base64, promise: promise)
    }.runOnQueue(.main)

    // 応答なしの書き込みを chunk バイトずつ、送れるだけ続けて送る
    AsyncFunction("stream") { (id: String, char: String, base64: String, chunk: Int, promise: Promise) in
      self.link.stream(id, char: char, base64: base64, chunk: chunk, promise: promise)
    }.runOnQueue(.main)

    AsyncFunction("disconnect") { (id: String) in
      self.link.disconnect(id)
    }.runOnQueue(.main)

    // 転送中に画面が自動で消えてアプリが止まるのを防ぐ
    AsyncFunction("keepAwake") { (on: Bool) in
      UIApplication.shared.isIdleTimerDisabled = on
    }.runOnQueue(.main)
  }
}

// すべてメインキューで動かす（CBCentralManager も queue: nil なのでメイン）。
final class BleLink: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
  private struct Hit {
    var name: String
    var rssi: Int
    var services: [String]
  }

  private struct Search {
    let token = UUID()
    let names: Set<String>
    let services: Set<String>
    let settleMs: Int
    let promise: Promise
    var hits: [UUID: Hit] = [:]
  }

  private final class Session {
    let peripheral: CBPeripheral
    var chars: [String: CBCharacteristic] = [:]
    var waitingServices = 0
    var pending: [String: Promise] = [:] // connect / notify:<uuid> / write:<uuid> / stream
    var data = Data()
    var offset = 0
    var chunk = 20
    var streamChar: CBCharacteristic?

    init(_ peripheral: CBPeripheral) {
      self.peripheral = peripheral
    }
  }

  private let emit: (String, [String: Any]) -> Void
  private var central: CBCentralManager?
  private var search: Search?
  private var seen: [UUID: CBPeripheral] = [:] // CoreBluetooth は参照を持っておかないと切れる
  private var sessions: [UUID: Session] = [:]

  init(emit: @escaping (String, [String: Any]) -> Void) {
    self.emit = emit
  }

  // MARK: 探索

  func find(names: [String], services: [String], timeoutMs: Int, settleMs: Int, promise: Promise) {
    guard search == nil else {
      promise.reject("BLE_BUSY", "別の探索が動いています")
      return
    }
    let next = Search(
      names: Set(names), services: Set(services.map { $0.lowercased() }), settleMs: settleMs, promise: promise)
    search = next
    if central == nil {
      central = CBCentralManager(delegate: self, queue: nil) // 初回はここで許可を尋ねる
    }
    startScanIfReady()
    after(timeoutMs) { [weak self] in self?.finishSearch(next.token) }
  }

  private func startScanIfReady() {
    guard search != nil, let central else { return }
    switch central.state {
    case .poweredOn:
      // 名前は後から届くスキャン応答に入るので、同じ機体の広告も繰り返し受ける
      central.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: true])
    case .poweredOff:
      failSearch("BLE_OFF", "Bluetooth がオフです")
    case .unauthorized:
      failSearch("BLE_DENIED", "Bluetooth の使用が許可されていません")
    case .unsupported:
      failSearch("BLE_UNSUPPORTED", "この端末では Bluetooth を使えません")
    default:
      break // unknown / resetting は状態の通知を待つ
    }
  }

  private func failSearch(_ code: String, _ message: String) {
    guard let s = search else { return }
    search = nil
    s.promise.reject(code, message)
  }

  private func finishSearch(_ token: UUID) {
    guard let s = search, s.token == token else { return }
    search = nil
    if central?.state == .poweredOn { central?.stopScan() }
    s.promise.resolve(s.hits.map { id, h -> [String: Any] in
      ["id": id.uuidString, "name": h.name, "rssi": h.rssi, "services": h.services]
    })
  }

  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    if central.state != .poweredOn {
      for id in Array(sessions.keys) { drop(id, "Bluetooth が切れました") }
    }
    startScanIfReady()
  }

  func centralManager(
    _ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
    advertisementData: [String: Any], rssi RSSI: NSNumber
  ) {
    guard var s = search else { return }
    // peripheral.name は iOS が覚えた古い名前のことがあるので、広告の名前を優先する
    let name = advertisementData[CBAdvertisementDataLocalNameKey] as? String ?? peripheral.name ?? ""
    let services = (advertisementData[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] ?? []).map(Self.key)
    let any = s.names.isEmpty && s.services.isEmpty
    guard any || s.names.contains(name) || !s.services.isDisjoint(with: services) else { return }
    let first = s.hits.isEmpty
    seen[peripheral.identifier] = peripheral
    let known = s.hits[peripheral.identifier]
    s.hits[peripheral.identifier] = Hit(
      name: name.isEmpty ? known?.name ?? "" : name,
      rssi: RSSI.intValue,
      services: services.isEmpty ? known?.services ?? [] : services)
    search = s
    if first && !any {
      if s.settleMs <= 0 {
        finishSearch(s.token)
      } else {
        after(s.settleMs) { [weak self] in self?.finishSearch(s.token) }
      }
    }
  }

  // MARK: 接続

  func connect(_ id: String, timeoutMs: Int, promise: Promise) {
    guard let uuid = UUID(uuidString: id), let central, central.state == .poweredOn,
      let peripheral = seen[uuid] ?? central.retrievePeripherals(withIdentifiers: [uuid]).first
    else {
      promise.reject("BLE_UNKNOWN", "機体が見つかりません")
      return
    }
    guard sessions[uuid] == nil else {
      promise.reject("BLE_BUSY", "すでに接続しています")
      return
    }
    let session = Session(peripheral)
    session.pending["connect"] = promise
    sessions[uuid] = session
    peripheral.delegate = self
    central.connect(peripheral)
    after(timeoutMs) { [weak self, weak session] in
      guard let self, let session, session.pending["connect"] != nil, self.sessions[uuid] === session else { return }
      self.central?.cancelPeripheralConnection(peripheral)
      self.drop(uuid, "接続できませんでした（時間切れ）")
    }
  }

  func disconnect(_ id: String) {
    guard let uuid = UUID(uuidString: id), let session = sessions[uuid] else { return }
    central?.cancelPeripheralConnection(session.peripheral)
    drop(uuid, "切断しました")
  }

  private func drop(_ id: UUID, _ message: String) {
    guard let session = sessions.removeValue(forKey: id) else { return }
    let waiting = session.pending.values
    session.pending = [:]
    session.streamChar = nil
    for p in waiting { p.reject("BLE_DISCONNECTED", message) }
    emit("onDisconnect", ["id": id.uuidString, "message": message])
  }

  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    guard sessions[peripheral.identifier] != nil else {
      central.cancelPeripheralConnection(peripheral)
      return
    }
    peripheral.discoverServices(nil)
  }

  func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
    drop(peripheral.identifier, error?.localizedDescription ?? "接続できませんでした")
  }

  func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
    drop(peripheral.identifier, error?.localizedDescription ?? "切断されました")
  }

  func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
    guard let session = sessions[peripheral.identifier] else { return }
    let services = peripheral.services ?? []
    if error != nil || services.isEmpty {
      central?.cancelPeripheralConnection(peripheral)
      drop(peripheral.identifier, error?.localizedDescription ?? "サービスがありません")
      return
    }
    session.waitingServices = services.count
    for s in services { peripheral.discoverCharacteristics(nil, for: s) }
  }

  func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
    guard let session = sessions[peripheral.identifier] else { return }
    for c in service.characteristics ?? [] { session.chars[Self.key(c.uuid)] = c }
    session.waitingServices -= 1
    guard session.waitingServices == 0, let promise = session.pending.removeValue(forKey: "connect") else { return }
    promise.resolve([
      "chars": Array(session.chars.keys),
      "maxWrite": peripheral.maximumWriteValueLength(for: .withoutResponse),
    ] as [String: Any])
  }

  // MARK: 読み書き

  private func target(_ id: String, _ char: String, _ promise: Promise) -> (Session, CBCharacteristic)? {
    guard let uuid = UUID(uuidString: id), let session = sessions[uuid] else {
      promise.reject("BLE_DISCONNECTED", "接続していません")
      return nil
    }
    guard let c = session.chars[char.lowercased()] else {
      promise.reject("BLE_UNKNOWN", "項目 \(char) がありません")
      return nil
    }
    return (session, c)
  }

  private func hold(_ session: Session, _ key: String, _ promise: Promise) -> Bool {
    guard session.pending[key] == nil else {
      promise.reject("BLE_BUSY", "前の操作が終わっていません")
      return false
    }
    session.pending[key] = promise
    return true
  }

  func subscribe(_ id: String, char: String, promise: Promise) {
    guard let (session, c) = target(id, char, promise), hold(session, "notify:" + Self.key(c.uuid), promise) else { return }
    session.peripheral.setNotifyValue(true, for: c)
  }

  func peripheral(
    _ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?
  ) {
    settle(peripheral, "notify:" + Self.key(characteristic.uuid), error)
  }

  func write(_ id: String, char: String, base64: String, promise: Promise) {
    guard let (session, c) = target(id, char, promise) else { return }
    guard let data = Data(base64Encoded: base64) else {
      promise.reject("BLE_DATA", "送る内容が不正です")
      return
    }
    guard hold(session, "write:" + Self.key(c.uuid), promise) else { return }
    session.peripheral.writeValue(data, for: c, type: .withResponse)
  }

  func peripheral(_ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?) {
    settle(peripheral, "write:" + Self.key(characteristic.uuid), error)
  }

  private func settle(_ peripheral: CBPeripheral, _ key: String, _ error: Error?) {
    guard let promise = sessions[peripheral.identifier]?.pending.removeValue(forKey: key) else { return }
    if let error {
      promise.reject("BLE_IO", error.localizedDescription)
    } else {
      promise.resolve(nil)
    }
  }

  func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
    guard error == nil, let value = characteristic.value, sessions[peripheral.identifier] != nil else { return }
    emit("onNotify", [
      "id": peripheral.identifier.uuidString,
      "char": Self.key(characteristic.uuid),
      "data": value.base64EncodedString(),
    ])
  }

  func stream(_ id: String, char: String, base64: String, chunk: Int, promise: Promise) {
    guard let (session, c) = target(id, char, promise) else { return }
    guard let data = Data(base64Encoded: base64), chunk > 0,
      chunk <= session.peripheral.maximumWriteValueLength(for: .withoutResponse)
    else {
      promise.reject("BLE_DATA", "送る内容か長さが不正です")
      return
    }
    guard hold(session, "stream", promise) else { return }
    session.data = data
    session.offset = 0
    session.chunk = chunk
    session.streamChar = c
    pump(session)
  }

  private func pump(_ session: Session) {
    guard let c = session.streamChar else { return }
    let p = session.peripheral
    while session.offset < session.data.count {
      guard p.canSendWriteWithoutResponse else {
        // 空き待ちの通知（下）が来ないことがあるので、短い間隔でも見直す
        after(30) { [weak self, weak session] in
          if let session { self?.pump(session) }
        }
        return
      }
      let end = min(session.offset + session.chunk, session.data.count)
      p.writeValue(session.data.subdata(in: session.offset..<end), for: c, type: .withoutResponse)
      session.offset = end
    }
    session.streamChar = nil
    session.pending.removeValue(forKey: "stream")?.resolve(nil)
  }

  func peripheralIsReady(toSendWriteWithoutResponse peripheral: CBPeripheral) {
    if let session = sessions[peripheral.identifier] { pump(session) }
  }

  // MARK: 小物

  private func after(_ ms: Int, _ work: @escaping () -> Void) {
    DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(max(0, ms)), execute: work)
  }

  private static func key(_ uuid: CBUUID) -> String {
    uuid.uuidString.lowercased()
  }
}
