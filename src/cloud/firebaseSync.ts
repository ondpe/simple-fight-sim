import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, getFirestore, serverTimestamp, setDoc } from 'firebase/firestore';
import { normalizePilotProfile, type PilotProfile } from '../mission/missionManager';

const firebaseConfig = {
  apiKey: 'AIzaSyBr5YR-sizeDINadwAirTaW-4P_RKDLM5w',
  authDomain: 'simple-fight-sim.firebaseapp.com',
  projectId: 'simple-fight-sim',
  storageBucket: 'simple-fight-sim.firebasestorage.app',
  messagingSenderId: '680869700748',
  appId: '1:680869700748:web:0a47f95ff30829ff3387a9',
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export interface CloudUser {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string | null;
}

function toCloudUser(u: User | null): CloudUser | null {
  if (!u) return null;
  return {
    uid: u.uid,
    displayName: u.displayName || u.email || 'Pilot',
    email: u.email || '',
    photoURL: u.photoURL || null,
  };
}

export function subscribeCloudAuth(cb: (user: CloudUser | null) => void): () => void {
  return onAuthStateChanged(auth, (u) => {
    cb(toCloudUser(u));
  });
}

export async function signInWithGoogle(): Promise<CloudUser | null> {
  const res = await signInWithPopup(auth, googleProvider);
  return toCloudUser(res.user);
}

export async function signOutGoogle(): Promise<void> {
  await signOut(auth);
}

export async function loadCloudProfile(uid: string): Promise<PilotProfile | null> {
  try {
    const ref = doc(db, 'pilots', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data() as Partial<PilotProfile>;
    return normalizePilotProfile(data);
  } catch (err) {
    console.warn('[CloudSync] Failed to load profile:', err);
    return null;
  }
}

export async function saveCloudProfile(uid: string, profile: PilotProfile): Promise<boolean> {
  try {
    const ref = doc(db, 'pilots', uid);
    // Strip undefined fields before writing to Firestore
    const payload: Record<string, unknown> = {
      callsign: profile.callsign,
      careerScore: profile.careerScore,
      sorties: profile.sorties,
      groundKills: profile.groundKills,
      airKills: profile.airKills,
      medals: profile.medals,
      captures: profile.captures,
      theaterDestroyed: profile.theaterDestroyed ?? {},
      theaterCleared: profile.theaterCleared ?? [],
      theaterClocks: profile.theaterClocks ?? {},
      favoritePylons: profile.favoritePylons ?? {},
      pendingMission: profile.pendingMission ? JSON.parse(JSON.stringify(profile.pendingMission)) : null,
      savedSortie: profile.savedSortie ? JSON.parse(JSON.stringify(profile.savedSortie)) : null,
      updatedAt: serverTimestamp(),
    };
    if (profile.preferredAircraftId) {
      payload.preferredAircraftId = profile.preferredAircraftId;
    }
    if (profile.lastTheaterId) {
      payload.lastTheaterId = profile.lastTheaterId;
    }
    await setDoc(ref, payload, { merge: true });
    return true;
  } catch (err) {
    console.warn('[CloudSync] Failed to save profile:', err);
    return false;
  }
}
