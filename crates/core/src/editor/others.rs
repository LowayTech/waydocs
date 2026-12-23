//! What other people write in a page while it is open here (Waydocs: several in one note at once): their
//! revision taken in with this one's blocks known again (`keep_ids`), so that the caret, the folds and the
//! undo history go on; two versions joined letter by letter inside a block too (`join`), where `merge` keeps
//! one side and a conflict for the bar; and an undo step of one's own taken back without what the others
//! wrote since (`Core::take_others`, `Core::undo`).

use super::core::{Pos, TITLE, normalize_list};
use crate::model::{Block, BlockId, BlockKind, Document, RichText, same_but_ids};
use rustc_hash::{FxHashMap, FxHashSet};
use std::ops::Range;

/// Beyond this many comparisons a stretch both changed is one change, not letters matched.
const MAX_LETTERS: usize = 1 << 20;

/// The pieces of `was` that became others in `now`, letter by letter, in order (byte ranges).
fn hunks(was: &str, now: &str) -> Vec<(Range<usize>, Range<usize>)> {
    if was == now { return vec![] }
    let (a, b): (Vec<(usize, char)>, Vec<(usize, char)>) = (was.char_indices().collect(), now.char_indices().collect());
    let pre = a.iter().zip(&b).take_while(|(x, y)| x.1 == y.1).count();
    let suf = a[pre..].iter().rev().zip(b[pre..].iter().rev()).take_while(|(x, y)| x.1 == y.1).count();
    let (h, w) = (a.len() - suf - pre, b.len() - suf - pre);
    let (x, y) = (|i: usize| a.get(i).map_or(was.len(), |c| c.0), |j: usize| b.get(j).map_or(now.len(), |c| c.0));
    if h == 0 || w == 0 || h * w > MAX_LETTERS { return vec![(x(pre)..x(pre + h), y(pre)..y(pre + w))] }
    let mut dp = vec![0u32; (h + 1) * (w + 1)];
    for i in (0..h).rev() { for j in (0..w).rev() {
        dp[i * (w + 1) + j] = if a[pre + i].1 == b[pre + j].1 { dp[(i + 1) * (w + 1) + j + 1] + 1 } else { dp[(i + 1) * (w + 1) + j].max(dp[i * (w + 1) + j + 1]) };
    } }
    let mut out: Vec<(Range<usize>, Range<usize>)> = vec![];
    let (mut i, mut j) = (0, 0);
    while i < h || j < w {
        if i < h && j < w && a[pre + i].1 == b[pre + j].1 { i += 1; j += 1; continue }
        let (i0, j0) = (i, j);
        while (i < h || j < w) && !(i < h && j < w && a[pre + i].1 == b[pre + j].1) {
            if j == w || i < h && dp[(i + 1) * (w + 1) + j] >= dp[i * (w + 1) + j + 1] { i += 1 } else { j += 1 }
        }
        out.push((x(pre + i0)..x(pre + i), y(pre + j0)..y(pre + j)));
    }
    out
}

/// Where `at` in `was` is in `now`: after the same letters (what was put in right there comes after it).
pub(super) fn shift(was: &str, now: &str, at: usize) -> usize {
    let (mut from, mut to) = (0, 0);
    for (a, b) in hunks(was, now) {
        if at < a.end || at <= a.start { return if at <= a.start { to + (at - from) } else { b.end } }
        (from, to) = (a.end, b.end);
    }
    (to + (at - from.min(at))).min(now.len())
}

