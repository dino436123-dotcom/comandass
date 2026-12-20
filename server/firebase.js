import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import projeto from "./project.json" with { type: "json" };

let banco;

// A chave da conta de serviço fica só na variável FIREBASE_SERVICE_ACCOUNT da Vercel.
// Com FIRESTORE_EMULATOR_HOST definido (testes), o SDK usa o emulador sem chave.
export function firestore() {
  if (banco) return banco;
  const app = getApps()[0] ?? (() => {
    const chave = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (chave) return initializeApp({credential:cert(JSON.parse(chave)), projectId:projeto.projectId});
    if (process.env.FIRESTORE_EMULATOR_HOST) return initializeApp({projectId:process.env.GCLOUD_PROJECT || projeto.projectId});
    throw new Error("FIREBASE_SERVICE_ACCOUNT ausente.");
  })();
  banco = getFirestore(app);
  banco.settings({ignoreUndefinedProperties:true});
  return banco;
}
