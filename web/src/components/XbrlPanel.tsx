/**
 * AOC-4 XBRL: the instance document Statutra prepares from the statements, the XBRL details and the records —
 * what MCA's business rules still want, what the document covers, and the download.
 */
import { useLoad } from '../lib/hooks';
import { Alert, Spinner } from './ui';

interface Report {
  fileName: string; facts: number; fixes: number; bytes: number; taxonomy?: string;
  issues: { level: 'fix' | 'look'; section: string; text: string }[];
  coverage: { section: string; status: 'done' | 'partial' | 'todo'; note: string; key?: string }[];
}
const STATUS = { done: ['Included', 'badge-approved'], partial: ['Partly', 'badge-under_review'], todo: ['Not yet', 'badge-auto'] } as const;

export function XbrlPanel({ obligationId, version, doc = 'standalone', form = 'AOC-4 XBRL' }: { obligationId: string; version: number; doc?: 'standalone' | 'consolidated'; form?: string }) {
  const cost = form === 'CRA-4';
  const q = doc === 'consolidated' ? '&doc=consolidated' : '';
  const { data: r, error } = useLoad<Report>(`/obligations/${obligationId}/xbrl?v=${version}${q}`);
  if (error) return <Alert kind="error">{error}</Alert>;
  if (!r) return <Spinner />;
  const fixes = r.issues.filter((i) => i.level === 'fix'); const looks = r.issues.filter((i) => i.level === 'look' && !i.section.startsWith('['));
  // Notes' own issues are listed on each note below; here only how many.
  const noteFixes = fixes.filter((i) => i.section.startsWith('[')); const mainFixes = fixes.filter((i) => !i.section.startsWith('['));
  return (
    <section className="card pad" style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }} className="grow">{doc === 'consolidated' ? 'Consolidated XBRL instance document' : 'XBRL instance document'}</h3>
        <span className="small muted">{r.facts} facts · {r.taxonomy ?? 'C&I taxonomy 2016'}</span>
        <a className={`btn btn-sm ${fixes.length ? 'btn-secondary' : 'btn-primary'}`} href={`/api/obligations/${obligationId}/xbrl.xml${doc === 'consolidated' ? '?doc=consolidated' : ''}`}>Download XML{fixes.length ? ` (${fixes.length} to fix)` : ''}</a>
      </div>
      <p className="muted small" style={{ margin: '6px 0 10px' }}>
        {cost
          ? <>Prepared from the cost audit report (typed or read below), the CRA-4 details above and the client's records (company, cost auditor). Check it with MCA's validation tool for costing (it also makes the human-readable PDF) before attaching it to CRA-4.</>
          : doc === 'consolidated'
          ? <>Prepared from the consolidated financial statements read on this filing (choose “Consolidated” when you read them), the consolidated notes and XBRL details below, and the client's records. It goes on AOC-4 XBRL as attachment 2. MCA leaves signatories, the directors' report, KMP, CSR and the secretarial audit out of a consolidated document.</>
          : <>Prepared from the financial statements read on this filing, the notes to accounts and XBRL details below, and the client's records.</>}{!cost && <> Check it with MCA's XBRL validation tool (it also makes the human-readable PDF) before attaching it to the form.</>} Save values below to refresh.
      </p>
      {noteFixes.length > 0 && <Alert kind="warning">{noteFixes.length} thing{noteFixes.length === 1 ? '' : 's'} to complete in {cost ? 'the cost audit report sections — open each section below' : 'the notes to accounts — open each note below'}.</Alert>}
      {mainFixes.length > 0 && <Alert kind="error"><strong>Needed before filing</strong><ul style={{ margin: '4px 0 0', paddingInlineStart: 18 }}>{mainFixes.map((i) => <li key={i.text}>{i.text} <span className="muted small">{i.section}</span></li>)}</ul></Alert>}
      {looks.length > 0 && <Alert kind="warning"><strong>Worth a look</strong><ul style={{ margin: '4px 0 0', paddingInlineStart: 18 }}>{looks.map((i) => <li key={i.text}>{i.text}</li>)}</ul></Alert>}
      {!r.issues.length && <Alert kind="success">MCA's business rules checked here are all met.</Alert>}
      <h4 style={{ margin: '12px 0 4px' }}>{cost ? 'Sections MCA expects in this cost audit report' : 'Notes MCA expects for this company'}</h4>
      <div className="table-wrap"><table className="table compact">
        <tbody>{r.coverage.map((c) => (
          <tr key={c.section}><td style={{ width: 120 }}><span className={`badge ${STATUS[c.status][1]}`}>{STATUS[c.status][0]}</span></td><td><strong>{c.section}</strong>{c.note && <div className="small muted">{c.note}</div>}</td></tr>
        ))}</tbody>
      </table></div>
      <p className="muted small" style={{ margin: '8px 0 0' }}>{cost ? 'Sections marked “Not yet” are required and still empty — fill them in under Cost audit report below.' : 'Notes marked “Not yet” are required for this company and still empty — fill them in under Notes to accounts below.'}</p>
    </section>
  );
}
