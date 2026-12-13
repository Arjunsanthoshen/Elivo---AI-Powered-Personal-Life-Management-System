import { createContext, type PropsWithChildren, useContext, useState } from 'react';

type Session = {
  signedIn: boolean;
  signIn: (username: string, password: string) => Promise<boolean>;
  signOut: () => void;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: PropsWithChildren) {
  const [signedIn, setSignedIn] = useState(false);

  // Temporary local credentials. The session lasts only until logout or reload.
  async function signIn(username: string, password: string) {
    if (username !== 'demo' || password !== '123') return false;
    setSignedIn(true);
    return true;
  }

  function signOut() {
    setSignedIn(false);
  }

  return (
    <SessionContext.Provider value={{ signedIn, signIn, signOut }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession requires a SessionProvider');
  return session;
}
