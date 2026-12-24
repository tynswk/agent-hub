# Agent Hub ネイティブ版 仕様メモ（v1.0.0）

移植元・方針の正は `G:\マイドライブ\AI_Agents\dev\agent-hub-native\PORTING.md`。ここには実装で決めたことと API の注意点だけを書く。

## 構成

- `src/app/_layout.tsx`：ルート。Stack の中に `(tabs)`（ピル型タブバー）と、formSheet の `manual`（手入力・編集・カテゴリー確認）、`review`（要確認のレシート）。
- `src/app/(tabs)/`：セッション・チャット・家計簿・Drive（並びはこの順）。タブは横スワイプで切り替わらない（タブバーのタップ／ドラッグのみ）。
- `src/lib/api.ts`：通信。`EXPO_PUBLIC_API_BASE`、モック切替 `EXPO_PUBLIC_MOCK_WRITES=1`。
- `src/lib/local.ts`：端末側の控え（expo-sqlite）と再送。`src/lib/kakeibo.ts`：型・集計の補助・クエリ・小さなストア。
- `src/app/session-new.tsx`（新規セッション）、`src/app/limit.tsx`（AI 上限の詳細、`detents [0.3]`）も formSheet。`src/lib/sessions.ts`：型・クエリ・ストア（`sessUi`：操作中の行と起動中の仮の行、`limSheet`）・再開/停止/起動の処理。`src/lib/models.ts`：モデル/エフォート一覧（PWA の app.js と同じ）。
- 共通部品（`src/components`）：`Press`（押下ハイライト）、`GlassMenu`、`PillSegment`、`Toast`（`toast()` はどこからでも呼べる）、`Loader`、`SheetHeader`、`SwipeRow`、`Form`。

## 環境変数

| 変数 | 内容 |
|---|---|
| `EXPO_PUBLIC_API_BASE` | pwa_api の URL。IPA は Actions の secret `API_BASE`、Expo Go は `.env.local`（gitignore）。エミュレータからは `http://10.0.2.2:8768` |
| `EXPO_PUBLIC_DRIVE_MOCK` | `1` のとき Drive の認証と API をモックに差し替える（`EXPO_PUBLIC_DRIVE_MOCK_SHORT=1` でトークン寿命を短く）。CI には渡さない |
| `EXPO_PUBLIC_MOCK_WRITES` | `1` のとき書き込み系（POST/PUT/DELETE、レシート送信、セッションの start/resume/stop）をネットワークに出さず、成功応答をローカルで返す。**CI には渡さない（本番）** |

モックは読み取り結果に重ねる方式：追加・編集・削除は端末内のメモリに持ち、`/entries` の応答に反映して表示する（アプリを再起動すると消える）。レシートのモックは `mock_` 始まりの job_id を返し、3 回目のポーリングで done になる。`/pending` は確認済みにしたジョブを除く。

## 決めたこと

- **シートは expo-router の formSheet**。内容は `kkSheet` ストア（モジュール変数）で渡す。ルートのパラメータに行データを載せない。
- **破棄の確認**は `useDiscardGuard`（`beforeRemove`）。入力が初期値から変わっているときだけ。× でも下に引いて閉じるときでも出る。✓ で閉じるときは確認しない。
- **スワイプ削除は自作**（`SwipeRow`：gesture-handler の `usePanGesture` + reanimated）。gesture-handler の Swipeable では「45% 超のフルスワイプで離したら削除」「届いた瞬間の振動」「ボタンが指に合わせて伸びる」を素直に作れないため。開いている行は同時に 1 つ。
- **レシート**：撮影／選択 → expo-image-manipulator で長辺 2400px の JPEG（compress 0.85）→ `documentDirectory/receipts/<key>.jpg` → sqlite `receipts` に記録 → `expo-file-system/legacy` の `uploadAsync`（MULTIPART、field `file`、`job_key`）。job_id を受け取ったら `jobs` に移し、画像と `receipts` の行を消す。ジョブは 3 秒ごと最大 130 回ポーリング。起動時に `jobs` の追跡を再開。
- **再送のきっかけ**：起動時、AppState が active に戻ったとき、NetInfo がオフライン→オンラインになったとき、引っ張ってリロード、「送信待ち」行のタップ。
- **手入力の未達分**は sqlite `manual`（mid・payload・needs_category）。サーバー側の mid による二重登録防止をそのまま使う。
- **カテゴリ送信ルール（編集）**は PWA の `btnSaveManual` と同じ：種別が同じなら `"keep"`、「自動」ON かつ元にカテゴリがあれば `""`、チップで元と違うものを選んだら ID。`edit_preserves_detail` が無い旧 API には `detail` を明示して渡す。
- **mid**は `pwa_` + 16 バイト相当の 16 進（Math.random。冪等キーなので暗号用途の乱数は不要）。
- **月切替**は月ごとにクエリをキャッシュ（`['kk','entries',month]`）。切替直後にキャッシュがあれば前回の表示を出しつつ裏で取り直す。月を変えても前月のデータは出さない。
- 日付ピッカー：iOS は標準のコンパクト表示、Android は標準ダイアログ。

## セッションタブ（段3）

