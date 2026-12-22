//! Word's "Word XML Document" (flat OPC: a `.docx`'s parts in one `<pkg:package>`) → [`Document`],
//! for 导入. Reads the text with its styles, headings, lists, tables, links, footnotes and pictures
//! (as `data:` sources: the importer writes them out). Headers, footers, comments, the table of
//! contents and deleted text stay out, as do pictures this app can't show (EMF, WMF); a formula
//! comes as its plain text.

use crate::docxml::{Element, Node, parse_dom};
use crate::model::*;
use anyhow::{Result, anyhow};
use std::collections::{HashMap, HashSet};

/// Whether `xml` is one: its root element is `<pkg:package>`.
pub fn is_word(xml: &str) -> bool {
    let mut s = xml.trim_start_matches('\u{feff}').trim_start();
    while let Some((_, rest)) = s.strip_prefix("<?").and_then(|r| r.split_once("?>")).or_else(|| s.strip_prefix("<!--").and_then(|r| r.split_once("-->"))) { s = rest.trim_start(); }
    s.strip_prefix("<pkg:package").is_some_and(|r| r.starts_with([' ', '>', '\n', '\r', '\t']))
}

/// The document in `xml`, titled by its first paragraph when that is in Word's Title style, else untitled.
pub fn parse(xml: &str) -> Result<Document> {
    let dom = parse_dom(xml.trim_start_matches('\u{feff}'))?;
    let package = dom.iter().find_map(|n| match n { Node::El(e) if e.name == "pkg:package" => Some(e), _ => None }).ok_or_else(|| anyhow!("not a Word XML document"))?;
    let parts: HashMap<&str, &Element> = els(package).filter_map(|p| Some((p.attr("pkg:name")?, p))).collect();
    let root = |name: &str| parts.get(name).and_then(|p| child(p, "pkg:xmlData")).and_then(|d| els(d).next());
    let (main, body) = parts.keys().find_map(|n| Some((*n, root(n).filter(|e| e.name == "w:document").and_then(|e| child(e, "w:body"))?))).ok_or_else(|| anyhow!("no text in this Word document"))?;
    let (dir, file) = main.rsplit_once('/').unwrap_or(("", main));
    let mut w = Word { parts: parts.clone(), dir, ..Default::default() };
    for r in root(&format!("{dir}/_rels/{file}.rels")).into_iter().flat_map(els) {
        if let (Some(id), Some(target)) = (r.attr("Id"), r.attr("Target")) { w.rels.insert(id, target); }
    }
    for s in root(&format!("{dir}/styles.xml")).into_iter().flat_map(els).filter(|e| e.name == "w:style") {
        if let Some(id) = s.attr("w:styleId") { w.styles.insert(id, s); }
    }
    for e in root(&format!("{dir}/numbering.xml")).into_iter().flat_map(els) {
        if let Some(id) = e.attr("w:abstractNumId") { w.lists.insert(id, e); }
        if let Some(id) = e.attr("w:numId") { w.nums.insert(id, e); }
    }
    for part in ["footnotes", "endnotes"] {
        for n in root(&format!("{dir}/{part}.xml")).into_iter().flat_map(els) {
            if let Some(id) = n.attr("w:id") { w.notes.insert((n.name.as_str(), id), n); }
        }
    }
    let mut doc = Document { blocks: w.blocks(body, true), ..Default::default() };
    // The notes, in the order the text refers to them.
    let mut i = 0;
    while let Some(note) = w.noted.get(i).copied() {
        i += 1;
        let mut blocks = w.blocks(note, false);
        let mut text = RichText::plain(format!("[{i}] "));
        match blocks.first_mut().filter(|b| matches!(b.kind, BlockKind::Text)) {
            Some(b) => { for (r, m) in b.text.spans() { text.push(&b.text.text[r], m.clone()); } b.text = text; }
            None => blocks.insert(0, Block::new(BlockKind::Text, text)),
        }
        doc.blocks.extend(blocks);
    }
    doc.title = RichText::plain(w.title);
    if doc.blocks.is_empty() { doc.blocks.push(Block::text("")); }
    Ok(doc)
}

