import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  browserLocalPersistence,
  setPersistence,
} from 'firebase/auth';
import { getDatabase } from 'firebase/database';

const firebaseConfig = {
  apiKey: 'AIzaSyCWsbU-0v9cbkkHgKRMzyX40qJg0Yijxco',
  authDomain: 'dawnload-e6df8.firebaseapp.com',
  databaseURL: 'https://dawnload-e6df8-default-rtdb.firebaseio.com',
  projectId: 'dawnload-e6df8',
  storageBucket: 'dawnload-e6df8.firebasestorage.app',
  messagingSenderId: '20516313981',
  appId: '1:20516313981:web:ce8b09109c41d6f06aca14',
  measurementId: 'G-W27EKKDZTD',
};

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Ensure Firebase Auth keeps the user signed in persistently across browser & server restarts
export const authPersistenceReady = setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn('Auth persistence setup notice:', err);
});

export const rtdb = getDatabase(app, firebaseConfig.databaseURL);
