import { createContext, useCallback, useContext, useRef } from "react";

type NavigationGuardFn = (proceed: () => void) => void;

interface UnsavedChangesContextValue {
  registerGuard: (guard: NavigationGuardFn | null) => void;
  guardNavigation: (proceed: () => void) => void;
}

const UnsavedChangesContext = createContext<UnsavedChangesContextValue>({
  registerGuard: () => {},
  guardNavigation: (proceed) => proceed(),
});

export function UnsavedChangesProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const guardRef = useRef<NavigationGuardFn | null>(null);

  const registerGuard = useCallback((guard: NavigationGuardFn | null) => {
    guardRef.current = guard;
  }, []);

  const guardNavigation = useCallback((proceed: () => void) => {
    if (guardRef.current) {
      guardRef.current(proceed);
    } else {
      proceed();
    }
  }, []);

  return (
    <UnsavedChangesContext.Provider value={{ registerGuard, guardNavigation }}>
      {children}
    </UnsavedChangesContext.Provider>
  );
}

export function useUnsavedNavigationGuard() {
  return useContext(UnsavedChangesContext);
}
