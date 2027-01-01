import { Component, lazy, useState, type ComponentType, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** the place of a page whose file could not be fetched (a lost connection): a button fetches it again */
function RetryPage({ onRetry }: { onRetry: () => void }) {
    const { t } = useTranslation();
    return (
        <p className="muted page-loading" role="status">
            <button type="button" className="btn" onClick={onRetry}>
                {t('common.tryAgain')}
            </button>
        </p>
    );
}

/** a page's file that could not be fetched, told apart from an error inside the page */
class PageFileError extends Error {}

/**
 * A deploy removes the previous version's files, so a page opened before it cannot fetch a part any more: it reloads itself once to get the
 * new version. Only when the page is really opened (a pointer over the menu fetches ahead too, maybe in the middle of a lesson) and only when
 * the site answers: without a connection a reload would replace the app with the browser's own error page. The stamp stops a reload loop
 * when the file is missing for another reason. `left`: asked after the site has answered, true when the reload is no longer wanted.
 */
export async function reloadForNewVersion(left?: () => boolean): Promise<boolean> {
    const key = 'tg.chunkReloadAt';
    try {
        if (Date.now() - (Number(sessionStorage.getItem(key)) || 0) < 60_000) return false;
        const site = await fetch('/', { method: 'HEAD', cache: 'no-store' });
        if (!site.ok || left?.()) return false;
        sessionStorage.setItem(key, String(Date.now()));
    } catch {
        return false;
    }
    window.location.reload();
    return true;
}

/** the answer of a missing file may be kept by the browser for a while: asked again, past its cache, for the next try */
export function askPastCache(error: unknown): void {
    const file = /https?:\S+/.exec(String((error as Error | undefined)?.message))?.[0];
    if (file) void fetch(file, { cache: 'reload' }).catch(() => undefined);
}

/** a page that fails stops at its own place: the header, the menu and the rest of the app stay */
class PageGuard extends Component<{ children: ReactNode; onRetry: () => void }, { failed: boolean }> {
    override state = { failed: false };
    private missing = false;
    static getDerivedStateFromError(): { failed: boolean } {
        return { failed: true };
    }
    override componentDidCatch(error: unknown): void {
        this.missing = error instanceof PageFileError;
        if (this.missing) void reloadForNewVersion();
    }
    override render(): ReactNode {
        if (!this.state.failed) return this.props.children;
        return (
            <RetryPage
                onRetry={() => {
                    // an error inside the page would only come again: the whole page starts anew
                    if (!this.missing) return window.location.reload();
                    this.setState({ failed: false });
                    this.props.onRetry();
                }}
            />
        );
    }
}

/**
 * A page in its own file, fetched when it is first opened. `preload()` fetches it ahead: main.tsx does so for the address the visitor
 * arrives at, so the first render already has it and the prerendered page is replaced without a "Loading" flash; the menu does so on
 * hover. A page already fetched renders directly, without Suspense. A fetch that fails is shown at the page's place with a way to try
 * again (React keeps a failed lazy component failed, so the retry makes a new one).
 */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>) {
    let loaded: ComponentType<P> | null = null;
    let pending: Promise<ComponentType<P>> | null = null;
    const preload = () =>
        (pending ??= load().then(
            (component) => (loaded = component),
            (error: unknown) => {
                pending = null;
                askPastCache(error);
                throw new PageFileError(String(error));
            },
        ));
    const makeLazy = (): ComponentType<P> => lazy(() => preload().then((component) => ({ default: component })));
    let shared: ComponentType<P> | null = null;
    function Page(props: P) {
        // chosen once per mount: switching from Lazy to the loaded one later would remount the page
        const [Shown, setShown] = useState<ComponentType<P>>(() => loaded ?? (shared ??= makeLazy()));
        return (
            <PageGuard
                onRetry={() => {
                    shared = makeLazy();
                    setShown(() => loaded ?? shared!);
                }}
            >
                <Shown {...props} />
            </PageGuard>
        );
    }
    return Object.assign(Page, { preload: () => preload().then(() => undefined) });
}
