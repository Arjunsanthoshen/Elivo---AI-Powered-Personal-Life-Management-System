import { createContext, useContext, useState, type PropsWithChildren } from 'react';
import { initialFiles, type VaultFile } from './data';

const VaultContext = createContext<{ files: VaultFile[]; add: (file: VaultFile) => void } | null>(null);

export function VaultProvider({ children }: PropsWithChildren) {
  const [files, setFiles] = useState(initialFiles);
  function add(file: VaultFile) {
    setFiles((current) => [{ ...file, id: `upload-${current.length}` }, ...current]);
  }
  return <VaultContext.Provider value={{ files, add }}>{children}</VaultContext.Provider>;
}

export function useVault() {
  const vault = useContext(VaultContext);
  if (!vault) throw new Error('Missing VaultProvider');
  return vault;
}
