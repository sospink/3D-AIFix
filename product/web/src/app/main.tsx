import {createRoot} from 'react-dom/client';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ProductHome } from '../features/home/ProductHome';
import { entryMode } from './entryMode';
import { APPLICATION_NAVIGATION, createNavigationHistory } from './navigationHistory';
import '../index.css';
import '../components/KinNav.css';

const ProductionApp = lazy(() => import('../features/production/ProductionApp'));
function ApplicationEntry() {
  const [navigation] = useState(() => createNavigationHistory(window));
  const [mode, setMode] = useState(() => entryMode(window.location.search));
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [loginTarget, setLoginTarget] = useState<string | null>(null);
  const loginTargetRef = useRef<string | null>(null);
  const onAuthenticatedChange = useCallback((value: boolean) => {
    setAuthenticated(value);
    const target = loginTargetRef.current;
    if (value && target) {
      loginTargetRef.current = null;
      setLoginTarget(null);
      navigation.push(target);
    }
  }, [navigation]);
  useEffect(() => {
    const stopHistoryGuard = navigation.listen();
    const restore = () => { setMode(entryMode(window.location.search)); loginTargetRef.current = null; setLoginTarget(null); };
    window.addEventListener('popstate', restore);
    window.addEventListener(APPLICATION_NAVIGATION, restore);
    return () => { stopHistoryGuard(); window.removeEventListener('popstate', restore); window.removeEventListener(APPLICATION_NAVIGATION, restore); };
  }, [navigation]);
  return <>
    {(mode === 'home' || authenticated === false) && <ProductHome onNavigate={target => { loginTargetRef.current = target; setLoginTarget(target); }} />}
    <Suspense fallback={mode === 'production' ? <div className="grid min-h-dvh place-items-center bg-background text-text-secondary" role="status">正在载入工作区…</div> : null}>
      {mode === 'production' || loginTarget ? <ProductionApp
        navigation={navigation}
        initialSearch={loginTarget ? new URL(loginTarget, window.location.origin).search : undefined}
        onDismissLogin={loginTarget ? () => { loginTargetRef.current = null; setLoginTarget(null); } : undefined}
        onAuthenticatedChange={onAuthenticatedChange} /> : null}
    </Suspense>
  </>;
}
createRoot(document.getElementById('root')!).render(<ApplicationEntry />);
