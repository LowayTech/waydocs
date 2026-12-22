// Waydocs: configuração do Firebase (projeto waydocs-e4d1d). Estes valores são públicos por desenho;
// quem protege os dados são as regras do Firestore (loway/firebase/firestore.rules) e o login.
export const firebaseConfig = {
  apiKey: "AIzaSyAOXhQAYVlLLbqi9muLu1d4Pw8YsR94kL4",
  authDomain: "waydocs-e4d1d.firebaseapp.com",
  projectId: "waydocs-e4d1d",
  storageBucket: "waydocs-e4d1d.firebasestorage.app",
  messagingSenderId: "574657351582",
  appId: "1:574657351582:web:197fbc02cacc8a5308d08f",
  // Realtime Database: o canal ao vivo dos cursores, ponteiros e de quem está online (loway-live.js; regras em
  // loway/firebase/database.rules.json). Sem o banco criado, o app usa o Firestore como antes.
  databaseURL: "https://waydocs-e4d1d-default-rtdb.firebaseio.com",
};
