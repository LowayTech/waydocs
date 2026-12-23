use super::*;
use crate::docxml::serialize;
use crate::vfs::PathExt as _;

/// The smallest PNG there is, base64 with line breaks as Word writes it.
const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk\r\n+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/// A Word file around `body`, with the styles, lists, links, note and picture the tests use.
fn word(body: &str) -> String {
    let part = |name: &str, xml: &str| format!("<pkg:part pkg:name=\"{name}\" pkg:contentType=\"application/xml\"><pkg:xmlData>{xml}</pkg:xmlData></pkg:part>");
    let lvl = |i: usize, fmt: &str| format!("<w:lvl w:ilvl=\"{i}\"><w:start w:val=\"1\"/><w:numFmt w:val=\"{fmt}\"/></w:lvl>");
    let style = |id: &str, name: &str, rest: &str| format!("<w:style w:type=\"paragraph\" w:styleId=\"{id}\"><w:name w:val=\"{name}\"/>{rest}</w:style>");
    let styles = [
        style("Ttulo", "Title", ""), style("Ttulo1", "heading 1", "<w:pPr><w:outlineLvl w:val=\"0\"/></w:pPr><w:rPr><w:b/><w:color w:val=\"2F5496\"/></w:rPr>"), style("Meu2", "Meu", "<w:basedOn w:val=\"Ttulo2\"/>"),
        style("Ttulo2", "heading 2", "<w:pPr><w:outlineLvl w:val=\"1\"/></w:pPr>"), style("Citao", "Quote", "<w:rPr><w:i/></w:rPr>"), style("Sumrio1", "toc 1", ""),
        style("Marcadores", "List Bullet", "<w:pPr><w:numPr><w:numId w:val=\"1\"/></w:numPr></w:pPr>"), style("Forte", "Strong", "<w:rPr><w:b/></w:rPr>"),
    ].concat();
    [
        "\u{feff}<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\r\n<?mso-application progid=\"Word.Document\"?>\r\n<pkg:package xmlns:pkg=\"http://schemas.microsoft.com/office/2006/xmlPackage\">",
        &part("/_rels/.rels", "<Relationships/>"),
        &part("/word/_rels/document.xml.rels", "<Relationships><Relationship Id=\"rId1\" Target=\"https://example.com/a?b=1&amp;c=2\" TargetMode=\"External\"/><Relationship Id=\"rId2\" Target=\"media/image1.png\"/><Relationship Id=\"rId3\" Target=\"media/image2.emf\"/></Relationships>"),
        &part("/word/document.xml", &format!("<w:document><w:body>{body}<w:sectPr/></w:body></w:document>")),
        &part("/word/styles.xml", &format!("<w:styles>{styles}</w:styles>")),
        &part("/word/numbering.xml", &format!("<w:numbering><w:abstractNum w:abstractNumId=\"0\">{}{}</w:abstractNum><w:abstractNum w:abstractNumId=\"1\">{}{}</w:abstractNum><w:num w:numId=\"1\"><w:abstractNumId w:val=\"0\"/></w:num><w:num w:numId=\"2\"><w:abstractNumId w:val=\"1\"/></w:num><w:num w:numId=\"3\"><w:abstractNumId w:val=\"1\"/><w:lvlOverride w:ilvl=\"0\"><w:startOverride w:val=\"1\"/></w:lvlOverride></w:num></w:numbering>", lvl(0, "bullet"), lvl(1, "bullet"), lvl(0, "decimal"), lvl(1, "lowerLetter"))),
        &part("/word/footnotes.xml", "<w:footnotes><w:footnote w:id=\"2\"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t xml:space=\"preserve\"> Fonte da </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>nota</w:t></w:r></w:p></w:footnote></w:footnotes>"),
        &format!("<pkg:part pkg:name=\"/word/media/image1.png\" pkg:contentType=\"image/png\" pkg:compression=\"store\"><pkg:binaryData>{PNG}</pkg:binaryData></pkg:part>"),
        "<pkg:part pkg:name=\"/word/media/image2.emf\" pkg:contentType=\"image/x-emf\"><pkg:binaryData>AQAAAGwAAAA=</pkg:binaryData></pkg:part></pkg:package>",
    ].concat()
}

fn p(ppr: &str, text: &str) -> String { format!("<w:p><w:pPr>{ppr}</w:pPr><w:r><w:t xml:space=\"preserve\">{text}</w:t></w:r></w:p>") }
fn styled(style: &str, text: &str) -> String { p(&format!("<w:pStyle w:val=\"{style}\"/>"), text) }
fn item(num: u32, lvl: u32, text: &str) -> String { p(&format!("<w:numPr><w:ilvl w:val=\"{lvl}\"/><w:numId w:val=\"{num}\"/></w:numPr>"), text) }

