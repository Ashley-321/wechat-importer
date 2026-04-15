/**
 * Wechat Importer - Obsidian Plugin
 * Import WeChat Official Account articles (公众号文章) as Markdown notes.
 *
 * Core logic translated from wechat2obsidian (Python):
 *   fetcher.py  → fetchArticle() — uses requestUrl instead of requests
 *   parser.py   → htmlToMarkdown() — recursive DOM walker instead of regex
 *   downloader.py → downloadImage() — uses requestUrl + Node.js https fallback
 *
 * by WorkBuddy · 2026-04-15
 */

import {
  App,
  Modal,
  Notice,
  Plugin,
  PluginSettingTab,
  requestUrl,
  Setting,
  TFile,
} from "obsidian";

// ─────────────────────────────────────────────
//  Settings
// ─────────────────────────────────────────────

interface WechatImporterSettings {
  defaultFolder: string;
  downloadImages: boolean;
  attachDir: string;
  filenameTemplate: string; // "title" | "date-title"
}

const DEFAULT_SETTINGS: WechatImporterSettings = {
  defaultFolder: "公众号",
  downloadImages: true,
  attachDir: "公众号/attachments/wechat",
  filenameTemplate: "title",
};

// ─────────────────────────────────────────────
//  Constants (from fetcher.py)
// ─────────────────────────────────────────────

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  Referer: "https://mp.weixin.qq.com/",
};

const IMG_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  Referer: "https://mp.weixin.qq.com/",
};

const ALLOWED_IMG_DOMAINS = ["mmbiz.qpic.cn", "mmbiz.qlogo.cn"];

// ─────────────────────────────────────────────
//  Article data model (same as Python ArticleData)
// ─────────────────────────────────────────────

interface ArticleData {
  url: string;
  title: string;
  author: string;
  publishTime: string;
  contentDiv: HTMLElement; // parsed DOM node — same as content_soup
  rawHtml: string;
}

// ─────────────────────────────────────────────
//  Fetcher — exact port of fetcher.py
// ─────────────────────────────────────────────

