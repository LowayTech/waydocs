use super::*;
use crate::editor::core::{Core, Selection};
use crate::editor::fuzz_tests::{Rng, check, report, run_seeds, seed_doc, seeds_from_env, step};
use crate::markdown::{parse_file, write_file};

fn md(t: &str) -> Document { parse_file(t, "nota", None) }
fn lines(d: &Document) -> Vec<String> { let mut v = vec![]; d.for_each_block(|b| v.push(b.text.text.clone())); v }
/// The page, just saved, with `line` made `to` in its file by someone else.
fn with(c: &Core, line: usize, to: &str) -> Document { let was = lines(&c.doc); let mut l = was.clone(); l[line] = to.into(); join_read(md(&was.join("\n\n")), &c.doc, md(&l.join("\n\n")), true) }
fn caret(c: &mut Core, line: usize, at: usize) { let id = c.doc.blocks[line].id; c.sel = Selection::caret(Pos::new(id, at)); }
fn three(base: &str, ours: &str, theirs: &str, mine: bool) -> String { let r = RichText::plain; words(&r(base), &r(ours), &r(theirs), mine).text }

#[test]
fn two_in_one_paragraph() {
    assert_eq!(three("um dois", "um ana dois", "um dois bia", true), "um ana dois bia");
    // at one place: theirs, then ours; one that goes on from the other, once
    assert_eq!(three("ab", "aXb", "aYb", true), "aYXb");
    assert_eq!(three("ab", "aXYb", "aXb", true), "aXYb");
    assert_eq!(three("ab", "aXb", "aXYb", false), "aXYb");
    // the same letters rewritten: ours as it is typed, theirs under an undo; taken out on one side, the other's
    assert_eq!(three("casa", "vila", "rua", false).contains("ru"), true);
    assert_eq!(three("o dia claro", "o noite claro", "o claro", true), "o noite claro");
    assert_eq!(three("ação 👍🏽", "ação já 👍🏽", "a ação 👍🏽!", true), "a ação já 👍🏽!");
    // marks: the bold of one, the words of the other
    let (base, mut ours) = (RichText::plain("um dois três"), RichText::plain("um dois três"));
    ours.update_marks(3..7, |m| m.bold = true);
    let r = words(&base, &ours, &RichText::plain("um dois três e quatro"), true);
    assert_eq!(r.text, "um dois três e quatro");
    assert!(r.all_marks(3..7, |m| m.bold) && !r.marks_at(1).bold);
}

#[test]
fn the_caret_stays_by_its_letters() {
    let mut c = Core::new(md("um\n\ndois três\n\nfim"));
    caret(&mut c, 1, 5);
    let id = c.sel.head.block;
    // a line above, and words before the caret in its own
    c.take_others(md("novo\n\num\n\nos dois três\n\nfim"));
    assert_eq!((c.sel.head.block, c.sel.head.offset), (id, 8));
    assert_eq!(c.doc.blocks[2].id, id);
    // words right at the caret go after it
    c.take_others(md("novo\n\num\n\nos dois Xtrês\n\nfim"));
    assert_eq!(c.sel.head.offset, 8);
    // its line gone: the end of the one before
    c.take_others(md("novo\n\num\n\nfim"));
    assert_eq!(c.sel.head, Pos::new(c.doc.blocks[1].id, 2));
}

#[test]
fn undo_takes_back_ones_own_and_leaves_theirs() {
    let mut c = Core::new(md("um\n\ndois"));
    caret(&mut c, 0, 2);
    c.insert_text(" ana");
    c.break_coalescing();
    let next = with(&c, 1, "dois bia");
    c.take_others(next);
    c.break_coalescing();
    caret(&mut c, 1, 0);
    c.insert_text("(");
    c.break_coalescing();
    let next = with(&c, 0, "um ana leo");
    c.take_others(next);
    assert_eq!(lines(&c.doc), ["um ana leo", "(dois bia"]);
    assert!(c.undo()); assert_eq!(lines(&c.doc), ["um ana leo", "dois bia"]);
    assert!(c.undo()); assert_eq!(lines(&c.doc), ["um leo", "dois bia"]);
    // nothing of one's own left
    assert!(!c.undo()); assert_eq!(lines(&c.doc), ["um leo", "dois bia"]);
    let next = with(&c, 1, "dois bia!");
    c.take_others(next);
    assert!(c.redo()); assert_eq!(lines(&c.doc), ["um ana leo", "dois bia!"]);
    assert!(c.redo()); assert_eq!(lines(&c.doc), ["um ana leo", "(dois bia!"]);
    assert!(!c.redo());
    assert!(c.undo() && c.undo() && !c.undo()); assert_eq!(lines(&c.doc), ["um leo", "dois bia!"]);
}