/// `ours` and `theirs`, both from `base`, as one: what each put in stays, theirs first where both did at one
/// place; of a piece both rewrote, ours when `mine`, else theirs.
fn words(base: &RichText, ours: &RichText, theirs: &RichText, mine: bool) -> RichText {
    if ours == base || ours == theirs { return theirs.clone() }
    if theirs == base { return ours.clone() }
    // each side's changes in order; at one place, what was put in before what was changed there, theirs first
    let mut all: Vec<(Range<usize>, Range<usize>, bool)> = hunks(&base.text, &theirs.text).into_iter().map(|h| (h.0, h.1, false)).chain(hunks(&base.text, &ours.text).into_iter().map(|h| (h.0, h.1, true))).collect();
    all.sort_by_key(|h| (h.0.start, !h.0.is_empty(), h.2));
    let mut out = RichText::default();
    let (mut i, mut b0, mut o0, mut t0) = (0, 0, 0, 0);
    loop {
        let start = all.get(i).map_or(base.len(), |h| h.0.start);
        // as neither changed it: the marks one of them did change
        let n = start - b0;
        let (b, o, t) = (base.slice(b0..start), ours.slice(o0..o0 + n), theirs.slice(t0..t0 + n));
        out.append(if o == b { &t } else { &o });
        (o0, t0) = (o0 + n, t0 + n);
        if i == all.len() { return out }
        // the changes to the same letters, together
        let (from, mut end) = (i, all[i].0.end);
        i += 1;
        while all.get(i).is_some_and(|h| h.0.start < end || h.0.is_empty() && end == start && h.0.start == start) { end = end.max(all[i].0.end); i += 1 }
        let side = |ours: bool, at: usize| { let hs = || all[from..i].iter().filter(move |h| h.2 == ours); (hs().next().is_some(), at + (end - start) + hs().map(|h| h.1.len()).sum::<usize>() - hs().map(|h| h.0.len()).sum::<usize>()) };
        let ((by_us, o1), (by_them, t1)) = (side(true, o0), side(false, t0));
        let (o, t) = (ours.slice(o0..o1), theirs.slice(t0..t1));
        if !by_us { out.append(&t) }
        else if !by_them { out.append(&o) }
        else if start == end {
            // two put in at one place: one that goes on from the other is that one longer
            if o.text.starts_with(&t.text) { out.append(&o) } else if t.text.starts_with(&o.text) { out.append(&t) } else { out.append(&t); out.append(&o) }
        }
        else if t.is_empty() || mine && !o.is_empty() { out.append(&o) } else { out.append(&t) }
        (b0, o0, t0) = (end, o1, t1);
    }
}

/// `next`'s blocks, read afresh, with the ids of the ones of `old` they are; `folds`: their folding too
/// (a Markdown file keeps none).
pub(crate) fn keep_ids(old: &[Block], next: &mut [Block], folds: bool) {
    fn ids(l: &[Block]) -> FxHashSet<BlockId> { let mut s = FxHashSet::default(); crate::model::each_block(l, &mut |b| { s.insert(b.id); }); s }
    let (was, now) = (ids(old), ids(next));
    pair_up(old, next, folds, &|o: BlockId, n: BlockId| !now.contains(&o) && !was.contains(&n));
}

fn pair_up(old: &[Block], next: &mut [Block], folds: bool, free: &dyn Fn(BlockId, BlockId) -> bool) {
    let own = |o: &Block, n: &mut Block| {
        if free(o.id, n.id) { n.id = o.id; }
        if folds { n.folded = o.folded; }
        pair_up(&o.children, &mut n.children, folds, free);
        if let (BlockKind::Table(a), BlockKind::Table(b)) = (&o.kind, &mut n.kind) {
            for (x, y) in a.rows.iter().zip(&mut b.rows) { for (x, y) in x.iter().zip(y) { pair_up(&x.blocks, &mut y.blocks, folds, free) } }
        }
    };
    let same = |a: &Block, b: &Block| a.id == b.id || a.text == b.text && a.children.len() == b.children.len() && same_but_ids(a, b);
    let (mut a, mut n, mut m) = (0, old.len(), next.len());
    while a < n && a < m && same(&old[a], &next[a]) { own(&old[a], &mut next[a]); a += 1 }
    while n > a && m > a && same(&old[n - 1], &next[m - 1]) { n -= 1; m -= 1; own(&old[n], &mut next[m]) }
    if a == n || a == m { return }
    for (i, j) in crate::merge::pair(&old[a..n], &next[a..m]).into_iter().enumerate() { if let Some(j) = j { own(&old[a + i], &mut next[a + j]) } }
}

