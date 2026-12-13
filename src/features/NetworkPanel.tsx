import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { RefreshCw } from 'lucide-react';
import { useApp } from '../store/store';
import { useNet } from '../store/network';
import { newPin } from '../lib/looks';
import { NumberField, Toggle } from './ui';

function QR({ text, label }: { text: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(text, { margin: 1, width: 132, color: { dark: '#0b0c0f', light: '#ffffff' } })
      .then((url) => alive && setSrc(url))
      .catch(() => alive && setSrc(null));
    return () => {
      alive = false;
    };
  }, [text]);
  return (
    <figure className="qr">
      {src ? <img src={src} alt={`QR code for ${label}`} width={132} height={132} /> : <div className="qr-empty" />}
      <figcaption>{label}</figcaption>
    </figure>
  );
}

/** Settings → Network: serve outputs to other devices and switch the phone remote on. */
export function NetworkPanel() {
  const net = useNet();
  const settings = useApp((s) => s.doc.settings.network);
  const screens = useApp((s) => s.doc.screens);
  const { edit } = useApp.getState();
  const [address, setAddress] = useState<string | null>(null);

  if (net.mode === 'none') {
    return (
      <p className="hint">
        Network outputs need a server on this machine. Use the desktop app, or run <code>npm run serve</code> and open the
        operator screen from the address it prints. Tablets, a streaming computer and phones on the same network can then
        show any screen or act as a remote.
      </p>
    );
  }

  const host = address && net.addresses.includes(address) ? address : (net.addresses[0] ?? null);
  const base = host && net.port ? `http://${host}:${net.port}` : null;
  const stage = screens.find((s) => s.kind === 'stage');
  const total = Object.values(net.clients).reduce((a, b) => a + b, 0);

  return (
    <>
      {net.mode === 'desktop' && (
        <div className="form-grid">
          <Toggle
            label="Share outputs on the local network"
            checked={settings.enabled}
            onChange={(v) => edit((d) => void (d.settings.network.enabled = v))}
          />
          <NumberField
            label="Port"
            min={1024}
            max={65535}
            value={settings.port}
            onChange={(v) => edit((d) => void (d.settings.network.port = Math.min(65535, Math.max(1024, Math.round(v)))), 'net-port')}
          />
        </div>
      )}
      {net.error && <p className="hint error-text">Could not start the server: {net.error}</p>}

      {net.running && !base && (
        <p className="hint">The server is running, but this computer has no network address yet. Connect to Wi-Fi or Ethernet.</p>
      )}

      {net.running && base && (
        <>
          {net.addresses.length > 1 && (
            <label className="field net-address">
              <span>This computer has several addresses — use the one on the same network as your devices</span>
              <select value={host ?? ''} onChange={(e) => setAddress(e.target.value)}>
                {net.addresses.map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
            </label>
          )}
          <table className="net-urls">
            <tbody>
              {screens.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td><code className="token">{`${base}/${s.id}`}</code></td>
                  <td className="muted">{net.clients[s.id] ? `${net.clients[s.id]} connected` : ''}</td>
                </tr>
              ))}
              <tr>
                <td>Remote</td>
                <td><code className="token">{`${base}/remote`}</code></td>
                <td className="muted">{net.remotes ? `${net.remotes} connected` : ''}</td>
              </tr>
            </tbody>
          </table>
          <div className="qr-row">
            {stage && <QR text={`${base}/${stage.id}`} label={`${stage.name} display`} />}
            {settings.remote && <QR text={`${base}/remote`} label="Phone remote" />}
            <p className="hint">
              Open an address in any browser on the same network: a tablet as a stage display, or a browser source in
              streaming software (a screen with a transparent background keys straight over the camera).
              {total > 0 && <> <b>{total}</b> network output{total === 1 ? '' : 's'} connected now.</>}
            </p>
          </div>
        </>
      )}

      <div className="form-grid net-remote">
        <Toggle
          label="Allow the phone remote"
          checked={settings.remote}
          onChange={(v) => edit((d) => void (d.settings.network.remote = v))}
        />
        <label className="field">
          <span>Remote PIN</span>
          <div className="field-input">
            <input
              inputMode="numeric"
              aria-label="Remote PIN"
              value={settings.pin}
              onChange={(e) => edit((d) => void (d.settings.network.pin = e.target.value.replace(/\D/g, '').slice(0, 8)), 'net-pin')}
            />
            <button className="icon-btn" title="New random PIN" aria-label="New random PIN" onClick={() => edit((d) => void (d.settings.network.pin = newPin()))}>
              <RefreshCw size={14} />
            </button>
          </div>
        </label>
      </div>
      {settings.remote && settings.pin.length < 4 && <p className="hint error-text">The PIN needs at least 4 digits before the remote will accept it.</p>}
      <p className="hint">
        Outputs are view-only for anyone on your network. The remote can advance and clear slides, so it asks for the PIN.
      </p>
    </>
  );
}
