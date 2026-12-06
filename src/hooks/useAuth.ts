import { useEffect, useMemo, useState } from "react";
import { onIdTokenChanged } from "firebase/auth";
import { browserAuth } from "@/lib/firebase/browser";
import type { User } from "firebase/auth";
export function useAuth() {
  const [firebaseUser, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => onIdTokenChanged(browserAuth(), u => { setUser(u); setReady(true); }), []);
  const user = useMemo(() => firebaseUser ? { id: firebaseUser.uid, email: firebaseUser.email } : null, [firebaseUser]);
  return { user, ready };
}