- 一覧は `ScrollView` に全行を並べ、各行に reanimated の `LinearTransition`（0.24 秒）を付ける。SectionList にしないのは、グループ間の移動を「同じ行がスライドする」形にするため（SectionList は別セクションへ移ると再マウントされる）。105 件程度なら支障なし。
- 行の所属は `pending[kind:id] ?? running`（操作開始時の状態）。操作が終わって再取得し、`pending` を外した瞬間にグループが替わる（PWA と同じ）。
- 30 秒ごとの一覧再取得・5 分ごとの上限再取得は、タブが前面（`useFocusEffect`）かつ AppState が active のときだけ。
- 上限の 4 枠はヘッダのタイトル位置に横一列（仕様 v0.32。バーの高さは変えない。名前、円、系の順。円 22px）。円は react-native-svg。20% 以下は琥珀、0% は赤、取れない枠は「—」。
- 新規開始：シートを閉じてから `beginSession`。実行中の先頭に仮の行（`isNew`）を出し、`startSession` の完了後に再取得して外す。起動中は ＋ を無効にする。添付ありは `uploadAsync`（MULTIPART、field `file`、他は `kind/model/effort/prompt`）。
- モック：`/api/sessions` の読み取りに重ねる（resume=実行中、stop=停止中、start=一覧に行を追加）。start のモックは 2.2 秒待って仮の行を見せる。
- セッション画面の `'use no memo'` は v1.0.0 で外した（段5）。Android（Expo Go）で一覧・停止/再開・タブ往復を確認し、フックの順序エラーは再現しなかった。iOS 実機は未確認。Drive 側の `drive.tsx` / `viewer.tsx` / `Bodies.tsx` / `DocViewer.tsx` / `MdView.tsx` は WebView・動画まわりの回避として `'use no memo'` のまま。
- 添付は expo-image-picker（ライブラリ）と expo-document-picker（Expo Go 同梱）。Android エミュレータでは添付メニューの選択画面までは見ていない。

## API の注意点

- 更新・削除は `POST /api/kakeibo/entries/{id}/update|delete` を使う（PUT/DELETE は使わない。PWA の Service Worker 事情の名残だが、そのまま揃える）。
- `POST /api/kakeibo/entries` は `category: "auto"` で分類できないと `{ok:false, needs_category:true}` を返す（登録されない）。この場合は「要確認」行にして、チップで選んだ ID で同じ mid を再送する。
- レシートの `confirm` の日付は `YYYY/MM/DD`。手入力の日付は `YYYY-MM-DD`（`/` でも受ける）。
- iPhone では Tailscale がつながっている必要がある（IPA の接続先は Tailscale の https URL）。

## 未実装・次段

- `GlassMenu` はセッションの新規シート（モデル・エフォート・添付）で使用。メニューが画面より長い場合のスクロールは未対応（Gemini の 11 件は 1920px 高で収まる）。
- TanStack Query の永続化（アプリ再起動後に前回の表示を出す）は未実装。メモリ上のキャッシュのみ。
- iOS 実機（formSheet、標準日付ピッカー、haptics）は未確認。

## Drive タブ（段4）

