"""Compare two studio checkouts in the same Chromium engine.

Install playwright and pillow, then run playwright install chromium.
Usage: python scripts/visual-check.py ../previous-checkout --output ../screens
"""
import argparse
import contextlib
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextlib.contextmanager
def serve(root):
    handler = functools.partial(QuietHandler, directory=str(root))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield 'http://127.0.0.1:%s/' % server.server_port
        finally:
            server.shutdown()


def capture(browser, url, output):
    output.mkdir(parents=True, exist_ok=True)
    for width, height, theme, locale in [(1440, 900, 'dark', 'ru'), (390, 844, 'light', 'en')]:
        page = browser.new_page(viewport=dict(width=width, height=height),
                                color_scheme=theme, locale=locale, reduced_motion='reduce')
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(url)
        page.wait_for_function("window.__mboContentReady && !document.querySelector('#mbo-boot')")
        for route in ['home', 'projects', 'games', 'docs', 'about']:
            if route != 'home':
                page.evaluate('key => switchPageByKey(key)', route)
            if route == 'docs':
                page.wait_for_selector('.docs-program')
            if route == 'about':
                page.wait_for_function('!!STATS && activityRequested')
            page.wait_for_load_state('networkidle')
            page.evaluate("""async () => {
                await document.fonts.ready;
                await Promise.all([...document.images].filter(i => i.getBoundingClientRect().width &&
                    i.getBoundingClientRect().top < innerHeight).map(i => i.decode()));
            }""")
            page.wait_for_timeout(350)
            page.screenshot(path=output / f'{width}-{route}.png', animations='disabled')
        if errors:
            raise RuntimeError(errors)
        page.close()


def check_startup(browser, url):
    """Exercise the animated loader and a late, then unavailable release feed."""
    context = browser.new_context(viewport=dict(width=800, height=600), locale='ru')
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.add_init_script("""
        window.addEventListener('mbo-content-ready', () => performance.mark('ready'));
        new MutationObserver((changes, observer) => {
            if (changes.some(change => [...change.removedNodes].some(n => n.id === 'mbo-boot'))) {
                performance.mark('finished');
                observer.disconnect();
            }
        }).observe(document, {subtree: true, childList: true});
    """)
    page.goto(url)
    page.wait_for_function("performance.getEntriesByName('finished').length")
    assert page.evaluate("document.documentElement.lang === 'ru'")
    assert page.evaluate("document.querySelector('#mbo-companion').dataset.renderer")
    assert page.evaluate("!!document.querySelector('#mbo-nebula-bg')")
    page.wait_for_function("async () => !!(await caches.match('./data/releases.json'))")
    print('Loader marks in ms:', page.evaluate(
        "performance.getEntriesByType('mark').map(e => [e.name, Math.round(e.startTime)])"))
    duration = page.evaluate('''() => {
        switchPageByKey("projects");
        return mboRouteAnimation.effect.getTiming().duration;
    }''')
    assert duration == 440
    # Keep the populated cache, and isolate the network test from software GPU
    # scheduling. The preceding page exercises both real renderers with motion.
    page.emulate_media(reduced_motion='reduce')
    other = context.new_page()
    other.emulate_media(reduced_motion='reduce')
    other.add_init_script('''
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(kind, ...args) {
            return kind.includes("webgl") ? null : original.call(this, kind, ...args);
        };
    ''')
    other.on('pageerror', lambda error: errors.append(str(error)))
    pending = []
    other.route('**/data/releases.json', lambda route: pending.append(route))
    other.goto(url, wait_until='domcontentloaded')
    other.wait_for_function("window.__mboContentReady && RELEASES.launcher?.builds?.length")
    assert pending
    pending.pop().fulfill(status=200, json={'products': {'launcher': {'version': 'v99.0.1'}}})
    other.wait_for_function("RELEASES.launcher.version === 'v99.0.1'")
    other.wait_for_function("""async () =>
        (await (await caches.match('./data/releases.json')).json()).products.launcher.version === 'v99.0.1'""")
    other.reload(wait_until='domcontentloaded')
    other.wait_for_function("window.__mboContentReady && RELEASES.launcher?.version === 'v99.0.1'")
    pending.pop().abort()
    other.wait_for_function("!document.getElementById('mbo-boot')")
    assert other.evaluate("RELEASES.launcher.version === 'v99.0.1'")
    other.close()
    page.evaluate("switchPageByKey('about')")
    page.wait_for_selector('.activity-grid')
    page.evaluate("""async () => {
        for (const lang of LANG_FILES) {
            await ensureLocale(lang);
            setLang(lang);
            if (document.documentElement.lang !== lang) throw Error(lang);
        }
        const cell = document.querySelector('button.activity-cell');
        cell.click();
        if (cell.title !== document.querySelector('.activity-detail').textContent) throw Error('activity');
    }""")
    if errors:
        raise RuntimeError(errors)
    context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reference', type=Path)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--channel')
    parser.add_argument('--baseline-only', action='store_true')
    parser.add_argument('--reuse-baseline', action='store_true')
    args = parser.parse_args()
    before, after = args.output / 'before', args.output / 'after'
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=args.channel, args=['--enable-unsafe-swiftshader'])
        if not args.reuse_baseline:
            with serve(args.reference.resolve()) as url:
                capture(browser, url, before)
        if args.baseline_only:
            return
        with serve(Path(__file__).resolve().parents[1]) as url:
            capture(browser, url, after)
            check_startup(browser, url)
        browser.close()
    changed = []
    for path in after.glob('*.png'):
        diff = ImageChops.difference(Image.open(before / path.name).convert('RGB'),
                                     Image.open(path).convert('RGB'))
        if diff.getbbox():
            diff.save(args.output / ('diff-' + path.name))
            changed.append((path.name, diff.getbbox()))
    if changed:
        raise SystemExit(f'Visual changes: {changed}')
    print('All 10 views match.')


if __name__ == '__main__':
    main()