/// Reads `body`, checking that what comes out is a page like any other: saved, it reads back the same.
fn read(body: &str) -> Document {
    let doc = parse(&word(body)).unwrap();
    let xml = serialize(&doc);
    assert_eq!(serialize(&crate::docxml::parse(&xml).unwrap()), xml);
    assert!(!xml.contains("pkg:") && !xml.contains("w:"), "{xml}");
    doc
}
/// `read`'s blocks as they are saved, a line each, the wrappers and indents off.
fn lines(body: &str) -> Vec<String> { serialize(&read(body)).lines().map(|l| l.trim().to_string()).filter(|l| !l.is_empty() && !l.starts_with("<title")).collect() }

#[test]
fn only_word_files_are_word_files() {
    assert!(is_word(&word("")));
    assert!(is_word("<!-- x --><pkg:package>"));
    for other in ["<doc><title>pkg:package</title></doc>", "<p>&lt;pkg:package&gt;</p>", "<pkg:packages/>", "", "<?xml"] { assert!(!is_word(other), "{other}"); }
    assert!(parse("<pkg:package></pkg:package>").is_err());
}

#[test]
fn headings_quotes_and_the_title() {
    let doc = read(&[styled("Ttulo", "Plano de marketing"), styled("Sumrio1", "Metas 3"), styled("Ttulo1", "Metas"), styled("Meu2", "Público"), p("<w:jc w:val=\"center\"/>", "Texto"), styled("Citao", "um"), styled("Citao", "dois")].concat());
    assert_eq!(doc.title.text, "Plano de marketing");
    let kinds: Vec<_> = doc.blocks.iter().map(|b| (b.kind.clone(), b.text.text.as_str())).collect();
    assert_eq!(kinds, [(BlockKind::Heading { level: 1, seq_auto: false }, "Metas"), (BlockKind::Heading { level: 2, seq_auto: false }, "Público"), (BlockKind::Text, "Texto"), (BlockKind::Quote, "")]);
    assert_eq!(doc.blocks[0].text.runs[0].marks, Marks::default(), "a heading's weight and colour are its own");
    assert_eq!(doc.blocks[2].align, Align::Center);
    assert_eq!(doc.blocks[3].children.len(), 2);
    assert!(doc.blocks[3].children[0].text.runs[0].marks.italic);
}

#[test]
fn runs_keep_their_look() {
    let run = |rpr: &str, t: &str| format!("<w:r><w:rPr>{rpr}</w:rPr><w:t xml:space=\"preserve\">{t}</w:t></w:r>");
    let body = format!("<w:p>{}{}{}{}{}<w:del><w:r><w:delText>fora</w:delText></w:r></w:del><w:ins>{}</w:ins><w:hyperlink r:id=\"rId1\">{}</w:hyperlink><w:r><w:br/><w:t>fim &amp; &lt;b&gt;</w:t></w:r></w:p>",
        run("<w:b/><w:color w:val=\"FF0000\"/>", "a"), run("<w:b w:val=\"0\"/><w:i/><w:color w:val=\"000000\"/>", "b"), run("<w:rStyle w:val=\"Forte\"/>", "c"), run("<w:highlight w:val=\"yellow\"/><w:u w:val=\"single\"/>", "d"), run("<w:vanish/>", "oculto"), run("<w:strike/>", "e"), run("<w:u w:val=\"single\"/><w:color w:val=\"0563C1\"/>", "site"));
    assert_eq!(lines(&body), ["<p><span text-color=\"red\"><b>a</b></span><em>b</em><b>c</b><span background-color=\"yellow\"><u>d</u></span><del>e</del><a href=\"https://example.com/a?b=1&amp;c=2\">site</a><br/>fim &amp; &lt;b&gt;</p>"]);
}

#[test]
fn lists_nest_and_count_as_word_does() {
    let doc = read(&[styled("Marcadores", "x"), item(1, 1, "y"), item(2, 0, "um"), item(2, 1, "a"), item(2, 1, "b"), item(2, 0, "dois"), item(2, 1, "a"), p("", "meio"), item(2, 0, "três"), item(3, 0, "um de novo")].concat());
    let seqs: Vec<_> = doc.blocks.iter().map(|b| (b.text.text.as_str(), match b.kind { BlockKind::Ordered { seq } => Some(seq), _ => None }, b.children.len())).collect();
    assert_eq!(seqs, [("x", None, 1), ("um", Some(None), 2), ("dois", Some(None), 1), ("meio", None, 0), ("três", Some(Some(3)), 0), ("um de novo", Some(Some(1)), 0)]);
    assert!(matches!(doc.blocks[0].kind, BlockKind::Bullet));
    assert!(matches!(doc.blocks[2].children[0].kind, BlockKind::Ordered { seq: None }));
}

