import { useEffect, useState } from 'react';
import { api, type Preset } from '../api';
import { useApp } from '../appState';
import type { KeyedProvider, ProviderId } from '../../shared/types';
import { PROVIDER_LABELS } from '../../shared/types';

const ORDER: ProviderId[] = ['claude-cli', 'gemini', 'openai', 'anthropic'];

const BLURB: Record<ProviderId, string> = {
  'claude-cli': 'Uses your Claude Code login. Needs a paid Claude plan (Pro or Max); each call counts toward its usage limits.',
  gemini: 'Free tier available (rate-limited). Web search via Google Search. Google may use free-tier prompts to improve its products, so your answers and background notes would be sent there.',
  openai: 'Free hosted services (Groq, Cerebras, OpenRouter, GitHub Models, Mistral, Hugging Face, NVIDIA) or a model on your own computer (Ollama, LM Studio). Each service keeps its own key. No web search, so fresh questions are written from your JD or the model’s own knowledge.',
  anthropic: 'Pay per use with an API key from console.anthropic.com. No subscription needed.',
};

const KEY_LINK: Partial<Record<ProviderId, [string, string]>> = {
  gemini: ['https://aistudio.google.com/apikey', 'Get a free key in Google AI Studio'],
  anthropic: ['https://console.anthropic.com/settings/keys', 'Create a key in the Anthropic Console'],
};