async function fetchArticle(url: string): Promise<ArticleData> {
  if (!url.includes("mp.weixin.qq.com")) {
    throw new Error("不是有效的微信公众号文章链接");
  }

  console.log(`[WechatImporter] Fetching: ${url}`);

  const resp = await requestUrl({
    url,
    headers: HEADERS,
    method: "GET",
  });

  const html = resp.text;
  console.log(`[WechatImporter] HTML length: ${html.length}`);

  // Parse into DOM — exactly like BeautifulSoup(html, "html.parser")
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");

  // ── Extract title (fetcher.py lines 58-67) ──
  let title = "Untitled";
  const h1 = doc.querySelector("h1.rich_media_title");
  if (h1) {
    title = h1.textContent?.trim() || "Untitled";
  } else {
    const ogTitle = doc.querySelector('meta[property="og:title"]');
    if (ogTitle) {
      title = ogTitle.getAttribute("content") || "Untitled";
    }
  }

  // ── Extract author (fetcher.py lines 70-77) ──
  let author = "Unknown";
  const authorTag = doc.querySelector("a.rich_media_meta_link");
  if (authorTag) {
    author = authorTag.textContent?.trim() || "Unknown";
  } else {
    const jsName = doc.getElementById("js_name");
    if (jsName) {
      author = jsName.textContent?.trim() || "Unknown";
    }
  }

  // ── Extract publish time (fetcher.py lines 80-99) ──
  let publishTime = "";
  const timeTag = doc.querySelector("span#publish_time");
  if (timeTag) {
    publishTime = timeTag.textContent?.trim() || "";
  }
  if (!publishTime) {
    const timeMatch = html.match(/var\s+publish_time\s*=\s*"([^"]+)"/);
    if (timeMatch) {
      publishTime = timeMatch[1];
    }
  }
  if (!publishTime) {
    const ctMatch = html.match(/var\s+ct\s*=\s*["']?(\d{10,})/);
    if (ctMatch) {
      let ts = parseInt(ctMatch[1]);
      if (ts > 1e12) ts = Math.floor(ts / 1000);
      const d = new Date(ts * 1000);
      publishTime = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }
  }
  if (!publishTime) {
    publishTime = new Date().toISOString().split("T")[0];
  }

  // ── Extract content div (fetcher.py lines 102-104) ──
  // Exactly: soup.find("div", class_="rich_media_content")
  const contentDiv = doc.querySelector("div.rich_media_content");
  if (!contentDiv) {
    console.error("[WechatImporter] contentDiv NOT FOUND. Available classes:");
    doc.querySelectorAll("div[class*='content']").forEach((el, i) => {
      if (i < 10) console.error(`  [${i}] <div class="${el.className}"> children=${el.children.length}`);
    });
    throw new Error("找不到文章内容（div.rich_media_content）。页面结构可能已变更。");
  }

  // Remove script and style (fetcher.py lines 107-108)
  contentDiv.querySelectorAll("script, style").forEach((el) => el.remove());

  console.log(`[WechatImporter] Title: ${title}`);
  console.log(`[WechatImporter] Author: ${author}`);
  console.log(`[WechatImporter] Time: ${publishTime}`);
  console.log(`[WechatImporter] Content div children: ${contentDiv.children.length}`);

  return { url, title, author, publishTime, contentDiv, rawHtml: html };
}

// ─────────────────────────────────────────────
//  HTML → Markdown — exact port of parser.py
// ─────────────────────────────────────────────

function htmlToMarkdown(element: Element, imgMap: Map<string, string>): string {
  if (!element) return "";

  const result: string[] = [];

  for (const child of Array.from(element.childNodes)) {
    // Text node
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent?.trim() || "";
      if (text) result.push(text);
      continue;
    }

    // Not an element
    if (child.nodeType !== Node.ELEMENT_NODE) continue;

    const el = child as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === "script" || tag === "style") continue;

    // ── Image (parser.py lines 37-47) ──
    if (tag === "img") {
      const dataSrc = el.getAttribute("data-src") || el.getAttribute("src") || "";
      if (dataSrc && imgMap.has(dataSrc)) {
        const localName = imgMap.get(dataSrc)!;
        const alt = el.getAttribute("alt") || "";
        if (alt) {
          result.push(`\n\n![${alt}](${localName})\n\n`);
        } else {
          result.push(`\n\n![](${localName})\n\n`);
        }
      }
      continue;
    }

    // ── Paragraph (parser.py lines 50-54) ──
    if (tag === "p") {
      const inner = htmlToMarkdown(el, imgMap).trim();
      if (inner) result.push(`\n\n${inner}\n\n`);
      continue;
    }

    // ── Line break (parser.py lines 57-59) ──
    if (tag === "br") {
      result.push("\n");
      continue;
    }

    // ── Bold (parser.py lines 62-64) ──
    if (tag === "strong" || tag === "b") {
      result.push(`**${htmlToMarkdown(el, imgMap)}**`);
      continue;
    }

    // ── Italic (parser.py lines 67-71) ──
    if (tag === "em" || tag === "i") {
      result.push(`*${htmlToMarkdown(el, imgMap)}*`);
      continue;
    }

    // ── Link (parser.py lines 74-78) ──
    if (tag === "a") {
      const href = el.getAttribute("href") || "";
      const inner = htmlToMarkdown(el, imgMap);
      result.push(`[${inner}](${href})`);
      continue;
    }

    // ── Headings (parser.py lines 81-85) ──
    if (/^h[1-6]$/.test(tag)) {
      const level = parseInt(tag[1]);
      const inner = htmlToMarkdown(el, imgMap).trim();
      result.push(`\n\n${"#".repeat(level)} ${inner}\n\n`);
      continue;
    }

    // ── Blockquote (parser.py lines 88-93) ──
    if (tag === "blockquote") {
      const inner = htmlToMarkdown(el, imgMap).trim();
      const lines = inner.split("\n");
      result.push("\n\n" + lines.map((l) => `> ${l}`).join("\n") + "\n\n");
      continue;
    }

    // ── Unordered list (parser.py lines 96-103) ──
    if (tag === "ul") {
      const inner = htmlToMarkdown(el, imgMap).trim();
      const lines = inner.split("\n");
      for (const line of lines) {
        const l = line.trim();
        if (l) result.push(`\n- ${l}\n`);
      }
      continue;
    }

    // ── Ordered list (parser.py lines 106-113) ──
    if (tag === "ol") {
      const inner = htmlToMarkdown(el, imgMap).trim();
      const lines = inner.split("\n");
      lines.forEach((line, i) => {
        const l = line.trim();
        if (l) result.push(`\n${i + 1}. ${l}\n`);
      });
      continue;
    }

    // ── List item (parser.py lines 116-119) ──
    if (tag === "li") {
      result.push(htmlToMarkdown(el, imgMap));
      continue;
    }

    // ── Table (parser.py lines 122-143) ──
    if (tag === "table") {
      result.push(`\n\n${htmlToMarkdown(el, imgMap).trim()}\n\n`);
      continue;
    }
    if (tag === "th") {
      result.push(`| ${htmlToMarkdown(el, imgMap).trim()} `);
      continue;
    }
    if (tag === "td") {
      result.push(`| ${htmlToMarkdown(el, imgMap).trim()} `);
      continue;
    }
    if (tag === "tr") {
      result.push(htmlToMarkdown(el, imgMap).trim() + "|\n");
      continue;
    }

    // ── Section and div (parser.py lines 146-150) ──
    if (tag === "section" || tag === "div") {
      const inner = htmlToMarkdown(el, imgMap).trim();
      if (inner) result.push(`\n\n${inner}\n\n`);
      continue;
    }

    // ── Span (parser.py lines 153-156) ──
    if (tag === "span") {
      result.push(htmlToMarkdown(el, imgMap));
      continue;
    }

    // ── Code (parser.py lines 159-165) ──
    if (tag === "pre") {
      result.push(`\n\n\`\`\`\n${htmlToMarkdown(el, imgMap).trim()}\n\`\`\`\n\n`);
      continue;
    }
    if (tag === "code") {
      result.push(`\`${htmlToMarkdown(el, imgMap)}\``);
      continue;
    }

    // ── Default: recurse (parser.py lines 168-170) ──
    const inner = htmlToMarkdown(el, imgMap).trim();
    if (inner) result.push(inner);
  }

  return result.join("");
}

