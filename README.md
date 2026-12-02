# MP-LogManager (GAS Edition) 🚀

[![Version](https://img.shields.io/badge/version-2.5.0-orange.svg)](https://github.com/inata169/MP-LogManager-GAS/releases/tag/v2.5.0)
![License](https://img.shields.io/badge/license-MIT-blue.svg)

**MP-LogManager (GAS Edition)** は、医学物理士の日常業務を支えるタスク管理・日報アプリケーションです。アプリ本体は GitHub Pages で配信し、タスクと日報は Google Apps Script（GAS）経由で自分の Google Drive に保存します。

[Web アプリを開く](https://inata169.github.io/MP-LogManager-GAS/web/) · [v2.5.0 の変更点](RELEASE_NOTES_v2.5.0.md)

---

## ✨ 主な機能

| Journal | Tasks |
| --- | --- |
| <img src="docs/pics/mobile-journal-v2.4.2.png" alt="Journal。保存結果と容量の注意が保存・印刷・新規エントリの各ボタンの下に表示されている" width="300"> | <img src="docs/pics/mobile-tasks-v2.3.1.png" alt="スマートフォンで表示したタスク一覧" width="300"> |

Journal の画面は、公開版で模擬データを保存したときのものです。

### 📓 Journal (日報・メモ)
- **Markdown 編集**。シンタックスハイライトと端末への下書き保存に対応します。
- **すぐにメモを書く**。新規エントリのタイトルには `Daily Log` が入り、本文を書くだけで保存できます。
- **保存操作**。`Ctrl+S`（Mac は `⌘S`）で保存できます。保存を待つ間も入力や Tasks の操作を続けられます。
- **画像の添付**。`Ctrl+V`（Mac は `⌘V`）または「画像を追加」で写真を添付できます。画像を使う前に GAS を更新してください。[更新手順](docs/DRIVE_STORAGE.md)
- **数式**: LaTeX の `$E=mc^2$` や `$$…$$` をプレビュー、左右分割表示、印刷に表示できます。
- **Compact Layout**: PC/iPhone の両方で本文領域を広く使える高密度レイアウト。
- **iPhone Selection**: 長い日報でも、長押しメニューの「すべてを選択」で本文全体を選択可能。
- **PDF出力**: iPhone の AirPrint や PC での PDF 保存に最適化した整形機能。
- **Safe Print**: 印刷時のMarkdownもTaskと同じ共通サニタイザーを通し、危険なHTMLを実行しません。

### ✅ Tasks (タスク管理)
- **Flexible Management**: カテゴリ、優先度、期限によるタスク管理。
- **Markdown Preview**: 広い詳細欄でMarkdownを入力し、「編集」「プレビュー」を切り替えて保存前に表示を確認。
- **検索**。タスクのタイトルと詳細を検索できます。
- **キーボードで保存**。タスクの追加・編集画面も `Ctrl+S`（Mac は `⌘S`）に対応します。
- **Dense Task List**: PC では複数カラム、iPhone では省スペース表示で一覧性を向上。
- **Google Sync (v2.2.5 Optimized)**: Google カレンダーおよび Google Tasks (Todo) との同期機能。**タスク保存時には自動同期されません。設定を ON にしたうえで、ヘッダーの同期ボタンから手動実行してください。** 初回利用時は GAS 側での「承認（手動実行）」が必要です。
- **Safe Editing (v2.3.4)**: 未保存のまま閉じる操作を確認し、保存失敗時も入力を保持。モーダルはキーボード操作・フォーカス復帰・画面拡大に対応します。

---

## 🔧 セットアップ手順（自分専用の構築）

1. **Google Drive 側の準備**
   - **[詳細なセットアップガイドはこちら](docs/SETUP_GUIDE.md)** をご覧ください。
   - **[Google 同期（カレンダー・Todo）の設定はこちら (重要)](docs/GOOGLE_SYNC_SETUP.md)** をご覧ください。
   - GAS 側で `appsscript.json` を編集して Tasks API を有効にする必要があります。
   - **※重要: セットアップ後、GAS エディタで関数を一度「手動実行」して権限を承認 (Authorize) してください。**

2. **Web App への設定**
   - 発行された **GitHub Pages URL** にアクセス。
   - 右上の設定(⚙️)ボタンから、自分専用の **GAS Web App URL** を入力して保存。
   - Google 同期を使う場合は、設定で Calendar / Tasks 同期を ON にしたあと、ヘッダーの同期ボタンで手動同期します。タスク保存だけでは Google 側へ反映されません。

3. **データの復旧・移行**
   - Tasks と Journal はそれぞれ、保存する JSON が 2 MiB を超えると Drive 上で自動分割されます。検索は分割後も全件が対象で、最初の分割時には元データのバックアップを作成します。
   - 既存環境の GAS 更新、バックアップ、復旧方法は [Drive 保存ガイド](docs/DRIVE_STORAGE.md) を参照してください。

---

## 🛠️ 技術スタック
- **Frontend**: Vanilla JS, CSS3 (Modern dark mode), HTML5 (PWA対応)
- **Backend**: Google Apps Script (GAS)
- **Storage**: Google Drive (JSON format)

---

## 📚 ライセンス
MIT License

---
**Developed with Antigravity (Advanced Agentic AI)**
