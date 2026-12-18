/* ==========================================================================
   THE DICTIONARY OF US — book engine
   --------------------------------------------------------------------------
   Content lives in content.json. This file only knows how to:
     1. load and prepare content              → loadContent(), prepare()
     2. render each kind of page              → Templates, Blocks, figure()
     3. flow long text onto following pages   → Flow  (there is no scrolling)
     4. assemble the pages in the order content.json's "structure" gives → assemble()
     5. move a leaf: rotation, bend, shadow   → Leaf, tween()
     6. turn, jump, lift a corner             → Book
     7. read gestures: swipe, drag, corner click, keys, thumb tabs → Input
   There is no sound and no on-screen interface: only the book.
   ========================================================================== */
(() => {
  "use strict";

  /* ------------------------------------------------------------------------
     Timing
     ------------------------------------------------------------------------ */
  const TURN_MS  = 700;    // one leaf
  const SLOW_MS  = 1150;   // a leaf turned onto a page marked "pace": "slow"
  const COVER_MS = 1800;   // the board, opened slowly
  const JUMP_MS  = 760;    // a handful of leaves taken together
  const FIT_MIN  = 0.72;   // the smallest a page's type is ever set (× normal)
  const FIT_STEP = 0.03;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);

  /* Escape, then allow *italics* — the only markup authors need. */
  const rich = (value) => esc(value).replace(/\*([^*]+)\*/g, "<i>$1</i>");

  const slugify = (s) => String(s).toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  const toRoman = (n) => {
    const map = [[1000,"m"],[900,"cm"],[500,"d"],[400,"cd"],[100,"c"],[90,"xc"],[50,"l"],[40,"xl"],[10,"x"],[9,"ix"],[5,"v"],[4,"iv"],[1,"i"]];
    let out = "";
    for (const [v, s] of map) while (n >= v) { out += s; n -= v; }
    return out;
  };

  const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
    "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
  const countWords = (n, one, many) => `${NUMBER_WORDS[n] ?? n} ${n === 1 ? one : many}`;

  const POS = {
    noun: "n.", verb: "v.", adjective: "adj.", adverb: "adv.", preposition: "prep.",
    conjunction: "conj.", interjection: "interj.", pronoun: "pron.", phrase: "phr.",
    article: "art.", determiner: "det.", exclamation: "excl.", "proper noun": "n."
  };
  const abbreviatePos = (pos) => String(pos || "")
    .split(/(\s*(?:&|\band\b|,)\s*)/i)
    .map((part) => POS[part.trim().toLowerCase()] ?? part)
    .join("");

  /* Deterministic pseudo-random, so each page keeps its own foxing. */
  const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  const letterId = (letter) => `letter-${slugify(letter) || "x"}`;

  /* ------------------------------------------------------------------------
     1. Content
     ------------------------------------------------------------------------ */
  async function loadContent() {
    if (window.__DICTIONARY_CONTENT__) return window.__DICTIONARY_CONTENT__;
    const res = await fetch("content.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`content.json: ${res.status}`);
    return res.json();
  }

  /* The order of the book when content.json gives none. */
  const DEFAULT_STRUCTURE = [
    { type: "endpaper" },
    { type: "title" },
    { type: "dedication" },
    { type: "dictionary" },
    { type: "you" },
    { type: "zero" },
    { type: "blank" },
    { type: "ending" }
  ];

  function prepare(content) {
    const book = content.book ?? {};
    const structure = (Array.isArray(content.structure) && content.structure.length ? content.structure : DEFAULT_STRUCTURE)
      .map((item) => typeof item === "string" ? { type: item } : item)
      .filter((item) => item && item.type)
      // a section's words live under its own key ("you", "zero", …); the
      // structure item may also carry them itself, or override them
      .map((item) => ({ ...(content[item.type] ?? {}), ...item }));

    const entries = (content.entries ?? [])
      .filter((e) => e && e.word)
      .map(normaliseEntry)
      .sort((a, b) => a.letter.localeCompare(b.letter) || a.word.localeCompare(b.word, undefined, { sensitivity: "base" }));

    // Stable ids (also the #links) and figure numbers
    const reserved = new Set(["cover", "back", ...structure.map((s) => s.id || s.type)]);
    let figure = 0;
    for (const e of entries) {
      let id = slugify(e.word) || "entry";
      while (reserved.has(id)) id += "-word";
      reserved.add(id);
      e.id = id;
      if (e.image?.src) e.figure = ++figure;
    }

    const letters = [];
    for (const e of entries) {
      let group = letters[letters.length - 1];
      if (!group || group.letter !== e.letter) {
        group = { letter: e.letter, id: letterId(e.letter), entries: [], meta: content.letters?.[e.letter] ?? {} };
        letters.push(group);
      }
      group.entries.push(e);
    }

    const wordIndex = new Map(entries.map((e) => [e.word.toLowerCase(), e.id]));
    // the closing sections can be cross-referenced by name too ("see also: you")
    for (const s of structure) {
      for (const key of [s.word, s.title, s.type]) {
        const k = key && String(key).replace(/·/g, "").toLowerCase();
        if (k && !wordIndex.has(k)) wordIndex.set(k, s.id || s.type);
      }
    }
    return { book, structure, entries, letters, wordIndex, content };
  }

  /* Entries and entry-like pages (you, zero) share one shape. */
  function normaliseEntry(e) {
    const examples = [].concat(e.examples ?? [], e.example ?? [])
      .map((x) => typeof x === "string" ? { text: x } : x)
      .filter((x) => x && x.text);
    return {
      ...e,
      letter: String(e.letter || e.word?.[0] || "").toUpperCase(),
      definitions: [].concat(e.definitions ?? []).map((d) => typeof d === "string" ? { text: d } : d),
      examples,
      seeAlso: [].concat(e.seeAlso ?? []).filter(Boolean),
      image: e.image ?? e.photo ?? null
    };
  }

  /* ------------------------------------------------------------------------
     Figures. Photographs (jpg, png, webp…) are tipped in as prints;
     drawings (svg) are printed on the page as engravings. A picture that is
     not there yet leaves an empty mount, waiting for it.
     ------------------------------------------------------------------------ */
  const isPhoto = (img) => img.kind ? img.kind === "photograph" : !/\.svg(\?|#|$)/i.test(img.src || "");

  function figure(img, { label = "", size = "" } = {}) {
    if (!img?.src) return "";
    const kind = isPhoto(img) ? "photo" : "engraving";
    return `<figure class="plate plate--${kind}${size ? ` plate--${size}` : ""}">
      <div class="plate__frame"><img src="${esc(img.src)}" alt="${esc(img.alt || "")}" decoding="async" draggable="false"></div>
      ${img.caption || label ? `<figcaption>${label ? `<b>${esc(label)}</b>` : ""}${rich(img.caption || "")}</figcaption>` : ""}
    </figure>`;
  }
  // a missing picture marks its mount instead of showing a broken image
  // Web hosts treat "you.jpg", "you.JPG" and "you.jpeg" as different files:
  // before giving up on a picture, try the usual variants of its name.
  const variants = (src) => {
    const m = /^(.*)\.(jpe?g|png|webp|heic)$/i.exec(src || "");
    if (!m) return [];
    return ["jpg", "jpeg", "JPG", "JPEG", "png", "PNG", "webp"].map((x) => `${m[1]}.${x}`).filter((v) => v !== src);
  };
  document.addEventListener("error", (ev) => {
    const img = ev.target;
    if (img?.tagName !== "IMG") return;
    const queue = img.__variants ?? (img.__variants = variants(img.getAttribute("src")));
    if (queue.length) { img.src = queue.shift(); return; }
    img.closest(".plate, .you__photo")?.classList.add("is-missing");
  }, true);

  /* ------------------------------------------------------------------------
     2. Templates
     A page is a front (paper or leather) and a back (the reverse of the leaf).
     page.spec holds that section's words from content.json.
     ------------------------------------------------------------------------ */
  const Templates = {
    shell(page, body, { bodyClass = "" } = {}) {
      const head = page.head
        ? `<header class="runhead"><span class="runhead__word">${esc(page.head)}</span><span class="runhead__folio">${page.showFolio ? esc(page.folio) : ""}</span><span class="runhead__key">${esc(page.key ?? "")}</span></header>`
        : "";
      const foot = (page.catchword || page.footFolio)
        ? `<footer class="runfoot">${page.footFolio ? `<span class="runfoot__folio">${esc(page.folio)}</span>` : ""}${page.catchword ? `<span class="runfoot__catch">${esc(page.catchword)}</span>` : ""}</footer>`
        : "";
      return `<div class="page__front"><div class="paper">${head}<div class="page__body${bodyClass ? ` ${bodyClass}` : ""}">${body}</div>${foot}</div></div><div class="page__back"></div><div class="page__curl" aria-hidden="true"></div>`;
    },

    boards(inner, extra = "") {
      return `<div class="page__front"><div class="cover ${extra}">
        <div class="cover__blind" aria-hidden="true"></div>
        <div class="cover__frame" aria-hidden="true"></div>
        <div class="cover__hinge" aria-hidden="true"></div>
        <div class="cover__inner">${inner}</div>
      </div></div><div class="page__back"></div>`;
    },

    cover(_, { book }) {
      const lines = book.titleLines?.length ? book.titleLines : String(book.title || "The Dictionary of Us").split(" ");
      const cls = (i) => i === 0 && lines.length > 2 ? "t-minor" : i === lines.length - 1 && lines.length > 2 ? "t-close" : "t-major";
      return this.boards(`
        <h1 class="cover__title">${lines.map((l, i) => `<span class="gilt ${cls(i)}">${esc(l)}</span>`).join("")}</h1>
        <span class="cover__rule gilt-rule" aria-hidden="true"></span>
        ${book.volume ? `<span class="cover__vol gilt">${esc(book.volume)}</span>` : ""}`);
    },

    backcover(_, { book }) {
      return this.boards(`
        <span class="backcover__mark" aria-hidden="true"></span>
        ${book.backCover?.text ? `<p class="backcover__text gilt">${rich(book.backCover.text)}</p>` : ""}`, "backcover");
    },

    /* The free endpaper: heavier, toned stock, nothing printed on it. */
    endpaper() {
      return `<div class="page__front"><div class="endpaper"></div></div><div class="page__back page__back--endpaper"></div><div class="page__curl page__curl--endpaper" aria-hidden="true"></div>`;
    },

    blank(page) { return this.shell(page, ""); },

    halftitle(page, { book }) {
      return this.shell(page, `<div class="halftitle">
        <h2 class="halftitle__title">${esc(book.title)}</h2>
        <span class="orn" aria-hidden="true"></span>
      </div>`);
    },

    title(page, { book }) {
      const lines = book.titleLines?.length === 3 ? book.titleLines : null;
      const title = lines
        ? `<span class="titlepage__the">${esc(lines[0])}</span><h2 class="titlepage__title">${esc(lines[1])}</h2><span class="titlepage__of">${esc(lines[2])}</span>`
        : `<h2 class="titlepage__title">${esc(book.title)}</h2>`;
      const imprint = [book.edition, book.imprint].filter(Boolean).map(esc).join(" · ");
      return this.shell(page, `<div class="titlepage">
        <div class="titlepage__top">${title}</div>
        <span class="orn" aria-hidden="true"></span>
        ${book.subtitle ? `<p class="titlepage__sub">${rich(book.subtitle)}</p>` : ""}
        ${book.compiler ? `<p class="titlepage__by">${esc(book.compiler)}</p>` : ""}
        ${imprint || book.year ? `<p class="titlepage__imprint">${imprint}${book.year ? `<b>${esc(book.year)}</b>` : ""}</p>` : ""}
      </div>`);
    },

    dedication(page) {
      const d = page.spec;
      return this.shell(page, `<div class="centered dedication">
        ${d.to ? `<p class="dedication__to">${esc(d.to)}</p>` : ""}
        ${d.text ? `<p class="dedication__text">${rich(d.text)}</p>` : ""}
        ${d.attribution ? `<p class="dedication__attr">${esc(d.attribution)}</p>` : ""}
        ${d.epigraph ? `<span class="orn" aria-hidden="true"></span><p class="dedication__epigraph">${rich(d.epigraph)}</p>` : ""}
        ${d.epigraphAttribution ? `<p class="dedication__attr">${esc(d.epigraphAttribution)}</p>` : ""}
      </div>`);
    },

    /* Any page of centred text: { heading, text: [lines], attribution } */
    centered(page) {
      const s = page.spec;
      const lines = [].concat(s.text ?? s.paragraphs ?? []);
      return this.shell(page, `<div class="centered${s.position ? ` centered--${esc(s.position)}` : ""}">
        ${s.heading ? `<h2 class="section-title">${esc(s.heading)}</h2>` : ""}
        ${lines.map((t) => `<p class="centered__line">${rich(t)}</p>`).join("")}
        ${s.attribution ? `<p class="dedication__attr">${esc(s.attribution)}</p>` : ""}
      </div>`);
    },

    /* Flowing pages: the body is whatever blocks Flow gave this page. */
    flow(page) { return this.shell(page, page.blocks.join(""), { bodyClass: page.layout === "centered" ? "is-centered" : "" }); },

    /* "You": the climax. On arrival the word appears, then the line, then,
       softly, the photograph: unframed, on the page, as in a museum. */
    you(page) {
      const s = page.spec;
      const photo = s.photo ?? s.image;
      // set as an entry like every other letter; it unfolds in three steps
      return this.shell(page, `<div class="you">
        <div class="reveal reveal--1">
          ${s.letter ? `<p class="entry__letter" aria-hidden="true">${esc(s.letter)}</p>` : ""}
          <p class="entry__head">
            <dfn class="entry__word">${esc(s.title ?? "You")}</dfn>
            ${s.pronunciation ? `<span class="entry__pron">${esc(s.pronunciation)}</span>` : ""}
            ${s.partOfSpeech ? `<span class="entry__pos">${esc(s.partOfSpeech)}</span>` : ""}
          </p>
        </div>
        ${s.line ? `<p class="you__line reveal reveal--2">${rich(s.line)}</p>` : ""}
        ${photo?.src ? `<figure class="you__photo reveal reveal--3">
          <img src="${esc(photo.src)}" alt="${esc(photo.alt || "")}" decoding="async" draggable="false">
          ${photo.caption ? `<figcaption>${rich(photo.caption)}</figcaption>` : ""}
        </figure>` : ""}
      </div>`);
    },

    /* "Zero": the last letter, set like the other entries. Its folio is 0. */
    zero(page, ctx) {
      return this.shell(page, Blocks.entry(page.entry, { ...ctx, letterMark: true }).join(""));
    },

    /* The last printed page. Its first line is there when the page settles;
       after a pause the second fades in. Then nothing more happens. */
    ending(page) {
      const s = page.spec;
      const lines = [].concat(s.text ?? []);
      const after = [].concat(s.after ?? []);
      const pause = Number.isFinite(+s.pause) ? +s.pause : 2600;
      return this.shell(page, `<div class="centered ending">
        ${lines.map((t) => `<p class="ending__line">${rich(t)}</p>`).join("")}
        ${after.map((t, k) => `<p class="ending__after reveal reveal--late" style="animation-delay:${pause + k * 1800}ms">${rich(t)}</p>`).join("")}
        ${s.attribution ? `<p class="dedication__attr">${esc(s.attribution)}</p>` : ""}
        ${s.mark ? `<p class="ending__mark">${esc(s.mark)}</p>` : ""}
      </div>`);
    },

    guide(page, { entries }) {
      const g = page.spec;
      const items = g.items ?? [];
      const n = (key) => { const i = items.findIndex((it) => it.key === key); return i < 0 ? "" : `<span class="callout">${i + 1}</span>`; };
      const e = entries[0];
      const specimen = e ? `<div class="specimen entry" aria-hidden="true">
          <p class="entry__head"><b class="entry__word entry__word--small">${esc(e.syllables || e.word)}</b>${n("word")}
          ${e.pronunciation ? `<span class="entry__pron">${esc(e.pronunciation)}</span>${n("pronunciation")}` : ""}
          ${e.partOfSpeech ? `<span class="entry__pos">${esc(abbreviatePos(e.partOfSpeech))}</span>${n("partOfSpeech")}` : ""}</p>
          ${e.etymology ? `<p class="entry__etym entry__etym--tight">${rich(e.etymology)}${n("etymology")}</p>` : ""}
          ${e.definitions[0] ? `<p class="specimen__line"><b>1.</b> ${rich(e.definitions[0].text)}${n("definitions")}</p>` : ""}
          ${e.examples[0] ? `<p class="specimen__line"><i>‘${rich(e.examples[0].text)}’</i>${n("example")}</p>` : ""}
          ${e.seeAlso.length ? `<p class="specimen__line"><i>See also</i> <span class="xref">${esc(e.seeAlso[0])}</span>${n("seeAlso")}</p>` : ""}
        </div>` : "";
      return this.shell(page, `<h2 class="section-title section-title--small">${esc(g.title || "Guide to the Use of This Dictionary")}</h2>
        ${g.intro ? `<p class="guide__intro">${rich(g.intro)}</p>` : ""}
        ${specimen}
        <ol class="guide__key">${items.map((it, i) => `<li><span class="callout">${i + 1}</span><span><b>${esc(it.label)}.</b> ${rich(it.text)}</span></li>`).join("")}</ol>`);
    },

    abbreviations(page) {
      return this.shell(page, `<h2 class="section-title section-title--small">${esc(page.spec.title || "Abbreviations")}</h2>
        <dl class="abbr">${[].concat(page.spec.list ?? []).map(([a, full]) => `<div><dt>${esc(a)}</dt><dd>${esc(full)}</dd></div>`).join("")}</dl>`);
    },

    contents(page, { pages, letters }) {
      const row = (id, label) => {
        const p = pages.find((x) => x.id === id);
        return p ? `<li><button class="leader" type="button" data-goto="${esc(id)}"><span class="leader__label">${label}</span><span class="leader__dots"></span><span class="leader__num">${esc(p.folio ?? "")}</span></button></li>` : "";
      };
      const others = pages.filter((p) => p.listed && !p.part).map((p) => row(p.id, esc(p.listed))).join("");
      return this.shell(page, `<h2 class="section-title">${esc(page.spec.title || "Contents")}</h2>
        <ul class="contents">
          ${letters.length ? `<li class="contents__group">The Dictionary</li>` : ""}
          ${letters.map((g) => row(g.id,
            `<span class="contents__letter">${esc(g.letter)}</span><i>${esc(g.entries[0].word)}${g.entries.length > 1 ? ` — ${esc(g.entries[g.entries.length - 1].word)}` : ""}</i>`)).join("")}
          ${others ? `<li class="contents__group">&nbsp;</li>${others}` : ""}
        </ul>`);
    },

    divider(page) {
      const g = page.group;
      return this.shell(page, `<div class="divider">
        <span class="divider__rule" aria-hidden="true"></span>
        <span class="divider__letter" aria-hidden="true">${esc(g.letter)}${esc(g.letter.toLowerCase())}</span>
        <span class="divider__rule" aria-hidden="true"></span>
        <p class="divider__label">The letter ${esc(g.letter)} · ${esc(countWords(g.entries.length, "entry", "entries"))}</p>
        ${g.meta.epigraph ? `<p class="divider__epigraph">${rich(g.meta.epigraph)}</p>` : ""}
      </div>`);
    },

    notice(page) {
      return this.shell(page, `<div class="notice"><div><span class="orn" aria-hidden="true"></span><p>${page.message}</p></div></div>`);
    }
  };

  function seeAlso(e, { wordIndex }) {
    if (!e.seeAlso.length) return "";
    const see = e.seeAlso.map((w) => {
      const id = wordIndex.get(String(w).toLowerCase());
      return id ? `<button class="xref" type="button" data-goto="${esc(id)}">${esc(w)}</button>`
                : `<span class="xref xref--dead">${esc(w)}</span>`;
    }).join(", ");
    return `<p class="entry__see"><span class="entry__label">See also:</span> ${see}.</p>`;
  }

  /* Blocks: the indivisible pieces of flowing text. A page break may fall
     between any two blocks, never inside one. */
  const Blocks = {
    entry(e, ctx) {
      const blocks = [];
      // the manuscript's own words throughout: nothing abbreviated, re-cased or re-quoted
      blocks.push(`<div class="entry__top">
        ${ctx.letterMark !== false && e.letter ? `<p class="entry__letter" aria-hidden="true">${esc(e.letter)}</p>` : ""}
        <p class="entry__head">
          <dfn class="entry__word">${esc(e.syllables || e.word)}</dfn>
          ${e.pronunciation ? `<span class="entry__pron">${esc(e.pronunciation)}</span>` : ""}
          ${e.partOfSpeech ? `<span class="entry__pos">${esc(e.partOfSpeech)}</span>` : ""}
        </p>
        ${e.etymology ? `<p class="entry__etym">${rich(e.etymology)}</p>` : ""}
      </div>`);

      e.definitions.forEach((d, i) => blocks.push(`
        <p class="sense${d.personal ? " sense--personal" : ""}">
          <span class="sense__num">${i + 1}.</span>
          ${d.label ? `<span class="sense__label">${esc(d.label)}</span>` : ""}${rich(d.text)}
        </p>`));

      for (const x of e.examples) blocks.push(`<p class="entry__example"><span class="entry__label">Example:</span> ${rich(x.text)}${x.source ? `<span class="entry__source">${esc(x.source)}</span>` : ""}</p>`);
      if (e.coda) blocks.push(`<p class="entry__coda">${rich(e.coda)}</p>`);
      if (e.seeAlso.length) blocks.push(seeAlso(e, ctx));
      if (e.image?.src) blocks.push(figure(e.image, { label: `Fig. ${e.figure}.` }));
      return blocks;
    },

    /* A titled run of paragraphs (a preface, a note, an afterword). */
    text(s) {
      return [
        ...(s.heading || s.title ? [`<h2 class="section-title">${esc(s.heading || s.title)}</h2>`] : []),
        ...[].concat(s.paragraphs ?? s.text ?? []).map((t, i) => `<p class="prose${i === 0 && s.dropcap !== false ? " dropcap" : ""}">${rich(t)}</p>`),
        ...(s.signature ? [`<p class="prose signature">${rich(s.signature)}</p>`] : [])
      ];
    }
  };

  /* ------------------------------------------------------------------------
     3. Flow — lays blocks onto as many pages as they need, measured on a
     hidden page of exactly the real size. Re-run when the page size changes.
     ------------------------------------------------------------------------ */
  const Flow = {
    el: null,
    body: null,
    ensure() {
      if (this.el) return;
      this.el = document.createElement("section");
      this.el.className = "page page--measure";
      this.el.setAttribute("aria-hidden", "true");
      this.el.innerHTML = Templates.shell({ head: "Measure", key: "M", showFolio: true, folio: "000", catchword: "Measure" }, "");
      $("#pages").appendChild(this.el);
      this.body = this.el.querySelector(".page__body");
    },
    overflows(html) {
      this.body.innerHTML = html;
      return this.body.scrollHeight > this.body.clientHeight + 1;
    },
    /* Kept to one page: the type is set a little smaller (as fit() will set
       it on the real page) rather than break. Only what still cannot fit at
       the smallest size runs on to a second page. */
    split(blocks, { onePage = false } = {}) {
      this.ensure();
      if (onePage) {
        const html = blocks.join("");
        let f = 1, fits = false;
        for (;;) {
          this.body.style.setProperty("--fit", f);
          if (!this.overflows(html)) { fits = true; break; }
          if (f <= FIT_MIN) break;
          f = Math.round((f - FIT_STEP) * 100) / 100;
        }
        this.body.style.removeProperty("--fit");
        this.body.innerHTML = "";
        if (fits) return [blocks];
      }
      const pages = [];
      let current = [];
      for (let block of blocks) {
        if (current.length && this.overflows(current.concat(block).join(""))) {
          // a picture may be set a little smaller to stay with its entry
          const compact = block.includes('class="plate ') ? block.replace('class="plate ', 'class="plate plate--compact ') : null;
          if (compact && !this.overflows(current.concat(compact).join(""))) { current.push(compact); continue; }
          pages.push(current);
          current = [block];
        } else current.push(block);
      }
      if (current.length) pages.push(current);
      this.body.innerHTML = "";
      return pages.length ? pages : [[]];
    }
  };

  /* ------------------------------------------------------------------------
     4. Assembly: walk content.json's "structure" and make its pages.
     Section types: endpaper, blank, halftitle, title, dedication, text,
     centered, guide, abbreviations, contents, dictionary, you, zero, ending.
     The leather boards (front and back) are always added around them.
     Folios: roman before the dictionary, arabic from its first page on.
     ------------------------------------------------------------------------ */
  const UNNUMBERED = new Set(["endpaper", "blank", "title", "halftitle", "dedication", "ending"]);

  function assemble(data) {
    const { structure, letters } = data;
    const pages = [];
    const add = (page) => { pages.push(page); return page; };
    let inBody = false;

    add({ id: "cover", type: "cover", board: true });

    for (const spec of structure) {
      const id = spec.id || spec.type;
      const base = { spec, front: !inBody, listed: spec.contents ?? null, pace: spec.pace };

      switch (spec.type) {
        case "dictionary":
          inBody = true;
          for (const group of letters) {
            if (spec.dividers !== false) add({ id: group.id, type: "divider", group, footFolio: true });
            for (const entry of group.entries) {
              Flow.split(Blocks.entry(entry, { ...data, letterMark: spec.dividers === false }), { onePage: !!spec.onePage }).forEach((blocks, part) => add({
                id: part ? `${entry.id}-${part + 1}` : entry.id, type: "flow", blocks, part,
                layout: entry.layout, pace: part ? undefined : entry.pace, entry, showFolio: true, head: entry.word, key: entry.letter
              }));
            }
          }
          break;

        case "text":
          if (spec.layout === "centered") add({ ...base, id, type: "centered" });
          else Flow.split(Blocks.text(spec)).forEach((blocks, part) => add({
            ...base, id: part ? `${id}-${part + 1}` : id, type: "flow", blocks, part,
            showFolio: true, head: spec.head ?? spec.heading ?? spec.title ?? ""
          }));
          break;

        case "you":
          add({ ...base, id, type: "you", letter: spec.letter, pace: spec.pace ?? "slow",
            showFolio: true, head: spec.title ?? "You", key: spec.letter ?? "" });
          break;

        case "backcover":
          add({ id: "back", type: "backcover", board: true });
          break;

        case "zero":
          add({ ...base, id, type: "zero", entry: normaliseEntry({ word: "Zero", ...spec }), folio: String(spec.numeral ?? "0"), fixedFolio: true,
            showFolio: true, head: spec.word ?? "Zero", key: spec.letter ?? "Z" });
          break;

        case "guide":
        case "abbreviations":
        case "contents":
          add({ ...base, id, type: spec.type, showFolio: true, head: spec.head ?? spec.title ?? spec.type[0].toUpperCase() + spec.type.slice(1) });
          break;

        default:
          if (Templates[spec.type] && !["shell", "boards", "flow", "notice", "divider", "cover", "backcover"].includes(spec.type)) add({ ...base, id, type: spec.type });
          else console.warn(`content.json: unknown section type "${spec.type}"`);
      }
    }

    // the closing pages (after the dictionary): the book falls quiet there
    let seenBody = false;
    for (const p of pages) {
      if (!p.front && !p.board) seenBody = true;
      if (seenBody && (p.type === "blank" || p.type === "ending")) p.coda = true;
    }

    let roman = 0, arabic = 0;
    for (const p of pages) {
      if (p.board || p.fixedFolio || p.type === "endpaper") continue;
      p.folio = p.front ? toRoman(++roman) : String(++arabic);
      if (UNNUMBERED.has(p.type)) p.showFolio = p.footFolio = false;
    }

    // Catchwords: the first word of the next page, as old printers did
    pages.forEach((p, i) => {
      const next = pages[i + 1];
      if (!p.entry || !next || p.type !== "flow") return;
      if (next.type === "flow" && next.entry && next.entry !== p.entry) p.catchword = next.entry.word;
      else if (next.type === "divider") p.catchword = next.group.letter;
      else if (next.type === "you") p.catchword = next.spec.title ?? "You";
    });

    return pages;
  }

  /* Fixed pages that are a little too full are set a touch smaller. */
  function fit(el) {
    if (!el || el.dataset.fitted === "1") return;
    const body = el.querySelector(".page__body");
    el.dataset.fitted = "1";
    if (!body) return;
    let f = 1;
    body.style.setProperty("--fit", f);
    while (body.scrollHeight > body.clientHeight + 1 && f > FIT_MIN) {
      f = Math.round((f - FIT_STEP) * 100) / 100;
      body.style.setProperty("--fit", f);
    }
  }

  /* ------------------------------------------------------------------------
     5. Leaf & tween
     p = how far a leaf is turned: 0 lies flat on the right, 1 has gone over.
     Rotation about the spine, a slight lift of the free corner, light across
     the curve of the paper, and a shadow on the page beneath that follows
     the leaf's edge. Boards (the covers) are stiff: no bend.
     ------------------------------------------------------------------------ */
  const Leaf = {
    set(el, p, board = false, soft = 1) {
      const angle = (board ? 176 : 170) * p;
      const s = Math.sin(Math.PI * p);
      const bend = board ? 0 : s;
      el.style.transform =
        `rotateY(${(-angle).toFixed(3)}deg) skewY(${(-0.5 * bend).toFixed(3)}deg) translateZ(${(s * 3).toFixed(2)}px)`;
      el.style.setProperty("--shade", ((board ? s * 0.7 : Math.min(1, s * 1.25)) * soft).toFixed(3));
      el.style.setProperty("--bx", `${(86 - 58 * Math.min(1, p * 1.7)).toFixed(1)}%`);
      el.style.setProperty("--lift", s.toFixed(3));
      const fadeFrom = board ? 0.86 : 0.76;
      el.style.setProperty("--fade", p > fadeFrom ? (1 - (p - fadeFrom) / (1 - fadeFrom)).toFixed(3) : "1");
    },
    cast(el, p, board = false, soft = 1) {
      if (!el) return;
      const angle = (board ? 176 : 170) * p * Math.PI / 180;
      el.style.setProperty("--cast", (Math.pow(Math.sin(Math.PI * Math.min(1, p * 1.1)), 0.6) * (board ? 1 : 0.85) * soft).toFixed(3));
      el.style.setProperty("--cx", `${(Math.max(0, Math.cos(angle)) * 100).toFixed(1)}%`);
    },
    clear(el) {
      if (!el) return;
      el.style.removeProperty("transform");
      for (const v of ["--shade", "--fade", "--cast", "--cx", "--bx", "--lift", "--c"]) el.style.removeProperty(v);
    },
    pair(leaf, under, board, soft = 1) {
      return (p) => { Leaf.set(leaf, p, board, soft); Leaf.cast(under, p, board, soft); };
    }
  };

  /* A cancellable requestAnimationFrame tween; resolves true when it ran to
     the end, false when cancelled. */
  function tween(from, to, ms, onFrame, ease = easeInOut) {
    let raf = 0, cancelled = false, resolveFn;
    const promise = new Promise((resolve) => {
      resolveFn = resolve;
      if (ms <= 0) { onFrame(to); return resolve(true); }
      const start = performance.now();
      const step = (now) => {
        if (cancelled) return;
        const t = clamp((now - start) / ms, 0, 1);
        onFrame(from + (to - from) * ease(t));
        if (t < 1) raf = requestAnimationFrame(step); else resolve(true);
      };
      raf = requestAnimationFrame(step);
    });
    promise.cancel = () => { if (cancelled) return; cancelled = true; cancelAnimationFrame(raf); resolveFn(false); };
    return promise;
  }
  /* a leaf is lifted promptly, then settles slowly: no pause before it moves */
  function easeLeaf(t) { return (1 - Math.cos(Math.PI * Math.pow(t, 0.8))) / 2; }
  function easeSoft(t) { return 0.5 - Math.cos(Math.PI * t) / 2; }   // a gentler, even motion
  function easeInOut(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function easeBoard(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }

  /* ------------------------------------------------------------------------
     6. The Book
     ------------------------------------------------------------------------ */
  const Book = {
    pages: [],
    els: [],
    index: 0,
    busy: false,
    queued: 0,
    peel: null,          // { leaf, under, p, anim, board }: a corner lifted under the cursor

    mount(ctx) {
      this.pages = ctx.pages;
      const holder = $("#pages");
      holder.querySelectorAll(".page:not(.page--measure)").forEach((el) => el.remove());
      const frag = document.createDocumentFragment();
      this.els = this.pages.map((p, i) => {
        const el = document.createElement("section");
        el.className = `page page--${p.type}`;
        el.dataset.index = i;
        el.setAttribute("aria-label", p.type === "cover" ? "Front cover" : p.type === "backcover" ? "Back cover" : p.type === "endpaper" ? "Endpaper"
          : p.entry ? `${p.entry.word}, page ${p.folio}` : `Page ${p.folio ?? ""}`);
        el.innerHTML = (Templates[p.type] || Templates.notice).call(Templates, p, ctx);
        const rnd = seeded(i * 97 + 13);
        el.style.setProperty("--fx1", `${(rnd() * 90).toFixed(1)}% ${(rnd() * 30).toFixed(1)}%`);
        el.style.setProperty("--fx2", `${(rnd() * 90).toFixed(1)}% ${(60 + rnd() * 38).toFixed(1)}%`);
        el.style.setProperty("--fx3", `${(rnd() * 100).toFixed(1)}% ${(rnd() * 100).toFixed(1)}%`);
        frag.appendChild(el);
        return el;
      });
      holder.appendChild(frag);
      Tabs.build(ctx);
    },

    get last() { return this.pages.length - 1; },
    indexOf(id) { return this.pages.findIndex((p) => p.id === id); },
    /* Pages marked "pace": "slow" are arrived at more slowly and softly. */
    isSlow(i) { return this.pages[i]?.pace === "slow"; },
    /* Only the front board turns stiffly; every other leaf is paper. */
    isBoard(leafIndex) { return leafIndex === 0; },

    show(i) {
      this.els.forEach((el, n) => {
        el.classList.toggle("is-current", n === i);
        el.classList.remove("is-under", "is-moving", "is-thick", "is-curling");
        el.toggleAttribute("inert", n !== i);
        el.setAttribute("aria-hidden", n === i ? "false" : "true");
        Leaf.clear(el);
      });
      this.index = i;
      // pages that unfold on arrival (You, the ending) begin again each visit
      this.els.forEach((el) => el.classList.remove("is-arrived"));
      void this.els[i].offsetWidth;
      this.els[i].classList.add("is-arrived");
      fit(this.els[i]);
      requestAnimationFrame(() => { fit(this.els[i + 1]); fit(this.els[i - 1]); });
      Scene.update();
    },

    /* Prepare a leaf and the page beneath it for a turn towards `to`. */
    stage(to) {
      const at = this.index, forward = to > at;
      const leafIndex = forward ? at : to;
      const leaf = this.els[leafIndex], under = this.els[forward ? to : at];
      fit(under); fit(leaf);
      this.els.forEach((el) => {
        el.classList.remove("is-curling");
        el.style.removeProperty("--c");
        if (el !== leaf && el !== under) { el.classList.remove("is-under", "is-moving"); Leaf.clear(el); }
      });
      under.classList.add("is-under");
      leaf.classList.add("is-moving");
      leaf.classList.toggle("is-thick", Math.abs(to - at) > 1);   // several leaves together
      Scene.beforeTurn(to);
      return { leaf, under, forward, board: this.isBoard(leafIndex) };
    },

    /* Turn from the current page to any page. Neighbours turn one leaf;
       distant pages are reached by taking several leaves at once. */
    async turnTo(to) {
      const at = this.index;
      to = clamp(to, 0, this.last);
      if (to === at) return;
      if (this.busy) { if (Math.abs(to - at) === 1) this.queued = to - at; return; }
      this.busy = true;
      const peel = this.takePeel();
      const { leaf, under, forward, board } = this.stage(to);
      const slow = Math.abs(to - at) === 1 && this.isSlow(to);
      const ms = reduceMotion.matches ? 0 : board ? COVER_MS : Math.abs(to - at) > 1 ? JUMP_MS : slow ? SLOW_MS : TURN_MS;
      const from = forward ? (peel && peel.leaf === leaf ? (peel.curl ? 0.03 : peel.p) : 0) : 1;
      await tween(from, forward ? 1 : 0, ms, Leaf.pair(leaf, under, board, slow ? 0.6 : 1), board ? easeBoard : slow ? easeSoft : easeLeaf);
      this.finish(to);
    },

    turn(dir) { return this.turnTo(this.index + dir); },

    goTo(target) {
      const i = typeof target === "number" ? target : this.indexOf(target);
      if (i >= 0) return this.turnTo(i);
    },

    finish(to) {
      this.show(to);
      this.busy = false;
      const q = this.queued;
      this.queued = 0;
      if (q) this.turn(q);
    },

    /* Inviting the turn: a paper leaf folds back at its lower corner;
       the stiff front board lifts a little on its hinge. */
    peelDraw(pe) {
      if (pe.curl) return (p) => pe.leaf.style.setProperty("--c", p.toFixed(3));
      return Leaf.pair(pe.leaf, pe.under, true);
    },

    liftCorner(amount) {
      if (this.busy || this.index >= this.last) return Promise.resolve(false);
      if (!this.peel) {
        const leaf = this.els[this.index], under = this.els[this.index + 1];
        const board = this.isBoard(this.index);
        fit(under);
        under.classList.add("is-under");
        leaf.classList.add(board ? "is-moving" : "is-curling");
        this.peel = { leaf, under, p: 0, anim: null, board, curl: !board };
      }
      const pe = this.peel;
      pe.anim?.cancel();
      const draw = this.peelDraw(pe);
      pe.anim = tween(pe.p, amount, 520, (p) => { pe.p = p; draw(p); }, easeOut);
      return pe.anim;
    },

    async lowerCorner() {
      const pe = this.peel;
      if (!pe) return;
      pe.anim?.cancel();
      const draw = this.peelDraw(pe);
      pe.anim = tween(pe.p, 0, 420, (p) => { pe.p = p; draw(p); }, easeOut);
      const done = await pe.anim;
      if (done && this.peel === pe) {
        this.peel = null;
        pe.leaf.classList.remove("is-moving", "is-curling");
        pe.under.classList.remove("is-under");
        Leaf.clear(pe.leaf); Leaf.clear(pe.under);
      }
    },

    takePeel() {
      const pe = this.peel;
      if (!pe) return null;
      pe.anim?.cancel();
      this.peel = null;
      return pe;
    }
  };

  /* ------------------------------------------------------------------------
     Scene: the book around the current page
     ------------------------------------------------------------------------ */
  const Scene = {
    beforeTurn(to) {
      const book = $("#book");
      book.classList.toggle("is-closed", to === 0);
      book.classList.toggle("is-end", to === Book.last && !!Book.pages[to]?.board);
      book.classList.toggle("is-coda", !!Book.pages[to]?.coda);
      this.thickness(to);
    },
    /* The fore-edge and foot of the page block thin as the reading goes on. */
    thickness(i) {
      const book = $("#book");
      const lastPaper = Book.pages[Book.last]?.board ? Book.last - 1 : Book.last;
      const remaining = clamp((lastPaper - i) / Math.max(1, lastPaper - 1), 0, 1);
      const w = book.getBoundingClientRect().width || 360;
      book.style.setProperty("--fore", `${(1.5 + w * 0.028 * remaining).toFixed(1)}px`);
      book.style.setProperty("--foot", `${(1 + w * 0.014 * remaining).toFixed(1)}px`);
    },
    update() {
      const i = Book.index, page = Book.pages[i];
      const book = $("#book");
      book.classList.toggle("is-closed", i === 0);
      book.classList.toggle("is-end", i === Book.last && !!page?.board);
      book.classList.toggle("is-coda", !!page?.coda);
      this.thickness(i);
      Tabs.mark(page);
      const url = i > 0 && !page.board ? `#${page.id}` : location.pathname + location.search;
      try { history.replaceState(null, "", url); } catch { /* sandboxed */ }
    }
  };

  /* ------------------------------------------------------------------------
     Thumb tabs: small leather tabs stepped down the fore-edge, one per letter
     ------------------------------------------------------------------------ */
  const Tabs = {
    /* Every letter that has a page, in book order: the dictionary's letters,
       then any later page that carries one (You → Y, Zero → Z). */
    targets(pages) {
      const seen = new Map();
      for (const p of pages) {
        const letter = p.letter || (p.part ? null : p.entry?.letter) || p.group?.letter;
        if (letter && !seen.has(letter)) seen.set(letter, p.id);
      }
      return [...seen].map(([letter, id]) => ({ letter, id }));
    },
    build({ pages }) {
      const nav = $("#tabs");
      const all = this.targets(pages);
      // more than a dozen letters share tabs in pairs (A B, C D …), as on a
      // real thumb index, so each stays large enough for a finger
      const per = all.length > 14 ? 2 : 1;
      const tabs = [];
      for (let k = 0; k < all.length; k += per) tabs.push(all.slice(k, k + per));
      const n = tabs.length;
      if (!n) { nav.innerHTML = ""; return; }
      const step = Math.min(8.2, 92 / n);
      nav.style.setProperty("--tab-h", `${(step - 0.7).toFixed(2)}%`);
      nav.innerHTML = tabs.map((t, k) => {
        const letters = t.map((x) => x.letter);
        return `<button class="tab${t.length > 1 ? " tab--pair" : ""}" type="button" data-goto="${esc(t[0].id)}" data-letters="${esc(letters.join(" "))}" style="top:${(2 + k * step).toFixed(2)}%" aria-label="${esc(letters.join(", "))}">${letters.map((l) => `<span>${esc(l)}</span>`).join("")}</button>`;
      }).join("");
    },
    mark(page) {
      const letter = page?.letter || page?.entry?.letter || page?.group?.letter;
      document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("is-here", !!letter && t.dataset.letters.split(" ").includes(letter)));
    }
  };

  /* ------------------------------------------------------------------------
     7. Input
     Touch: drag the page, flick it, or tap the right/left side.
     Mouse: a corner lifts under the cursor; click it to turn, or drag.
     Keys: ← → PageUp PageDown Space Home End.
     ------------------------------------------------------------------------ */
  const Input = {
    init() {
      const area = $("#pages");
      let g = null;
      const interactive = (t) => t.closest("button, a, [data-goto]");

      area.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0) return;
        Idle.stop();
        if (Book.busy) return;
        g = { id: ev.pointerId, type: ev.pointerType, x0: ev.clientX, y0: ev.clientY, x: ev.clientX, t: performance.now(), vx: 0,
          dragging: false, dir: 0, onControl: !!interactive(ev.target), rect: area.getBoundingClientRect() };
      });

      area.addEventListener("pointermove", (ev) => {
        if (!g) { this.hover(ev); return; }
        if (ev.pointerId !== g.id) return;
        const dx = ev.clientX - g.x0, dy = ev.clientY - g.y0;
        const now = performance.now();
        g.vx = (ev.clientX - g.x) / Math.max(1, now - g.t);
        g.x = ev.clientX; g.t = now;

        if (!g.dragging) {
          if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy) * 1.1) return;
          const dir = dx < 0 ? 1 : -1;
          const to = Book.index + dir;
          if (to < 0 || to > Book.last || Book.busy) { g = null; return; }
          const peel = Book.takePeel();
          g.dragging = true;
          g.dir = dir;
          Book.busy = true;
          try { area.setPointerCapture(g.id); } catch { /* ignore */ }
          Object.assign(g, Book.stage(to));
          g.offset = dir > 0 && peel?.leaf === g.leaf && !peel.curl ? peel.p : 0;
          g.slow = Book.isSlow(to);
          g.draw = Leaf.pair(g.leaf, g.under, g.board, g.slow ? 0.6 : 1);
        }
        const span = g.rect.width * 0.95;
        g.p = g.dir > 0 ? clamp(g.offset - dx / span, 0, 1) : clamp(1 - dx / span, 0, 1);
        g.draw(g.p);
      });

      area.addEventListener("pointerleave", (ev) => { if (!g && ev.pointerType === "mouse") Book.lowerCorner(); });

      const end = async (ev) => {
        if (!g || ev.pointerId !== g.id) return;
        const gesture = g;
        g = null;

        if (!gesture.dragging) {
          const moved = Math.hypot(ev.clientX - gesture.x0, ev.clientY - gesture.y0);
          if (ev.type === "pointerup" && moved < 10 && !gesture.onControl) this.tap(ev, gesture);
          return;
        }

        const { dir, board } = gesture;
        const p = gesture.p ?? (dir > 0 ? 0 : 1);
        const travelled = dir > 0 ? p : 1 - p;
        const flick = dir > 0 ? gesture.vx < -0.4 : gesture.vx > 0.4;
        const commit = ev.type === "pointerup" && (travelled > 0.28 || flick);
        const target = commit ? (dir > 0 ? 1 : 0) : (dir > 0 ? 0 : 1);
        const ms = reduceMotion.matches ? 0 : 200 + Math.abs(target - p) * (board ? COVER_MS * 0.8 : gesture.slow ? SLOW_MS : TURN_MS);

        await tween(p, target, ms, gesture.draw, easeOut);

        if (commit) Book.finish(Book.index + dir);
        else { Book.busy = false; Book.show(Book.index); }
      };
      area.addEventListener("pointerup", end);
      area.addEventListener("pointercancel", end);

      // cross-references, contents, thumb tabs
      document.addEventListener("click", (ev) => {
        const t = ev.target.closest("[data-goto]");
        if (!t) return;
        ev.preventDefault();
        Idle.stop();
        Book.goTo(t.dataset.goto);
      });

      document.addEventListener("keydown", (ev) => {
        const k = ev.key;
        const onButton = ev.target.closest?.("button");
        if (k === "ArrowRight" || k === "PageDown" || (k === " " && !onButton)) { ev.preventDefault(); Idle.stop(); Book.turn(1); }
        else if (k === "ArrowLeft" || k === "PageUp") { ev.preventDefault(); Book.turn(-1); }
        else if (k === "Home") { ev.preventDefault(); Book.goTo(0); }
        else if (k === "End") { ev.preventDefault(); Book.goTo(Book.last); }
      });

      // nothing here should ever scroll, bounce or zoom
      document.addEventListener("touchmove", (ev) => ev.preventDefault(), { passive: false });
      document.addEventListener("gesturestart", (ev) => ev.preventDefault());
      document.addEventListener("dblclick", (ev) => ev.preventDefault());
      document.addEventListener("contextmenu", (ev) => { if (ev.target.closest(".book")) ev.preventDefault(); });
    },

    zone(ev, rect) {
      return { x: (ev.clientX - rect.left) / rect.width, y: (ev.clientY - rect.top) / rect.height };
    },

    /* Over the outer corners the page lifts a little. The cursor never changes. */
    hover(ev) {
      if (ev.pointerType !== "mouse" || Book.busy) return;
      const { x, y } = this.zone(ev, $("#pages").getBoundingClientRect());
      const atCorner = Book.index === 0 ? x > 0.1 : x > 0.74 && y > 0.68;
      if (atCorner && Book.index < Book.last) { Idle.stop(); Book.liftCorner(Book.index === 0 ? 0.035 : 1); }
      else if (Book.peel) Book.lowerCorner();
    },

    tap(ev, gesture) {
      if (Book.index === 0) return Book.turn(1);
      const { x } = this.zone(ev, gesture.rect);
      const mouse = gesture.type === "mouse";
      if (x > (mouse ? 0.6 : 0.5)) Book.turn(1);
      else if (x < (mouse ? 0.3 : 0.35)) Book.turn(-1);
    }
  };

  /* ------------------------------------------------------------------------
     Idle: while the book lies closed, the board stirs now and then, as a
     heavy cover does when a book is set down. It stops once touched.
     ------------------------------------------------------------------------ */
  const Idle = {
    timer: 0,
    stopped: false,
    start() {
      if (reduceMotion.matches) return;
      const tick = async () => {
        if (this.stopped) return;
        if (Book.index === 0 && !Book.busy && !Book.peel) {
          await Book.liftCorner(0.03);
          if (!this.stopped) await Book.lowerCorner();
        }
        if (!this.stopped) this.timer = setTimeout(tick, 9000);
      };
      this.timer = setTimeout(tick, 3800);
    },
    stop() { this.stopped = true; clearTimeout(this.timer); }
  };

  /* ------------------------------------------------------------------------
     Boot & reflow
     ------------------------------------------------------------------------ */
  function failurePages(err) {
    console.error(err);
    const local = location.protocol === "file:";
    return [
      { id: "cover", type: "cover" },
      { id: "notice", type: "notice", folio: "i", message: local
        ? "This book reads its pages from <code>content.json</code>, which browsers will not load from a file opened directly. Open the folder through a small web server, for example <code>python3 -m http.server</code>, then visit <code>localhost:8000</code>."
        : "The pages of this book could not be found. Check that <code>content.json</code> sits beside <code>index.html</code> and is valid JSON." },
      { id: "back", type: "backcover" }
    ];
  }

  let data = null;
  let pageSize = "";
  const sizeKey = () => { const r = $("#pages").getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; };

  function build() {
    const ctx = { ...data };
    ctx.pages = assemble(data);
    Book.mount(ctx);
    pageSize = sizeKey();
  }

  /* When the page changes size (rotation, window resize) the text is laid
     out again and the reader stays on the same entry. */
  let resizeTimer = 0;
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (Book.busy) return onResize();
      if (!data || sizeKey() === pageSize) { Scene.update(); return; }
      const page = Book.pages[Book.index];
      const anchor = page?.entry ? page.entry.id : page?.id;
      Book.takePeel();
      build();
      Book.show(Math.max(0, Book.indexOf(anchor)));
    }, 200);
  }

  async function start(saved = {}) {
    Input.init();
    try {
      data = prepare(await loadContent());
    } catch (err) {
      const ctx = { book: { title: "The Dictionary of Us", titleLines: ["The", "Dictionary", "of Us"] }, structure: [], entries: [], letters: [], wordIndex: new Map() };
      ctx.pages = failurePages(err);
      Book.mount(ctx);
      Book.show(0);
      $("#book").classList.add("is-entering");
      return;
    }

    if (data.book.title) document.title = data.book.title;
    try { await document.fonts.ready; } catch { /* ignore */ }   // measure pages in the real type
    build();

    const fromHash = Book.indexOf(decodeURIComponent(location.hash.slice(1)));
    const startAt = fromHash > 0 ? fromHash : Number.isInteger(saved.page) ? clamp(saved.page, 0, Book.last) : 0;
    Book.show(startAt);
    $("#book").classList.add("is-entering");
    if (startAt === 0) Idle.start();

    window.addEventListener("resize", onResize);
    window.addEventListener("hashchange", () => {
      const i = Book.indexOf(decodeURIComponent(location.hash.slice(1)));
      if (i > 0 && i !== Book.index) Book.goTo(i);
    });
    window.claude?.hot?.snapshot?.(() => ({ page: Book.index }));

    // For the author, in the browser console: book.goTo("anchor"), book.pages()
    window.book = { goTo: (id) => Book.goTo(id), next: () => Book.turn(1), prev: () => Book.turn(-1), pages: () => Book.pages.map((p) => p.id) };
  }

  const hot = window.claude?.hot;
  if (hot?.ready) hot.ready((d) => start(d ?? {})); else start(hot?.data ?? {});
})();
