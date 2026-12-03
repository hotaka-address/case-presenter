# プレゼン原稿

カンファレンス発表用の原稿アプリ（Safari ウェブアプリ）。iPhone / iPad / Mac で動きます。

- 原稿：見出し・箇条書き・文字サイズだけのシンプルな編集。患者情報欄は「患者情報」ボタンで隠せます
- 読む：発表モード（大きな文字、タイマー、画面スリープ防止、画像・メモをシートで即表示）
- 画像：検査値や画像をストック。ピンチで拡大
- メモ：症例ごとに「＋」で追加できるタブ
- 文字起こし：写真から Gemini で医学用語を補正しながら文字にする（送信前に黒塗り・切り抜き可）
- 同期：GitHub の非公開リポジトリへ、端末内で AES-GCM 暗号化してから保存

## はじめての設定（全端末で同じ内容を入力）

1. **データ用リポジトリ**：GitHub に非公開リポジトリ（例 `case-presenter-data`）を用意
2. **トークン**：<https://github.com/settings/personal-access-tokens/new> で Fine-grained token を作成
   - Repository access → *Only select repositories* → データ用リポジトリだけ
   - Permissions → Repository permissions → **Contents: Read and write**
3. **Gemini APIキー**：<https://aistudio.google.com/apikey> で作成（無料枠あり）
4. アプリ左下の設定ボタンから、ユーザー名・リポジトリ名・トークン・暗号化パスワード・Gemini APIキーを入力して「保存して同期」

暗号化パスワードを忘れるとデータは復元できません。

## ホーム画面への追加

- iPhone / iPad：Safari で開く → 共有 → 「ホーム画面に追加」（左端スワイプで症例リストを出すには、ホーム画面から開いてください。Safari のタブ内だと「戻る」操作と重なります）
- Mac：Safari で開く → ファイル → 「Dock に追加」

## 注意

- Gemini の無料枠では、送った画像が Google のサービス改善に使われることがあります。患者 ID・氏名が写った画像は送らないでください。
- データの実体は各端末内（IndexedDB）にあり、GitHub は暗号化された同期用コピーです。設定画面から JSON でバックアップも取れます。
