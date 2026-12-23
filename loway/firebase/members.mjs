// Ferramentas de administracao do Waydocs (projeto waydocs-e4d1d), feitas para rodar na sua maquina.
// Nenhum e-mail fica neste arquivo: tudo vem do Firebase Authentication e da colecao `members` do Firestore.
//
//   node members.mjs bootstrap --admin <email>
//       Roda UMA vez. Cria o documento de acesso (members/<email>) de cada conta que ja existe no
//       Authentication: quem voce indicar em --admin vira administrador; as outras viram "editor", ativas.
//       Nao mexe em quem ja tem documento. Depois disso o admin gerencia tudo pelo app (aba Admin).
//
//   node members.mjs purge [--yes]
//       Apaga do Authentication as contas que NAO tem documento em `members` (por exemplo, quem o admin
//       removeu pelo app). Sem --yes so mostra o que apagaria. Nunca apaga um admin.
//
//   node members.mjs unverified
//       Lista os membros que ainda nao confirmaram o e-mail. As regras do Firestore nao os deixam entrar: rode antes de
//       publica-las. Cada um confirma definindo a senha pelo link do e-mail (aba Admin > Enviar e-mail de senha).
//
// Uso (PowerShell):
//   cd loway/firebase; npm install
//   $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\caminho\fora-do-repo\waydocs-chave.json"
//   node members.mjs bootstrap --admin voce@exemplo.com
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const PROJECT_ID = 'waydocs-e4d1d';
const [cmd, ...rest] = process.argv.slice(2);
const flag = (n) => { const i = rest.indexOf(n); return i < 0 ? null : (rest[i + 1] ?? true); };

if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  console.error('Defina GOOGLE_APPLICATION_CREDENTIALS com o caminho da chave de servico (JSON), guardada fora do repositorio.');
  process.exit(1);
}
initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
const auth = getAuth(), db = getFirestore();

async function allUsers() {
  const out = []; let token;
  do { const r = await auth.listUsers(1000, token); out.push(...r.users); token = r.pageToken; } while (token);
  return out.filter((u) => u.email);
}

if (cmd === 'bootstrap') {
  const admin = String(flag('--admin') || '').trim().toLowerCase();
  if (!admin || admin === 'true') { console.error('Informe o e-mail do administrador: node members.mjs bootstrap --admin <email>'); process.exit(1); }
  const users = await allUsers();
  if (!users.some((u) => u.email.toLowerCase() === admin)) { console.error(`${admin} nao existe no Authentication. Crie a conta dele primeiro.`); process.exit(1); }
  const made = [], kept = [];
  for (const u of users) {
    const email = u.email.toLowerCase(), ref = db.collection('members').doc(email);
    if ((await ref.get()).exists) { kept.push(email); continue; }
    await ref.set({ name: u.displayName || email.split('@')[0], email, role: email === admin ? 'admin' : 'editor', active: true, createdBy: 'bootstrap', createdAt: FieldValue.serverTimestamp() });
    made.push(`${email}${email === admin ? ' (admin)' : ''}`);
  }
  console.log(`Criados (${made.length}):`, made.join(', ') || '-');
  console.log(`Ja tinham acesso (${kept.length}):`, kept.join(', ') || '-');
} else if (cmd === 'purge') {
  const yes = rest.includes('--yes');
  const members = new Map((await db.collection('members').get()).docs.map((d) => [d.id, d.data()]));
  const gone = (await allUsers()).filter((u) => !members.has(u.email.toLowerCase()));
  if (!gone.length) { console.log('Nada para apagar: toda conta tem documento em members.'); }
  for (const u of gone) {
    if (!yes) { console.log('apagaria:', u.email); continue; }
    await auth.deleteUser(u.uid); console.log('apagada:', u.email);
  }
  if (gone.length && !yes) console.log('\nNada foi apagado. Rode de novo com --yes para apagar.');
} else if (cmd === 'unverified') {
  const users = new Map((await allUsers()).map((u) => [u.email.toLowerCase(), u]));
  const left = (await db.collection('members').get()).docs.filter((d) => d.data().active === true && !users.get(d.id)?.emailVerified);
  for (const d of left) console.log(`${d.id} (${d.data().role})${users.has(d.id) ? '' : ' sem conta no Authentication'}`);
  console.log(left.length ? `\n${left.length} sem e-mail confirmado.` : 'Todos os membros ativos confirmaram o e-mail.');
} else {
  console.error('Uso: node members.mjs bootstrap --admin <email>  |  node members.mjs purge [--yes]  |  node members.mjs unverified');
  process.exit(1);
}