- ログイン方式は drive-viewer の ADR-0027 を参照。redirect_uri は `https://tynswk.github.io/drive-viewer/` 固定、state は `n1.<戻り先URLのbase64url>.<乱数>`（戻り先は `Linking.createURL('drive-auth')`）。ASWebAuthenticationSession（ephemeral）で開き、Worker `/exchange`・`/refresh` へは `X-Client: agenthub` を付け Origin は付けない。トークンは expo-secure-store。
- 状態は `src/lib/drive/`：`auth.ts`（ログイン・更新・ログアウト）、`api.ts`（drive.js の移植）、`data.ts`（範囲・ピン留め・最近・ツリー）、`cache.ts`（本文は cacheDirectory に合計150MB・1件30MB）、`media.tsx`（アプリに1つのプレーヤー）、`diff.ts`（3方向マージ）。
- 最近：範囲は祖先からクライアント側で判定。画面が見えている間だけ（Wi-Fi 15秒・モバイル60秒、`lib/drive/poll.ts`）先頭ページを見て「新着 N 件」。ツリー：開いたフォルダの中身を平らにした FlashList。フォルダ長押しで GlassMenu（ピン留め）。ピンは AsyncStorage `dv_pins`（ログアウトでも残す）。
- 前回の画面：場所（Google Drive／自宅PC／オフライン）・最近/ツリー・Driveツリーの開いたフォルダ・PCツリーの開いたフォルダを `dv_view` に保存し、次回 `initDriveUi` で戻す（ディープリンクで場所が決まるときは場所だけ戻さない）。復元が済むまで一覧は描かない。
- ビューアは `/viewer?id=`（全プラットフォームで `fullScreenModal`、iPad でも小窓にならず全面表示。PDF・画像・md・コード・HTML はヘッダの最大化ボタンでヘッダ・更新日時・ステータスバーも隠す没入フルスクリーンに切替可能）。md は react-native-marked（相対リンクは baseUrl `dvrel:` を付けて判別し、findByPath で開く）。保存は PATCH、版が変わっていれば MergeModal。HTML は WebView（`originWhitelist=['*']` ＋ onShouldStartLoadWithRequest で about:/data: 以外を止める。許可リストを about:blank だけにすると RN が外部ブラウザへ渡してしまうため）。PDF は iOS のみ WebView（file://）、Android は「Driveで開く」。
- 動画・音声：expo-video。ヘッダ付き VideoSource。残り5分を切ったら新しいトークンで再生元を作り直し、位置・速度を引き継ぐ。ミニプレーヤーは (tabs)/_layout に置きタブをまたいで残る。
- 音声（ADR-0028）：一覧・md内リンクのタップは `openFile` が全画面を開かず `openMedia` だけ行い、ミニバーで再生する（動画は従来どおり全画面）。展開はミニバーのタップ／上スワイプ（`openViewer`）。ジャケットを下へ引くと全画面が閉じる。ミニバーは左右80px超のスワイプで停止。
- 戻し・送り：`skipBy(sec)`、秒数は `skipStore`（AsyncStorage `dv_skip`、戻し・送り別、既定10）。長押しで GlassMenu（5・10・15・30・指定…、指定は iOS の Alert.prompt で1〜600秒）。ミニバーは戻し・再生・送り、全画面は再生の左右。
- ループ：Repeat のタップでオン／オフ（`dv_loop:<id>`）、長押しで区間 A-B の編集（取っ手・今の位置を A/B・消去・完了。最小幅0.5秒、`dv_ab:<id>`、開くと復元）。区間なしは `player.loop`、区間ありは timeUpdate（0.05秒間隔）で B 到達時に A へ戻す。
- 再生した音声のキャッシュ（ADR-0028 §6）：ストリーミングで鳴らし始めると裏で本文キャッシュへ丸ごと落とし（1件100MB・全体500MB、古い順に削除）、落ち終わったら位置・速度・ループのまま手元へ切り替える。次回は版が合えば手元から再生。手元再生中はトークン期限での作り直しをしない。
- 速度スライダー：0.5〜2.0倍・0.05刻み、0.25ごとの目盛りで触覚、1.0に吸着、ダブルタップで1.0。ネイティブ部品は増やさず gesture-handler＋reanimated。
- ミニバーの見た目：下のタブバー（PillTabBar）と同じ高さ `BAR_H`・曲率（半径 `BAR_H/2`）・ブラー（BlurView 強度40＋`t.field` の重ね＋`t.glassBrd` の縁）に揃える（2026-12-04 本人指示）。
- ファイル行の長押し（オフライン保存／解除）：iOS はフォルダ行と同じく行に重ねたネイティブ UIMenu（画面をふさがない）。タップは `onPrimaryAction` で開く。ActionSheet は使わない。
- ディープリンク：`agenthub://drive?path=…` / `?id=…`（id 優先）。未ログインなら params を保持し、ログイン後に開く。
- 確認用モック：`EXPO_PUBLIC_DRIVE_MOCK=1`。
- 更新の追従：ビューアが見えている間（Wi-Fi 15秒・モバイル60秒）版を確認し、変わっていれば自動で再読込（編集中はトーストだけ）。Toast に操作ボタンが無いため PWA の「再読込」ボタンは置いていない。
- **オフライン保存**（ADR-0029、ネイティブのみ・Web は出さない）：`src/lib/drive/offline.ts`。保存庫は `documentDirectory/drive/offline/<id>.<ext>`（自動削除なし）、索引は `dv_offline`、順番待ちは `dv_offline_q`（再起動後も続ける）。Google ドキュメント形式は対象外。テキスト類は本文をそのまま `.txt` で置く。
- 読み込み口は `localBody(id)`（保存庫→本文キャッシュ）。DocViewer・PdfBody・ImageBody・`media.tsx` の `sourceOf` が通り、手元から読むときは認証を呼ばない。手元を出してから版を裏で確認し、通信不通で失敗しても手元を出せていればトーストを出さない。
- 追従：起動時・前面復帰・オフライン→オンラインで `refreshAll({ wifiOnly: true })`（Wi-Fi のときだけ自動で取り直す）。モバイル回線ではファイルを開いたとき版が違えば取り直す（DocViewer・PdfBody）。ダウンロードは `createDownloadResumable` で1本ずつ、401 は forceRefresh で1回だけ再試行。
- UI：行の長押しとビューアのメニューで「オフライン保存／保存を解除」、保存済みの行に `ArrowDownToLine`、取得中は行の下端に `t.fresh` の細い線。場所メニューの「オフライン」で一覧（左スワイプで解除・すべて解除）。オフライン中は未保存の行を不透明度0.4にする。ログアウトで保存庫も消す。

## 仕上げ（段5・v1.0.0）

- **モックは本番バンドルに入らない**：`process.env.EXPO_PUBLIC_DRIVE_MOCK === '1'` / `EXPO_PUBLIC_MOCK_WRITES === '1'` を使う場所で直接比較し、モック本体（`src/lib/drive/mock.ts`、`src/lib/apiMock.ts`、`assets/mock/sample.mp4`）は分岐の中で `require` する。env なしの `npx expo export --platform ios` で、バンドルと assets に mock 本体・sample.mp4 が無いことを確認した（Hermes バイトコードにはプロパティ名の文字列だけ残る）。
- **クイックアクション「撮影」**：`expo-quick-actions`。静的な項目は config plugin（`iosActions`）で Info.plist の `UIApplicationShortcutItems` に入る（SF Symbol `camera`）。起動処理は `src/lib/quickActions.ts`（`(tabs)/_layout` で呼ぶ）。Expo Go（`Constants.appOwnership === 'expo'`）では読み込まず、`require` 失敗も握りつぶす。押すと家計簿タブへ移動して `capture(false)`（`src/lib/capture.ts`）でカメラを起動。
- **iPad**：幅の使い方は「レイアウト段階」の節を参照。シートは formSheet なので iPad では OS が幅を決める。
- **Drive の新着ピル**：検索欄の下（先頭行の上）に浮かべる。
- モデル名が `<` で始まる内部値（`<synthetic>` 等）は一覧に出さない。
- ダークモードは全画面を目視して、theme.ts の変更は不要だった。

