# The Dictionary of Us

An interactive book. Every page is generated from `content.json`. To write the book, edit only that file.

## Putting the book online

The whole folder is the website. There is no build step, nothing to install, and every path inside it is relative, so it works at the root of a domain or in a sub-folder. The reader needs only the link: it opens in any phone browser (Safari, Chrome, or the browser inside Messages, WhatsApp or Instagram).

**Before you upload**

1. Put the photograph at `assets/you.jpg`. A JPG about 1600 px on its long side (under 1 MB) loads quickly. An iPhone may save photos as HEIC, which Android and Chrome cannot show: export it as JPG. If the file ends in `.JPG`, `.jpeg` or `.png` the book still finds it.
2. Open it once locally to check (see *Trying it locally* below).

**Netlify (simplest; no account setup beyond signing in)**

1. Go to `app.netlify.com/drop`.
2. Drag the `dictionary-of-us` folder onto the page. The book is live in a few seconds at an address like `random-name.netlify.app`.
3. Under *Site configuration → Change site name*, choose a quiet name. The address is the first thing he sees, so something like `volume-one.netlify.app` keeps the mystery better than one with his name or the title.

**Vercel**

1. At `vercel.com/new`, import the folder from a GitHub repository (or run `npx vercel` inside the folder).
2. Framework preset: *Other*. No build command, output directory `.`.

**GitHub Pages**

1. Put the folder's contents in a GitHub repository (the files at the top level, not inside another folder).
2. *Settings → Pages → Deploy from a branch*, branch `main`, folder `/ (root)`.
3. The book is at `your-name.github.io/repository-name/`. Note that a public repository lets anyone read the words in `content.json`; Netlify and Vercel keep the source private.

**The link preview.** When the link is sent, Messages and WhatsApp show the closed leather cover (`assets/share/preview.jpg`), the title, and the line *A collection of words that meant one thing… until they meant you.* WhatsApp and Facebook need the picture's full address: once the book has its address, change `content="assets/share/preview.jpg"` in `index.html` to, for example, `content="https://volume-one.netlify.app/assets/share/preview.jpg"`.

**Privacy.** The book asks search engines not to list it (`robots.txt`, a `noindex` tag and header). Only people with the link find it.

**Updating after it is sent.** Re-upload the folder (Netlify: drag it onto *Deploys*). The words and the engine are always revalidated, so a correction reaches the same link at once; pictures and type are cached for a day.

| Hosting file | For |
|---|---|
| `netlify.toml` | Netlify: headers, caching, no build step |
| `vercel.json` | Vercel: the same |
| `.nojekyll` | GitHub Pages: serve the folder exactly as it is |
| `robots.txt` | Asks search engines to stay away |
| `site.webmanifest` | The name and icon if the book is kept on a home screen |

## Trying it locally

Browsers won't load `content.json` from a file you double-click, so serve the folder:

```
python3 -m http.server 8000      # then open http://localhost:8000
```

## Files

| File | Purpose |
|---|---|
| `index.html` | The desk and the book object |
| `styles.css` | Paper, leather, gold leaf, typography and page layouts. Colours and fonts are tokens at the top. |
| `script.js` | The engine: assembly, templates, fitting, page turning, thumb tabs |
| `content.json` | All the words. **This is the manuscript.** |
| `assets/images/` | Pictures for entries |
| `assets/you.jpg` | The photograph for the You page (add it when ready) |
| `assets/textures/` | Paper and leather grain |
| `assets/fonts/` | The typefaces, carried with the book (see below) |
| `assets/share/` | The link-preview picture and the book's icons |

## The order of the book

`"structure"` in `content.json` lists the sections in reading order. Each section's words live under a key of the same name (`"dedication"`, `"you"`, `"zero"`, `"ending"`), or inside the structure item itself.

```json
"structure": [
  { "type": "endpaper" },     // the blank free endpaper inside the cover
  { "type": "title" },        // title page, from "book"
  { "type": "dedication" },
  { "type": "dictionary", "dividers": false, "onePage": true },   // the entries, A–X: one letter, one page
  { "type": "you" },          // Y: the word, the line, the photograph
  { "type": "zero" },         // Z, set like an entry; page 0
  { "type": "blank" },
  { "type": "ending" }        // the last printed page
]
```

The closed leather cover is always added in front. The book ends on the last section in the list; add `{ "type": "backcover" }` at the end if you want a back board to turn to.

Other section types you can add anywhere in the list:

| type | what it makes |
|---|---|
| `text` | A titled run of paragraphs that flows onto as many pages as it needs: `{ "type": "text", "id": "preface", "heading": "Preface", "paragraphs": [ … ], "signature": "…" }` |
| `text` with `"layout": "centered"` | One page of centred lines: `{ "type": "text", "id": "note", "layout": "centered", "text": [ "…", "…" ], "position": "high" }` (`position`: centre by default, or `high` / `low`) |
| `blank`, `endpaper`, `halftitle` | Blank pages |
| `contents` | A contents page listing the letters with page numbers |
| `guide`, `abbreviations` | Dictionary front matter (`items`, `list`) |

In the dictionary, `"dividers": false` leaves out the separate letter pages; instead each entry's page opens with its letter. `"onePage": true` keeps every entry on one page: if one is too long, its type is set slightly smaller (down to 72%) before it would ever run on to a second page. At present every entry fits at full size, even on a small phone.

