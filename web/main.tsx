import React, { useEffect, useState, createContext, useContext, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { api } from './api';
import type { AiStatus, Settings, WhisperStatus } from '../shared/types';
import { PROVIDER_SHORT } from '../shared/types';
import Home from './pages/Home';
import Room from './pages/Room';
import Review from './pages/Review';
import Progress from './pages/Progress';
import Notes from './pages/Notes';
import ProfilePage from './pages/Profile';
import Stories from './pages/Stories';
import SettingsPage from './pages/Settings';

interface AppState {
  ai: AiStatus | null;
  whisper: WhisperStatus | null;
  settings: Settings | null;
  refresh: () => Promise<void>;
}
export const AppCtx = createContext<AppState>({ ai: null, whisper: null, settings: null, refresh: async () => {} });
export const useApp = () => useContext(AppCtx);

function useHash() {
  const [hash, setHash] = useState(window.location.hash.slice(1) || '/');
  useEffect(() => {
    const f = () => setHash(window.location.hash.slice(1) || '/');
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return hash;
}

function App() {
  const hash = useHash();
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [whisper, setWhisper] = useState<WhisperStatus | null>(null);
  const refresh = useCallback(async () => {
    const s = await api.status();
    setAi(s.ai);
    setWhisper(s.whisper);
    setSettings(s.settings);
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const parts = hash.split('/').filter(Boolean);
  let page: React.ReactNode;
  if (parts[0] === 'session' && parts[1]) page = <Room key={parts[1]} id={parts[1]} />;
  else if (parts[0] === 'review' && parts[1]) page = <Review key={parts[1]} id={parts[1]} />;
  else if (parts[0] === 'progress') page = <Progress key={parts[1] || ''} tab={parts[1] === 'trends' ? 'trends' : 'review'} />;
  else if (parts[0] === 'notes') page = <Notes key={parts[1] || ''} folderId={parts[1]} tab={parts[2] === 'ask' || parts[2] === 'quiz' ? parts[2] : 'notes'} />;
  else if (parts[0] === 'profile') page = <ProfilePage />;
  else if (parts[0] === 'stories') page = <Stories />;
  else if (parts[0] === 'settings') page = <SettingsPage />;
  else page = <Home />;

  const nav = (path: string, label: string) => (
    <a href={`#${path}`} className={(path === '/' ? hash === '/' : hash.startsWith(path)) ? 'active' : ''}>
      {label}
    </a>
  );

  return (
    <AppCtx.Provider value={{ ai, whisper, settings, refresh }}>
      <header className="topbar">
        <a className="brand" href="#/" aria-label="Mockio home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M5 18V7l7 6 7-6v11" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <span className="brand-name">Mockio</span>
          <span className="brand-tag">mock interviews</span>
        </a>
        <nav className="nav">
          {nav('/', 'Practice')}
          {nav('/progress', 'My Progress')}
          {nav('/notes', 'Notes')}
          {nav('/profile', 'My profile')}
          {nav('/stories', 'Story bank')}
          {nav('/settings', 'Settings')}
        </nav>
        <span className="spacer" />
        {ai && (
          <a href="#/settings" className={`badge status-pill ${ai.active === 'ai' ? 'good' : 'warn'}`} title={ai.detail}>
            {ai.active === 'ai' ? `${PROVIDER_SHORT[ai.provider]} connected` : 'Demo mode'}
          </a>
        )}
      </header>
      {ai && ai.active === 'demo' && (
        <div className="demo-banner">
          Demo mode is active: seeded questions, rule-based follow-ups and keyword-rubric grading. {ai.detail}
        </div>
      )}
      {page}
    </AppCtx.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
