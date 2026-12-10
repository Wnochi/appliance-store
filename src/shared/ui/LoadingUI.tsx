import { Component, Suspense, useEffect, type ReactNode } from 'react';

type View = 'home' | 'catalog' | 'product' | 'dashboard' | 'records' | 'account' | 'checkout' | 'auth';
function Line({ short = false }: { short?: boolean }) { return <span className={`skeleton skeleton-line ${short ? 'skeleton-short' : ''}`} />; }
function Rows() { return <div className="skeleton-panel">{Array.from({ length: 6 }, (_, i) => <div className="skeleton-row" key={i}><span className="skeleton skeleton-avatar" /><div><Line /><Line short /></div><span className="skeleton skeleton-pill" /></div>)}</div>; }
export function PageSkeleton({ view = 'records', fullPage = false }: { view?: View; fullPage?: boolean }) {
  return <div className={`loading-view ${fullPage ? 'loading-full-page' : ''}`} role="status" aria-live="polite" aria-busy="true" aria-label="Loading page">
    <span className="visually-hidden">Loading your {view === 'auth' ? 'sign-in page' : view === 'dashboard' ? 'dashboard' : 'view'}…</span>
    <div aria-hidden="true">
      {fullPage && <div className="skeleton-header"><span className="skeleton skeleton-logo" /><span className="skeleton skeleton-search" /><span className="skeleton skeleton-avatar" /></div>}
      <div className="skeleton-heading"><Line short /><span className="skeleton skeleton-title" /><Line /></div>
      {view === 'dashboard' ? <><div className="skeleton-metrics">{Array.from({ length: 4 }, (_, i) => <div className="skeleton-panel" key={i}><Line short /><span className="skeleton skeleton-number" /><Line /></div>)}</div><div className="skeleton-chart-layout"><div className="skeleton-panel"><Line short /><div className="skeleton skeleton-chart" /></div><Rows /></div><Rows /></>
        : view === 'catalog' || view === 'home' ? <div className={`skeleton-catalog ${view === 'home' ? 'skeleton-home' : ''}`}><div className="skeleton-panel skeleton-filters"><Line short />{Array.from({ length: 8 }, (_, i) => <Line key={i} />)}</div><div className="skeleton-products">{Array.from({ length: 6 }, (_, i) => <div className="skeleton-panel" key={i}><div className="skeleton skeleton-product" /><Line short /><Line /><span className="skeleton skeleton-number" /></div>)}</div></div>
        : view === 'product' || view === 'auth' ? <div className={`skeleton-detail ${view === 'auth' ? 'skeleton-auth' : ''}`}><div className="skeleton skeleton-large-visual" /><div className="skeleton-panel"><Line short /><span className="skeleton skeleton-title" /><Line /><Line /><Line short /><span className="skeleton skeleton-input" /><span className="skeleton skeleton-input" /><span className="skeleton skeleton-input" /></div></div>
        : view === 'checkout' || view === 'account' ? <div className="skeleton-checkout"><Rows /><div className="skeleton-panel"><Line short /><Line /><span className="skeleton skeleton-input" /><Line /><span className="skeleton skeleton-input" /></div></div>
        : <><div className="skeleton-toolbar"><span className="skeleton skeleton-search" /><span className="skeleton skeleton-pill" /></div><Rows /></>}
    </div>
  </div>;
}

class ViewErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <div className="view-load-error" role="alert"><h2>This view couldn’t load.</h2><p>Reload the page to try again. Your saved store records will not be reset.</p><button className="button primary" onClick={() => window.location.reload()}>Reload this page</button><a href="#shop" onClick={event => { event.preventDefault(); window.location.hash = 'shop'; window.location.reload(); }}>Back to the store</a></div> : this.props.children; }
}
function ResolvedView({ children, focusId }: { children: ReactNode; focusId?: string }) {
  useEffect(() => { if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true }); }, [focusId]);
  return <div className="view-enter">{children}</div>;
}
export function AsyncView({ children, view, fullPage, resetKey, focusId }: { children: ReactNode; view: View; fullPage?: boolean; resetKey: string; focusId?: string }) {
  return <ViewErrorBoundary key={resetKey}><Suspense fallback={<PageSkeleton view={view} fullPage={fullPage} />}><ResolvedView focusId={focusId}>{children}</ResolvedView></Suspense></ViewErrorBoundary>;
}
