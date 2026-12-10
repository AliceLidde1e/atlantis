# ATLANTIS 大会運営 v1.0

`Code.gs` は既存の ATLANTIS Portal とは別の Google Apps Script プロジェクトで使います。既存サイトの大会結果データと今回の参加予定データも分離します。

## 初期設定

1. 新規 Apps Script プロジェクトに `Code.gs` と `appsscript.json` を反映します。スクリプトのタイムゾーンは `Asia/Tokyo` です。
2. `initializeSystem` を1回実行して、権限を承認します。非公開の管理シート、専用カレンダー、1時間ごとのトリガーが作成されます。管理者メールには実行アカウントのメールが設定されます。
3. `CONFIG` の `SITE_URL` を確認します。会場名はコミかる高崎店、住所は公開しません。開催時刻はイベントごとに後から `EVENTS` に入力できます。`RETENTION_MONTHS=1`、`TEST_MODE=TRUE` のまま検証します。
4. `runAllTests` を実行します。次に `createMonthlySurvey` を実行して翌月のフォーム、`CANDIDATES`、`FORMS` を確認します。テスト中は LINE 配信も公開 API のイベント表示も無効です。
5. LINE Developers で Messaging API のチャネルアクセストークンを取得し、スクリプトプロパティ `LINE_CHANNEL_ACCESS_TOKEN` に登録します。チャット・Git・シートにトークンを貼らないでください。`ATLANTIS_LINE` は Windows 資格情報の参照名であり、GAS が自動的に読み取るものではありません。
6. スクリプトプロパティ `ADMIN_EMAIL`、`SPREADSHEET_ID`、`CALENDAR_ID` を確認します。`SPREADSHEET_ID` と `CALENDAR_ID` は初期化時に設定されます。
7. Web アプリを「自分として実行・全員がアクセス可能」でデプロイします。**この公開設定は、公開 API が人数のみ返すことをテストモードと実データで確認した後に行います。** `/exec?month=2027-01` の応答を確認し、`site/schedule-config.mjs` に `/exec` URL を設定します。
8. 管理者が `APPROVALS` の対象行で `status=approved`、`approved_date=YYYY-MM-DD` と入力します。8名未満の日を承認する場合、`notes` に `人数未満を承認` を含めます。承認されるまで大会は公開されません。
9. 本番準備ができたら `CONFIG` の `TEST_MODE=FALSE` に変更します。月2回の LINE 配信は quota・対象人数を確認できない場合に停止します。`DELIVERY_LOG` は重複送信を避けるため、失敗も含めて一度試行した目的を記録します。再送は管理者が LINE 側の送信状況を確認してから判断します。

## シート入力

- `EXCLUSIONS`: `date=YYYY-MM-DD`、`category=DAY` または `FNM` または `ALL`、`enabled=TRUE`。対象月のフォームを作る前に登録します。
- `APPROVALS`: 15日に候補が入力されます。人数最多、調整中最多、前月と異なる曜日、早い日付の順で順位を決めます。
- `EVENTS`: 開始・終了時刻はイベントごとに入力します。未定なら空欄にでき、サイトでは「未定」と表示します。時刻が両方そろい、終了が開始より後の場合だけカレンダーに同期します。毎時の集計でも入力済み時刻は保持されます。`review_required` の交流会は自動削除しません。管理者が `cancelled` に変更すると公開状態が中止になります。
- Google フォームは「大会があれば出たい日」を尋ね、曜日と祝日を日付に添えます。大会・交流会・FNMは別々に希望を集計し、参加申込として扱いません。既存フォームの旧回答（○・△・×）も同期できます。回答期限は対象月の前月14日です。確認済み Google アカウントのメールを収集し、1アカウント1回答、編集可能です。回答の同期は毎時と送信時に行い、メールアドレスで重複を除きます。新規フォームには Apps Script の `setEmailCollectionType(FormApp.EmailCollectionType.VERIFIED)` を使います。
- `RETENTION_MONTHS=1` は対象月の終了から1か月間の保存を意味します。期限後は Google フォーム内の回答と管理シートの回答・会員情報を削除します。集計済みの人数とイベント記録は残します。

## 確認事項

- 大会・交流会は13:00～14:00の間に開始、FNMは20:00以降に開始。厳密な時刻が未定でも調査フォームと承認済み日程は公開できます。時刻未定のイベントのみカレンダー同期を見送ります。
- LINEチャネルと無料配信枠、実際の対象人数。確認できない限り配信は止まります。
- Webアプリから GitHub Pages への応答（JSONP 経由）と、認証済み回答フォームの実機動作。

ソース内に資格情報はありません。Windows 資格情報名 `ATLANTIS_GOOGLE`、`ATLANTIS_LINE`、`git:https://github.com` はローカルでの参照名です。