## ファイルタブ

ヘッダの場所メニューで「Google Drive」と「自宅PC」を切り替える。Googleのログイン状態はDriveにだけ適用する。既存のDriveリンク、ピン、「最近の項目」と「ツリー」を引き継ぐ。

自宅PCにはWindowsのドライブが並ぶ。タップで次の階層を開き、長押しでPC用のピンに追加できる。ドライブの着脱後は一覧を下に引いて更新する。セッション一覧のフォルダボタンは、Claudeの作業場所をHostに問い合わせ、該当ドライブのその位置を展開する。

PCのファイルはHostの書き込みAPI（ADR-0012）で作成・移動などもできる（下の「ファイル操作」）。iOSではPDF・画像・Markdown・コードを閲覧でき、対応する音声・動画は部分取得で再生する。テキストのプレビューは1 MiBまで。共有ボタンから元のファイルを保存できる。ファイルの取得先はHostで、GoogleのファイルIDやアクセストークンを使わない。

## ファイル操作（作成・アップロード・名前変更・移動・ゴミ箱）

Google DriveとPCで同じ操作を出す。Webでも同じ（`FileMenu` は web でもメニューを出す。オフライン保存の項目だけ native）。

- **フォルダ長押し**（ツリー・PC）：既存項目（ピン留め）に続けて「新規フォルダ」「新規ファイル」「ファイルをアップロード」「写真をアップロード」（写真は native のみ。Web は「ファイル」で兼ねる）、区切り線のあとに「名前を変更」「移動」「ゴミ箱に入れる」（赤）。ピン留めのDriveフォルダとPCのドライブ直下では後半3つを出さない。`GlassMenu` の `MenuItem.sep` が区切り（iOS は `Divider`）。
- **ファイル長押し**（ツリー・最近の項目・PC）：「名前を変更」「移動」「ゴミ箱に入れる」。Drive のオフライン保存項目が先頭に付く（native）。
- **ヘッダの＋**：Google Drive 表示中でログイン済みのとき、検索ボタンの左。マイドライブ直下（`getRootId()`）に同じ4項目で作る。PC では出さない。
- **シート**（`components/drive/FileOpsHost.tsx`、ファイルタブに1つ。`lib/drive/ops.ts` の `opsUi` で開く）：名前入力（自動フォーカス、新規は「新規フォルダ」「新規ファイル.md」、改名は拡張子の前までを選択）、移動先（フォルダだけのツリーを遅延展開。移動元自身と現在の親は選べず、子孫は出ない。Drive⇔PC は対象外）、ゴミ箱の確認（1回）。`Alert.prompt`・`window.confirm` は使わない。
- **ゴミ箱**：Drive は `trashed:true`、トーストの「元に戻す」で `trashed:false`。PC はHostがWindowsのごみ箱へ移すので「元に戻す」は出さない。
- **アップロード**：複数選択可。順に送り、トーストに `n/m 名前 42%` を出す（400ms間隔）。PC は `PUT /api/files/upload` に生バイト（native は `FileSystem.createUploadTask` の BINARY_CONTENT、Web は XHR）。Drive は Web で5MB未満が multipart、それ以外と native は resumable（セッションを開いて PUT。native は multipart/related を作れないので一本化）。
- **反映**：操作後に該当フォルダの子一覧を取り直す（Drive は `loadKids`＋最近の再取得、PC は react-query の `['pcFiles','list',root,path]` を無効化）。消えた・動いたPCフォルダ以下の開いた状態は畳む。失敗は短い日本語のトースト（同名409は「同じ名前があります」）。
- **API**：`lib/drive/api.ts` に `createFolder`・`createFile`（mimeType は拡張子）・`uploadFile`・`renameFile`・`moveFile(id, from, to)`・`trashFile`・`untrashFile`。PC は `lib/pcFiles.ts`。Drive は同名を許すので番号付けしない（PC は Host が ` (1)` を付ける）。`EXPO_PUBLIC_DRIVE_MOCK=1` の `mock.ts` は書き込みにも応答する。
### ドラッグ＆ドロップと複数選択

