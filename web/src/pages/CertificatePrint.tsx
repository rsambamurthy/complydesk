/** MGT-8 certificate or MR-3 secretarial audit report, printable (A4) — opens in its own tab; the browser's Print saves it
 * as PDF. Text from the server (certs/document.ts), built from the answers on the filing's form pack. */
import { useParams } from 'react-router-dom';
import { useLoad } from '../lib/hooks';
import { Spinner, Alert } from '../components/ui';

interface DocItem { no: string; text: string; finding: string | null; remark: string | null }
interface CertDoc {
  kind: 'MGT8' | 'MR3'; form: string; heading: string; pursuant: string; title: string; addressee: string[]; paras: string[]; itemsIntro?: string;
  items: DocItem[]; afterItems: string[]; observations: string[]; events: string[];
  signature: Record<'name' | 'firm' | 'category' | 'membership' | 'cop' | 'peerReview' | 'udin' | 'place' | 'date', string | null>;
  annexure: { title: string; paras: string[] } | null; missing: string[];
}

export function CertificatePrint() {
  const { id } = useParams();
  const { data: d, error } = useLoad<CertDoc>(`/obligations/${id}/certificate`);
  if (error) return <Alert kind="error">{error}</Alert>;
  if (!d) return <Spinner />;
  const s = d.signature;
  const sign = (
    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 36, breakInside: 'avoid' }}>
      <div>Place: {s.place ?? '________'}<br />Date: {s.date ?? '________'}<br />UDIN: {s.udin ?? '________'}</div>
      <div style={{ textAlign: 'right' }}>
        {s.firm && <>For {s.firm}<br /></>}<br /><br />
        <b>{s.name ?? '____________________'}</b><br />Company Secretary in practice<br />
        {s.category ?? 'ACS / FCS'} No.: {s.membership ?? '____'} · C.P. No.: {s.cop ?? '____'}
        {s.peerReview && <><br />Peer review certificate No.: {s.peerReview}</>}
      </div>
    </div>
  );
  return (
    <div className="cert-print">
      <style>{'body { background: var(--ig-card) } @page { size: A4; margin: 18mm } @media print { .no-print { display: none } .page-break { break-before: page } }'}</style>
      <div className="no-print" style={{ textAlign: 'right', marginBottom: 12 }}><button className="btn btn-primary btn-sm" onClick={() => window.print()}>Print / save as PDF</button></div>
      {!!d.missing.length && <div className="no-print" style={{ marginBottom: 12 }}><Alert kind="warning">Still to answer on the form data: {d.missing.slice(0, 8).join(' · ')}{d.missing.length > 8 ? ` and ${d.missing.length - 8} more` : ''}.</Alert></div>}
      <div style={{ textAlign: 'center' }}>
        <div>{d.form}</div>
        <div style={{ fontSize: 12 }}>{d.pursuant}</div>
        <h2>{d.heading.toUpperCase()}</h2>
        <div><b>{d.title}</b></div>
      </div>
      {!!d.addressee.length && <p>{d.addressee.map((l, i) => <span key={i} className="block">{l}</span>)}</p>}
      {d.paras.map((p, i) => <p key={i}>{p}</p>)}
      {d.itemsIntro && <p>{d.itemsIntro}</p>}
      <ol className="cert-items">
        {d.items.map((it) => (
          <li key={it.no} data-no={d.kind === 'MR3' ? `(${it.no})` : `${it.no}.`}>
            {it.text}{d.kind === 'MGT8' && it.finding === 'Not applicable' ? ' — not applicable during the year' : ''}
            {it.remark && <div className="cert-remark">{it.remark}</div>}
          </li>
        ))}
      </ol>
      {d.afterItems.map((p, i) => <p key={i}>{p}</p>)}
      {!!d.observations.length && <>{d.kind === 'MGT8' && <p><b>Observations</b></p>}<ol className="cert-items">{d.observations.map((o, i) => <li key={i} data-no={`${i + 1}.`}>{o}</li>)}</ol></>}
      {d.kind === 'MR3' && <p>{d.events.length ? `${s.firm ? 'We' : 'I'} further report that during the audit period the Company has:` : `${s.firm ? 'We' : 'I'} further report that during the audit period there were no specific events / actions having a major bearing on the Company’s affairs in pursuance of the above referred laws, rules, regulations, guidelines and standards.`}</p>}
      {!!d.events.length && <ol className="cert-items">{d.events.map((e, i) => <li key={i} data-no={`(${String.fromCharCode(97 + i)})`}>{e}</li>)}</ol>}
      {d.kind === 'MR3' && <p style={{ fontSize: 13 }}><i>This report is to be read with {s.firm ? 'our' : 'my'} letter of even date, which is annexed as Annexure A and forms an integral part of this report.</i></p>}
      {sign}
      {d.annexure && <div className="page-break" style={{ marginTop: 48 }}>
        <h3 style={{ textAlign: 'center' }}>{d.annexure.title}</h3>
        {d.annexure.paras.map((p, i) => <p key={i}>{p}</p>)}
        {sign}
      </div>}
    </div>
  );
}
