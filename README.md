# Wechat Importer

> Obsidian plugin to import WeChat Official Account articles (公众号文章) as Markdown notes.

Paste a link, click import, done. No external tools needed.

## Features

- **One-click import** — paste a `mp.weixin.qq.com` link, get a Markdown note
- **Image download** — automatically downloads images with anti-hotlink bypass
- **Frontmatter** — title, author, publish date, source URL, tags
- **Settings** — configure save folder and attachment directory
- **No external dependencies** — works offline, no Python/Node.js required

## Install

### From GitHub (manual)

1. Download `main.js`, `manifest.json`, `styles.css` from the [latest release](https://github.com/Ashley-321/wechat-importer/releases)
2. Create folder `<vault>/.obsidian/plugins/wechat-importer/`
3. Put the 3 files into that folder
4. Restart Obsidian → Settings → Community plugins → Enable **Wechat Importer**

### From source

```bash
git clone https://github.com/Ashley-321/wechat-importer.git
cd wechat-importer
npm install
npm run build
# Copy main.js, manifest.json, styles.css to your vault's plugins folder
```

## Usage

1. Click the ribbon icon (file download icon) or run `Ctrl+P` → "Wechat Importer"
2. Paste the article URL (`https://mp.weixin.qq.com/s/...`)
3. Toggle image download if needed
4. Click **Import**

## Settings

| Setting | Default | Description |
|---------|---------|-------------|
| Default folder | `公众号` | Folder to save imported notes |
| Attachment dir | `公众号/attachments/wechat` | Where to save downloaded images |

## How it works

Core logic translated from [wechat2obsidian](https://github.com/Ashley-321/wechat2obsidian) (Python):

| Python module | TypeScript equivalent |
|---------------|----------------------|
| `fetcher.py` | `fetchArticle()` — `requestUrl()` instead of `requests` |
| `parser.py` | `htmlToMarkdown()` — recursive DOM walker |
| `downloader.py` | `downloadImage()` — `requestUrl()` + Node.js `https` fallback |

## Tech stack

- TypeScript + Obsidian API
- `requestUrl()` for HTTP (Obsidian built-in)
- `DOMParser` for HTML parsing
- Recursive DOM traversal for HTML → Markdown conversion

## Credits

- Based on [wechat2obsidian](https://github.com/Ashley-321/wechat2obsidian) by WorkBuddy
- Architecture inspired by [Xiaohongshu Importer](https://github.com/Ashley-321/wechat-importer)

## License

MIT

---

*by WorkBuddy · 2026-04-15*
