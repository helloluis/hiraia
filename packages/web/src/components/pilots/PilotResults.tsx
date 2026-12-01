import type { Cohort, PilotResults as Results } from '@/data/pilots';
import { formatPdfSize, formatPilotDate } from '@/data/pilots';
import styles from './Pilots.module.css';

const fmt = (value: number, digits = 2) => value.toFixed(digits);

function Bar({ label, mps, tone }: { label: string; mps: number; tone: 'pre' | 'post' }) {
  return (
    <div className={styles.barRow}>
      <span className={styles.barLabel}>{label}</span>
      <span className={styles.barTrack}>
        <span className={`${styles.bar} ${tone === 'pre' ? styles.barPre : styles.barPost}`} style={{ width: `${mps}%` }} />
      </span>
      <span className={styles.barValue}>{fmt(mps)}%</span>
    </div>
  );
}

function CohortCard({ cohort }: { cohort: Cohort }) {
  const headingId = `cohort-${cohort.id}`;
  return (
    <article className={styles.cohort} aria-labelledby={headingId}>
      <header className={styles.cohortHead}>
        <h3 id={headingId}>
          Grade {cohort.grade} {cohort.section}
        </h3>
        <p className={styles.cohortMeta}>
          {cohort.learners} learners · {cohort.testItems}-item {cohort.subject} test · {cohort.weeksOfUse} weeks
        </p>
      </header>

      <p className={styles.gain}>
        <span className={styles.gainValue}>+{fmt(cohort.reportedGain.mpsPoints)}</span>
        <span className={styles.gainUnit}>
          percentage points in mean percentage score
          <span className={styles.gainSub}>
            ({fmt(cohort.reportedGain.meanPoints)} raw-score points of {cohort.testItems})
          </span>
        </span>
      </p>

      <figure className={styles.chart}>
        <figcaption className={styles.chartTitle}>Mean percentage score, as reported</figcaption>
        <Bar label="Pre-test" mps={cohort.pre.mps} tone="pre" />
        <Bar label="Post-test" mps={cohort.post.mps} tone="post" />
      </figure>

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption className={styles.srOnly}>
            Grade {cohort.grade} {cohort.section}: pre-test and post-test results as reported by the school
          </caption>
          <thead>
            <tr>
              <th scope="col">Test</th>
              <th scope="col">Mean</th>
              <th scope="col">Mean %</th>
              <th scope="col">Highest</th>
              <th scope="col">Lowest</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Pre-test</th>
              <td>{fmt(cohort.pre.mean)}</td>
              <td>{fmt(cohort.pre.mps)}</td>
              <td>{cohort.pre.highest}</td>
              <td>{cohort.pre.lowest}</td>
            </tr>
            <tr>
              <th scope="row">Post-test</th>
              <td>{fmt(cohort.post.mean)}</td>
              <td>{fmt(cohort.post.mps)}</td>
              <td>{cohort.post.highest}</td>
              <td>{cohort.post.lowest}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className={styles.sourceLine}>
        Source: school report, page{cohort.sourcePages.length > 1 ? 's' : ''} {cohort.sourcePages.join(' and ')}.
        Scores are out of {cohort.testItems}.
      </p>
    </article>
  );
}

export function PilotResults({ results }: { results: Results }) {
  const { report } = results;
  return (
    <section className={styles.results} aria-labelledby="results-heading">
      <div className={styles.resultsIntro}>
        <h2 id="results-heading">Results summary</h2>
        <p className={styles.framing}>{results.framing}</p>
      </div>

      <div className={styles.cohorts}>
        {results.cohorts.map((cohort) => (
          <CohortCard key={cohort.id} cohort={cohort} />
        ))}
      </div>

      <div className={styles.resultsFoot}>
        <aside className={styles.caveat} aria-labelledby="caveat-heading">
          <h3 id="caveat-heading">Reading these results</h3>
          <ul>
            {results.limitations.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </aside>

        <aside className={styles.report} aria-labelledby="report-heading">
          <p className={`mc-label ${styles.reportEyebrow}`} id="report-heading">
            Full report (PDF)
          </p>
          <p className={styles.reportTitle}>{report.title}</p>
          <p className={styles.reportMeta}>
            Prepared by {report.preparedBy.name}, {report.preparedBy.role}
            {report.notedBy ? `; noted by ${report.notedBy.name}, ${report.notedBy.role}` : ''}.{' '}
            {report.pages} pages. Received {formatPilotDate(report.received)}.
          </p>
          {report.webCopyNote ? <p className={styles.reportMeta}>{report.webCopyNote}</p> : null}
          <a className={styles.download} href={report.href} download={report.filename} type="application/pdf">
            Download the report <span className={styles.downloadSize}>PDF, {formatPdfSize(report.bytes)}</span>
          </a>
        </aside>
      </div>
    </section>
  );
}
