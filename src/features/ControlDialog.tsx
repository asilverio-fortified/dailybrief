import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { ControlCommand, MidiBinding } from '../types';
import { useApp } from '../store/store';
import { useNet } from '../store/network';
import { learnMidi, midiSupported, sameTrigger, stopLearning, triggerLabel, useMidi } from '../store/midi';
import { ACTION_LAYERS, LAYER_LABELS } from '../lib/actions';
import { uid } from '../lib/util';
import { Modal, Toggle } from './ui';

/** The commands a controller button can be given, as select options. */
function useCommandOptions(): { value: string; label: string; command: ControlCommand }[] {
  const macros = useApp((s) => s.doc.macros);
  const scenes = useApp((s) => s.doc.scenes);
  const list: { label: string; command: ControlCommand }[] = [
    { label: 'Next slide', command: { name: 'next' } },
    { label: 'Previous slide', command: { name: 'prev' } },
    ...ACTION_LAYERS.map((layer) => ({ label: `Clear ${LAYER_LABELS[layer].toLowerCase()}`, command: { name: 'clear' as const, layer } })),
    ...macros.map((m) => ({ label: `Macro: ${m.name}`, command: { name: 'macro' as const, macro: m.id } })),
    ...scenes.map((sc) => ({ label: `Scene: ${sc.name}`, command: { name: 'scene' as const, scene: sc.id } })),
  ];
  return list.map((o) => ({ ...o, value: JSON.stringify(o.command) }));
}