/// A block without its words and what it holds: its kind and looks.
fn shell(b: &Block) -> Block {
    let kind = if let BlockKind::Table(t) = &b.kind { let mut t = t.clone(); t.rows.iter_mut().flatten().for_each(|c| c.blocks.clear()); BlockKind::Table(t) } else { b.kind.clone() };
    Block { id: b.id, kind, text: RichText::default(), align: b.align, bg: b.bg.clone(), children: vec![], folded: b.folded, comments: b.comments.clone() }
}

fn field<T: PartialEq + Clone>(b: &T, o: &T, t: &T, mine: bool) -> T { if o == b || t != b && !mine { t.clone() } else { o.clone() } }

/// Block `o` with what `t` made of `b` (its children apart).
fn own(b: &Block, o: &Block, t: &Block, mine: bool) -> Block {
    let mut r = Block { children: o.children.clone(), text: words(&b.text, &o.text, &t.text, mine), ..field(&shell(b), &shell(o), &shell(t), mine) };
    r.id = o.id;
    if let BlockKind::Table(to) = &mut r.kind {
        let rows = |x: &Block| if let BlockKind::Table(t) = &x.kind { Some(t.rows.clone()) } else { None };
        let (b, o, t) = (rows(b).unwrap_or_default(), rows(o).unwrap_or_default(), rows(t).unwrap_or_default());
        let shape = |r: &[Vec<crate::model::TableCell>]| r.iter().map(Vec::len).collect::<Vec<_>>();
        // (rows or columns added on one side: that side's table; on both, the one that stands)
        if shape(&b) == shape(&o) && shape(&b) == shape(&t) {
            for (i, row) in to.rows.iter_mut().enumerate() { for (j, c) in row.iter_mut().enumerate() { c.blocks = blocks(&b[i][j].blocks, &o[i][j].blocks, &t[i][j].blocks, mine) } }
        } else { to.rows = if o == b || t != b && !mine { t } else { o } }
    }
    r
}

type Places<'a> = FxHashMap<BlockId, (Option<BlockId>, &'a Block)>;
fn places<'a>(l: &'a [Block], under: Option<BlockId>, out: &mut Places<'a>, order: &mut Vec<BlockId>) { for b in l { out.insert(b.id, (under, b)); order.push(b.id); places(&b.children, Some(b.id), out, order) } }
fn list_of(l: &mut Vec<Block>, id: Option<BlockId>) -> Option<&mut Vec<Block>> { let Some(id) = id else { return Some(l) }; find(l, id).map(|b| &mut b.children) }
fn find(l: &mut [Block], id: BlockId) -> Option<&mut Block> { for b in l { if b.id == id { return Some(b) } if let Some(f) = find(&mut b.children, id) { return Some(f) } } None }
fn take(l: &mut Vec<Block>, id: BlockId) -> Option<(Block, usize, Option<BlockId>)> {
    if let Some(i) = l.iter().position(|b| b.id == id) { return Some((l.remove(i), i, None)) }
    l.iter_mut().find_map(|b| { let up = b.id; take(&mut b.children, id).map(|(x, i, p)| (x, i, p.or(Some(up)))) })
}