#[test]
fn tables_keep_their_merges() {
    let tc = |pr: &str, body: &str| format!("<w:tc><w:tcPr>{pr}</w:tcPr>{body}</w:tc>");
    let body = ["<w:tbl><w:tblGrid><w:gridCol w:w=\"3000\"/><w:gridCol w:w=\"1500\"/><w:gridCol w:w=\"150\"/></w:tblGrid><w:tr><w:trPr><w:tblHeader/></w:trPr>",
        &tc("<w:gridSpan w:val=\"2\"/>", &p("", "Topo")), &tc("", &p("", "C")), "</w:tr><w:tr>", &tc("<w:vMerge w:val=\"restart\"/>", &p("", "Alto")), &tc("", &item(1, 0, "ponto")), &tc("", "<w:p/>"),
        "</w:tr><w:tr>", &tc("<w:vMerge/>", "<w:p/>"), &tc("", &format!("<w:tbl><w:tr>{}</w:tr></w:tbl><w:p/>", tc("", &p("", "dentro")))), &tc("", &p("", "z")), "</w:tr></w:tbl><w:p/>"].concat();
    let doc = read(&body);
    assert_eq!(doc.blocks.len(), 1);
    let BlockKind::Table(t) = &doc.blocks[0].kind else { panic!() };
    assert_eq!((t.col_widths.clone(), t.header_rows), (vec![200., 100., 50.], 1));
    let spans: Vec<Vec<_>> = t.rows.iter().map(|r| r.iter().map(|c| (c.colspan, c.rowspan)).collect()).collect();
    assert_eq!(spans, [[(2, 1), (0, 0), (1, 1)], [(1, 2), (1, 1), (1, 1)], [(0, 0), (1, 1), (1, 1)]]);
    assert!(matches!(t.rows[1][1].blocks[0].kind, BlockKind::Bullet));
    assert_eq!(t.rows[2][1].blocks[0].text.text, "dentro");
}

#[test]
fn pictures_boxes_and_notes() {
    let pic = |id: &str| format!("<w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed=\"{id}\"/><a:srcRect l=\"25000\"/></pic:blipFill><pic:spPr><a:xfrm><a:ext cx=\"952500\" cy=\"476250\"/></a:xfrm></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>");
    let shape = format!("<mc:AlternateContent><mc:Choice Requires=\"wps\"><w:drawing><wps:txbx><w:txbxContent>{0}</w:txbxContent></wps:txbx></w:drawing></mc:Choice><mc:Fallback><w:pict><v:textbox><w:txbxContent>{0}</w:txbxContent></v:textbox></w:pict></mc:Fallback></mc:AlternateContent>", p("", "caixa"));
    let doc = read(&format!("<w:p><w:r>{}</w:r></w:p><w:p><w:r>{}</w:r></w:p><w:p><w:r><w:t>nota</w:t><w:footnoteReference w:id=\"2\"/>{shape}</w:r></w:p><w:p><w:pPr><w:pBdr><w:bottom w:val=\"single\"/></w:pBdr></w:pPr></w:p>", pic("rId2"), pic("rId3")));
    let BlockKind::Image { src, width, height, crop, .. } = &doc.blocks[0].kind else { panic!("{:?}", doc.blocks[0].kind) };
    assert!(src.starts_with("data:image/png;base64,") && !src.contains(char::is_whitespace));
    assert_eq!((*width, *height, *crop), (Some(100.), Some(50.), Some([0.25, 0., 1., 1.])));
    // The EMF can't be shown here, and says nothing.
    let rest: Vec<_> = doc.blocks[1..].iter().filter(|b| !is_blank(b)).map(|b| b.text.text.as_str()).collect();
    assert_eq!(rest, ["nota[1]", "caixa", "", "[1] Fonte da nota"]);
    assert!(doc.blocks.iter().any(|b| matches!(b.kind, BlockKind::Divider)));
}

#[test]
fn an_import_makes_a_page_with_its_pictures_on_disk() {
    let tmp = crate::vfs::TestDir::new("word-import");
    let (from, top) = (tmp.join("from"), tmp.join("library"));
    crate::vfs::create_dir_all(&from).unwrap();
    let file = from.join("Campanha de verão.xml");
    let blip = "<w:p><w:r><w:drawing><pic:pic><pic:blipFill><a:blip r:embed=\"rId2\"/></pic:blipFill></pic:pic></w:drawing></w:r></w:p>";
    crate::vfs::write(&file, word(&[p("", "Olá"), blip.into()].concat())).unwrap();
    let mut store = crate::store::Store::open_library(top.clone()).unwrap();
    let id = store.import(&file).unwrap();
    let doc = store.load(&id).unwrap();
    assert_eq!((doc.title.text.as_str(), doc.blocks[0].text.text.as_str(), doc.blocks.len()), ("Campanha de verão", "Olá", 2));
    let BlockKind::Image { src, .. } = &doc.blocks[1].kind else { panic!() };
    assert!(!src.starts_with("data:"));
    assert!(top.join(src).fs_is_file(), "{src}");
}