fn els(e: &Element) -> impl Iterator<Item = &Element> { e.children.iter().filter_map(|n| if let Node::El(e) = n { Some(e) } else { None }) }
fn child<'a>(e: &'a Element, name: &str) -> Option<&'a Element> { els(e).find(|c| c.name == name) }
/// `<name w:val="…"/>` in `e`.
fn val<'a>(e: &'a Element, name: &str) -> Option<&'a str> { child(e, name)?.attr("w:val") }
/// An on/off property: None when `e` doesn't say.
fn on(e: &Element, name: &str) -> Option<bool> { child(e, name).map(|c| !matches!(c.attr("w:val"), Some("0" | "false" | "off" | "none"))) }

/// `e`'s children without what only wraps them: content controls, custom XML, inserted text.
fn inner(e: &Element) -> Vec<&Element> {
    let mut out = vec![];
    for c in els(e) {
        match c.name.as_str() {
            "w:sdt" => {
                let toc = child(c, "w:sdtPr").and_then(|p| child(p, "w:docPartObj")).and_then(|p| val(p, "w:docPartGallery")) == Some("Table of Contents");
                if !toc && let Some(x) = child(c, "w:sdtContent") { out.extend(inner(x)); }
            }
            "w:customXml" | "w:smartTag" | "w:ins" | "w:moveTo" | "w:fldSimple" | "w:dir" | "w:bdo" => out.extend(inner(c)),
            _ => out.push(c),
        }
    }
    out
}

/// The text of the elements called `name` under `e`.
fn text_in(e: &Element, name: &str, out: &mut String) {
    for n in &e.children {
        match n {
            Node::Text(t) if e.name == name => out.push_str(t),
            Node::El(c) => text_in(c, name, out),
            _ => {}
        }
    }
}

/// Text as a paragraph can hold it: U+FFFC stands for an inline object here.
fn clean(s: &str) -> String { s.chars().filter(|c| *c != '\u{fffc}' && !c.is_control()).collect() }

fn is_blank(b: &Block) -> bool { matches!(b.kind, BlockKind::Text) && b.text.is_empty() && b.children.is_empty() }

/// The font colour nearest `hex` by hue; None for black, white and what is close to them.
fn text_color(hex: &str) -> Option<ColorName> {
    let v = u32::from_str_radix(hex, 16).ok().filter(|_| hex.len() == 6)?;
    let (r, g, b) = ((v >> 16 & 255) as f32, (v >> 8 & 255) as f32, (v & 255) as f32);
    let (max, min) = (r.max(g).max(b), r.min(g).min(b));
    if max - min < 40. { return (96. ..=200.).contains(&max).then(|| ColorName("gray".into())) }
    let d = max - min;
    let hue = 60. * if max == r { ((g - b) / d).rem_euclid(6.) } else if max == g { (b - r) / d + 2. } else { (r - g) / d + 4. };
    // The hues of `palette::FONT_COLORS`.
    let away = |h: f32| { let x = (hue - h).abs(); x.min(360. - x) };
    [("red", 3.), ("orange", 32.), ("yellow", 42.), ("green", 114.), ("blue", 222.), ("purple", 262.)].into_iter().min_by(|a, b| away(a.1).total_cmp(&away(b.1))).map(|(n, _)| ColorName(n.into()))
}

/// Word's highlighter colours as ours.
fn highlight(name: &str) -> Option<ColorName> {
    Some(ColorName(match name {
        "yellow" => "yellow", "darkYellow" => "orange", "green" | "darkGreen" => "green", "cyan" | "darkCyan" => "light-blue", "blue" | "darkBlue" => "blue",
        "magenta" | "darkMagenta" => "purple", "red" | "darkRed" => "red", "lightGray" => "light-gray", "darkGray" | "black" => "gray",
        _ => return None,
    }.into()))
}

/// What `rpr` (`<w:rPr>`) says of a run's look, onto `m`; `direct`: set on the run itself, whose
/// colours count (a style's are its theme's). A link has its own look, a heading its own weight.
fn look(rpr: &Element, m: &mut Marks, heading: bool, direct: bool) {
    if let Some(x) = on(rpr, "w:b") { m.bold = x && !heading; }
    if let Some(x) = on(rpr, "w:i") { m.italic = x; }
    if let Some(x) = on(rpr, "w:strike").or_else(|| on(rpr, "w:dstrike")) { m.strike = x; }
    if m.link.is_none() && let Some(x) = on(rpr, "w:u") { m.underline = x; }
    if !direct { return }
    if m.link.is_none() && !heading && let Some(c) = val(rpr, "w:color") { m.text_color = text_color(c); }
    if let Some(c) = val(rpr, "w:highlight") { m.bg_color = highlight(c); }
}

