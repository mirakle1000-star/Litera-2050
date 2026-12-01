/* Book opening while the library is scanned */
export default function ScanAnim({ text }) {
  return (
    <div className="scan-ov" role="status" aria-live="polite">
      <div className="scan-card glass-inner">
        <div className="sbook">
          <i className="sb-back" />
          {[0, 1, 2, 3, 4].map(i => <i key={i} className="sb-page" style={{ animationDelay: `${i * 0.28}s` }} />)}
          <i className="sb-cover" />
        </div>
        <b>{text}</b>
        <small>Reading covers & topics — you can keep browsing</small>
      </div>
    </div>
  )
}
