// Waydocs: the library's files as they come from Firestore (collection "files"), reading each one as few times as
// possible: every document an opening brings is one of the day's 50 thousand reads, and after half an hour away
// Firestore reads a whole collection again, the deleted files' marks too.
// The first time in a browser reads them all, and Firestore's own cache keeps them (loway.js lets it grow). From then
// on they come from there, and only what changed since the newest one is asked for. A count (one read per thousand)
// tells whether the two still agree; if not, everything is read again.
const DONE = "waydocs.files.kept", SLACK = 10 * 60 * 1000;

/// `take(changes, fromCache)`: the documents that came, as Firestore's docChanges(). `ready`: the library can open.
export async function follow({ fs, db, take, ready, fail, store = localStorage, wait = 3000 }) {
  const all = fs.collection(db, "files");
  const mark = (on) => { try { on ? store.setItem(DONE, "1") : store.removeItem(DONE); } catch {} };
  let kept = null, off = null;
  try { if (store.getItem(DONE) === "1") kept = await fs.getDocsFromCache(all); } catch (e) { console.warn("waydocs: arquivos guardados", e); }
  // the server's time of the newest one here; the ones still on their way out have none yet
  const newest = Math.max(0, ...(kept?.docs ?? []).map((d) => d.metadata.hasPendingWrites ? 0 : d.data().ts?.toMillis?.() ?? 0));
  const whole = () => {
    mark(false);
    off = fs.onSnapshot(all, { includeMetadataChanges: true }, (s) => { take(s.docChanges()); ready(); if (!s.metadata.fromCache) mark(true); }, fail);
  };
  if (!newest) return whole();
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
  // a little before the newest: writes made at about the same time may show up out of order
  off = fs.onSnapshot(fs.query(all, fs.where("ts", ">", fs.Timestamp.fromMillis(newest - SLACK))), { includeMetadataChanges: true }, (s) => {
    take(s.docChanges());
    if (!asked && !s.metadata.fromCache) { asked = true; check(); }
  }, fail);
}