/// `ours` with what `theirs` made of `base`: the words of a block both changed joined, theirs added, moved and
/// taken out where they did. `mine`: `ours` is what is written here (what was changed here stays though they
/// took it out); else it is an older step of one's own, and what they did stands.
fn blocks(base: &[Block], ours: &[Block], theirs: &[Block], mine: bool) -> Vec<Block> {
    if ours == base { return theirs.to_vec() }
    if theirs == base || ours == theirs { return ours.to_vec() }
    let (mut b, mut o, mut t) = (Places::default(), Places::default(), Places::default());
    let (mut bo, mut oo, mut to) = (vec![], vec![], vec![]);
    places(base, None, &mut b, &mut bo); places(ours, None, &mut o, &mut oo); places(theirs, None, &mut t, &mut to);
    let mut out = ours.to_vec();
    fn each(l: &mut [Block], f: &dyn Fn(&mut Block)) { for b in l { f(b); each(&mut b.children, f) } }
    each(&mut out, &|x| if let (Some((_, bb)), Some((_, tb))) = (b.get(&x.id), t.get(&x.id)) && bb != tb { let r = own(bb, x, tb, mine); *x = r; });
    // the order they put a list in, unless it was put in another one here
    for up in std::iter::once(None).chain(to.iter().copied().map(Some)) {
        let there = |p: &Places, id: &BlockId| p.get(id).is_some_and(|x| x.0 == up);
        let common = |order: &[BlockId]| order.iter().copied().filter(|id| there(&b, id) && there(&o, id) && there(&t, id)).collect::<Vec<_>>();
        let (cb, co, ct) = (common(&bo), common(&oo), common(&to));
        if ct.len() < 2 || cb != co || cb == ct { continue }
        let Some(l) = list_of(&mut out, up) else { continue };
        let slots: Vec<usize> = ct.iter().filter_map(|id| l.iter().position(|x| x.id == *id)).collect();
        if slots.len() != ct.len() { continue }
        let moved: Vec<Block> = slots.iter().map(|i| l[*i].clone()).collect();
        let mut at = slots; at.sort_unstable();
        for (i, x) in at.into_iter().zip(moved) { l[i] = x }
    }
    // (a grid holds columns, and only a grid does)
    let holds = |b: &Block, x: &Block| matches!(b.kind, BlockKind::Grid) == matches!(x.kind, BlockKind::Column { .. }) && (b.kind.nests() || b.kind.is_container());
    for id in &to {
        let (up, tb) = t[id];
        // new; taken out here and written in there; under another block there
        let (new, gone, moved) = match (b.get(id), o.get(id)) {
            (None, None) => (true, false, false),
            (Some((_, bb)), None) => (false, bb.text != tb.text || shell(bb) != shell(tb), false),
            (Some((was, _)), Some((at, _))) => (false, false, *was != up && at == was),
            _ => (false, false, false),
        };
        if !(new || gone || moved) { continue }
        // under the same block, or the nearest one above it that is here
        let mut p = up;
        while let Some(x) = p { if find(&mut out, x).is_some_and(|x| holds(x, tb)) { break } p = t.get(&x).and_then(|x| x.0) }
        if p.is_none() && matches!(tb.kind, BlockKind::Column { .. }) { continue }
        let node = if moved {
            // (not into itself)
            if p.is_some_and(|p| find(&mut out, *id).is_none_or(|x| find(&mut x.children, p).is_some())) { continue }
            let Some((x, ..)) = take(&mut out, *id) else { continue }; x
        } else {
            let text = match b.get(id) { Some((_, bb)) if !mine => words(&bb.text, &RichText::default(), &tb.text, false), _ => tb.text.clone() };
            Block { children: vec![], text, ..tb.clone() }
        };
        let before: Vec<BlockId> = to.iter().copied().take_while(|x| x != id).filter(|x| t[x].0 == p).collect();
        let Some(l) = list_of(&mut out, p) else { continue };
        let i = before.iter().rev().find_map(|x| l.iter().position(|y| y.id == *x)).map_or(0, |i| i + 1);
        l.insert(i, node);
    }
    // (what a block holds before the block itself)
    for id in bo.iter().rev() {
        if t.contains_key(id) { continue }
        let Some(x) = find(&mut out, *id) else { continue };
        let bb = b[id].1;
        if mine && (x.text != bb.text || shell(x) != shell(bb) || matches!(x.kind, BlockKind::Table(_)) && x.kind != bb.kind) { continue }
        // what it holds that is only here stays in its place
        if let Some((x, i, up)) = take(&mut out, *id) && let Some(l) = list_of(&mut out, up) { l.splice(i..i, x.children); }
    }
    out
}

