# Chromebook Web Viewer

`new-browser` を参考にした、Render上のWebビューアーです。Chromebookでは `chromebook.html` をダウンロードしてローカルで開き、Renderサーバー経由でWebページを表示できます。

## Renderへのデプロイ

1. このリポジトリをRenderに接続し、Blueprint (`render.yaml`) としてデプロイします。
2. 初回ビルド完了後、Renderが表示する `https://....onrender.com` のURLをコピーします。
3. Chromebookで [`chromebook.html`](chromebook.html) を保存して開き、RenderサーバーURL欄にそのURLを入力します。
4. URLまたは検索語を入力して「開く」を押します。

RenderのFreeプランでは、アクセスがないとサービスがスリープし、次のアクセスに時間がかかることがあります。公開サーバーなので、個人情報やログイン情報の入力には使わないでください。JPEG、PNG、GIF、WebP、AVIF、APNG、BMP、SVG、TIFF、HEIC/HEIF、JPEG XLなどの画像をContent-Typeまたはファイル形式から判定して表示します（実際に表示できる形式はChromebookのブラウザ対応状況にもよります）。

閲覧先サイトがRenderのサーバーIPからの接続を403で拒否する場合は、「直接開く」を押すとChromebookから別タブで開けます。サイト自身がChromebookからのアクセスも拒否する場合は表示できません。

## ローカル実行

Node.js 22.22.2以降で `npm ci` の後に `npm start` を実行します。`http://localhost:3000` から通常のビューアーも利用できます。