- **行き先**：フォルダ行・ピン留めはその中、ファイル行はその親フォルダ、Drive の余白はマイドライブ直下、「最近の項目」は外部ファイルだけマイドライブ直下。PC の余白は行き先が決まらないので不可。自分自身・子孫・今の親へは落とせず、ピン留めとドライブ直下はつかめない（判定は `lib/drive/items.ts` の `canDrop`）。Drive は親をたどれないので、一覧が上位フォルダのID（`chain`）を持たせる。未読込の階層で判定できないものは API のエラーに任せる。
- 落とせるフォルダに色を付け、閉じたフォルダは 0.7 秒で開き、上下端で自動スクロールする。確認は出さず、移動後のトーストの「元に戻す」で戻す（長押しメニューからの移動も同じ。PC も戻せる）。
- **外部から**：複数ファイルとフォルダごとに対応し、階層と空のフォルダを保つ（`uploadFiles`）。`.DS_Store`・`Thumbs.db`・`desktop.ini` は除く。一覧の外に落としても画面遷移しない。
- **複数選択**（`lib/drive/select.ts`）：Web は Ctrl（⌘）／Shift＋クリック、共通は長押しメニューの「選択」。選択中はタップで追加・解除、フォルダの開閉は矢印。ヘッダが件数・移動・ゴミ箱に替わる。選択中の行をつかむと全部動く。親子を両方選んだときは親だけ動かす。場所や表示を替えると解除、Web は Esc でも解除。
- **実装**：Web は `components/drive/dnd.web.tsx`（HTML5）、iOS は `dnd.ios.tsx`＋`modules/file-dnd`（行に `UIDragInteraction`、一覧に `UIDropInteraction` を1つ）。可否の判定・色付け・自動展開・自動スクロールはネイティブで完結し、JS とはキーだけをやり取りする。外部ファイルは `Caches/file-dnd/` へ写してからアップロードし、終わったら消す。アプリの別ウインドウへも落とせる。ドラッグ中に別の行をタップすると足せる。Drive⇔PC 間とアプリの外へのドラッグは対象外。ネイティブ部品の prop に `top` などレイアウトと同じ名前を付けない（React Native が位置として読み、一覧ごと下へずれる。ヘッダの高さは `topInset` で渡す）。
- **iOS の行メニュー**：SwiftUI の `Menu` を重ねる方式は長押しがドラッグと競合するため、行だけ `UIContextMenuInteraction` にした（長押しで行が浮き、そのまま動かすとドラッグ）。ヘッダなどのメニューは `GlassMenu` のまま。
- ネイティブ依存が増えたので `runtimeVersion` は "4"（v1.0.5）。

## ワイヤレスギターの BLE 中継

画面は持たない。前面にある間5秒ごとに Host の `/api/ble/claim` を見て、PC の CLI が置いた作業（探索・UART・ファーム更新・ファームの保存）を実行する（Host の ADR-0018）。

- `modules/ble-link`（iOS）は探索・接続・読み書きだけ。手順は `src/lib/wireless/dfu.ts` に置き、OTA で直せるようにする。偽の機体でのテストは `node --experimental-strip-types --test src/lib/wireless/__tests__/dfu.test.mjs`。
- 個体は広告の名前で見分ける（iOS は BLE アドレスを出さない）。更新モード（`AdaDFU`）では RX と TX を見分けられないので、2台見えたら止め、最初から更新モードの機体には `recover` の指定がないと書かない。
- 1回の送信は接続ごとの上限に合わせ、4の倍数に切り下げる（ブートローダーの条件）。8回ごとに受信済みの量を照合する。
- 作業中は画面の自動ロックを止め、アプリの OTA による再読み込みもしない（`busy.ts`）。
- **アイコン長押し「ワイヤレス復旧」**：通信なしで、保存済みのファーム（`documentDirectory/wireless/<RX|TX>.json`）を書き込む。保存は CLI の `store`。
- ネイティブ依存が増えたので `runtimeVersion` は "5"（v1.0.7）。

## OTA 配信と iOS 実機調整（v1.0.2〜）

- **自前 OTA アップデート（`expo-updates` Protocol v1）**：
  - `app.config.js` で `runtimeVersion: "1"` を固定し、`EXPO_PUBLIC_API_BASE` が `https://` のときのみ `updates.url = "${EXPO_PUBLIC_API_BASE}/api/ota/manifest"`（`fallbackToCacheTimeout: 2500`）を注入する（public リポにホスト名を書かない）。
  - サーバー側（tailnet 内の `pwa_api`）に `GET /api/ota/manifest`（`application/expo+json` / 同ID・未該当時は `204`）と `GET /api/ota/assets/{platform}/{runtime}/{update_id}/{path}` を相乗りさせ、JS/アセットのみネイティブ再ビルドなしで差し替える。ネイティブモジュール追加・変更時のみ `runtimeVersion` を上げて IPA を再ビルドする。
  - アプリ側 `src/lib/ota.ts` は起動直後とフォアグラウンド復帰時に `checkForUpdateAsync()` → `fetchUpdateAsync()` → `reloadAsync()` で自動適用する。
- **メニュー（`GlassMenu`）**：iOS では `@expo/ui/swift-ui` の `Host` + `Menu` をボタン矩形に重ね、画面を覆わない iOS 標準の UIMenu を出す。単一選択（`selectedKey` 指定時）は `Toggle` を使ってチェックマーク列を左端に揃え、選択中項目だけテキストが右にズレないようにする。Drive ツリーのフォルダ行は `onPrimaryAction` 付き `Menu` にして「タップ＝開閉／長押し＝UIMenu（ピン留め）」に統一した。
- **下から出るシート（`SheetSurface` / `SheetHeader`）**：iOS `formSheet` は `contentStyle: transparent` ＋ `BlurView` のすりガラス調にする。`formSheet` の `ScrollView` がヘッダに被るのを防ぐため、`SheetHeader` を上端に絶対固定し、各シートの `ScrollView` に `contentInsetAdjustmentBehavior="never"` と `paddingTop: headerH` を付ける。
- **ピル・角丸・背景**：
  - 壁紙は廃止（2026-12-11）。背景は `t.paper`（ダークで #000）一色。`ScreenShell` が `t.paper` を敷き、iOS `<Tabs>` のデフォルト白背景に覆われないようにする。ヘッダ・ピルバー・ミニプレーヤーのすりガラス（BlurView）は残す。
  - `PillTabBar` / `PillSegment` は `borderWidth: 1` の 2px を引いた内側寸法でピルを計算し、`borderCurve: 'circular'` で半円カプセルにする。タップとドラッグは RNGH v3 の `useCompetingGestures(pan, tap)`（`onDeactivate`）で両立させる。
  - タブバーのベース背景は検索バーと同じ `t.field` ＋軽めの `BlurView`（`intensity: 40`）。カード・入力欄は `borderCurve: 'continuous'`、`borderRadius: 999` は使わない。