export default function AiProviderSettings({ onSaved }: { onSaved: (msg: string) => void }) {
  const { ai, settings, refresh } = useApp();
  const [provider, setProvider] = useState<ProviderId>('claude-cli');
  const [key, setKey] = useState('');
  const [model, setModel] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [models, setModels] = useState<{ id: string; label?: string }[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api.presets().then(setPresets).catch(() => {});
  }, []);
  useEffect(() => {
    if (!settings) return;
    setProvider(settings.provider || 'claude-cli');
    setBaseUrl(settings.openaiBaseUrl || '');
  }, [settings?.provider, settings?.openaiBaseUrl]);
  // Model field follows the selected provider.
  useEffect(() => {
    if (!settings) return;
    setModel(provider === 'claude-cli' ? settings.model : settings.providerModels?.[provider] || '');
    setKey('');
    setResult(null);
    setModels([]);
    if (provider === 'claude-cli' || provider === 'anthropic') api.models(provider).then(setModels).catch(() => {});
  }, [provider, settings?.providerModels, settings?.model]);

  if (!ai || !settings) return null;
  const keyed = provider !== 'claude-cli' ? (provider as KeyedProvider) : null;
  const slotFor = (url: string) => {
    try {
      return `openai@${new URL(url).host}`;
    } catch {
      return '';
    }
  };
  // OpenAI-compatible keys are saved per service, so look up the one for the URL being edited.
  const savedKey = keyed === 'openai' ? settings.apiKeysSet?.[slotFor(baseUrl)] || (baseUrl === settings.openaiBaseUrl ? settings.apiKeysSet?.openai : undefined) : keyed ? settings.apiKeysSet?.[keyed] : undefined;
  const preset = presets.find((p) => p.baseUrl === baseUrl.trim().replace(/\/+$/, ''));

  const save = async () => {
    setBusy('save');
    setResult(null);
    try {
      await api.saveSettings({
        provider,
        ...(provider === 'claude-cli' ? { model } : { providerModels: { [provider]: model.trim() } }),
        ...(provider === 'openai' ? { openaiBaseUrl: baseUrl.trim() } : {}),
        ...(keyed && key.trim() ? { apiKeys: { [keyed]: key.trim() } } : {}),
      });
      setKey('');
      await refresh();
      onSaved('Saved');
    } catch (e: any) {
      setResult({ ok: false, text: e.message });
    } finally {
      setBusy('');
    }
  };

  const removeKey = async () => {
    if (!keyed) return;
    await api.saveSettings({ apiKeys: { [keyed]: '' }, ...(keyed === 'openai' ? { openaiBaseUrl: baseUrl.trim() } : {}) });
    await refresh();
    onSaved('Key removed');
  };

  const loadModels = async () => {
    setBusy('models');
    setResult(null);
    try {
      // Save first so the server lists models with the key and URL just typed.
      await save();
      const list = await api.models(provider);
      setModels(list);
      if (!list.length) setResult({ ok: false, text: 'The provider returned no models.' });
    } catch (e: any) {
      setResult({ ok: false, text: e.message });
    } finally {
      setBusy('');
    }
  };

  const test = async () => {
    setBusy('test');
    setResult(null);
    try {
      const r = await api.testAi();
      setResult({ ok: true, text: `Connected to ${r.model ?? r.provider} in ${(r.ms / 1000).toFixed(1)}s — “${r.msg}”` });
    } catch (e: any) {
      setResult({ ok: false, text: e.message });
    } finally {
      setBusy('');
    }
  };

  const dirty =
    provider !== (settings.provider || 'claude-cli') ||
    !!key.trim() ||
    (provider === 'claude-cli' ? model !== settings.model : model.trim() !== (settings.providerModels?.[provider] || '')) ||
    (provider === 'openai' && baseUrl.trim() !== (settings.openaiBaseUrl || ''));

  return (
    <div className="card">
      <h2>AI provider</h2>
      <div className={`notice ${ai.active === 'ai' ? 'good' : 'warn'}`} style={{ marginBottom: '0.8rem' }}>
        <strong>{ai.active === 'ai' ? 'AI is active.' : 'Demo mode is active.'}</strong> {ai.detail}
        {ai.active === 'ai' && !ai.webSearch && ' Web search is not available with this provider.'}
      </div>

      <div className="choice" role="radiogroup" aria-label="AI provider">
        {ORDER.map((p) => (
          <button key={p} role="radio" aria-checked={provider === p} className={provider === p ? 'on' : ''} onClick={() => setProvider(p)}>
            <strong>{PROVIDER_LABELS[p]}</strong>
            <small className="muted">{p === 'gemini' ? 'Free tier' : p === 'openai' ? 'Free tiers or local' : p === 'anthropic' ? 'Pay per use' : 'Paid Claude plan'}</small>
          </button>
        ))}
      </div>
      <p className="muted" style={{ margin: '0.6rem 0 0.8rem' }}>{BLURB[provider]}</p>

      {provider === 'openai' && (
        <div className="field">
          <label>Service</label>
          <div className="preset-grid">
            {presets.map((p) => (
              <button
                key={p.id}
                className={preset?.id === p.id ? 'on' : ''}
                onClick={() => {
                  setBaseUrl(p.baseUrl);
                  if (p.baseUrl !== settings.openaiBaseUrl) setModel('');
                  setModels([]);
                }}
              >
                <span className="row" style={{ gap: 6 }}>
                  <strong>{p.label}</strong>
                  {!p.local && settings.apiKeysSet?.[slotFor(p.baseUrl)] && <span className="badge good">key saved</span>}
                </span>
                <small className="muted">{p.free}</small>
              </button>
            ))}
          </div>
          <label htmlFor="baseurl" style={{ marginTop: 8 }}>Base URL</label>
          <input id="baseurl" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.groq.com/openai/v1" />
          {preset && (
            <small className="muted" style={{ display: 'block', marginTop: 4 }}>
              {preset.note && <>{preset.note} </>}
              <a href={preset.keyUrl} target="_blank" rel="noreferrer noopener">{preset.local ? `Install ${preset.label.replace(' (local)', '')}` : `Get a ${preset.label} key`}</a>
            </small>
          )}
        </div>
      )}

      {keyed && (
        <div className="field">
          <label htmlFor="apikey">API key {provider === 'openai' && (preset?.local ? <span className="muted">(not needed for a local model)</span> : preset && <span className="muted">for {preset.label}</span>)}</label>
          <div className="row">
            <input
              id="apikey"
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={savedKey ? `Saved (${savedKey}) — type to replace` : 'Paste your key'}
              style={{ flex: 1, minWidth: 240, width: 'auto' }}
            />
            {savedKey && savedKey !== 'from environment' && <button className="small ghost danger" onClick={removeKey}>Remove key</button>}
          </div>
          <small className="muted">
            Stored only in <code>data/db.json</code> on this machine (git-ignored), never shown again or included in exports.
            {KEY_LINK[provider] && (
              <>
                {' '}
                <a href={KEY_LINK[provider]![0]} target="_blank" rel="noreferrer noopener">{KEY_LINK[provider]![1]}</a>
              </>
            )}
          </small>
        </div>
      )}

      <div className="field">
        <label htmlFor="aimodel">Model</label>
        <div className="row">
          {provider === 'claude-cli' || provider === 'anthropic' ? (
            <select id="aimodel" value={model || models[0]?.id || ''} onChange={(e) => setModel(e.target.value)} style={{ width: 'auto', minWidth: 280 }}>
              {models.map((m) => <option key={m.id} value={m.id}>{m.label || m.id}</option>)}
            </select>
          ) : (
            <>
              <input id="aimodel" list="model-list" value={model} onChange={(e) => setModel(e.target.value)} placeholder={provider === 'gemini' ? 'gemini-2.5-flash' : 'Pick from the list'} style={{ flex: 1, minWidth: 240, width: 'auto' }} />
              <datalist id="model-list">{models.map((m) => <option key={m.id} value={m.id} />)}</datalist>
              <button className="small" disabled={!!busy} onClick={loadModels}>{busy === 'models' ? 'Loading…' : 'Load available models'}</button>
            </>
          )}
        </div>
        {provider === 'anthropic' && (
          <small className="muted">If Claude declines a request, it is automatically retried on a fallback model.</small>
        )}
      </div>

      <div className="row">
        <button className="primary" disabled={!!busy || !dirty} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
        <button disabled={!!busy || dirty || !ai.available} onClick={test} title={dirty ? 'Save first' : ''}>{busy === 'test' ? 'Testing…' : 'Test connection'}</button>
        {result && <small style={{ color: result.ok ? 'var(--good)' : 'var(--bad)' }}>{result.text}</small>}
      </div>

      <label className="row" style={{ marginTop: '0.9rem', fontWeight: 500 }}>
        <input
          type="checkbox"
          checked={settings.forceDemo}
          onChange={async (e) => {
            await api.saveSettings({ forceDemo: e.target.checked });
            await refresh();
            onSaved('Saved');
          }}
        />
        Force demo mode (no AI usage)
      </label>
    </div>
  );
}