/// What two changes to the blocks' kinds can leave: a column out of a grid or something else in one, a code block or a
/// picture that holds others, letters set where the kind has plain ones.
fn tidy(l: &mut Vec<Block>, grid: bool) {
    let mut out = Vec::with_capacity(l.len());
    for mut b in l.drain(..) {
        tidy(&mut b.children, matches!(b.kind, BlockKind::Grid));
        if matches!(b.kind, BlockKind::Code { .. }) && b.text.runs.iter().any(|r| r.marks != Default::default()) { b.text = RichText::plain(b.text.plain_text()); }
        let lifted = if b.kind.nests() || b.kind.is_container() { vec![] } else { std::mem::take(&mut b.children) };
        match (grid, matches!(b.kind, BlockKind::Column { .. })) {
            (false, true) => out.append(&mut b.children),
            (true, false) => out.push(Block::new(BlockKind::Column { ratio: 0.5 }, RichText::default()).with_children(vec![b])),
            _ => out.push(b),
        }
        out.extend(lifted);
    }
    *l = out;
}

/// `ours` with what `theirs` made of `base`, all three with the ids of the blocks they share (`keep_ids`).
pub(crate) fn join(base: &Document, ours: &Document, theirs: &Document, mine: bool) -> Document {
    let props = match (&base.props, &ours.props, &theirs.props) {
        (b, o, t) if o != b && t != b && o != t && mine => Some(crate::props::merge3(b.as_deref().unwrap_or(""), o.as_deref().unwrap_or(""), t.as_deref().unwrap_or("")).0),
        (b, o, t) => field(b, o, t, mine),
    };
    let mut doc = Document {
        title: words(&base.title, &ours.title, &theirs.title, mine), icon: field(&base.icon, &ours.icon, &theirs.icon, mine), cover: field(&base.cover, &ours.cover, &theirs.cover, mine), props,
        blocks: blocks(&base.blocks, &ours.blocks, &theirs.blocks, mine), comments: crate::comments::merge3(&base.comments, &ours.comments, &theirs.comments),
    };
    tidy(&mut doc.blocks, false);
    normalize_list(&mut doc.blocks, false);
    if doc.blocks.is_empty() { doc.blocks.push(Block::text("")) }
    let live: FxHashSet<String> = doc.comments.iter().map(|t| t.id.clone()).collect();
    crate::comments::strip(&mut doc, |id| !live.contains(id));
    doc
}

/// `join` of documents read apart: what the page holds (`ours`), what it was read from and what is on disk now.
pub(crate) fn join_read(mut base: Document, ours: &Document, mut theirs: Document, folds: bool) -> Document {
    keep_ids(&ours.blocks, &mut base.blocks, folds);
    keep_ids(&base.blocks, &mut theirs.blocks, folds);
    join(&base, ours, &theirs, true)
}

/// Where `p` in `was` is in `now`: in its block after the same letters, or at the end of the nearest one before.
pub(super) fn follow(p: Pos, was: &Document, now: &Document) -> Pos {
    if p.block == TITLE { return Pos::new(TITLE, shift(&was.title.text, &now.title.text, p.offset)) }
    let mut here: FxHashMap<BlockId, String> = FxHashMap::default();
    let mut order = vec![];
    crate::model::each_block(&was.blocks, &mut |b| order.push((b.id, (b.id == p.block).then(|| b.text.text.clone()))));
    let Some(i) = order.iter().position(|x| x.0 == p.block) else { return p };
    let near: FxHashSet<BlockId> = order[..=i].iter().map(|x| x.0).collect();
    crate::model::each_block(&now.blocks, &mut |b| if near.contains(&b.id) { here.insert(b.id, b.text.text.clone()); });
    match (here.get(&p.block), &order[i].1) {
        (Some(t), Some(w)) => Pos::new(p.block, shift(w, t, p.offset)),
        _ => order[..i].iter().rev().find_map(|x| here.get(&x.0).map(|t| Pos::new(x.0, t.len()))).unwrap_or(Pos::new(p.block, 0)),
    }
}

#[cfg(test)]
mod tests;
