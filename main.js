"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => WechatImporterPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian = require("obsidian");
var DEFAULT_SETTINGS = {
  defaultFolder: "\u516C\u4F17\u53F7",
  downloadImages: true,
  attachDir: "\u516C\u4F17\u53F7/attachments/wechat",
  filenameTemplate: "title"
};
var HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  Referer: "https://mp.weixin.qq.com/"
};
var IMG_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  Referer: "https://mp.weixin.qq.com/"
};
var ALLOWED_IMG_DOMAINS = ["mmbiz.qpic.cn", "mmbiz.qlogo.cn"];
async function fetchArticle(url) {
  if (!url.includes("mp.weixin.qq.com")) {
    throw new Error("\u4E0D\u662F\u6709\u6548\u7684\u5FAE\u4FE1\u516C\u4F17\u53F7\u6587\u7AE0\u94FE\u63A5");
  }
  console.log(`[WechatImporter] Fetching: ${url}`);
  const resp = await (0, import_obsidian.requestUrl)({
    url,
    headers: HEADERS,
    method: "GET"
  });
  const html = resp.text;
  console.log(`[WechatImporter] HTML length: ${html.length}`);
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");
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
      if (ts > 1e12)
        ts = Math.floor(ts / 1e3);
      const d = new Date(ts * 1e3);
      publishTime = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }
  }
  if (!publishTime) {
    publishTime = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
  }
  const contentDiv = doc.querySelector("div.rich_media_content");
  if (!contentDiv) {
    console.error("[WechatImporter] contentDiv NOT FOUND. Available classes:");
    doc.querySelectorAll("div[class*='content']").forEach((el, i) => {
      if (i < 10)
        console.error(`  [${i}] <div class="${el.className}"> children=${el.children.length}`);
    });
    throw new Error("\u627E\u4E0D\u5230\u6587\u7AE0\u5185\u5BB9\uFF08div.rich_media_content\uFF09\u3002\u9875\u9762\u7ED3\u6784\u53EF\u80FD\u5DF2\u53D8\u66F4\u3002");
  }
  contentDiv.querySelectorAll("script, style").forEach((el) => el.remove());
  console.log(`[WechatImporter] Title: ${title}`);
  console.log(`[WechatImporter] Author: ${author}`);
  console.log(`[WechatImporter] Time: ${publishTime}`);
  console.log(`[WechatImporter] Content div children: ${contentDiv.children.length}`);
  return { url, title, author, publishTime, contentDiv, rawHtml: html };
}
function htmlToMarkdown(element, imgMap) {
  if (!element)
    return "";
  const result = [];
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent?.trim() || "";
      if (text)
        result.push(text);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE)
      continue;
    const el = child;
    const tag = el.tagName.toLowerCase();
    if (tag === "script" || tag === "style")
      continue;
    if (tag === "img") {
      const dataSrc = el.getAttribute("data-src") || el.getAttribute("src") || "";
      if (dataSrc && imgMap.has(dataSrc)) {
        const localName = imgMap.get(dataSrc);
        const alt = el.getAttribute("alt") || "";
        if (alt) {
          result.push(`

![${alt}](${localName})

`);
        } else {
          result.push(`

![](${localName})

`);
        }
      }
      continue;
    }
    if (tag === "p") {
      const inner2 = htmlToMarkdown(el, imgMap).trim();
      if (inner2)
        result.push(`

${inner2}

`);
      continue;
    }
    if (tag === "br") {
      result.push("\n");
      continue;
    }
    if (tag === "strong" || tag === "b") {
      result.push(`**${htmlToMarkdown(el, imgMap)}**`);
      continue;
    }
    if (tag === "em" || tag === "i") {
      result.push(`*${htmlToMarkdown(el, imgMap)}*`);
      continue;
    }
    if (tag === "a") {
      const href = el.getAttribute("href") || "";
      const inner2 = htmlToMarkdown(el, imgMap);
      result.push(`[${inner2}](${href})`);
      continue;
    }
    if (/^h[1-6]$/.test(tag)) {
      const level = parseInt(tag[1]);
      const inner2 = htmlToMarkdown(el, imgMap).trim();
      result.push(`

${"#".repeat(level)} ${inner2}

`);
      continue;
    }
    if (tag === "blockquote") {
      const inner2 = htmlToMarkdown(el, imgMap).trim();
      const lines = inner2.split("\n");
      result.push("\n\n" + lines.map((l) => `> ${l}`).join("\n") + "\n\n");
      continue;
    }
    if (tag === "ul") {
      const inner2 = htmlToMarkdown(el, imgMap).trim();
      const lines = inner2.split("\n");
      for (const line of lines) {
        const l = line.trim();
        if (l)
          result.push(`
- ${l}
`);
      }
      continue;
    }
    if (tag === "ol") {
      const inner2 = htmlToMarkdown(el, imgMap).trim();
      const lines = inner2.split("\n");
      lines.forEach((line, i) => {
        const l = line.trim();
        if (l)
          result.push(`
${i + 1}. ${l}
`);
      });
      continue;
    }
    if (tag === "li") {
      result.push(htmlToMarkdown(el, imgMap));
      continue;
    }
    if (tag === "table") {
      result.push(`

${htmlToMarkdown(el, imgMap).trim()}

`);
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
    if (tag === "section" || tag === "div") {
      const inner2 = htmlToMarkdown(el, imgMap).trim();
      if (inner2)
        result.push(`

${inner2}

`);
      continue;
    }
    if (tag === "span") {
      result.push(htmlToMarkdown(el, imgMap));
      continue;
    }
    if (tag === "pre") {
      result.push(`

\`\`\`
${htmlToMarkdown(el, imgMap).trim()}
\`\`\`

`);
      continue;
    }
    if (tag === "code") {
      result.push(`\`${htmlToMarkdown(el, imgMap)}\``);
      continue;
    }
    const inner = htmlToMarkdown(el, imgMap).trim();
    if (inner)
      result.push(inner);
  }
  return result.join("");
}
function cleanMarkdown(mdText) {
  mdText = mdText.replace(/\n{3,}/g, "\n\n");
  mdText = mdText.replace(/ +\n/g, "\n");
  return mdText.trim();
}
function extractImageUrls(contentDiv) {
  const urls = [];
  const imgs = contentDiv.querySelectorAll("img");
  imgs.forEach((img) => {
    const dataSrc = img.getAttribute("data-src") || img.getAttribute("src") || "";
    if (dataSrc && ALLOWED_IMG_DOMAINS.some((d) => dataSrc.includes(d))) {
      urls.push(dataSrc);
    }
  });
  return urls;
}
function getImageFilename(url) {
  const fmtMatch = url.match(/wx_fmt=(\w+)/);
  let ext = fmtMatch ? fmtMatch[1] : "png";
  if (ext === "jpeg")
    ext = "jpg";
  if (ext === "svg")
    ext = "svg";
  let hash = 0;
  for (let i = 0; i < url.length; i++) {
    const ch = url.charCodeAt(i);
    hash = (hash << 5) - hash + ch | 0;
  }
  const hashHex = Math.abs(hash).toString(16).padStart(12, "0").substring(0, 12);
  return `wechat_${hashHex}.${ext}`;
}
async function downloadImage(app, url, saveDir, retries = 2) {
  const filename = getImageFilename(url);
  const filepath = `${saveDir}/${filename}`;
  if (await app.vault.adapter.exists(filepath)) {
    const stat = await app.vault.adapter.stat(filepath);
    if (stat && stat.size > 0) {
      console.log(`[WechatImporter] \u23ED\uFE0F Already exists: ${filename}`);
      return filename;
    }
  }
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      console.log(`[WechatImporter] Downloading image (attempt ${attempt + 1}): ${url.substring(0, 80)}`);
      const resp = await (0, import_obsidian.requestUrl)({
        url,
        headers: IMG_HEADERS,
        method: "GET"
      });
      let buffer = null;
      if (resp.arrayBuffer && resp.arrayBuffer.byteLength > 0) {
        buffer = resp.arrayBuffer;
      } else if (resp.buffer && resp.buffer.byteLength > 0) {
        buffer = resp.buffer;
      }
      if (!buffer || buffer.byteLength === 0) {
        console.log(`[WechatImporter] requestUrl returned empty buffer, using Node.js https fallback`);
        buffer = await downloadWithNodeHttps(url);
      }
      if (buffer && buffer.byteLength > 0) {
        await app.vault.adapter.writeBinary(filepath, buffer);
        console.log(`[WechatImporter] \u2705 Saved: ${filename} (${(buffer.byteLength / 1024).toFixed(1)}KB)`);
        return filename;
      } else {
        console.warn(`[WechatImporter] Empty response for ${url.substring(0, 60)}`);
      }
    } catch (e) {
      console.warn(`[WechatImporter] Download failed (attempt ${attempt + 1}):`, e);
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 1e3));
        continue;
      }
      console.error(`[WechatImporter] All retries failed for: ${url.substring(0, 80)}`);
      return null;
    }
  }
  return null;
}
async function downloadWithNodeHttps(url) {
  return new Promise((resolve, reject) => {
    const https = require("https");
    const http = require("http");
    const mod = url.startsWith("https") ? https : http;
    const req = mod.request(url, {
      headers: IMG_HEADERS,
      timeout: 3e4
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        downloadWithNodeHttps(res.headers.location).then(resolve).catch(reject);
        return;
      }
      if (res.statusCode !== 200) {
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const buf = Buffer.concat(chunks);
        resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      });
      res.on("error", reject);
    });
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Timeout"));
    });
    req.end();
  });
}
function sanitizeFilename(name) {
  return name.replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, " ").trim().substring(0, 60) || "Untitled";
}
async function writeNote(app, article, settings) {
  const safe = sanitizeFilename(article.title);
  const datePrefix = article.publishTime.substring(0, 10);
  const filename = settings.filenameTemplate === "date-title" ? `${datePrefix} ${safe}` : safe;
  const folder = settings.defaultFolder || "\u516C\u4F17\u53F7";
  const notePath = `${folder}/${filename}.md`;
  const attachFolder = settings.attachDir || "attachments/wechat";
  for (const dir of [folder, attachFolder]) {
    if (!await app.vault.adapter.exists(dir)) {
      await app.vault.createFolder(dir);
    }
  }
  const imageUrls = extractImageUrls(article.contentDiv);
  const imgMap = /* @__PURE__ */ new Map();
  console.log(`[WechatImporter] Found ${imageUrls.length} images to download`);
  if (settings.downloadImages && imageUrls.length > 0) {
    for (let i = 0; i < imageUrls.length; i++) {
      const imgUrl = imageUrls[i];
      const localName = await downloadImage(app, imgUrl, attachFolder);
      if (localName) {
        imgMap.set(imgUrl, `${attachFolder}/${localName}`);
        console.log(`[WechatImporter] [${i + 1}/${imageUrls.length}] ${localName}`);
      } else {
        console.warn(`[WechatImporter] [${i + 1}/${imageUrls.length}] FAILED`);
      }
      if (i < imageUrls.length - 1) {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
  }
  console.log(`[WechatImporter] Converting HTML to Markdown...`);
  const mdContent = htmlToMarkdown(article.contentDiv, imgMap);
  console.log(`[WechatImporter] Raw markdown length: ${mdContent.length}, preview: "${mdContent.substring(0, 200)}"`);
  const cleanedContent = cleanMarkdown(mdContent);
  console.log(`[WechatImporter] Cleaned markdown length: ${cleanedContent.length}`);
  const now = (/* @__PURE__ */ new Date()).toLocaleString("zh-CN");
  const frontmatter = [
    "---",
    `title: "${article.title.replace(/"/g, '\\"')}"`,
    `source: "${article.url}"`,
    `author: "${article.author}"`,
    `date: ${article.publishTime}`,
    `imported_at: "${now}"`,
    `tags: [\u516C\u4F17\u53F7]`,
    "---",
    ""
  ].join("\n");
  const noteContent = `${frontmatter}# ${article.title}

> \u4F5C\u8005\uFF1A${article.author} | \u53D1\u5E03\uFF1A${article.publishTime} | [\u539F\u6587\u94FE\u63A5](${article.url})

---

${cleanedContent}`;
  let finalPath = notePath;
  if (await app.vault.adapter.exists(notePath)) {
    const ts = Date.now();
    finalPath = `${folder}/${filename}-${ts}.md`;
  }
  const file = await app.vault.create(finalPath, noteContent);
  return file;
}
var WechatImportModal = class extends import_obsidian.Modal {
  settings;
  onSubmit;
  constructor(app, settings, onSubmit) {
    super(app);
    this.settings = settings;
    this.onSubmit = onSubmit;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("wechat-modal-content");
    contentEl.createEl("h2", { text: "\u5BFC\u5165\u5FAE\u4FE1\u516C\u4F17\u53F7\u6587\u7AE0" });
    contentEl.createEl("p", {
      text: "\u7C98\u8D34\u516C\u4F17\u53F7\u6587\u7AE0\u94FE\u63A5\uFF08mp.weixin.qq.com/s/...\uFF09",
      cls: "wechat-modal-hint"
    });
    const inputRow = contentEl.createDiv({ cls: "wechat-modal-row" });
    const urlInput = inputRow.createEl("input", {
      type: "text",
      cls: "wechat-modal-input",
      attr: { placeholder: "https://mp.weixin.qq.com/s/xxxxxx" }
    });
    urlInput.focus();
    const toggleRow = contentEl.createDiv({ cls: "wechat-modal-toggle-row" });
    const cb = toggleRow.createEl("input", {
      attr: { type: "checkbox", id: "wechat-dl-images" }
    });
    cb.checked = this.settings.downloadImages;
    toggleRow.createEl("label", {
      text: "\u4E0B\u8F7D\u56FE\u7247\u5230\u672C\u5730",
      attr: { for: "wechat-dl-images" }
    });
    const btnRow = contentEl.createDiv({ cls: "wechat-modal-btn-row" });
    const btn = btnRow.createEl("button", {
      text: "\u5BFC\u5165",
      cls: "wechat-submit-btn mod-cta"
    });
    const doImport = () => {
      const url = urlInput.value.trim();
      const dlImages = cb.checked;
      if (!url) {
        new import_obsidian.Notice("\u8BF7\u8F93\u5165\u6587\u7AE0\u94FE\u63A5");
        return;
      }
      this.close();
      this.onSubmit(url, dlImages);
    };
    btn.addEventListener("click", doImport);
    urlInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter")
        doImport();
    });
  }
  onClose() {
    this.contentEl.empty();
  }
};
var WechatImporterSettingTab = class extends import_obsidian.PluginSettingTab {
  plugin;
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "Wechat Importer \u8BBE\u7F6E" });
    new import_obsidian.Setting(containerEl).setName("\u6587\u7AE0\u4FDD\u5B58\u76EE\u5F55").setDesc("\u5BFC\u5165\u7684 Markdown \u6587\u4EF6\u4FDD\u5B58\u5728\u54EA\u4E2A\u6587\u4EF6\u5939\uFF08\u76F8\u5BF9\u4E8E Vault \u6839\u76EE\u5F55\uFF09").addText(
      (text) => text.setPlaceholder("\u516C\u4F17\u53F7").setValue(this.plugin.settings.defaultFolder).onChange(async (v) => {
        this.plugin.settings.defaultFolder = v.trim() || "\u516C\u4F17\u53F7";
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("\u9644\u4EF6\u4FDD\u5B58\u76EE\u5F55").setDesc("\u4E0B\u8F7D\u7684\u56FE\u7247\u4FDD\u5B58\u5728\u54EA\u4E2A\u6587\u4EF6\u5939\uFF08\u76F8\u5BF9\u4E8E Vault \u6839\u76EE\u5F55\uFF09").addText(
      (text) => text.setPlaceholder("\u516C\u4F17\u53F7/attachments/wechat").setValue(this.plugin.settings.attachDir).onChange(async (v) => {
        this.plugin.settings.attachDir = v.trim() || "\u516C\u4F17\u53F7/attachments/wechat";
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("\u4E0B\u8F7D\u56FE\u7247\u5230\u672C\u5730").setDesc("\u5F00\u542F\u540E\uFF0C\u6587\u7AE0\u4E2D\u7684\u56FE\u7247\u4F1A\u4E0B\u8F7D\u5230\u9644\u4EF6\u76EE\u5F55\uFF1B\u5173\u95ED\u5219\u4FDD\u7559\u8FDC\u7A0B\u94FE\u63A5\uFF08\u56FE\u7247\u53EF\u80FD\u5931\u6548\uFF09").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.downloadImages).onChange(async (v) => {
        this.plugin.settings.downloadImages = v;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian.Setting(containerEl).setName("\u6587\u4EF6\u540D\u683C\u5F0F").setDesc("\u9009\u62E9 Markdown \u6587\u4EF6\u7684\u547D\u540D\u65B9\u5F0F").addDropdown(
      (drop) => drop.addOption("date-title", "\u65E5\u671F-\u6807\u9898\uFF08\u63A8\u8350\uFF09").addOption("title", "\u4EC5\u6807\u9898").setValue(this.plugin.settings.filenameTemplate).onChange(async (v) => {
        this.plugin.settings.filenameTemplate = v;
        await this.plugin.saveSettings();
      })
    );
  }
};
var WechatImporterPlugin = class extends import_obsidian.Plugin {
  settings;
  async onload() {
    await this.loadSettings();
    this.addRibbonIcon("file-down", "\u5BFC\u5165\u5FAE\u4FE1\u516C\u4F17\u53F7\u6587\u7AE0", () => {
      this.openImportModal();
    });
    this.addCommand({
      id: "import-wechat-article",
      name: "\u5BFC\u5165\u5FAE\u4FE1\u516C\u4F17\u53F7\u6587\u7AE0",
      callback: () => {
        this.openImportModal();
      }
    });
    this.addSettingTab(new WechatImporterSettingTab(this.app, this));
  }
  onunload() {
  }
  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }
  async saveSettings() {
    await this.saveData(this.settings);
  }
  openImportModal() {
    new WechatImportModal(
      this.app,
      this.settings,
      async (url, downloadImages) => {
        await this.doImport(url, downloadImages);
      }
    ).open();
  }
  async doImport(url, downloadImages) {
    const notice = new import_obsidian.Notice("\u23F3 \u6B63\u5728\u6293\u53D6\u6587\u7AE0...", 0);
    try {
      console.log(`[WechatImporter] === START IMPORT ===`);
      console.log(`[WechatImporter] URL: ${url}`);
      console.log(`[WechatImporter] downloadImages: ${downloadImages}`);
      const article = await fetchArticle(url);
      notice.setMessage(`\u23F3 \u6B63\u5728\u5BFC\u5165\u300C${article.title}\u300D(${article.contentDiv.querySelectorAll("img").length} \u5F20\u56FE\u7247)...`);
      console.log(`[WechatImporter] Article fetched OK. Title="${article.title}", Author="${article.author}"`);
      console.log(`[WechatImporter] contentDiv children: ${article.contentDiv.children.length}`);
      console.log(`[WechatImporter] contentDiv innerHTML length: ${article.contentDiv.innerHTML.length}`);
      console.log(`[WechatImporter] contentDiv textContent length: ${article.contentDiv.textContent?.length}`);
      const effectiveSettings = { ...this.settings, downloadImages };
      const file = await writeNote(this.app, article, effectiveSettings);
      console.log(`[WechatImporter] === IMPORT COMPLETE ===`);
      notice.hide();
      new import_obsidian.Notice(`\u2705 \u5BFC\u5165\u6210\u529F\uFF1A${article.title}`, 4e3);
      await this.app.workspace.getLeaf(false).openFile(file);
    } catch (e) {
      notice.hide();
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[WechatImporter] === IMPORT FAILED ===");
      console.error("[WechatImporter] Error:", e);
      new import_obsidian.Notice(`\u274C \u5BFC\u5165\u5931\u8D25\uFF1A${msg}`, 6e3);
    }
  }
};
//# sourceMappingURL=main.js.map