#[derive(Default)]
struct Word<'a> {
    parts: HashMap<&'a str, &'a Element>,
    /// The folder of the text's part (`/word`).
    dir: &'a str,
    rels: HashMap<&'a str, &'a str>,
    styles: HashMap<&'a str, &'a Element>,
    /// `<w:abstractNum>` and `<w:num>` by id.
    lists: HashMap<&'a str, &'a Element>,
    nums: HashMap<&'a str, &'a Element>,
    /// The last number given at each level of a list, and the `<w:num>`s used so far.
    counts: HashMap<&'a str, [Option<u32>; 9]>,
    started: HashSet<&'a str>,
    /// Foot- and endnotes by element name and id; those referred to, in order.
    notes: HashMap<(&'a str, &'a str), &'a Element>,
    noted: Vec<&'a Element>,
    title: String,
}

impl<'a> Word<'a> {
    /// Style `id`, then those it is based on.
    fn styles_of(&self, id: Option<&str>) -> Vec<&'a Element> {
        let mut out: Vec<&'a Element> = vec![];
        let mut next = id.and_then(|id| self.styles.get(id)).copied();
        while let Some(s) = next.filter(|_| out.len() < 16) {
            out.push(s);
            next = val(s, "w:basedOn").and_then(|id| self.styles.get(id)).copied();
        }
        out
    }

    /// The blocks in `e` (the body, a cell, a text box, a note); `top`: the body, whose Title paragraph is the page's title.
    fn blocks(&mut self, e: &'a Element, top: bool) -> Vec<Block> {
        let (mut out, mut shown) = (vec![], [0; 9]);
        for c in inner(e) {
            match c.name.as_str() {
                "w:p" => self.paragraph(c, top, &mut out, &mut shown),
                "w:tbl" => out.extend(self.table(c)),
                _ => {}
            }
        }
        while out.last().is_some_and(is_blank) { out.pop(); }
        out
    }

    /// `shown`: the number each level's last item shows here.
    fn paragraph(&mut self, p: &'a Element, top: bool, out: &mut Vec<Block>, shown: &mut [u32; 9]) {
        let ppr = child(p, "w:pPr");
        let id = ppr.and_then(|x| val(x, "w:pStyle"));
        let styles = self.styles_of(id);
        let named = styles.first().and_then(|s| val(s, "w:name")).unwrap_or_default().to_lowercase();
        if named.starts_with("toc ") { return }
        // The paragraph's own say, else its style's.
        let pprs: Vec<&'a Element> = ppr.into_iter().chain(styles.iter().filter_map(|s| child(s, "w:pPr"))).collect();
        let title = named == "title";
        let level = if title { Some(1) } else { pprs.iter().find_map(|x| val(x, "w:outlineLvl")).and_then(|v| v.parse::<u8>().ok()).filter(|l| *l < 9).map(|l| l + 1).or_else(|| named.strip_prefix("heading ")?.parse().ok().filter(|l| (1..=9).contains(l))) };
        let mut base = Marks::default();
        if level.is_none() { for s in styles.iter().rev() { if let Some(r) = child(s, "w:rPr") { look(r, &mut base, false, false); } } }
        let (mut text, mut beside) = (RichText::default(), vec![]);
        self.inline(p, &base, level.is_some(), &mut text, &mut beside);
        let (start, end) = (text.text.len() - text.text.trim_start().len(), text.text.trim_end().len());
        let text = if end > start { text.slice(start..end) } else { RichText::default() };
        if text.is_empty() {
            let line = ppr.and_then(|x| child(x, "w:pBdr")).is_some_and(|b| child(b, "w:bottom").or_else(|| child(b, "w:top")).is_some());
            if line { out.push(Block::new(BlockKind::Divider, RichText::default())); }
            else if beside.is_empty() && out.last().is_some_and(|b| !is_blank(b)) { out.push(Block::text("")); }
            out.extend(beside);
            return;
        }
        if title && top && self.title.is_empty() && out.iter().all(is_blank) {
            self.title = text.text.split_whitespace().collect::<Vec<_>>().join(" ");
            out.extend(beside);
            return;
        }
        let align = match pprs.iter().find_map(|x| val(x, "w:jc")) { Some("center") => Align::Center, Some("right" | "end") => Align::Right, Some("both" | "distribute") => Align::Justify, _ => Align::Left };
        let block = |kind| { let mut b = Block::new(kind, text); b.align = align; b };
        let numbered = pprs.iter().find_map(|x| child(x, "w:numPr").filter(|n| child(n, "w:numId").is_some())).and_then(|n| {
            let num = val(n, "w:numId").filter(|v| *v != "0")?;
            // A style's level is the one that names it.
            let lvl = val(n, "w:ilvl").and_then(|v| v.parse().ok()).or_else(|| self.levels(num)?.1.iter().find(|l| id.is_some() && val(l, "w:pStyle") == id)?.attr("w:ilvl")?.parse().ok()).unwrap_or(0usize).min(8);
            self.number(num, lvl).map(|n| (lvl, n))
        });
        if let Some(level) = level {
            out.push(block(BlockKind::Heading { level, seq_auto: matches!(numbered, Some((_, Some(_)))) }));
        } else if let Some((lvl, n)) = numbered {
            let (mut list, mut depth) = (out, 0);
            while depth < lvl && list.last().is_some_and(|b| b.kind.is_list()) { list = &mut list.last_mut().unwrap().children; depth += 1; }
            let kind = match n {
                None => BlockKind::Bullet,
                Some(n) => {
                    let next = if matches!(list.last().map(|b| &b.kind), Some(BlockKind::Ordered { .. })) { shown[depth] + 1 } else { 1 };
                    shown[depth] = n;
                    BlockKind::Ordered { seq: (n != next).then_some(n) }
                }
            };
            list.push(block(kind).with_children(beside));
            return;
        } else if matches!(named.as_str(), "quote" | "intense quote" | "block text") {
            let b = block(BlockKind::Text);
            match out.last_mut().filter(|q| matches!(q.kind, BlockKind::Quote)) {
                Some(q) => q.children.push(b),
                None => out.push(Block::new(BlockKind::Quote, RichText::default()).with_children(vec![b])),
            }
        } else {
            out.push(block(BlockKind::Text));
        }
        out.extend(beside);
    }

    /// The list `<w:num>` `num` makes: its id and levels (one that only names a list style: that style's).
    fn levels(&self, num: &str) -> Option<(&'a str, Vec<&'a Element>)> {
        let at = |num: &str| { let id = val(self.nums.get(num)?, "w:abstractNumId")?; Some((id, *self.lists.get(id)?)) };
        let (mut id, mut list) = at(num)?;
        if let Some(style) = val(list, "w:numStyleLink") && let Some(there) = self.styles.get(style).and_then(|s| val(child(child(s, "w:pPr")?, "w:numPr")?, "w:numId")).and_then(at) { (id, list) = there; }
        Some((id, els(list).filter(|l| l.name == "w:lvl").collect()))
    }

    /// The next item of list `num` at level `lvl`: `Some(None)` a bullet, `Some(Some(n))` its number; None: no mark at all.
    fn number(&mut self, num: &'a str, lvl: usize) -> Option<Option<u32>> {
        let (id, levels) = self.levels(num)?;
        let at = |e: &Element| e.attr("w:ilvl").and_then(|v| v.parse::<usize>().ok());
        let over: Vec<&'a Element> = els(self.nums.get(num)?).filter(|o| o.name == "w:lvlOverride").collect();
        let mine = over.iter().find(|o| at(o) == Some(lvl));
        let level = mine.and_then(|o| child(o, "w:lvl")).or_else(|| levels.into_iter().find(|l| at(l) == Some(lvl)))?;
        let restart = mine.and_then(|o| val(o, "w:startOverride")).and_then(|v| v.parse().ok());
        let counts = self.counts.entry(id).or_default();
        if self.started.insert(num) {
            for l in over.iter().filter(|o| child(o, "w:startOverride").is_some()).filter_map(|o| at(o)).filter(|l| *l < 9) { counts[l] = None; }
        }
        let n = counts[lvl].map_or_else(|| restart.or_else(|| val(level, "w:start")?.parse().ok()).unwrap_or(1), |n: u32| n.saturating_add(1));
        counts[lvl] = Some(n);
        counts[lvl + 1..].fill(None);
        match val(level, "w:numFmt") { Some("none") => None, Some("bullet") => Some(None), _ => Some(Some(n)) }
    }

    /// The runs in `e` onto `text`; what is drawn among them (pictures, text boxes) goes `beside` the paragraph.
    fn inline(&mut self, e: &'a Element, base: &Marks, heading: bool, text: &mut RichText, beside: &mut Vec<Block>) {
        for c in inner(e) {
            match c.name.as_str() {
                "w:r" => self.run(c, base, heading, text, beside),
                "w:hyperlink" => {
                    let link = c.attr("r:id").and_then(|id| self.rels.get(id)).filter(|h| crate::paste::link_ok(h)).map(|h| h.to_string());
                    self.inline(c, &Marks { link, ..base.clone() }, heading, text, beside);
                }
                "m:oMath" | "m:oMathPara" => { let mut s = String::new(); text_in(c, "m:t", &mut s); text.push(&clean(&s), base.clone()); }
                _ => {}
            }
        }
    }

    fn run(&mut self, r: &'a Element, base: &Marks, heading: bool, text: &mut RichText, beside: &mut Vec<Block>) {
        let mut m = base.clone();
        if let Some(rpr) = child(r, "w:rPr") {
            if on(rpr, "w:vanish") == Some(true) { return }
            for s in self.styles_of(val(rpr, "w:rStyle")).iter().rev() { if let Some(x) = child(s, "w:rPr") { look(x, &mut m, heading, false); } }
            look(rpr, &mut m, heading, true);
        }
        for c in els(r) {
            match c.name.as_str() {
                "w:t" => { let mut s = String::new(); text_in(c, "w:t", &mut s); text.push(&clean(&s), m.clone()); }
                "w:tab" => text.push("\t", m.clone()),
                "w:br" if matches!(c.attr("w:type"), Some("page" | "column")) => {}
                "w:br" | "w:cr" => text.push("\n", m.clone()),
                "w:noBreakHyphen" => text.push("\u{2011}", m.clone()),
                // (a symbol font's own characters, U+F000 on, mean nothing without the font)
                "w:sym" => if let Some(x) = c.attr("w:char").and_then(|h| u32::from_str_radix(h, 16).ok()).filter(|x| *x < 0xe000).and_then(char::from_u32) { text.push(&clean(&x.to_string()), m.clone()); },
                "w:footnoteReference" | "w:endnoteReference" => if let Some(n) = c.attr("w:id").and_then(|id| self.notes.get(&(c.name.trim_end_matches("Reference"), id))).copied() {
                    self.noted.push(n);
                    text.push(&format!("[{}]", self.noted.len()), m.clone());
                },
                "w:drawing" | "w:pict" | "w:object" | "mc:AlternateContent" => self.drawn(c, beside),
                _ => {}
            }
        }
    }

    fn drawn(&mut self, e: &'a Element, out: &mut Vec<Block>) {
        match e.name.as_str() {
            // One thing said twice, for newer and older Words.
            "mc:AlternateContent" => {
                let before = out.len();
                for way in ["mc:Choice", "mc:Fallback"] { if out.len() == before && let Some(c) = child(e, way) { els(c).for_each(|c| self.drawn(c, out)); } }
            }
            "w:txbxContent" => { let blocks = self.blocks(e, false); out.extend(blocks); }
            "v:rect" if matches!(e.attr("o:hr"), Some("t" | "true")) => out.push(Block::new(BlockKind::Divider, RichText::default())),
            "v:imagedata" => out.extend(e.attr("r:id").and_then(|id| self.picture(id))),
            "pic:pic" => {
                let Some(fill) = child(e, "pic:blipFill") else { return };
                let Some(mut b) = child(fill, "a:blip").and_then(|b| b.attr("r:embed").or_else(|| b.attr("r:link"))).and_then(|id| self.picture(id)) else { return };
                let of = |e: Option<&Element>, k: &str| e.and_then(|e| e.attr(k)).and_then(|v| v.parse::<f32>().ok()).unwrap_or(0.);
                let ext = child(e, "pic:spPr").and_then(|p| child(p, "a:xfrm")).and_then(|x| child(x, "a:ext"));
                // 914400 EMU to the inch, 96 px.
                let (w, h) = (of(ext, "cx") / 9525., of(ext, "cy") / 9525.);
                // What is cut off each side, in thousandths of a percent; below 0 is a margin.
                let cut = child(fill, "a:srcRect");
                let [l, t, r, bt] = ["l", "t", "r", "b"].map(|k| of(cut, k) / 100_000.);
                let whole = [l, t, r, bt] == [0.; 4];
                if let BlockKind::Image { width, height, crop, .. } = &mut b.kind && w >= 1. && h >= 1. && (whole || [l, t, r, bt].iter().all(|x| *x >= 0.) && l + r < 0.99 && t + bt < 0.99) {
                    (*width, *height) = (Some(w.round()), Some(h.round()));
                    if !whole { *crop = Some([l, t, 1. - r, 1. - bt]); }
                }
                out.push(b);
            }
            _ => els(e).for_each(|c| self.drawn(c, out)),
        }
    }

    /// The picture relation `id` points at; None when it isn't one this app can show.
    fn picture(&self, id: &str) -> Option<Block> {
        let target = *self.rels.get(id)?;
        let src = if target.starts_with("https://") || target.starts_with("http://") { target.to_string() } else {
            let part = self.parts.get(target).or_else(|| self.parts.get(format!("{}/{target}", self.dir).as_str()))?;
            let mut data = format!("data:{};base64,", part.attr("pkg:contentType")?);
            let mut s = String::new();
            text_in(child(part, "pkg:binaryData")?, "pkg:binaryData", &mut s);
            data.extend(s.split_ascii_whitespace());
            crate::image_bytes::inline_image(&data)?;
            data
        };
        let mut b = Block::new(BlockKind::Image { src_kind: "src".into(), src, width: None, height: None, caption: None, crop: None, share: None }, RichText::default());
        b.align = Align::Center;
        Some(b)
    }

    fn table(&mut self, e: &'a Element) -> Option<Block> {
        let mut rows: Vec<Vec<TableCell>> = vec![];
        // The cell each column's vertical merge started in.
        let mut merged: HashMap<usize, (usize, usize)> = HashMap::new();
        let (mut header_rows, mut heads) = (0, true);
        for tr in inner(e).into_iter().filter(|x| x.name == "w:tr") {
            let trpr = child(tr, "w:trPr");
            if trpr.is_some_and(|p| child(p, "w:del").is_some()) { continue }
            heads &= trpr.and_then(|p| on(p, "w:tblHeader")) == Some(true);
            header_rows += usize::from(heads);
            let count = |p: Option<&Element>, name: &str| p.and_then(|p| val(p, name)).and_then(|v| v.parse::<usize>().ok()).unwrap_or(0).min(64);
            let r = rows.len();
            let mut row: Vec<TableCell> = std::iter::repeat_with(TableCell::empty).take(count(trpr, "w:gridBefore")).collect();
            for tc in inner(tr).into_iter().filter(|x| x.name == "w:tc") {
                let tcpr = child(tc, "w:tcPr");
                let (c, span) = (row.len(), count(tcpr, "w:gridSpan").max(1));
                let merge = tcpr.and_then(|p| child(p, "w:vMerge")).map(|m| m.attr("w:val") == Some("restart"));
                if merge == Some(false) && let Some(&(r0, c0)) = merged.get(&c) {
                    let from: &mut TableCell = &mut rows[r0][c0];
                    from.rowspan += 1;
                    row.extend(std::iter::repeat_with(TableCell::covered).take(span));
                    continue;
                }
                if merge.is_some() { merged.insert(c, (r, c)); } else { merged.remove(&c); }
                let mut blocks = vec![];
                for b in self.blocks(tc, false) {
                    // Cells hold no tables: one inside gives its text.
                    match b.kind { BlockKind::Table(t) => blocks.extend(t.rows.into_iter().flatten().flat_map(|c| c.blocks).filter(|b| !is_blank(b))), _ => blocks.push(b) }
                }
                if blocks.is_empty() { blocks.push(Block::text("")); }
                row.push(TableCell { blocks, colspan: span as u32, ..TableCell::empty() });
                row.extend(std::iter::repeat_with(TableCell::covered).take(span - 1));
            }
            rows.push(row);
        }
        let ncols = rows.iter().map(Vec::len).max().filter(|n| *n > 0)?;
        // Twentieths of a point → px.
        let mut col_widths: Vec<f32> = child(e, "w:tblGrid").into_iter().flat_map(els).filter(|g| g.name == "w:gridCol").map(|g| g.attr("w:w").and_then(|v| v.parse::<f32>().ok()).map_or(Table::DEFAULT_WIDTH, |w| (w / 15.).round().clamp(Table::MIN_WIDTH, 2000.))).collect();
        col_widths.resize(ncols, Table::DEFAULT_WIDTH);
        let mut t = Table { col_widths, header_rows, header_col: false, caption: None, rows, nowrap: vec![] };
        t.repair();
        Some(Block::new(BlockKind::Table(t), RichText::default()))
    }
}

#[cfg(test)]
#[path = "word_xml_tests.rs"]
mod tests;
