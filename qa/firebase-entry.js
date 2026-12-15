export {initializeApp} from 'firebase/app';
export {initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver, GoogleAuthProvider, onAuthStateChanged, onIdTokenChanged, getIdTokenResult, signInWithPopup, signOut, connectAuthEmulator, signInWithEmailAndPassword} from 'firebase/auth';
export {getFirestore, connectFirestoreEmulator, doc, getDoc, runTransaction, serverTimestamp} from 'firebase/firestore/lite';
