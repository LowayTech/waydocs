// Cria as 5 contas do Waydocs no Firebase Authentication (projeto waydocs-e4d1d).
//
// Cada conta nasce com uma senha aleatoria forte que ninguem conhece (nao e impressa nem salva):
// a pessoa define a propria senha no primeiro acesso, pelo link "Primeiro acesso / esqueci a senha"
// da tela de login, que manda o e-mail de redefinicao.
//
// Seguro de rodar varias vezes: quem ja existe e pulado.
//
// Uso (PowerShell):
//   cd scripts; npm install
//   $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\caminho\fora-do-repo\waydocs-chave.json"
//   node seed-users.mjs
import { randomBytes } from 'node:crypto';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const PROJECT_ID = 'waydocs-e4d1d';
const USERS = [
  { email: 'contact@loway.dev', displayName: 'admin' },
  { email: 'leonardo@loway.dev', displayName: 'leon' },
  { email: 'aghatangelo@loway.dev', displayName: 'agh' },
  { email: 'vinicius@loway.dev', displayName: 'vini' },
  { email: 'mikael@loway.dev', displayName: 'mikael' },
];

if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  console.error('Defina GOOGLE_APPLICATION_CREDENTIALS com o caminho da chave de servico (JSON), guardada fora do repositorio.');
  process.exit(1);
}

initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
const auth = getAuth();

const created = [], existing = [], failed = [];
for (const { email, displayName } of USERS) {
  try {
    await auth.getUserByEmail(email);
    existing.push(email);
    continue;
  } catch (e) {
    if (e.code !== 'auth/user-not-found') { failed.push([email, e.code || e.message]); continue; }
  }
  try {
    // 24 bytes aleatorios: a senha existe so nesta variavel, so para a conta poder ser criada.
    const password = randomBytes(24).toString('base64url');
    await auth.createUser({ email, password, displayName, emailVerified: false, disabled: false });
    created.push(email);
  } catch (e) {
    failed.push([email, e.code || e.message]);
  }
}

console.log(`Criadas (${created.length}):`, created.length ? created.join(', ') : '-');
console.log(`Ja existiam (${existing.length}):`, existing.length ? existing.join(', ') : '-');
if (failed.length) {
  console.log(`Falharam (${failed.length}):`);
  for (const [email, why] of failed) console.log(`  ${email}: ${why}`);
  process.exit(1);
}