Page numbers: roman before the dictionary, arabic from its first page. The endpaper, title, dedication, blank and ending pages carry no printed number; Zero prints `0`.

## An entry

```json
{
  "letter": "B",                        // optional; taken from the word if left out
  "word": "Besito",                     // printed exactly as written
  "pronunciation": "/beˈsi.to/",
  "partOfSpeech": "noun",               // printed exactly as written
  "definitions": [
    { "text": "A small kiss." },
    { "text": "Esos que me das …", "personal": true }
  ],
  "example": "“Dame besito.”",          // printed after "Example:", quotation marks as written
  "seeAlso": ["XO", "Love"],            // printed as "See also: XO, Love." Words with an entry become links
  "coda": "Zero.",                      // optional: a line of its own after the senses
  "etymology": "…",                     // optional
  "image": { "src": "assets/images/x.jpg", "alt": "…", "caption": "…" },   // optional
  "layout": "centered"                  // optional: set the entry centred on its page
}
```

* Text is printed exactly as it is in `content.json`: capitals, punctuation, quotation marks and accents are never changed, and words are never hyphenated automatically. Senses are always numbered 1., 2., …
* `definitions` may be plain strings; `example` (one) or `examples` (several) may be plain strings too.
* `"personal": true` sets a sense apart with a gold numeral and a short rule above it.
* Wrap words in `*asterisks*` for italics anywhere in the text.
* **Pictures:** a `.jpg`, `.png` or `.webp` is tipped in as a photograph (a narrow ivory border, a faint shadow, gently warmed). An `.svg` is printed on the page as an engraving. Add `"kind": "photograph"` or `"kind": "engraving"` to choose yourself. If the file is not there yet, an empty mount is shown in its place. A picture is set a little smaller rather than leave its entry's page.

## Pacing

Any entry or section can carry `"pace": "slow"`. The leaf that turns *onto* that page takes about 1.15 seconds instead of 0.7, moves with an even, gentler curve and casts a lighter shadow. Leave it out (or write `"normal"`) for the ordinary pace. Home, Quiet, Soulmate and Time are slow; Freaky, OMG and W are normal; You, the blank page and the ending are slow.

## The You page

```json
"you": {
  "letter": "Y",                       // its thumb tab
  "title": "You",
  "pronunciation": "/juː/",
  "partOfSpeech": "pronoun",
  "line": "The reason these words have meaning.",
  "photo": { "src": "assets/you.jpg", "alt": "…", "caption": "" }
}
```

When the page settles, *You* appears with its pronunciation, then the line, then, slowly, the photograph. The photograph sits directly on the paper with nothing around it: no frame, border, shadow or filter. Put it at **`assets/you.jpg`**; until the file exists only a faint place for it shows. It is shown whole, never cropped. The sequence plays again each time the page is reached.

## The ending

```json
"ending": {
  "text": ["END OF VOLUME I."],
  "after": ["There are still countless words left for us to discover together."],
  "pause": 2600
}
```

The first line is on the page when it settles; after `pause` milliseconds the `after` line fades in. Nothing follows: turning forward does nothing, and there is no button.

## Type

The fonts are part of the book, in `assets/fonts/` (all under the SIL Open Font License), so it needs no font service and looks the same offline:

* **Cormorant Garamond** for titles and letters, **EB Garamond** for the text, **Libre Baskerville Italic** for pronunciations.
* Libre Baskerville has no phonetic letters (ɪ, ʊ, ɚ, ʒ, ˈ, ː …). Those few characters come from **Gentium Book Plus Italic**, a face drawn for phonetics, scaled to Baskerville's x-height so the two sit in one word without a seam.
* Only the weights the book uses are included, and a browser fetches only the files a page needs.
* On narrow pages (phones) the senses are set ragged right; on wider pages they are justified. Words are never hyphenated automatically, because the text mixes English and Spanish.

## Reading

There is no interface on screen, no scrolling and no sound: only the book.

* **Opening:** touch or click the cover. It opens slowly on its hinge. While the book lies closed, the cover stirs, very slightly, every few seconds.
* **Turning:** swipe or drag the page (it follows the finger), or tap the right side of the page to go forward and the left side to go back. On a computer the lower right corner folds back under the cursor; click it, or click the left side to go back. Arrow keys, Page Up/Down, Space, Home and End also work.
* **Thumb tabs:** the small leather tabs on the fore-edge open the book at a letter. With more than fourteen letters they are paired (A B, C D … Y Z), as on a printed thumb index, and open at the first of the two. On the blank page and the ending they withdraw, so the last page is only paper and words.
* **Cross-references and contents:** "See also" words and contents lines turn to their page. They are printed as ordinary words; with a mouse, a word underlines under the pointer.
* **Long text** (where `onePage` is not set) runs on to the next page by itself, with the running head repeated, so nothing ever scrolls. A page break falls between senses, never inside one. If the window changes size, the text is laid out again and the reader stays on the same entry.
* Each entry has its own link: `…/#besito`.
* Timings are at the top of `script.js`: `TURN_MS` (700), `COVER_MS` (1800), `JUMP_MS` (760).
