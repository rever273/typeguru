import { lazy, useState, type ComponentType } from 'react';

/**
 * A page in its own file, fetched when it is first opened. `preload()` fetches it ahead: main.tsx does so for the address the visitor
 * arrives at, so the first render already has it and the prerendered page is replaced without a "Loading" flash; the menu does so on
 * hover. A page already fetched renders directly, without Suspense.
 */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>) {
    let loaded: ComponentType<P> | null = null;
    let pending: Promise<ComponentType<P>> | null = null;
    const preload = () =>
        (pending ??= load().then(
            (component) => (loaded = component),
            (error: unknown) => {
                pending = null;
                throw error;
            },
        ));
    const Lazy = lazy(() => preload().then((component) => ({ default: component })));
    function Page(props: P) {
        // chosen once per mount: switching from Lazy to the loaded one later would remount the page
        const [Component] = useState<ComponentType<P>>(() => loaded ?? Lazy);
        return <Component {...props} />;
    }
    return Object.assign(Page, { preload: () => preload().then(() => undefined) });
}