- **家計簿の月ナビ**：`[今月]` ボタンは `<` の左側に置き、年月ラベルを固定幅（`98`＋`tabular-nums`）にして、どの月に切り替えても `<`・`>`・`[今月]` の位置が動かないようにする。日別バーの横軸ラベルは `numberOfLines={1}` + 固定幅で 2 桁の折り返しを防ぐ。

## iPadOS 26 のウインドウ操作ボタン

- `plugins/withUnifiedWindowControls.js` が生成された `SceneDelegate.swift` に `preferredWindowingControlStyle(for:)`（`.unified`）を差し込む。
- `modules/window-controls`（ローカル Expo モジュール）が信号機の占める左幅 `left` と領域の下端 `top` を測り、`useWindowControlsInset()` で JS に渡す。信号機が無い環境は 0。
- ヘッダ（`ScreenShell`・`ViewerHeader`・`pc-viewer`）は `left > 0` のとき左パディングに足し（`ScreenShell` は 20pt を下回らせない。全画面で信号機が隠れていても角丸の分の数 pt が返る）、縦中心を信号機に合わせる。
- ネイティブ依存が増えたので `runtimeVersion` は "3"（複数ウインドウ対応でネイティブビューを追加）。

## レイアウト段階（iPad アダプティブ）

- `useLayoutClass()`（`src/lib/layout.tsx`）：`useWindowDimensions().width` で `compact`（<600）／`medium`（600〜999）／`wide`（≥1000）。端末種別ではなくウインドウ幅で決めるので Web 版も同じ。幅が変わったときの切替にアニメーションは付けない（セッション一覧の並べ替えアニメーションも、幅変化の直後 0.4 秒は止める）。
- `(tabs)/_layout` は幅を制限しない。下部ピルバー・ミニプレーヤーは従来どおり画面下で中央寄せ。各タブが自分で列を組み、1 列の画面（compact 以外で 1 列のもの）は `ScreenShell` の `column` で内容を最大 720pt・中央寄せにする（ヘッダもその列の中）。
- **ファイル**（medium・wide）：左にツリー 340pt 固定、右にプレビューペイン（`PreviewPane`）。`openViewer` / `openPcFile`（`lib/drive/open.ts`）が、compact は従来どおり `/viewer`・`/pc-viewer` へ全画面遷移、それ以外は `previewStore`（`lib/drive/preview.ts`）の選択を替える。ほかのタブから呼ばれたときはファイルタブへ移る。`/viewer`・`/pc-viewer` の中身は `DriveFileViewer`・`PcFileViewer` に切り出し、ルートは薄いラッパー。ペイン内（`PaneCtx.embedded`）は × が選択解除、Maximize2 が全画面表示（`forceRoute`）。編集中の変更があるときは、選択解除・別ファイルへの切替で破棄の確認を出す（`selectPreview`。Web は `window.confirm`）。未選択の右ペインは空。選択中のファイルはツリー・最近の行で `freshBg`（琥珀の薄い塗り）。ペイン下端はピルバーに隠れないよう余白を取る。
- **家計簿**（wide）：左列（42%）に月移動・月合計・グラフ（独立してスクロール、明細に追従しない）、右列に撮影／手入力・送信待ち・日の絞り込み・明細リスト（スワイプ削除・編集・シートは従来のまま）。medium・compact は従来の 1 列。
- **セッション**（wide）：左に一覧（ヘッダは「セッション」と署名鍵ボタンだけ）、右列 360pt に管理者承認カード・使用量の詳細（`UsagePanel`）・新規起動フォーム（`NewSessionFields`、`session-new` シートと同じ部品）。wide では使用量チップと ＋ は出さない。medium・compact は従来どおり。
- **ウインドウ操作ボタンの余白**：`useControlsInset()`（`lib/layout.tsx`）が、左辺がウインドウ左端に接する列のヘッダにだけ効かせる（`PaneCtx.left` と `column` の左オフセットを引いた重なり分）。右ペイン・右列・720pt に中央寄せされた列のヘッダには付かない。右ペインのヘッダ（ViewerHeader・PcFileViewer）は左のヘッダと同じ高さ（`HEADER_H`）にそろえる。

## 読み込み中のスケルトン

- 部品：`src/components/Skeleton.tsx`。`Skeleton`（塊）、`SkeletonText`（実物と同じ文字スタイルで高さを揃えた文字行）、`SkeletonGate`（マウントから 150ms 経つまで透明のまま場所だけ確保）、`BodySkeleton`（本文用の行）。色は `t.skel`（ダーク `#141414`、ライト `#eceef1`）の単色。全部品が共通の不透明度（1 ↔ 0.4、周期約 1 秒、reanimated）で明滅する。光の帯・グラデーションは使わない。`AccessibilityInfo.isReduceMotionEnabled` が真なら明滅しない。
- 出すのはデータがまだ無いとき（初回・キャッシュ無し）だけ。プル更新・再取得中は既存の表示を残す。ボタン押下後の busy 表示（`Loader`）は従来のまま。
- 対象：セッション一覧・使用量（ヘッダのチップと wide の右列）、家計簿の月合計・グラフ・明細、ファイルのツリー（Drive・PC）と最近の一覧、プレビューペイン／ビューアの本文。完成形の行・カードと同じ寸法で、レイアウトシフトを起こさない。