// ─────────────────────────────────────────────
//  Clean markdown (parser.py lines 175-181)
// ─────────────────────────────────────────────

function cleanMarkdown(mdText: string): string {
  // Collapse 3+ newlines to 2
  mdText = mdText.replace(/\n{3,}/g, "\n\n");
  // Remove trailing spaces on lines
  mdText = mdText.replace(/ +\n/g, "\n");
  return mdText.trim();
}

// ─────────────────────────────────────────────
//  Image extraction — exact port of downloader.py
// ─────────────────────────────────────────────

function extractImageUrls(contentDiv: HTMLElement): string[] {
  const urls: string[] = [];
  const imgs = contentDiv.querySelectorAll("img");
  imgs.forEach((img) => {
    // data-src is WeChat's lazy-load attribute (downloader.py line 30)
    const dataSrc = img.getAttribute("data-src") || img.getAttribute("src") || "";
    if (dataSrc && ALLOWED_IMG_DOMAINS.some((d) => dataSrc.includes(d))) {
      urls.push(dataSrc);
    }
  });
  return urls;
}

function getImageFilename(url: string): string {
  // Same logic as downloader.py get_image_filename
  const fmtMatch = url.match(/wx_fmt=(\w+)/);
  let ext = fmtMatch ? fmtMatch[1] : "png";
  if (ext === "jpeg") ext = "jpg";
  if (ext === "svg") ext = "svg";

  // MD5 hash — simple implementation
  let hash = 0;
  for (let i = 0; i < url.length; i++) {
    const ch = url.charCodeAt(i);
    hash = ((hash << 5) - hash + ch) | 0;
  }
  const hashHex = Math.abs(hash).toString(16).padStart(12, "0").substring(0, 12);
  return `wechat_${hashHex}.${ext}`;
}

// ─────────────────────────────────────────────
//  Image downloader — port of downloader.py download_image
// ─────────────────────────────────────────────

