import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** When this changes (another page was opened), the page is tried again. */
  resetKey?: string;
}

/** After an update of the site, a tab that was still open cannot load the old files any more. */
const isOldVersion = (e: Error) => /dynamically imported module|importing a module script failed|error loading dynamically|unable to preload/i.test(e.message);

/** Shows a friendly message when a page breaks, instead of a blank screen. */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidUpdate(before: Props) {
    if (this.state.error && before.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const old = isOldVersion(error);
    return (
      <section className="panel crash" role="alert">
        <h2>{old ? 'There is a new version of Diodebench' : 'Something went wrong on this page'}</h2>
        <p>
          {old ? 'Reload the page to use it.' : 'Your projects are still saved. Reload the page, or go on from another page.'}
        </p>
        <div className="row-gap">
          <button className="primary" onClick={() => location.reload()}>
            Reload the page
          </button>
          {!old && (
            <a className="btn" href="#/projects/mine">
              My projects
            </a>
          )}
        </div>
        {!old && (
          <details>
            <summary className="small">Details for the developer</summary>
            <pre className="crash-details">{`${error.name}: ${error.message}`}</pre>
          </details>
        )}
      </section>
    );
  }
}