## チャットタブ

仕様の正本は agent-hub-host-strata の ADR-0010。会話本文は Strata の hub モード画面（`/strata/?hub=1`）を iOS は WebView、Web は同一オリジンの iframe で出し、ヘッダ・履歴・入力欄・設定・起動停止はアプリ側の部品。ネイティブ依存は増やしていない（runtimeVersion は "3" のまま、JS だけの OTA で配れる）。

- **ファイル**：`(tabs)/chat.tsx`、`components/chat/`（`ChatWeb`＝iOS の WebView／`ChatWeb.web`＝iframe、`Composer`、`ChatSidebar`、`ChatList`、`ChatHeader`）、`chat-settings`（設定シート）・`chat-context`（文脈の内訳）、`lib/chat.ts`（型・状態・クエリ・送信）、`lib/keyboard.ts`、`lib/dialog.ts`。モックは `apiMock.ts` に追記（`EXPO_PUBLIC_MOCK_WRITES=1` のとき `/strata/hub/*` の書き込みはネットワークに出ず、状態と履歴は読み取り結果に重ねる）。
- **WebView**：タブ初回表示まで作らない（タブの lazy）。タブを移っても破棄しない。幅が変わっても位置を変えず作り直さない。`source` は再読み込みのときだけ作り直す（最初の文書だけ Authorization、以降は応答の `ah_session` Cookie）。最初の文書の 401 は `notifyHubUnauthorized`、4xx/5xx・通信失敗は再読み込みの表示。`/strata/` 以外のトップ遷移は止め、クリックされた http(s) は外部ブラウザへ（`target=_blank` は `onOpenWindow`）。プロセス終了は作り直し。ログアウト／ロックで `(tabs)` ごと外れるので WebView も破棄され、状態は `resetChat()` で捨てる。
- **メッセージ**：`ready` 前の `post` は溜めて順に送る。アプリ→画面は `injectJavaScript` で `window.StrataHub.receive(...)`（U+2028/2029・`<` を逃がす）。受信は channel `hub-chat`・v 1 のものだけ。Web は `event.origin`（`EXPO_PUBLIC_API_BASE` か location のオリジン）と `event.source`（iframe の window）を検証。`resume` は前面復帰とタブ再表示で送る（初回表示は除く）。
- **返答の並び**：思考・ツール・本文を起きた順に並べる（Strata `web/app.js` の `hubParts`）。本文と本文の間の思考・ツールは1行（`ツール4件・画像1枚`、生成中はいまの動作）に畳み、押すと開く。承認待ち・AIが作った画像・送られたファイルは畳まず外に出す。AIが見た画像は「画像を確認しました」とサムネ。この行は、考えている間は開き、終わる（本文が始まる）と閉じる。手で開け閉めした行はその状態を保つ。
- **画像とファイルを開く**：アプリは ready のあと `caps`（`viewer: true`）を送り、受けた画面だけが `image`・`file` を送る。`image` は `components/chat/ImageZoom.tsx`（押した場所から 0.32 秒で広がる、ピンチ6倍まで、ダブルタップ2.5倍、下へ払うか × で戻る）。開けるのは `tool-media/`・自宅PCのファイル・`data:image` だけ（`pictureUrl`）。`file` は `pc-viewer` で開く。送るのは pc-tools の `send_file` で、画面はその結果の行（`送信しました: C:\… (n bytes)`）からカードか画像を作る。共有シートの「画像を保存」は、本体に `NSPhotoLibraryAddUsageDescription` が無いので外している。
- **思考の日本語表示**：設定「思考を日本語で表示」（端末ごと、既定はオフ）。オンで PLaMo 3 Translate 0.8B（Q4_K_M・573MB、版を固定）を Hugging Face からこの端末の OPFS に取り込み、オフで消す。訳すのは端末の中だけで、文章は外へ送らない。
  - 翻訳エンジンは `public/translate/`（Web版と一緒に `/app/translate/` へ配信、wllama 4.1.0。`compat.wasm` は Safari 用）。iOS は見えない WebView、Web は見えない iframe（`TranslateHost`）で、チャットの画面とは別に動く。**`engine.js` を直したら `publish_web.py`**（iOS もそこから読む）。
  - 使える状態を `caps` の `translate` で画面に知らせる。画面（Strata `web/hub.js`）は、開いた1行の中の英語の段落だけを `translate` で頼み、`translated` で受けて差し替える。訳は1文そろうたびに `partial: true` で届き、原文を先頭から同じ数の文だけ置き換える（最後の1文は全部そろうまで残す）。訳している文は明滅し、開いた1行の見出しに翻訳のアイコンが出る。段落を押すと原文と切り替わる。書いている途中の段落は頼まない。
  - WebGPU で動かす（無ければ CPU だが、1本のスレッドなので実用にならない）。15分（画面が裏に回っている間は3分）使わなければメモリから外す。
  - 画面が頼むのは一度に1段落で、見えている段落が先。2回失敗した段落は英語のまま飛ばす。15秒（GPU）進まなければエンジンを作り直して1回やり直す。落ちたり読み込めなかったりしたときは15秒後に画面ごと作り直し、3回続いたらアプリに戻ってくるまで待つ。長い段落は約700文字ごとに分けて訳す。訳文は IndexedDB に2000件まで残す。固有名詞の誤訳は `engine.js` の `GLOSSARY` で直す。