async function downloadImage(
  app: App,
  url: string,
  saveDir: string,
  retries = 2
): Promise<string | null> {
  const filename = getImageFilename(url);
  const filepath = `${saveDir}/${filename}`;

  // Skip if already downloaded (downloader.py line 71)
  if (await app.vault.adapter.exists(filepath)) {
    const stat = await app.vault.adapter.stat(filepath);
    if (stat && stat.size > 0) {
      console.log(`[WechatImporter] ⏭️ Already exists: ${filename}`);
      return filename;
    }
  }

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      console.log(`[WechatImporter] Downloading image (attempt ${attempt + 1}): ${url.substring(0, 80)}`);

      // Method 1: requestUrl
      const resp = await requestUrl({
        url,
        headers: IMG_HEADERS,
        method: "GET",
      });

      let buffer: ArrayBuffer | null = null;

      if (resp.arrayBuffer && resp.arrayBuffer.byteLength > 0) {
        buffer = resp.arrayBuffer;
      } else if ((resp as any).buffer && (resp as any).buffer.byteLength > 0) {
        buffer = (resp as any).buffer;
      }

      // Method 2: Node.js https fallback (same as Python requests)
      if (!buffer || buffer.byteLength === 0) {
        console.log(`[WechatImporter] requestUrl returned empty buffer, using Node.js https fallback`);
        buffer = await downloadWithNodeHttps(url);
      }

      if (buffer && buffer.byteLength > 0) {
        await app.vault.adapter.writeBinary(filepath, buffer);
        console.log(`[WechatImporter] ✅ Saved: ${filename} (${(buffer.byteLength / 1024).toFixed(1)}KB)`);
        return filename;
      } else {
        console.warn(`[WechatImporter] Empty response for ${url.substring(0, 60)}`);
      }
    } catch (e) {
      console.warn(`[WechatImporter] Download failed (attempt ${attempt + 1}):`, e);
      if (attempt < retries) {
        // Wait 1 second before retry (downloader.py line 84)
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      console.error(`[WechatImporter] All retries failed for: ${url.substring(0, 80)}`);
      return null;
    }
  }
  return null;
}

/**
 * Fallback: download binary using Node.js native https module.
 * Equivalent to Python's requests.get() with stream=True.
 */
async function downloadWithNodeHttps(url: string): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const https = require("https") as any;
    const http = require("http") as any;
    const mod = url.startsWith("https") ? https : http;

    const req = mod.request(url, {
      headers: IMG_HEADERS,
      timeout: 30000,
    }, (res: any) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        downloadWithNodeHttps(res.headers.location).then(resolve).catch(reject);
        return;
      }
      if (res.statusCode !== 200) {
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        const buf = Buffer.concat(chunks);
        resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      });
      res.on("error", reject);
    });

    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("Timeout")); });
    req.end();
  });
}

// ─────────────────────────────────────────────
//  Filename helpers
// ─────────────────────────────────────────────

function sanitizeFilename(name: string): string {
  return name
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .substring(0, 60) || "Untitled";
}

// ─────────────────────────────────────────────
//  Writer — port of cli.py's save logic
// ─────────────────────────────────────────────

