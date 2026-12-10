import { useState } from 'react';
import type { A5ReviewInput } from '../types/mara';
import type { A5Inspection } from '../modules/a5ModuleAdapter';

export function A5ReviewPanel({ inspection, enabled, onReview }: {
  inspection: A5Inspection; enabled: boolean; onReview: (input: A5ReviewInput) => void;
}) {
  const [actor, setActor] = useState('');
  const [choices, setChoices] = useState<Record<string,'ACCEPT' | 'REJECT' | 'HOLD'>>({});
  const [promote, setPromote] = useState(false);
  const [candidate, setCandidate] = useState('');
  const [taxonomy, setTaxonomy] = useState('');
  const [error, setError] = useState('');
  const obs = inspection.inspection_request.observations;
  return <form className="mt-4 space-y-3 rounded border border-slate-300 bg-white p-4" onSubmit={(event) => {
    event.preventDefault();
    if (!enabled || !actor.trim() || obs.some((o) => !choices[o.observation_uuid])) return;
    let records: Record<string, unknown>[] | undefined;
    if (promote) {
      try {
        const parsed: unknown = JSON.parse(taxonomy);
        if (!candidate.trim() || !Array.isArray(parsed) || !parsed.length || !parsed.every(r => r && typeof r === 'object' && !Array.isArray(r))) throw new Error();
        records = parsed;
      } catch { setError('Provide a candidate ID and a non-empty JSON array of taxonomy objects.'); return; }
    }
    setError('');
    onReview({reviewer_actor_id: actor.trim(), decisions: obs.map(o => ({observation_uuid:o.observation_uuid,
      cited_pointer:o.source_pointer, disposition:choices[o.observation_uuid]})), promote_to_b:promote,
      ...(promote ? {candidate_id:candidate.trim(), requirements_taxonomy:records} : {})});
  }}>
    <h3 className="font-semibold">A5 fixture disposition</h3>
    <p>Independent reviewer identity: UNVERIFIED (local self-asserted fixture input; no server-side auth source)</p>
    <p>Do not use real candidate data. Before Gate promotion here creates local files only; B1 stays disconnected.</p>
    <label className="block">Fixture reviewer actor ID <input className="border p-1" required disabled={!enabled} value={actor} onChange={e=>setActor(e.target.value)} /></label>
    {obs.map(o=><label key={o.observation_uuid} className="block">{o.title ?? 'Manual observation'} · {o.source_pointer} <select className="border p-1" required disabled={!enabled} value={choices[o.observation_uuid] ?? ''} onChange={e=>setChoices({...choices,[o.observation_uuid]:e.target.value as 'ACCEPT'|'REJECT'|'HOLD'})}>
      <option value="" disabled>Choose a disposition</option><option>ACCEPT</option><option>REJECT</option><option>HOLD</option>
    </select></label>)}
    <label className="block"><input type="checkbox" checked={promote} disabled={!enabled} onChange={e=>setPromote(e.target.checked)}/> Stage local promotion files</label>
    {promote&&<div className="space-y-2"><label className="block">Fixture candidate ID <input required className="border p-1" disabled={!enabled} value={candidate} onChange={e=>setCandidate(e.target.value)}/></label>
      <label className="block">Fixture requirements taxonomy (JSON) <textarea required className="border p-1" disabled={!enabled} value={taxonomy} onChange={e=>setTaxonomy(e.target.value)}/></label></div>}
    {error&&<p role="alert">{error}</p>}
    <button className="rounded border px-3 py-2 disabled:opacity-50" type="submit" disabled={!enabled || !actor.trim() || obs.some(o=>!choices[o.observation_uuid])}>Validate fixture disposition</button>
  </form>;
}
