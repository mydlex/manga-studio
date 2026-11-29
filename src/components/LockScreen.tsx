import React, { useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import * as api from '../utils/api';

interface LockScreenProps {
  onUnlocked: () => void;
}

export const LockScreen: React.FC<LockScreenProps> = ({ onUnlocked }) => {
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.loginWithPassword(password);
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lock-screen">
      <form className="lock-card" onSubmit={handleSubmit}>
        <div className="lock-icon-wrap">
          <Lock size={24} />
        </div>
        <h2>Manga Studio</h2>
        <p className="lock-sub">
          Enter your password to unlock your projects. Your browser will stay signed in for 30 days.
        </p>

        <div className="lock-input-wrap">
          <input
            type={showPw ? 'text' : 'password'}
            className="input-full"
            placeholder="Password..."
            autoFocus
            value={password}
            disabled={busy}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            className="icon-btn lock-eye-btn"
            onClick={() => setShowPw((v) => !v)}
            title={showPw ? 'Hide password' : 'Show password'}
          >
            {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}

        <button
          type="submit"
          className="btn-primary full-width"
          style={{ marginTop: 12, padding: '9px 12px' }}
          disabled={busy || !password}
        >
          {busy ? 'Unlocking...' : 'Unlock Studio'}
        </button>
      </form>
    </div>
  );
};