function MidiSection() {
  const midi = useApp((s) => s.doc.settings.midi);
  const state = useMidi();
  const options = useCommandOptions();
  const { edit } = useApp.getState();
  const [note, setNote] = useState<string | null>(null);

  // Stop waiting for a press when the dialog closes.
  useEffect(() => stopLearning, []);

  const learn = () => {
    setNote(null);
    learnMidi((event) => {
      const trigger = { kind: event.kind, channel: event.channel, number: event.number };
      if (useApp.getState().doc.settings.midi.bindings.some((b) => sameTrigger(b.trigger, trigger))) {
        setNote(`${triggerLabel(trigger)} is already in the list.`);
        return;
      }
      edit((d) => void d.settings.midi.bindings.push({ id: uid(), trigger, command: { name: 'next' } }));
    });
  };
  const patch = (id: string, p: Partial<MidiBinding>) =>
    edit((d) => void Object.assign(d.settings.midi.bindings.find((b) => b.id === id)!, p));

  const status =
    state.status === 'unsupported' ? 'This browser has no MIDI. Use the desktop app, or Chrome or Edge.'
    : state.status === 'denied' ? 'MIDI access was not allowed. Allow it for this app, then switch this off and on again.'
    : state.status === 'failed' ? 'MIDI could not be started on this computer. Check that its MIDI or audio system is running, then switch this off and on again.'
    : state.status === 'asking' ? 'Asking for access to MIDI devices…'
    : state.status === 'ready' ? (state.inputs.length ? `Listening to ${state.inputs.join(', ')}` : 'No MIDI device is connected. Plug one in; it is picked up by itself.')
    : null;

  return (
    <>
      <div className="row wrap">
        <Toggle label="Listen to MIDI controllers" checked={midi.enabled} onChange={(enabled) => edit((d) => void (d.settings.midi.enabled = enabled))} />
        {!midiSupported() && !midi.enabled && <span className="muted">Needs the desktop app, or Chrome or Edge.</span>}
      </div>
      {midi.enabled && status && <p className="hint" role="status">{status}</p>}
      {(midi.bindings.length > 0 || midi.enabled) && (
        <table className="grid-table midi-table">
          <thead>
            <tr>
              <th>When this is pressed</th>
              <th>Do this</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {midi.bindings.map((b) => {
              const value = JSON.stringify(b.command);
              const known = options.some((o) => o.value === value);
              return (
                <tr key={b.id}>
                  <td>
                    {triggerLabel({ ...b.trigger, channel: null }).split(' · ')[0]}
                    <select
                      className="midi-channel"
                      aria-label={`Channel for ${triggerLabel(b.trigger)}`}
                      value={b.trigger.channel ?? 0}
                      onChange={(e) => patch(b.id, { trigger: { ...b.trigger, channel: Number(e.target.value) || null } })}
                    >
                      <option value={0}>any channel</option>
                      {Array.from({ length: 16 }, (_, i) => (
                        <option key={i + 1} value={i + 1}>channel {i + 1}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select
                      aria-label={`Command for ${triggerLabel(b.trigger)}`}
                      className={known ? '' : 'missing'}
                      value={known ? value : ''}
                      onChange={(e) => {
                        const o = options.find((x) => x.value === e.target.value);
                        if (o) patch(b.id, { command: o.command });
                      }}
                    >
                      {!known && <option value="">Choose… (what it ran was deleted)</option>}
                      {options.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <button className="icon-btn" aria-label={`Remove ${triggerLabel(b.trigger)}`} onClick={() => edit((d) => void (d.settings.midi.bindings = d.settings.midi.bindings.filter((x) => x.id !== b.id)))}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              );
            })}
            {!midi.bindings.length && (
              <tr>
                <td colSpan={3} className="muted">Nothing is assigned yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {midi.enabled && state.status === 'ready' && (
        <div className="row wrap">
          {state.learning ? (
            <>
              <span className="midi-wait" role="status">Press a pad, key or pedal on your controller…</span>
              <button className="btn subtle" onClick={stopLearning}>Cancel</button>
            </>
          ) : (
            <button className="btn" onClick={learn}><Plus size={14} /> Assign a button</button>
          )}
          {note && <span className="muted">{note}</span>}
        </div>
      )}
    </>
  );
}

function HttpSection() {
  const network = useApp((s) => s.doc.settings.network);
  const macro = useApp((s) => s.doc.macros[0]?.name ?? 'Walk-in');
  const net = useNet();
  const { setUI } = useApp.getState();
  const ready = net.running && network.remote && !!net.port;

  if (!ready) {
    return (
      <div className="row">
        <p className="hint grow">
          Needs <b>Share outputs on the local network</b> and <b>Allow the phone remote</b>, both under Settings → Network.
          Controllers use the same PIN as the remote.
        </p>
        <button className="btn" onClick={() => setUI({ dialog: 'settings' })}>Settings…</button>
      </div>
    );
  }
  const base = `http://${net.addresses[0] ?? 'localhost'}:${net.port}`;
  const example = (body: string) => `curl -X POST ${base}/api/control \\\n  -H "Authorization: Bearer ${network.pin}" \\\n  -H "Content-Type: application/json" \\\n  -d '${body}'`;
  return (
    <>
      <p className="hint">
        Any tool that can send a web request can drive the show: Bitfocus Companion and a Stream Deck, a shortcut on a phone, a
        script. Send the remote PIN with every request.
      </p>
      <pre className="code-block" aria-label="Example request">{example(JSON.stringify({ command: 'macro', macro }))}</pre>
      <table className="grid-table api-table">
        <tbody>
          <tr><td><code>{'{"command":"next"}'}</code> · <code>{'{"command":"prev"}'}</code></td><td>Next / previous slide</td></tr>
          <tr><td><code>{'{"command":"macro","macro":"Name"}'}</code></td><td>Run a macro</td></tr>
          <tr><td><code>{'{"command":"scene","scene":"Name"}'}</code></td><td>Take a scene live: media for every screen at once</td></tr>
          <tr><td><code>{'{"command":"clear","layer":"all"}'}</code></td><td>Clear: all, slide, media, video, announcements, props, messages, audio</td></tr>
          <tr><td><code>{'{"command":"goto","index":0}'}</code></td><td>A slide of the open presentation (first is 0)</td></tr>
          <tr><td><code>{'{"command":"look","look":"Name"}'}</code></td><td>Switch look</td></tr>
          <tr><td><code>{'{"command":"timer","timer":"Name","op":"restart"}'}</code></td><td>start, pause, reset or restart a timer</td></tr>
          <tr><td><code>{'{"command":"stageMessage","text":"…"}'}</code></td><td>Message to the stage display</td></tr>
          <tr><td><code>GET {base}/api/status</code></td><td>What is live, and the macros and scenes there are</td></tr>
        </tbody>
      </table>
    </>
  );
}

/** Driving the show from outside the operator window: web requests and MIDI. */
export function ControlDialog() {
  const { setUI } = useApp.getState();
  return (
    <Modal title="Control" onClose={() => setUI({ dialog: null })} width={760}>
      <h3 className="form-title first">MIDI</h3>
      <MidiSection />
      <h3 className="form-title">Web requests (Stream Deck, Companion, scripts)</h3>
      <HttpSection />
    </Modal>
  );
}