#[test]
fn typing_goes_on_as_one_step() {
    let mut c = Core::new(md("nota\n\nfim"));
    caret(&mut c, 0, 4);
    for (i, k) in [" ", "d", "e", " ", "a", "n", "a"].into_iter().enumerate() {
        c.insert_text(k);
        let next = with(&c, 1, &format!("fim{}", "!".repeat(i + 1)));
        c.take_others(next);
    }
    assert_eq!(lines(&c.doc), ["nota de ana", "fim!!!!!!!"]);
    assert!(c.undo()); assert_eq!(lines(&c.doc), ["nota", "fim!!!!!!!"]);
    assert!(!c.undo());
    assert!(c.redo()); assert_eq!(lines(&c.doc), ["nota de ana", "fim!!!!!!!"]);
}

#[test]
fn a_paragraph_opened_here_and_written_in_there_keeps_their_words() {
    let mut c = Core::new(md("um"));
    caret(&mut c, 0, 2);
    c.enter();
    c.insert_text("meu");
    c.break_coalescing();
    let next = with(&c, 1, "meu e teu");
    c.take_others(next);
    while c.undo() {}
    assert_eq!(lines(&c.doc), ["um", " e teu"]);
}

/// Two people in one Markdown note, each typing marked words, undoing and redoing, what the other wrote coming late and
/// joined as a save joins it: both end with the same words, each word typed and not undone there once.
#[test]
fn two_people_typing() {
    let fails = run_seeds(seeds_from_env(300), |seed| {
        let mut rng = Rng(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1);
        let start = "um dois três\n\nquatro cinco\n\n- item\n- outro\n\nfim";
        let mut disk = start.to_string();
        // each: the page, what it was read from, its words that stand and the ones undone
        let mut people = [0, 1].map(|_| (Core::new(md(start)), start.to_string(), Vec::<String>::new(), Vec::<String>::new()));
        let mut n = 0;
        for _ in 0..60 {
            let k = rng.below(2);
            let (c, read, said, back) = &mut people[k];
            for _ in 0..rng.below(4) {
                match rng.below(8) {
                    0 if !said.is_empty() => { assert!(c.undo(), "seed {seed}: a step to undo"); back.push(said.pop().unwrap()); }
                    1 if !back.is_empty() => { assert!(c.redo(), "seed {seed}: a step to redo"); said.push(back.pop().unwrap()); }
                    _ => {
                        let i = rng.below(c.doc.blocks.len());
                        let t = &c.doc.blocks[i].text.text;
                        let at = t.match_indices(' ').map(|x| x.0).chain([0, t.len()]).collect::<Vec<_>>();
                        let at = *rng.pick(&at);
                        caret(c, i, at);
                        let w = format!("{}{n}.", if k == 0 { 'A' } else { 'B' });
                        n += 1;
                        c.insert_text(&format!(" {w}"));
                        c.break_coalescing();
                        said.push(w); back.clear();
                    }
                }
            }
            // a save: joined with what is on disk now, taken in here and written
            let joined = if *read == disk { c.doc.clone() } else { join_read(md(read), &c.doc, md(&disk), true) };
            c.take_others(joined);
            disk = write_file(&c.doc, "", None);
            *read = disk.clone();
        }
        for (c, read, ..) in &mut people { if *read != disk { let d = join_read(md(read), &c.doc, md(&disk), true); c.take_others(d); } }
        assert_eq!(lines(&people[0].0.doc), lines(&people[1].0.doc), "seed {seed}");
        let all = lines(&people[0].0.doc).join("\n");
        for (_, _, said, back) in &people {
            for w in said { assert_eq!(all.matches(w.as_str()).count(), 1, "seed {seed}: {w} in\n{all}"); }
            for w in back { assert!(!all.contains(w.as_str()), "seed {seed}: {w} was undone:\n{all}"); }
        }
    });
    assert!(fails.is_empty(), "{}", report(&fails));
}

/// The same with every command of the editor, on pages of every kind of block: the page stays whole.
#[test]
fn two_people_at_everything() {
    let fails = run_seeds(seeds_from_env(150), |seed| {
        let mut rng = Rng(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1);
        let start = seed_doc(seed);
        let write = |d: &Document| crate::docxml::serialize(d);
        let mut disk = write(&start);
        let read = |t: &str| crate::docxml::parse(t).unwrap();
        let mut people = [0, 1].map(|_| (Core::new(read(&disk)), disk.clone(), Core::new(start.clone()), crate::editor::vim::VimState::default()));
        let mut log = vec![];
        for _ in 0..60 {
            let k = rng.below(2);
            let (c, from, base, vim) = &mut people[k];
            for _ in 0..rng.below(4) { log.push(format!("{k}: {}", step(c, &mut rng, vim, base))); c.reveal_caret(); }
            let joined = if *from == disk { c.doc.clone() } else { join_read(read(from), &c.doc, read(&disk), false) };
            let g = c.generation;
            let before = c.doc.clone();
            c.take_others(joined);
            log.push(format!("{k}: save"));
            let tail = || log.iter().rev().take(14).rev().cloned().collect::<Vec<_>>().join("\n  ");
            assert!(c.doc == before || c.generation != g, "seed {seed}: changed without its generation");
            if let Err(e) = check(c) { panic!("seed {seed}: {e}\n  {}\n{}", tail(), write(&c.doc)) }
            disk = write(&c.doc);
            *from = disk.clone();
        }
    });
    assert!(fails.is_empty(), "{}", report(&fails));
}
