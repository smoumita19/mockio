import React, { useEffect, useState, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { api } from './api';
import { AppCtx } from './appState';
import type { LiveVoiceStatus } from '../shared/voice';
import type { AiStatus, Settings, WhisperStatus } from '../shared/types';
import { PROVIDER_SHORT } from '../shared/types';
import Home from './pages/Home';
import Room from './pages/Room';
import Review from './pages/Review';
import Progress from './pages/Progress';
import Notes from './pages/Notes';
import Teach from './pages/Teach';
import Study from './pages/Study';
import ProfilePage from './pages/Profile';
import SettingsPage from './pages/Settings';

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
  const [liveVoice, setLiveVoice] = useState<LiveVoiceStatus | null>(null);
  const refresh = useCallback(async () => {
    const s = await api.status();
    setAi(s.ai);
    setWhisper(s.whisper);
    setLiveVoice(s.liveVoice);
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
  else if (parts[0] === 'study') page = <Study id={parts[1]} />;
  else if (parts[0] === 'teach' && parts[1]) page = <Teach key={parts[1]} id={parts[1]} />;
  else if (parts[0] === 'notes') page = <Notes key={parts[1] || ''} folderId={parts[1]} tab={parts[2] === 'ask' || parts[2] === 'quiz' ? parts[2] : 'notes'} />;
  else if (parts[0] === 'profile' || parts[0] === 'stories') page = <ProfilePage tab={parts[0] === 'stories' || parts[1] === 'stories' ? 'stories' : 'resume'} />;
  else if (parts[0] === 'settings') page = <SettingsPage />;
  else page = <Home key={parts.join('/')} kind={parts[0] === 'practice' ? parts[1] : undefined} folderId={parts[2]} />;

  const nav = (path: string, label: string) => (
    <a href={`#${path}`} className={(path === '/' ? hash === '/' || hash.startsWith('/practice') : hash.startsWith(path) || (path === '/study' && hash.startsWith('/teach')) || (path === '/profile' && hash.startsWith('/stories'))) ? 'active' : ''}>
      {label}
    </a>
  );

  return (
    <AppCtx.Provider value={{ ai, whisper, liveVoice, settings, refresh }}>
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
          {nav('/study', 'Study Hub')}
          {nav('/notes', 'Notes')}
          {nav('/profile', 'My profile')}
          {nav('/progress', 'Progress')}
        </nav>
        <span className="spacer" />
        {ai && (
          <a href="#/settings" className={`badge status-pill ${ai.active === 'ai' ? 'good' : 'warn'}`} title={ai.detail}>
            {ai.active === 'ai' ? `${PROVIDER_SHORT[ai.provider]} connected` : 'Demo mode'}
          </a>
        )}
        <a href="#/settings" className={`icon-link ${hash.startsWith('/settings') ? 'active' : ''}`} aria-label="Settings" title="Settings">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.6" /><circle cx="8" cy="17" r="2.6" /></svg>
        </a>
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
