// Waydocs: the library's files as they come from Firestore (collection "files"), reading each one as few times as
// possible: every document an opening brings is one of the day's 50 thousand reads, and after half an hour away
// Firestore reads a whole collection again, the deleted files' marks too.
// The first time in a browser reads them all, and Firestore's own cache keeps them (loway.js lets it grow). From then
// on they come from there, and only what changed since the last answer of the server is asked for. That point is kept
// apart, and not taken from the newest file here: one written here, or got on its own, may be newer than others'
// changes that never came. A count (one read per thousand) tells whether the two still agree; if not, or without a
// point, everything is read again.
const POINT = "waydocs.files.point", SLACK = 10 * 60 * 1000;
// a date days ahead is not one the server gave: as the point, it would hide every change until then
const real = (ms) => (ms > Date.now() + 2 * 86_400_000 ? 0 : ms);

/// `take(changes, fromCache)`: the documents that came, as Firestore's docChanges(). `ready`: the library can open.
export async function follow({ fs, db, take, ready, fail, store = localStorage, wait = 3000 }) {
  const all = fs.collection(db, "files");
  const mark = (ms) => { try { ms ? store.setItem(POINT, String(ms)) : store.removeItem(POINT); } catch {} };
  let kept = null, off = null, point = 0, seen = 0;
  try { point = real(Number(store.getItem(POINT)) || 0); if (point) kept = await fs.getDocsFromCache(all); } catch (e) { console.warn("waydocs: arquivos guardados", e); }
  // an answer of the server holds every change up to the newest one in it: the next opening asks from there.
  // The ones still on their way out have no time yet.
  const came = (s) => {
    const list = s.docChanges();
    for (const { doc } of list) if (!doc.metadata.hasPendingWrites) seen = Math.max(seen, real(doc.data().ts?.toMillis?.() ?? 0));
    take(list);
    if (!s.metadata.fromCache && seen > point) mark(point = seen);
  };
  const whole = () => {
    mark(point = 0);
    off = fs.onSnapshot(all, { includeMetadataChanges: true }, (s) => { came(s); ready(); }, fail);
  };
  if (!kept?.docs.length) return whole();
  take(kept.docs.map((doc) => ({ type: "added", doc }))); ready();

  const agree = async () => {
    const [there, here] = await Promise.all([fs.getCountFromServer(all), fs.getDocsFromCache(all)]);
    return there.data().count === here.size;
  };
  let asked = false;
  const check = async () => {
    try {
      if (await agree()) return;
      // a file may have come in between the two
      await new Promise((r) => setTimeout(r, wait));
      if (await agree()) return;
    } catch (e) { return console.warn("waydocs: conferência dos arquivos", e); }
    off(); whole();
  };
  // a little before the point: writes made at about the same time may show up out of order
  off = fs.onSnapshot(fs.query(all, fs.where("ts", ">", fs.Timestamp.fromMillis(point - SLACK))), { includeMetadataChanges: true }, (s) => {
    came(s);
    if (!asked && !s.metadata.fromCache) { asked = true; check(); }
  }, fail);
}
