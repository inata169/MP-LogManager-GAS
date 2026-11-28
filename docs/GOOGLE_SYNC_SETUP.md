# Google 同期機能セットアップガイド

Google カレンダーおよび Google Tasks と同期するために、v2.4.0 の GAS スクリプトとマニフェストを設定します。

> [!IMPORTANT]
> Google 同期は **手動同期** です。タスクを保存しても Google Calendar / Google Tasks へは自動同期されません。
> 設定画面で Calendar / Tasks 同期を ON にしたうえで、Web App ヘッダーの同期ボタンから実行してください。
> Calendar 同期は、期限日があり、未完了で、タスク単位の Calendar 同期が OFF ではないタスクだけを送信します。

## 1. Google Tasks API の有効化 (必須)

以前のバージョンより設定が簡単になりました。マニフェストファイル (`appsscript.json`) を直接編集することで、確実かつ迅速に API を有効化できます。

1.  GAS エディタの画面左端にある **歯車アイコン（プロジェクトの設定）** をクリックします。
2.  「**『appsscript.json』マニフェストファイルをエディタに表示する**」という項目にチェックを入れます。
3.  画面左端の **「<>」（エディタ）アイコン** に戻ります。
4.  ファイル名のリストに `appsscript.json` が現れるので、それを開き、中身を以下のように書き換えて保存（Ctrl+S）してください。

```json
{
  "timeZone": "Asia/Tokyo",
  "dependencies": {
    "enabledAdvancedServices": [
      {
        "userSymbol": "Tasks",
        "version": "v1",
        "serviceId": "tasks"
      }
    ]
  },
  "exceptionLogging": "STACKDRIVER",
  "runtimeVersion": "V8",
  "webapp": {
    "executeAs": "USER_DEPLOYING",
    "access": "ANYONE_ANONYMOUS"
  }
}
```

---

## 2. Code.gs の更新

1. [保存用の Code.gs](../web/gas/Code.gs) を開き、現在の `Code.gs` を置き換えます。既存のファイル ID を使う環境では `FILES` に元の ID を設定します。
2. GAS エディタでスクリプトファイル `Sync.gs` を作成し、[同期用の Sync.gs](../web/gas/Sync.gs) の内容を貼り付けます。既存の同期関数が別ファイルにある場合は、二重定義にならないよう整理します。
3. 保存後、[v2.4.0 更新・復旧手順](DRIVE_STORAGE.md) に沿って、既存デプロイを新しいバージョンへ更新します。

---

## 5. 初回利用時の「認可（承認）」作業 (超重要 ⚠️)

Web Appとしてデプロイした後、**スクリプトエディタ上で手動実行を行わないと、API（Calendar/Tasks）の操作権限が有効になりません。** 同期が動かない場合は必ず以下の操作を行ってください。

1.  GAS エディタ画面上部の関数選択メニューから **`testAuth`** を選択します。
2.  **[実行]** ボタンをクリックします。
3.  「承認が必要です」というポップアップが出るので、**[権限を確認]** をクリックします。
4.  ご自身のアカウントを選択し、「このアプリは Google で確認されていません」と出た場合は **[詳細] -> [MP-LogManager（安全ではないページ）に移動]** をクリックして許可してください。
5.  実行ログに「Authorization Success!」と表示されれば、すべての権限（Calendar, Tasks, Drive）の承認が完了です。
    *   ※これで ☁️ ボタンからの同期が動くようになります。

## 6. Web App での同期実行

1. Web App の設定画面で、必要な同期を ON にします。
   - Google Calendar 同期
   - Google Tasks 同期
2. タスクを保存します。
   - この時点では Google 側へ自動同期されません。
   - Tasks / Journal の保存は GAS / Google Drive への保存だけを行います。
3. ヘッダーの同期ボタン（☁️）を押して、Google Calendar / Google Tasks への同期を手動実行します。

Calendar 同期では次のタスクだけが送信されます。

- 未完了
- 期限日がある
- タスク単位の Calendar 同期が OFF ではない

Google Tasks 同期では、未完了タスクが `MP-LogManager` リストへ送信されます。

> [!TIP]
> **「同期完了」と出るのに反映されない場合**:
> 1. 上記の認可作業を忘れていないか確認してください。
> 2. ブラウザの開発者ツール（F12）のコンソールに「GAS Error: ...」と表示されていないか確認してください。
> 3. カレンダー同期には「期限（日付）」の設定が必須です。日付がないタスクはカレンダーには現れません。
> 4. タスク保存だけでは同期されません。同期ボタン（☁️）を押して手動同期してください。