- **設定**：patch を送ると画面が適用後の確定値を `settings` で返す。届くまでの間は手元の値に重ねて見せる（`patchSettings`）。温度は思考中（`think_temp`、既定 0.9）と回答（`temperature`、既定 0.3）で別。0–2、Top-p 0–1、Top-k 0–1000 はアプリ側で収めてから送る。最大トークン・シードは空欄が「未指定」。
- **システムプロンプト**：設定シートの行から `chat-prompt`（全面の編集シート）を開く。`/strata/hub/system-prompt` を開くたびに読み、✓ で保存する（Host の ADR-0015）。変更は次の送信から全端末で効く。
- **思考の深さ**：入力欄の送信ボタンの左に置く（オフ・低・中・高の `GlassMenu`）。設定シートには置かない。次の送信から効く。
- **ヘッダ**：サイドバーのボタン、会話の題名（左寄せ）、文脈の使用率の輪（中に % の数字）だけ。
- **サイドバー**：モデル名と状態、起動・停止、設定、新しいチャット、検索と履歴。compact は左から重ねる引き出しで、ヘッダのボタンか、画面のどこからでも右へのスワイプで開く（指に追従。外側を押すか左へ払うと閉じる）。それ以外は常設の列で、ヘッダのボタンで畳め、右スワイプで戻る。スワイプはアプリ側のジェスチャで受け、WebView・iframe の中の分は画面が送る指の位置（`drag`）で引き出しを動かす（`swipe` は `drag` を送らない画面のための合図で、引き出し中は無視する）。開くにつれて奥の画面を 95% まで縮める（視差効果を減らす設定では縮めない）。横に戻せる表やコード・文字の選択中は、画面の `hscroll` で止める。
- **メモリ**：`hub/status` の `memory`（Host の ADR-0014）。読み込む前は RAM の空きと必要量（足りなければ琥珀）と GPU の空き、一部しか載っていないときは載っている量と読み込み直しボタン。全部載っている間は出さない。
- **文脈の内訳**：輪を押すと下からカードが出る。画面に `context` を送り、Strata の `count_tokens` で数えた発言・回答・思考・ツールの値を受け取る。「ツールの定義・書式」は使用量の合計との差。数えられないとき（モデルのサーバーが停止中）は合計と空きだけ。
- **文脈の使用率**：75% で琥珀、90% で赤。値は画面の `state.context`（会話ごと）で、`state.live` が true の間だけ `hub/status` の実測値を使う。Qwen はほかの利用者とも共用なので、live でないときの実測値は別の生成のものかもしれない。上限は端末に保存し、停止中も出す。
- **insets**：画面の `--hub-bottom` は 400px まで。キーボードが出ている間は WebView の下端をキーボードの分だけ縮め、`insets.bottom` は入力欄の高さ＋余白だけにする。通常時は入力欄の高さ＋ピルバー（＋ミニプレーヤー）の高さ。変化は 80ms 待って送る。
- **入力欄**：ピルバーの上、キーボード表示中はその直上、ミニプレーヤーが出ている間はその上。キーボードの動きは iOS の `keyboardWillChangeFrame` の duration に合わせる（0.25 秒前後。他の動きは 0.14 秒）。添付は expo-document-picker で選んだテキストのみ（1 件 512KB、NUL を含むものは拒否、画像は不可）。下書き（本文と添付）は会話ごとに AsyncStorage `chat_draft:<chatId|new>`。送信直後に新しい会話の id が決まったときは、その間に打った内容を引き継ぐ。
- **停止中の送信**：status が ready/busy 以外なら `hub/start` を呼び、2 秒ごとに status を見て ready で `send` を送る。待機中は送信ボタンが進行表示で、押すと中止して内容を入力欄へ戻す。失敗（status の `error` が新しく出る・starting に入ったあと止まる・20 秒変化なし・10 分超過）は toast を出して入力欄へ戻す。status は前面かつ active のときだけ取り（平常 10 秒、起動中・生成中・待機中は 2 秒）。停止が 409 なら「生成中です」。
- **履歴**：削除は SwipeRow（楽観更新→`DELETE`→toast の「元に戻す」で `restore`）、長押しで改名（iOS は ActionSheet→`Alert.prompt`、Web は `window.prompt`、Android は未対応）。一覧の `time` は ms と秒のどちらでも読む（1e11 未満は秒）。`Toast` は `toast(msg, { label, onPress })` で操作ボタンを持てる（表示 5 秒）。`SwipeRow` に `onLongPress` を追加。
- **ピルバー**：4 項目で上限 340pt（`width - 48` が小さいときも各項目 44pt 以上）。
- Web の iframe 連携は幅 400・800・1000 で実モデルとつないで確認済み。未確認：iOS 実機での WebView 表示・キーボード追従・UIMenu・Alert.prompt（CSP `frame-ancestors 'self'` のため、開発時に別オリジンの API を指すと埋め込めない）。