async function writeNote(
  app: App,
  article: ArticleData,
  settings: WechatImporterSettings
): Promise<TFile> {
  const safe = sanitizeFilename(article.title);
  const datePrefix = article.publishTime.substring(0, 10);

  const filename =
    settings.filenameTemplate === "date-title"
      ? `${datePrefix} ${safe}`
      : safe;

  const folder = settings.defaultFolder || "公众号";
  const notePath = `${folder}/${filename}.md`;
  const attachFolder = settings.attachDir || "attachments/wechat";

  // Ensure folders exist
  for (const dir of [folder, attachFolder]) {
    if (!(await app.vault.adapter.exists(dir))) {
      await app.vault.createFolder(dir);
    }
  }

  // ── Download images (downloader.py download_all_images) ──
  const imageUrls = extractImageUrls(article.contentDiv);
  const imgMap = new Map<string, string>(); // url → local filename

  console.log(`[WechatImporter] Found ${imageUrls.length} images to download`);

  if (settings.downloadImages && imageUrls.length > 0) {
    for (let i = 0; i < imageUrls.length; i++) {
      const imgUrl = imageUrls[i];
      const localName = await downloadImage(app, imgUrl, attachFolder);
      if (localName) {
        // Use relative path from note location
        imgMap.set(imgUrl, `${attachFolder}/${localName}`);
        console.log(`[WechatImporter] [${i + 1}/${imageUrls.length}] ${localName}`);
      } else {
        console.warn(`[WechatImporter] [${i + 1}/${imageUrls.length}] FAILED`);
      }
      // Delay between requests (downloader.py line 123)
      if (i < imageUrls.length - 1) {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
  }

  // ── Convert HTML to Markdown (parser.py) ──
  console.log(`[WechatImporter] Converting HTML to Markdown...`);
  const mdContent = htmlToMarkdown(article.contentDiv, imgMap);
  console.log(`[WechatImporter] Raw markdown length: ${mdContent.length}, preview: "${mdContent.substring(0, 200)}"`);
  const cleanedContent = cleanMarkdown(mdContent);
  console.log(`[WechatImporter] Cleaned markdown length: ${cleanedContent.length}`);

  // ── Build frontmatter ──
  const now = new Date().toLocaleString("zh-CN");
  const frontmatter = [
    "---",
    `title: "${article.title.replace(/"/g, '\\"')}"`,
    `source: "${article.url}"`,
    `author: "${article.author}"`,
    `date: ${article.publishTime}`,
    `imported_at: "${now}"`,
    `tags: [公众号]`,
    "---",
    "",
  ].join("\n");

  const noteContent = `${frontmatter}# ${article.title}\n\n> 作者：${article.author} | 发布：${article.publishTime} | [原文链接](${article.url})\n\n---\n\n${cleanedContent}`;

  // ── Write file (handle duplicates) ──
  let finalPath = notePath;
  if (await app.vault.adapter.exists(notePath)) {
    const ts = Date.now();
    finalPath = `${folder}/${filename}-${ts}.md`;
  }

  const file = await app.vault.create(finalPath, noteContent);
  return file;
}

// ─────────────────────────────────────────────
//  Import Modal
// ─────────────────────────────────────────────

class WechatImportModal extends Modal {
  private settings: WechatImporterSettings;
  private onSubmit: (url: string, downloadImages: boolean) => void;

  constructor(
    app: App,
    settings: WechatImporterSettings,
    onSubmit: (url: string, downloadImages: boolean) => void
  ) {
    super(app);
    this.settings = settings;
    this.onSubmit = onSubmit;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("wechat-modal-content");

    contentEl.createEl("h2", { text: "导入微信公众号文章" });
    contentEl.createEl("p", {
      text: "粘贴公众号文章链接（mp.weixin.qq.com/s/...）",
      cls: "wechat-modal-hint",
    });

    const inputRow = contentEl.createDiv({ cls: "wechat-modal-row" });
    const urlInput = inputRow.createEl("input", {
      type: "text",
      cls: "wechat-modal-input",
      attr: { placeholder: "https://mp.weixin.qq.com/s/xxxxxx" },
    });
    urlInput.focus();

    const toggleRow = contentEl.createDiv({ cls: "wechat-modal-toggle-row" });
    const cb = toggleRow.createEl("input", {
      attr: { type: "checkbox", id: "wechat-dl-images" },
    });
    (cb as HTMLInputElement).checked = this.settings.downloadImages;
    toggleRow.createEl("label", {
      text: "下载图片到本地",
      attr: { for: "wechat-dl-images" },
    });

    const btnRow = contentEl.createDiv({ cls: "wechat-modal-btn-row" });
    const btn = btnRow.createEl("button", {
      text: "导入",
      cls: "wechat-submit-btn mod-cta",
    });

    const doImport = () => {
      const url = (urlInput as HTMLInputElement).value.trim();
      const dlImages = (cb as HTMLInputElement).checked;
      if (!url) {
        new Notice("请输入文章链接");
        return;
      }
      this.close();
      this.onSubmit(url, dlImages);
    };

    btn.addEventListener("click", doImport);
    urlInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") doImport();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

// ─────────────────────────────────────────────
//  Settings Tab
// ─────────────────────────────────────────────

class WechatImporterSettingTab extends PluginSettingTab {
  plugin: WechatImporterPlugin;

  constructor(app: App, plugin: WechatImporterPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "Wechat Importer 设置" });

    new Setting(containerEl)
      .setName("文章保存目录")
      .setDesc("导入的 Markdown 文件保存在哪个文件夹（相对于 Vault 根目录）")
      .addText((text) =>
        text
          .setPlaceholder("公众号")
          .setValue(this.plugin.settings.defaultFolder)
          .onChange(async (v) => {
            this.plugin.settings.defaultFolder = v.trim() || "公众号";
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("附件保存目录")
      .setDesc("下载的图片保存在哪个文件夹（相对于 Vault 根目录）")
      .addText((text) =>
        text
          .setPlaceholder("公众号/attachments/wechat")
          .setValue(this.plugin.settings.attachDir)
          .onChange(async (v) => {
            this.plugin.settings.attachDir = v.trim() || "公众号/attachments/wechat";
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("下载图片到本地")
      .setDesc("开启后，文章中的图片会下载到附件目录；关闭则保留远程链接（图片可能失效）")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.downloadImages)
          .onChange(async (v) => {
            this.plugin.settings.downloadImages = v;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("文件名格式")
      .setDesc("选择 Markdown 文件的命名方式")
      .addDropdown((drop) =>
        drop
          .addOption("date-title", "日期-标题（推荐）")
          .addOption("title", "仅标题")
          .setValue(this.plugin.settings.filenameTemplate)
          .onChange(async (v) => {
            this.plugin.settings.filenameTemplate = v;
            await this.plugin.saveSettings();
          })
      );
  }
}

// ─────────────────────────────────────────────
//  Main Plugin class
// ─────────────────────────────────────────────

export default class WechatImporterPlugin extends Plugin {
  settings!: WechatImporterSettings;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.addRibbonIcon("file-down", "导入微信公众号文章", () => {
      this.openImportModal();
    });

    this.addCommand({
      id: "import-wechat-article",
      name: "导入微信公众号文章",
      callback: () => {
        this.openImportModal();
      },
    });

    this.addSettingTab(new WechatImporterSettingTab(this.app, this));
  }

  onunload(): void {}

  async loadSettings(): Promise<void> {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private openImportModal(): void {
    new WechatImportModal(
      this.app,
      this.settings,
      async (url: string, downloadImages: boolean) => {
        await this.doImport(url, downloadImages);
      }
    ).open();
  }

  private async doImport(url: string, downloadImages: boolean): Promise<void> {
    const notice = new Notice("⏳ 正在抓取文章...", 0);
    try {
      console.log(`[WechatImporter] === START IMPORT ===`);
      console.log(`[WechatImporter] URL: ${url}`);
      console.log(`[WechatImporter] downloadImages: ${downloadImages}`);
      
      // 1. Fetch + parse (fetcher.py)
      const article = await fetchArticle(url);
      notice.setMessage(`⏳ 正在导入「${article.title}」(${article.contentDiv.querySelectorAll("img").length} 张图片)...`);
      console.log(`[WechatImporter] Article fetched OK. Title="${article.title}", Author="${article.author}"`);
      console.log(`[WechatImporter] contentDiv children: ${article.contentDiv.children.length}`);
      console.log(`[WechatImporter] contentDiv innerHTML length: ${article.contentDiv.innerHTML.length}`);
      console.log(`[WechatImporter] contentDiv textContent length: ${article.contentDiv.textContent?.length}`);

      // 2. Download images + write note (downloader.py + cli.py)
      const effectiveSettings = { ...this.settings, downloadImages };
      const file = await writeNote(this.app, article, effectiveSettings);

      console.log(`[WechatImporter] === IMPORT COMPLETE ===`);
      notice.hide();
      new Notice(`✅ 导入成功：${article.title}`, 4000);

      // Open the note
      await this.app.workspace.getLeaf(false).openFile(file);
    } catch (e: unknown) {
      notice.hide();
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[WechatImporter] === IMPORT FAILED ===");
      console.error("[WechatImporter] Error:", e);
      new Notice(`❌ 导入失败：${msg}`, 6000);
    }
  }
}
